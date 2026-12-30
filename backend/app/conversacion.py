"""Propuesta de materiales de un curso y creacion del requerimiento.

v2.1: se retiro el chat agente<->profesor. Ahora el revisor academico prepara la
propuesta (materiales x estudiantes, que el codigo calcula) y el docente la valida
por un enlace (ver validacion.py). Al aprobar el revisor, se crea el requerimiento.

Los numeros los calcula el codigo, nunca la IA.
"""
from __future__ import annotations

import logging
import math
from datetime import date

from fastapi import HTTPException
from sqlalchemy.orm import Session

from . import flujo, memoria, servicios
from .modelos import Clase, Curso, ItemRequerimiento, MaterialClase, Requerimiento, Usuario

log = logging.getLogger("compras.conversacion")

# Unidades que se compran fraccionadas (se redondea a medio); el resto a entero.
FRACCIONABLES = {"KG", "METRO", "LITRO", "M", "MT"}


# ---------------------------------------------------------------------------
# Propuesta (materiales por estudiante)
# ---------------------------------------------------------------------------
def redondear(cantidad: float, unidad: str) -> float:
    if cantidad <= 0:
        return 0
    if unidad.upper() in FRACCIONABLES:
        return math.ceil(cantidad * 2 - 1e-9) / 2
    return float(math.ceil(cantidad - 1e-9))


def plan_compra(unidad_receta: str, proporcion: float, estudiantes: int, empaque: float = 0.0,
                empaque_nombre: str = "", reserva: float = 0.0) -> dict:
    """Calculadora de platos: de la receta (G/ML/CM por estudiante) al empaque de
    compra, descontando lo que ya hay en reserva (inventario).

      necesario = proporcion x estudiantes
      falta     = max(0, necesario - reserva)
      si hay empaque: empaques = techo(falta / empaque); se adquiere empaques x empaque
                      sobrante  = reserva + adquirido - necesario   (nueva reserva)
      si no hay empaque: se compra directo en la unidad de la receta (redondeado).
    """
    necesario = max(0.0, (proporcion or 0) * (estudiantes or 0))
    reserva = max(0.0, reserva or 0.0)
    falta = max(0.0, necesario - reserva)
    if empaque and empaque > 0:
        empaques = math.ceil(falta / empaque - 1e-9) if falta > 1e-9 else 0
        adquirido = empaques * empaque
        sobrante = max(0.0, round(reserva + adquirido - necesario, 4))
        return {"necesario": round(necesario, 4), "reserva": round(reserva, 4), "falta": round(falta, 4),
                "empaque": empaque, "empaque_nombre": empaque_nombre or "EMPAQUE", "empaques": empaques,
                "cantidad": empaques, "adquirido": round(adquirido, 4), "sobrante": sobrante,
                "unidad_compra": empaque_nombre or "EMPAQUE", "unidad_receta": unidad_receta}
    cantidad = redondear(falta, unidad_receta)
    return {"necesario": round(necesario, 4), "reserva": round(reserva, 4), "falta": round(falta, 4),
            "empaque": 0, "empaque_nombre": "", "empaques": None, "cantidad": cantidad,
            "adquirido": cantidad, "sobrante": 0.0, "unidad_compra": unidad_receta, "unidad_receta": unidad_receta}


