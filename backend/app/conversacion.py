"""Conversacion del agente con el profesor de cada clase.

    El agente arma la propuesta (materiales x estudiantes) y se la manda.
    El profesor responde en lenguaje natural: "esta bien", "son 30 alumnos",
    "agrega 2 galones mas de refrigerante", "quita los guantes".
    El agente interpreta, recalcula y vuelve a mostrar la propuesta. Con el
    visto bueno crea el requerimiento y lo manda a cotizar.

El canal (chat web hoy, WhatsApp con Kapso despues) solo transporta texto:
toda la logica vive aqui. Los numeros los calcula el codigo, no la IA.
"""
from __future__ import annotations

import logging
import math
import re
from datetime import date
from typing import List, Literal, Optional

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from agente_compras.llm import CadenaLLM, SinModeloDisponible

from . import flujo, memoria, servicios
from .modelos import Clase, Curso, ItemRequerimiento, MaterialClase, Mensaje, Requerimiento, Usuario

log = logging.getLogger("compras.conversacion")

# Unidades que se compran fraccionadas (se redondea a medio); el resto a entero.
FRACCIONABLES = {"KG", "METRO", "LITRO", "M", "MT"}


# ---------------------------------------------------------------------------
# Propuesta
# ---------------------------------------------------------------------------
def redondear(cantidad: float, unidad: str) -> float:
    if cantidad <= 0:
        return 0
    if unidad.upper() in FRACCIONABLES:
        return math.ceil(cantidad * 2 - 1e-9) / 2
    return float(math.ceil(cantidad - 1e-9))


def calcular(clase: Clase, estudiantes: int) -> list[dict]:
    lineas = []
    for m in clase.materiales:
        if not m.activo:
            continue
        cantidad = redondear(m.proporcion * estudiantes, m.unidad)
        if cantidad <= 0:
            continue
        lineas.append({"material_id": m.id, "descripcion": m.descripcion, "especificaciones": m.especificaciones,
                       "unidad": m.unidad, "por_estudiante": round(m.proporcion, 4), "cantidad": cantidad,
                       "ajustado": False, "aprendido": m.ultima_cantidad is not None})
    return lineas


def _num(v: float) -> str:
    return f"{v:g}".replace(".", ",")


_UNIDADES = {"GALON": ("galón", "galones"), "LITRO": ("litro", "litros"), "UND": ("unidad", "unidades"),
             "PAR": ("par", "pares"), "KG": ("kg", "kg"), "METRO": ("metro", "metros"), "CAJA": ("caja", "cajas"),
             "PAQ": ("paquete", "paquetes"), "ROLLO": ("rollo", "rollos"), "KIT": ("kit", "kits"),
             "JUEGO": ("juego", "juegos"), "RESMA": ("resma", "resmas")}


def unidad(u: str, n: float) -> str:
    par = _UNIDADES.get((u or "").upper())
    return (par[0] if n == 1 else par[1]) if par else (u or "").lower()


def texto_propuesta(curso: Curso) -> str:
    filas = []
    for n, l in enumerate(curso.propuesta, start=1):
        marca = " ✏️" if l.get("ajustado") else ""
        filas.append(f"{n}. {l['descripcion']} — *{_num(l['cantidad'])} {unidad(l['unidad'], l['cantidad'])}*{marca}")
    return "\n".join(filas) if filas else "(sin materiales)"


def _profesor(curso: Curso) -> str:
    p = curso.clase.profesor
    return p.nombre.split()[0] if p and p.nombre else "profe"


# ---------------------------------------------------------------------------
# Mensajes
# ---------------------------------------------------------------------------
def _decir(db: Session, curso: Curso, texto: str, datos: dict | None = None) -> Mensaje:
    m = Mensaje(curso=curso, autor="agente", texto=texto, canal=curso.canal, datos=datos or {})
    db.add(m)
    db.flush()
    from . import canales

    canales.enviar(db, curso, m)
    return m