def mezcla_optima(presentaciones: list[tuple[float, float, str]], falta: float) -> dict | None:
    """Combinación de presentaciones MÁS BARATA que cubre `falta` (en unidad base).

    presentaciones: lista de (contenido, precio, nombre). Resuelve el mínimo costo
    para llegar a >= falta permitiendo que el último empaque sobre (ej: para 1100 ml
    puede dar 1 botella de 1 L + 1 frasco de 100 ml si sale más barato que 5 de 225).
    Programación dinámica sobre la cantidad en unidades enteras de la base."""
    pres = [(c, p, n) for (c, p, n) in presentaciones if c and c > 0 and p and p > 0]
    if not pres or falta <= 0:
        return None
    objetivo = int(math.ceil(falta - 1e-9))
    INF = float("inf")
    costo = [0.0] + [INF] * objetivo
    elegido = [-1] * (objetivo + 1)
    for q in range(1, objetivo + 1):
        for i, (c, p, _n) in enumerate(pres):
            previo = max(0, q - int(round(c)))
            if costo[previo] + p < costo[q]:
                costo[q] = costo[previo] + p
                elegido[q] = i
    if costo[objetivo] == INF:
        return None
    cuenta: dict[int, int] = {}
    q = objetivo
    while q > 0 and elegido[q] >= 0:
        i = elegido[q]
        cuenta[i] = cuenta.get(i, 0) + 1
        q = max(0, q - int(round(pres[i][0])))
    items, total_costo, total_cont = [], 0.0, 0.0
    for i, packs in sorted(cuenta.items(), key=lambda kv: -pres[kv[0]][0]):
        c, p, n = pres[i]
        items.append({"nombre": n, "contenido": c, "packs": packs, "precio": p})
        total_costo += p * packs
        total_cont += c * packs
    return {"items": items, "costo": round(total_costo, 2), "contenido": round(total_cont, 4),
            "packs": sum(cuenta.values())}


def _presentaciones_para(m: MaterialClase) -> list[tuple[float, float, str]]:
    """Presentaciones del catálogo del material, compatibles (misma unidad) y con precio."""
    prod = m.producto
    if prod is None:
        return []
    u = (m.unidad or "").upper()
    return [(p.contenido, p.precio, p.nombre) for p in prod.presentaciones
            if p.unidad == u and p.contenido and p.contenido > 0 and p.precio and p.precio > 0]


def decision_texto(m: MaterialClase, p: dict) -> str:
    """Frase que resume la decision de compra de un material (para la calculadora)."""
    ur = unidad(m.unidad, p["necesario"])
    base = f"Necesitas {_num(p['necesario'])} {ur}"
    if p["reserva"] > 0:
        base += f"; en reserva hay {_num(p['reserva'])} {ur}"
    if not m.empaque:
        if p["cantidad"] <= 0:
            return base + ". No compres: la reserva alcanza."
        return base + f". Compra {_num(p['cantidad'])} {unidad(m.unidad, p['cantidad'])}."
    emp = f"{_num(m.empaque)} {unidad(m.unidad, m.empaque)}"
    if p["empaques"] == 0:
        return base + f". No compres: la reserva alcanza (quedan {_num(p['sobrante'])} {ur})."
    plural = unidad(m.empaque_nombre or "EMPAQUE", p["empaques"]) if m.empaque_nombre else (
        "empaque" if p["empaques"] == 1 else "empaques")
    return (base + f". Compra {p['empaques']} {plural} de {emp}; "
            f"quedan {_num(p['sobrante'])} {ur} en reserva.")


def _linea_base(m: MaterialClase, p: dict) -> dict:
    return {"material_id": m.id, "descripcion": m.descripcion, "por_estudiante": round(m.proporcion, 4),
            "ajustado": False, "aprendido": m.ultima_cantidad is not None, "unidad_receta": m.unidad,
            "necesario": p["necesario"], "reserva": p["reserva"]}


def _linea_material(m: MaterialClase, estudiantes: int) -> dict | None:
    """Construye la linea de propuesta de un material. Si está enlazado al catálogo
    con presentaciones y precios, elige la COMBINACIÓN más barata de empaques; si no,
    usa el empaque único. Devuelve None si la reserva ya alcanza."""
    necesario = max(0.0, m.proporcion * (estudiantes or 0))
    reserva = max(0.0, m.reserva or 0.0)
    falta = max(0.0, necesario - reserva)
    base_p = {"necesario": round(necesario, 4), "reserva": round(reserva, 4)}

    # 1) Catálogo con precios: combinación óptima de presentaciones.
    pres = _presentaciones_para(m)
    if pres:
        if falta <= 1e-9:
            return None  # la reserva alcanza
        mez = mezcla_optima(pres, falta)
        if mez:
            sobrante = max(0.0, round(reserva + mez["contenido"] - necesario, 4))
            espec = " + ".join(f"{it['packs']}×{it['nombre']}" for it in mez["items"])
            return {**_linea_base(m, base_p), "especificaciones": espec, "unidad": "EMPAQUE",
                    "cantidad": mez["packs"], "empaque": 0, "empaque_nombre": "", "sobrante": sobrante,
                    "mezcla": mez["items"], "costo": mez["costo"]}

    # 2) Empaque único (o compra directa en la unidad de la receta).
    p = plan_compra(m.unidad, m.proporcion, estudiantes, m.empaque, m.empaque_nombre, m.reserva)
    if p["cantidad"] <= 0:
        return None
    if m.empaque and m.empaque > 0:
        detalle = f"{_num(m.empaque)} {unidad(m.unidad, m.empaque)} por {(m.empaque_nombre or 'empaque').lower()}"
        espec = f"{m.especificaciones} · {detalle}" if m.especificaciones else detalle
        unidad_compra = m.empaque_nombre or "EMPAQUE"
    else:
        espec, unidad_compra = m.especificaciones, m.unidad
    return {**_linea_base(m, base_p), "especificaciones": espec, "unidad": unidad_compra,
            "cantidad": p["cantidad"], "empaque": m.empaque or 0, "empaque_nombre": m.empaque_nombre or "",
            "sobrante": p["sobrante"]}


def calcular(clase: Clase, estudiantes: int) -> list[dict]:
    lineas = []
    for m in clase.materiales:
        if not m.activo:
            continue
        linea = _linea_material(m, estudiantes)
        if linea is not None:
            lineas.append(linea)
    return lineas


def _num(v: float) -> str:
    return f"{v:g}".replace(".", ",")


_UNIDADES = {"GALON": ("galón", "galones"), "LITRO": ("litro", "litros"), "UND": ("unidad", "unidades"),
             "PAR": ("par", "pares"), "KG": ("kg", "kg"), "METRO": ("metro", "metros"), "CAJA": ("caja", "cajas"),
             "PAQ": ("paquete", "paquetes"), "ROLLO": ("rollo", "rollos"), "KIT": ("kit", "kits"),
             "JUEGO": ("juego", "juegos"), "RESMA": ("resma", "resmas"), "G": ("g", "g"), "ML": ("ml", "ml"),
             "CM": ("cm", "cm"), "LB": ("lb", "lb"), "BOLSA": ("bolsa", "bolsas"), "FRASCO": ("frasco", "frascos"),
             "BOTELLA": ("botella", "botellas"), "BANDEJA": ("bandeja", "bandejas"), "LATA": ("lata", "latas")}


def unidad(u: str, n: float) -> str:
    par = _UNIDADES.get((u or "").upper())
    return (par[0] if n == 1 else par[1]) if par else (u or "").lower()


def texto_propuesta(curso: Curso) -> str:
    filas = []
    for n, l in enumerate(curso.propuesta, start=1):
        marca = " ✏️" if l.get("ajustado") else ""
        filas.append(f"{n}. {l['descripcion']} — {_num(l['cantidad'])} {unidad(l['unidad'], l['cantidad'])}{marca}")
    return "\n".join(filas) if filas else "(sin materiales)"