def iniciar(db: Session, curso: Curso, usuario: Usuario | None) -> None:
    clase = curso.clase
    if not any(m.activo for m in clase.materiales):
        raise HTTPException(400, "La clase no tiene materiales. Suba la guía de la clase primero.")
    if curso.estudiantes <= 0:
        raise HTTPException(400, "Indique cuántos estudiantes tiene el curso")
    curso.propuesta = calcular(clase, curso.estudiantes)
    curso.estado = "conversando"
    saludo = servicios.config(db, "academico").get("saludo", "Hola {profesor}").format(profesor=_profesor(curso))
    aprendidos = sum(1 for l in curso.propuesta if l.get("aprendido"))
    nota = (f"\n\n_Para {aprendidos} material(es) usé lo que aprobaste el semestre pasado._"
            if aprendidos else "")
    _decir(db, curso,
           f"{saludo}\n\nPara *{clase.nombre}* ({curso.periodo}) tienes *{curso.estudiantes} estudiantes*. "
           f"Según la guía de la clase se necesita:\n\n{texto_propuesta(curso)}{nota}\n\n"
           "¿Está bien así? Puedes decirme si necesitas más o menos de algo, si cambió el número de "
           "estudiantes o si falta algún material. Cuando me des el visto bueno, lo mando a cotizar.",
           {"propuesta": curso.propuesta, "tipo": "propuesta"})
    servicios.registrar(db, "curso", curso.id, usuario, "conversacion_iniciada",
                        f"{clase.nombre} {curso.periodo}: {curso.estudiantes} estudiantes")


class Cambio(BaseModel):
    linea: Optional[int] = Field(None, description="Numero de la linea de la propuesta (1, 2, ...). null si es nuevo")
    accion: Literal["fijar", "sumar", "restar", "multiplicar", "quitar", "agregar"] = Field(
        description="fijar=poner esa cantidad; sumar/restar=mas o menos de lo propuesto; multiplicar=por un factor "
                    "(\"el doble\"=2, \"la mitad\"=0.5); quitar=no comprar; agregar=material nuevo")
    valor: Optional[float] = Field(None, description="Cantidad o factor. null para quitar")
    unidad: str = Field("", description="Unidad si el profesor la dice (solo para agregar)")
    descripcion: str = Field("", description="Nombre del material (obligatorio para agregar)")
    por_estudiante: bool = Field(False, description="true si el profesor da la cantidad por estudiante")


class Interpretacion(BaseModel):
    intencion: Literal["aprobar", "ajustar", "pregunta", "cancelar", "otro"]
    estudiantes: Optional[int] = Field(None, description="Nuevo numero de estudiantes si el profesor lo corrige")
    cambios: List[Cambio] = Field(default_factory=list)
    aprueba_tambien: bool = Field(False, description="true si ademas de ajustar ya da el visto bueno "
                                                     "(\"agrega 2 y mandalo\")")
    respuesta: str = Field("", description="Si es pregunta u otro: respuesta breve y amable para el profesor, "
                                           "en espanol, sin inventar precios")


SISTEMA = """Eres el agente de compras de UPARSISTEM (Valledupar, Colombia) conversando por chat con un profesor
sobre los materiales de su clase para el semestre. Interpreta su ultimo mensaje respecto a la propuesta numerada.
- "listo", "ok", "dale", "esta bien", "de acuerdo", "aprobado", "mandalo" => aprobar.
- Cambios de cantidades, materiales o numero de estudiantes => ajustar, con la lista de cambios.
- Identifica la linea por su numero o por el nombre del material.
- "2 mas" => sumar 2; "solo 5" => fijar 5; "el doble" => multiplicar 2; "no necesito X" => quitar.
- Si dice una cantidad por estudiante ("medio litro por alumno"), usa fijar con por_estudiante=true.
- Si pregunta algo (precio, cuando llega, por que esa cantidad), intencion=pregunta y responde breve. No inventes
  precios ni fechas: di que el precio lo trae la cotizacion y la aprobacion la hace financiera."""


def _interpretar(curso: Curso, texto: str) -> Interpretacion:
    llm = CadenaLLM()
    historial = "\n".join(f"{'AGENTE' if m.autor == 'agente' else 'PROFESOR'}: {m.texto[:400]}"
                          for m in curso.mensajes[-6:])
    usuario = (f"Clase: {curso.clase.nombre}. Estudiantes: {curso.estudiantes}.\n"
               f"PROPUESTA ACTUAL:\n{texto_propuesta(curso)}\n\nCONVERSACION RECIENTE:\n{historial}\n\n"
               f"ULTIMO MENSAJE DEL PROFESOR:\n{texto}")
    if llm.hay_modelo:
        try:
            return llm.json(sistema=SISTEMA, usuario=usuario, esquema=Interpretacion)
        except SinModeloDisponible as exc:
            log.warning("Sin modelo para interpretar: %s", exc)
    return _interpretar_basico(texto)


_SI = re.compile(r"^\s*(s[ií]|ok|okay|listo|dale|de acuerdo|est[aá] bien|aprobado|perfecto|confirmo|correcto|"
                 r"mand[aá]lo|h[aá]gale|vale)\b", re.I)