def preparar_propuesta(db: Session, curso: Curso, usuario: Usuario | None) -> None:
    """Calcula la propuesta del curso (materiales x estudiantes). La deja en
    estado 'preparando' para que el revisor la ajuste y la mande a validar."""
    clase = curso.clase
    if not any(m.activo for m in clase.materiales):
        raise HTTPException(400, "La clase no tiene materiales. Suba la guía de la clase primero.")
    if curso.estudiantes <= 0:
        raise HTTPException(400, "Indique cuántos estudiantes tiene el curso")
    curso.propuesta = calcular(clase, curso.estudiantes)
    curso.estado = "preparando"
    servicios.registrar(db, "curso", curso.id, usuario, "propuesta_preparada",
                        f"{clase.nombre} {curso.periodo}: {curso.estudiantes} estudiantes")


def recalcular_por_estudiantes(curso: Curso, estudiantes: int) -> None:
    """El revisor corrige el numero de estudiantes: se recalculan desde los materiales
    las lineas no ajustadas a mano (incluida la combinacion de empaques del catalogo),
    conservando los ajustes manuales y las lineas agregadas a mano."""
    curso.estudiantes = estudiantes
    por_mat = {m.id: m for m in curso.clase.materiales}
    nuevas = []
    for l in curso.propuesta:
        if l.get("ajustado") or not l.get("material_id"):
            nuevas.append(dict(l))  # ajuste manual o linea agregada a mano: se conserva
            continue
        m = por_mat.get(l["material_id"])
        if m is None or not m.activo:
            continue  # el material ya no existe o se apago: se quita de la propuesta
        linea = _linea_material(m, estudiantes)
        if linea is not None:  # None = la reserva alcanza, no se compra
            nuevas.append(linea)
    curso.propuesta = nuevas