def _interpretar_basico(texto: str) -> Interpretacion:
    """Sin IA: solo entiende el visto bueno y el numero de estudiantes."""
    if _SI.search(texto):
        return Interpretacion(intencion="aprobar")
    m = re.search(r"(\d+)\s*(estudiantes|alumnos|aprendices)", texto, re.I)
    if m:
        return Interpretacion(intencion="ajustar", estudiantes=int(m.group(1)))
    return Interpretacion(intencion="otro", respuesta="No tengo la IA disponible en este momento. Puedes responder "
                          "\"ok\" para aprobar o decirme el número de estudiantes (ej: \"30 estudiantes\").")


def _aplicar(curso: Curso, i: Interpretacion) -> list[str]:
    hechos: list[str] = []
    propuesta = [dict(l) for l in curso.propuesta]
    if i.estudiantes and i.estudiantes > 0 and i.estudiantes != curso.estudiantes:
        antes = curso.estudiantes
        curso.estudiantes = i.estudiantes
        for l in propuesta:
            if not l.get("ajustado") and l.get("por_estudiante"):
                l["cantidad"] = redondear(l["por_estudiante"] * i.estudiantes, l["unidad"])
        hechos.append(f"estudiantes: {antes} → {i.estudiantes}")
    for c in i.cambios:
        if c.accion == "agregar":
            if not c.descripcion.strip() or not c.valor:
                continue
            und = (c.unidad or "UND").upper()[:30]
            cantidad = c.valor * curso.estudiantes if c.por_estudiante else c.valor
            propuesta.append({"material_id": None, "descripcion": c.descripcion.strip()[:300], "especificaciones": "",
                              "unidad": und, "por_estudiante": round(cantidad / max(curso.estudiantes, 1), 4),
                              "cantidad": redondear(cantidad, und), "ajustado": True, "nuevo": True})
            hechos.append(f"agregado {c.descripcion} ({_num(redondear(cantidad, und))} {unidad(und, cantidad)})")
            continue
        if not c.linea or not 1 <= c.linea <= len(propuesta):
            continue
        l = propuesta[c.linea - 1]
        antes = l["cantidad"]
        if c.accion == "quitar":
            nueva = 0.0
        elif c.valor is None:
            continue
        elif c.accion == "fijar":
            nueva = c.valor * curso.estudiantes if c.por_estudiante else c.valor
        elif c.accion == "sumar":
            nueva = antes + c.valor
        elif c.accion == "restar":
            nueva = max(0.0, antes - c.valor)
        else:
            nueva = antes * c.valor
        l["cantidad"] = redondear(nueva, l["unidad"]) if nueva > 0 else 0.0
        l["ajustado"] = True
        hechos.append(f"{l['descripcion'][:40]}: {_num(antes)} → {_num(l['cantidad'])}")
    curso.propuesta = propuesta
    return hechos


def responder(db: Session, curso: Curso, texto: str, canal: str = "web",
              usuario: Usuario | None = None) -> Mensaje:
    if curso.estado not in ("conversando",):
        raise HTTPException(409, "La conversación de este curso ya terminó")
    texto = texto.strip()
    if not texto:
        raise HTTPException(400, "Mensaje vacío")
    db.add(Mensaje(curso=curso, autor="profesor", texto=texto[:4000], canal=canal))
    db.flush()
    i = _interpretar(curso, texto)

    if i.intencion == "cancelar":
        curso.estado = "cancelado"
        servicios.registrar(db, "curso", curso.id, usuario, "cancelado_por_profesor", texto[:300])
        return _decir(db, curso, "Entendido, no compro nada para este curso por ahora. Si cambias de opinión, "
                                 "avísale a financiera para reabrirlo.", {"tipo": "cierre"})
    if i.intencion == "aprobar" or (i.intencion == "ajustar" and i.aprueba_tambien):
        if i.intencion == "ajustar":
            _aplicar(curso, i)
        return confirmar(db, curso, usuario)
    if i.intencion == "ajustar":
        hechos = _aplicar(curso, i)
        if not hechos:
            return _decir(db, curso, "No logré identificar qué cambiar 🤔. ¿Me dices el número de la línea y la "
                                     "cantidad? Por ejemplo: \"la 2 son 10\".", {"tipo": "aclaracion"})
        return _decir(db, curso, f"Listo, ajusté: {'; '.join(hechos)}.\n\nAsí queda para *{curso.estudiantes} "
                                 f"estudiantes*:\n\n{texto_propuesta(curso)}\n\n¿Lo mando a cotizar?",
                      {"propuesta": curso.propuesta, "tipo": "propuesta", "cambios": hechos})
    return _decir(db, curso, (i.respuesta or "¿Me confirmas si la lista está bien o qué hay que cambiar?")
                  + "\n\nCuando estés de acuerdo con la lista, respóndeme \"ok\".", {"tipo": "respuesta"})


def confirmar(db: Session, curso: Curso, usuario: Usuario | None) -> Mensaje:
    """Visto bueno del profesor: se aprende la proporcion y se crea el requerimiento."""
    lineas = [l for l in curso.propuesta if l.get("cantidad", 0) > 0]
    clase = curso.clase
    # Aprender: lo aprobado se vuelve la referencia del proximo semestre.
    por_id = {m.id: m for m in clase.materiales}
    for l in curso.propuesta:
        m = por_id.get(l.get("material_id"))
        if m is not None:
            m.ultima_cantidad = float(l.get("cantidad", 0))
            m.ultimos_estudiantes = curso.estudiantes
        elif l.get("nuevo"):
            nuevo = MaterialClase(clase=clase, orden=len(clase.materiales), descripcion=l["descripcion"],
                                  unidad=l["unidad"], por_estudiante=l["por_estudiante"],
                                  ultima_cantidad=float(l["cantidad"]), ultimos_estudiantes=curso.estudiantes,
                                  actividad="Agregado por el profesor")
            db.add(nuevo)
    curso.estado = "confirmado"
    if not lineas:
        return _decir(db, curso, "Quedó sin materiales, así que no hay nada que comprar. ¡Gracias!",
                      {"tipo": "cierre"})

    profesor = clase.profesor
    solicitante = profesor or usuario or servicios.agente(db)
    req = Requerimiento(
        consecutivo=servicios.siguiente_consecutivo(db, "requerimiento", curso.empresa), empresa=curso.empresa,
        solicitante_id=solicitante.id,
        nombre_cargo=f"{profesor.nombre} - Docente" if profesor else "Agente de compras",
        area="Sede principal - Académica", destino=f"{clase.nombre}" + (f" ({clase.programa})" if clase.programa else ""),
        tipo="Académico", fecha_solicitud=date.today(), origen="clase", curso_id=curso.id,
        justificacion=f"Materiales del periodo {curso.periodo} para {curso.estudiantes} estudiantes. "
                      f"Confirmado por el profesor por {'WhatsApp' if curso.canal == 'whatsapp' else 'chat'}.",
    )
    for n, l in enumerate(lineas):
        req.items.append(ItemRequerimiento(
            orden=n, cantidad=float(l["cantidad"]), unidad=l["unidad"], programa=clase.programa or clase.nombre,
            descripcion=l["descripcion"], especificaciones=l.get("especificaciones", ""),
            observaciones=f"{_num(l.get('por_estudiante') or 0)} por estudiante × {curso.estudiantes}"))
    db.add(req)
    db.flush()
    curso.requerimiento_id = req.id
    curso.estado = "en_compra"
    servicios.registrar(db, "requerimiento", req.id, usuario, "creado",
                        f"Desde la clase {clase.nombre} ({curso.periodo}), confirmado por el profesor")
    flujo.enviar(db, req, solicitante)
    conocidos = sum(1 for i in req.items if memoria.sugerencia(db, i.descripcion, i.especificaciones, clase.id,
                                                                     req.empresa))
    extra = (f" De {len(req.items)} materiales, {conocidos} ya sé dónde se compran por compras anteriores."
             if conocidos else "")
    servicios.notificar(db, servicios.usuarios_con_rol(db, "financiera"),
                        f"Nuevo requerimiento de clase: {req.consecutivo}",
                        f"{clase.nombre}: {len(req.items)} materiales para {curso.estudiantes} estudiantes. "
                        "El agente ya está cotizando.", f"/requerimientos/{req.id}")
    return _decir(db, curso, f"¡Perfecto, {_profesor(curso)}! ✅ Ya lo mandé a cotizar (requerimiento "
                             f"*{req.consecutivo}*).{extra} Cuando financiera apruebe la compra te aviso.",
                  {"tipo": "confirmado", "requerimiento_id": req.id, "consecutivo": req.consecutivo})


def avisar_aprobacion(db: Session, req: Requerimiento) -> None:
    """Cuando todas las ordenes del requerimiento quedan aprobadas, el agente le cuenta al profesor."""
    if not req.curso_id:
        return
    curso = db.get(Curso, req.curso_id)
    if curso is None or any(m.datos.get("tipo") == "aprobado" for m in curso.mensajes):
        return
    tiendas = sorted({o.proveedor_nombre for o in req.ordenes if o.estado in ("aprobada", "pagada", "recibida", "recibida_novedad")})
    _decir(db, curso, f"Buenas noticias 🎉: financiera aprobó la compra de los materiales de *{curso.clase.nombre}* "
                      f"({req.consecutivo}). Se compran en: {', '.join(tiendas)}.", {"tipo": "aprobado"})