# ---------------------------------------------------------------------------
# Creacion del requerimiento al aprobar el revisor
# ---------------------------------------------------------------------------
def crear_requerimiento_desde_curso(db: Session, curso: Curso, usuario: Usuario | None) -> Requerimiento | None:
    """Visto bueno del revisor: se aprende la proporcion aprobada y se crea el
    requerimiento, que pasa a cotizarse (y luego a financiera)."""
    lineas = [l for l in curso.propuesta if l.get("cantidad", 0) > 0]
    clase = curso.clase
    # Aprender: lo aprobado se vuelve la referencia del proximo semestre.
    por_id = {m.id: m for m in clase.materiales}
    for l in curso.propuesta:
        m = por_id.get(l.get("material_id"))
        if m is not None:
            if l.get("empaque") or l.get("mezcla"):
                # Compra por empaque(s): el inventario pasa a ser lo que sobra tras esta compra.
                m.reserva = float(l.get("sobrante") or 0)
            else:
                m.ultima_cantidad = float(l.get("cantidad", 0))
                m.ultimos_estudiantes = curso.estudiantes
        elif l.get("nuevo"):
            nuevo = MaterialClase(clase=clase, orden=len(clase.materiales), descripcion=l["descripcion"],
                                  unidad=l["unidad"], por_estudiante=l["por_estudiante"],
                                  ultima_cantidad=float(l["cantidad"]), ultimos_estudiantes=curso.estudiantes,
                                  actividad="Agregado durante la validación")
            db.add(nuevo)
    if not lineas:
        curso.estado = "cancelado"
        servicios.registrar(db, "curso", curso.id, usuario, "sin_materiales",
                            "La propuesta quedó sin materiales; no hay nada que comprar")
        return None

    asig = clase.asignatura
    programa_nombre = asig.programa.nombre if asig and asig.programa else clase.programa
    solicitante = usuario or servicios.agente(db)
    docente_nombre = clase.docente.nombre if clase.docente else (clase.profesor.nombre if clase.profesor else "")
    req = Requerimiento(
        consecutivo=servicios.siguiente_consecutivo(db, "requerimiento", curso.empresa), empresa=curso.empresa,
        solicitante_id=solicitante.id,
        nombre_cargo=f"{docente_nombre} - Docente" if docente_nombre else "Materiales de clase",
        area="Sede principal - Académica",
        destino=f"{clase.nombre}" + (f" ({programa_nombre})" if programa_nombre else ""),
        tipo="Académico", fecha_solicitud=date.today(), origen="clase", curso_id=curso.id,
        programa_id=asig.programa_id if asig else None, asignatura_id=clase.asignatura_id,
        justificacion=f"Materiales del periodo {curso.periodo} para {curso.estudiantes} estudiantes. "
                      f"Validado por el docente y aprobado por el revisor académico.",
    )
    programa = programa_nombre or clase.nombre
    orden = 0
    for l in lineas:
        ur = unidad(l.get("unidad_receta") or "", l.get("necesario") or 0)
        receta = (f"Receta: {_num(l.get('necesario') or 0)} {ur} para {curso.estudiantes} estudiantes"
                  + (f"; había {_num(l['reserva'])} {ur} en reserva" if l.get("reserva") else ""))
        sobra = f"; quedan {_num(l.get('sobrante') or 0)} {ur} en reserva"
        if l.get("mezcla"):
            # Compra combinada: una línea de pedido por cada presentación elegida.
            for it in l["mezcla"]:
                req.items.append(ItemRequerimiento(
                    orden=orden, cantidad=float(it["packs"]), unidad="UND", programa=programa,
                    descripcion=l["descripcion"], especificaciones=it["nombre"],
                    observaciones=f"{receta}. Compra combinada (la más económica){sobra}"))
                orden += 1
            continue
        if l.get("empaque"):
            obs = (f"{receta}. Se compran {_num(l['cantidad'])} {unidad(l['unidad'], l['cantidad'])} de "
                   f"{_num(l['empaque'])} {ur}{sobra}")
        else:
            obs = f"{_num(l.get('por_estudiante') or 0)} por estudiante × {curso.estudiantes}"
        req.items.append(ItemRequerimiento(
            orden=orden, cantidad=float(l["cantidad"]), unidad=l["unidad"], programa=programa,
            descripcion=l["descripcion"], especificaciones=l.get("especificaciones", ""), observaciones=obs))
        orden += 1
    db.add(req)
    db.flush()
    curso.requerimiento_id = req.id
    curso.estado = "en_compra"
    servicios.registrar(db, "requerimiento", req.id, usuario, "creado",
                        f"Desde la clase {clase.nombre} ({curso.periodo}), aprobado por el revisor")
    flujo.enviar(db, req, solicitante)
    conocidos = sum(1 for i in req.items if memoria.sugerencia(db, i.descripcion, i.especificaciones, clase.id,
                                                               req.empresa))
    extra = (f" De {len(req.items)} materiales, {conocidos} ya sé dónde se compran por compras anteriores."
             if conocidos else "")
    servicios.notificar(db, servicios.usuarios_con_rol(db, "financiera"),
                        f"Nuevo requerimiento de clase: {req.consecutivo}",
                        f"{clase.nombre}: {len(req.items)} materiales para {curso.estudiantes} estudiantes. "
                        f"El agente ya está cotizando.{extra}", f"/requerimientos/{req.id}")
    return req


def avisar_aprobacion(db: Session, req: Requerimiento) -> None:
    """Cuando todas las ordenes del requerimiento quedan aprobadas, se avisa al
    revisor (ya no hay chat con el profesor)."""
    if not req.curso_id:
        return
    curso = db.get(Curso, req.curso_id)
    if curso is None:
        return
    tiendas = sorted({o.proveedor_nombre for o in req.ordenes
                      if o.estado in ("aprobada", "pagada", "recibida", "recibida_novedad")})
    servicios.notificar(db, servicios.usuarios_con_rol(db, "revisor"),
                        f"Compra aprobada: {curso.clase.nombre}",
                        f"Financiera aprobó la compra de los materiales de {curso.clase.nombre} "
                        f"({req.consecutivo}). Se compran en: {', '.join(tiendas)}.",
                        f"/requerimientos/{req.id}", tipo="exito")
