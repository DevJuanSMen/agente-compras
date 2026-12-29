"""Clases, guias, materiales, cursos por semestre y chat con el profesor."""
from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from agente_compras.extraccion import leer_guia

from .. import conversacion, empresas, memoria, servicios
from ..bd import obtener_sesion
from ..modelos import ESTADOS_CURSO, Clase, Curso, GuiaClase, MaterialClase, Usuario
from ..seguridad import requiere, usuario_actual
from .requerimientos import guardar_archivo

log = logging.getLogger("compras.clases")
router = APIRouter(prefix="/api", tags=["clases"])

EXT_GUIA = {".pdf", ".xlsx", ".xlsm", ".docx", ".csv", ".txt"}
GESTION = ("financiera",)  # ademas de admin: quienes administran todas las clases


# ---------------------------------------------------------------------------
# Serializacion
# ---------------------------------------------------------------------------
def material_dict(m: MaterialClase) -> dict:
    return {"id": m.id, "orden": m.orden, "descripcion": m.descripcion, "especificaciones": m.especificaciones,
            "unidad": m.unidad, "por_estudiante": m.por_estudiante, "proporcion": round(m.proporcion, 4),
            "ultima_cantidad": m.ultima_cantidad, "ultimos_estudiantes": m.ultimos_estudiantes,
            "actividad": m.actividad, "activo": m.activo, "guia_id": m.guia_id}


def mensaje_dict(m) -> dict:
    return {"id": m.id, "autor": m.autor, "texto": m.texto, "canal": m.canal, "datos": m.datos or {},
            "creado_en": m.creado_en.isoformat()}


def curso_dict(c: Curso, con_mensajes: bool = False) -> dict:
    d = {"id": c.id, "clase_id": c.clase_id, "clase": c.clase.nombre, "programa": c.clase.programa,
         "periodo": c.periodo, "estudiantes": c.estudiantes, "estado": c.estado,
         "estado_texto": ESTADOS_CURSO.get(c.estado, c.estado), "propuesta": c.propuesta or [],
         "requerimiento_id": c.requerimiento_id, "canal": c.canal,
         "profesor": c.clase.profesor.nombre if c.clase.profesor else None,
         "creado_en": c.creado_en.isoformat(),
         "actualizado_en": c.actualizado_en.isoformat() if c.actualizado_en else None,
         "ultimo_mensaje": mensaje_dict(c.mensajes[-1]) if c.mensajes else None}
    if con_mensajes:
        d["mensajes"] = [mensaje_dict(m) for m in c.mensajes]
    return d


def clase_resumen(c: Clase, periodo: str) -> dict:
    actual = next((x for x in reversed(c.cursos) if x.periodo == periodo), None)
    return {"id": c.id, "nombre": c.nombre, "programa": c.programa, "codigo_q10": c.codigo_q10,
            "activa": c.activa, "profesor_id": c.profesor_id,
            "profesor": c.profesor.nombre if c.profesor else None,
            "n_materiales": sum(1 for m in c.materiales if m.activo), "n_guias": len(c.guias),
            "curso_actual": curso_dict(actual) if actual else None,
            "semestres": len({x.periodo for x in c.cursos})}


def clase_detalle(c: Clase, periodo: str) -> dict:
    d = clase_resumen(c, periodo)
    d.update({
        "notas": c.notas,
        "guias": [{"id": g.id, "nombre": g.nombre, "archivo": g.archivo, "origen": g.origen, "resumen": g.resumen,
                   "creado_en": g.creado_en.isoformat()} for g in c.guias],
        "materiales": [material_dict(m) for m in c.materiales],
        "cursos": [curso_dict(x) for x in reversed(c.cursos)],
    })
    return d


def _puede_ver_clase(u: Usuario, c: Clase) -> bool:
    return u.tiene(*GESTION) or c.profesor_id == u.id


def _clase(db: Session, u: Usuario, cid: int) -> Clase:
    c = db.get(Clase, cid)
    if not c or not _puede_ver_clase(u, c):
        raise HTTPException(404, "Clase no encontrada")
    return c


def _curso(db: Session, u: Usuario, cid: int) -> Curso:
    c = db.get(Curso, cid)
    if not c or not _puede_ver_clase(u, c.clase):
        raise HTTPException(404, "Curso no encontrado")
    return c


def _periodo(db: Session) -> str:
    return servicios.config(db, "academico").get("periodo_actual", "")


# ---------------------------------------------------------------------------
# Clases
# ---------------------------------------------------------------------------
@router.get("/clases")
def listar(u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    consulta = select(Clase).order_by(Clase.programa, Clase.nombre)
    if not u.tiene(*GESTION):
        consulta = consulta.where(Clase.profesor_id == u.id)
    periodo = _periodo(db)
    return {"periodo": periodo, "clases": [clase_resumen(c, periodo) for c in db.scalars(consulta)]}


class ClaseEntrada(BaseModel):
    nombre: str = Field(min_length=3)
    programa: str = ""
    codigo_q10: str = ""
    profesor_id: Optional[int] = None
    notas: str = ""
    activa: bool = True


@router.post("/clases")
def crear(datos: ClaseEntrada, u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    c = Clase(**datos.model_dump())
    db.add(c)
    db.flush()
    servicios.registrar(db, "clase", c.id, u, "creada", c.nombre)
    db.commit()
    return clase_detalle(c, _periodo(db))


@router.get("/clases/{cid}")
def detalle(cid: int, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    return clase_detalle(_clase(db, u, cid), _periodo(db))


@router.put("/clases/{cid}")
def editar(cid: int, datos: ClaseEntrada, u: Usuario = Depends(requiere(*GESTION)),
           db: Session = Depends(obtener_sesion)):
    c = _clase(db, u, cid)
    for k, v in datos.model_dump().items():
        setattr(c, k, v)
    servicios.registrar(db, "clase", c.id, u, "editada")
    db.commit()
    return clase_detalle(c, _periodo(db))


# --- Guias -------------------------------------------------------------------
def _incorporar_guia(db: Session, c: Clase, archivo: UploadFile, ruta: str, datos: bytes,
                     reemplazar: bool) -> dict:
    try:
        extraida, texto = leer_guia(datos, archivo.filename or "guia", clase=c.nombre)
    except Exception as exc:
        log.exception("No se pudo leer la guia")
        raise HTTPException(422, f"No se pudo leer la guía: {str(exc)[:300]}")
    guia = GuiaClase(clase=c, nombre=archivo.filename or "guia", archivo=ruta, texto=texto[:200_000],
                     resumen=extraida.resumen[:2000])
    db.add(guia)
    db.flush()
    if reemplazar:
        for m in c.materiales:
            m.activo = False
    existentes = {memoria.clave(m.descripcion): m for m in c.materiales}
    nuevos, actualizados, sin_cantidad = 0, 0, []
    for x in extraida.materiales:
        k = memoria.clave(x.descripcion)
        por_est = x.por_estudiante if x.por_estudiante and x.por_estudiante > 0 else 1.0
        if not x.por_estudiante:
            sin_cantidad.append(x.descripcion)
        m = existentes.get(k)
        if m is None:
            m = MaterialClase(clase=c, orden=len(c.materiales), descripcion=x.descripcion[:500])
            db.add(m)
            existentes[k] = m
            nuevos += 1
        else:
            actualizados += 1
        m.especificaciones = x.especificaciones[:1000]
        m.unidad = x.unidad or "UND"
        m.por_estudiante = round(por_est, 4)
        m.actividad = x.actividad[:300]
        m.guia_id = guia.id
        # Herramientas y equipos no se compran cada semestre: quedan apagados.
        m.activo = bool(x.consumible)
    servicios.registrar(db, "clase", c.id, None, "guia_leida",
                        f"{guia.nombre}: {nuevos} nuevos, {actualizados} actualizados")
    return {"guia_id": guia.id, "nuevos": nuevos, "actualizados": actualizados,
            "herramientas": [x.descripcion for x in extraida.materiales if not x.consumible],
            "sin_cantidad": sin_cantidad, "resumen": extraida.resumen,
            "estudiantes_referencia": extraida.estudiantes_referencia}


@router.post("/clases/{cid}/guias")
def subir_guia(cid: int, archivo: UploadFile = File(...), reemplazar: bool = Form(False),
               u: Usuario = Depends(requiere(*GESTION, "solicitante")), db: Session = Depends(obtener_sesion)):
    c = _clase(db, u, cid)
    ruta = guardar_archivo(archivo, f"clase{c.id}", EXT_GUIA)
    from ..ajustes import DIR_ARCHIVOS

    datos = (DIR_ARCHIVOS / ruta).read_bytes()
    informe = _incorporar_guia(db, c, archivo, ruta, datos, reemplazar)
    db.commit()
    return {"informe": informe, "clase": clase_detalle(c, _periodo(db))}


@router.post("/clases/desde-guia")
def clase_desde_guia(archivo: UploadFile = File(...), programa: str = Form(""), profesor_id: Optional[int] = Form(None),
                     u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    """Mientras no hay Q10: se sube la guia y el agente crea la clase con sus materiales."""
    ruta = guardar_archivo(archivo, "guias", EXT_GUIA)
    from ..ajustes import DIR_ARCHIVOS

    datos = (DIR_ARCHIVOS / ruta).read_bytes()
    try:
        extraida, _ = leer_guia(datos, archivo.filename or "guia")
    except Exception as exc:
        raise HTTPException(422, f"No se pudo leer la guía: {str(exc)[:300]}")
    nombre = (extraida.clase or (archivo.filename or "Clase").rsplit(".", 1)[0]).strip()[:200]
    c = Clase(nombre=nombre, programa=(programa or extraida.programa)[:200], profesor_id=profesor_id)
    db.add(c)
    db.flush()
    informe = _incorporar_guia(db, c, archivo, ruta, datos, False)
    servicios.registrar(db, "clase", c.id, u, "creada", f"Desde la guía {archivo.filename}")
    db.commit()
    return {"informe": informe, "clase": clase_detalle(c, _periodo(db))}


@router.delete("/clases/{cid}/guias/{gid}")
def borrar_guia(cid: int, gid: int, u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    c = _clase(db, u, cid)
    g = next((g for g in c.guias if g.id == gid), None)
    if not g:
        raise HTTPException(404, "Guía no encontrada")
    c.guias.remove(g)
    db.commit()
    return clase_detalle(c, _periodo(db))


# --- Materiales ----------------------------------------------------------------
class MaterialEntrada(BaseModel):
    id: Optional[int] = None
    descripcion: str = Field(min_length=2)
    especificaciones: str = ""
    unidad: str = "UND"
    por_estudiante: float = Field(ge=0)
    actividad: str = ""
    activo: bool = True


@router.put("/clases/{cid}/materiales")
def guardar_materiales(cid: int, datos: list[MaterialEntrada], u: Usuario = Depends(requiere(*GESTION, "solicitante")),
                       db: Session = Depends(obtener_sesion)):
    c = _clase(db, u, cid)
    por_id = {m.id: m for m in c.materiales}
    vistos = set()
    for n, x in enumerate(datos):
        m = por_id.get(x.id) if x.id else None
        if m is None:
            m = MaterialClase(clase=c)
            db.add(m)
        elif abs(m.por_estudiante - x.por_estudiante) > 1e-9:
            # Si se corrige a mano la proporcion, se olvida lo aprendido.
            m.ultima_cantidad = None
            m.ultimos_estudiantes = None
        m.orden, m.descripcion, m.especificaciones = n, x.descripcion, x.especificaciones
        m.unidad, m.por_estudiante, m.actividad, m.activo = x.unidad.upper()[:30], x.por_estudiante, x.actividad, x.activo
        vistos.add(m.id)
    for m in list(c.materiales):
        if m.id and m.id not in vistos:
            c.materiales.remove(m)
    servicios.registrar(db, "clase", c.id, u, "materiales_editados", f"{len(datos)} materiales")
    db.commit()
    return clase_detalle(c, _periodo(db))


# ---------------------------------------------------------------------------
# Cursos (clase x semestre) y conversacion
# ---------------------------------------------------------------------------
class CursoEntrada(BaseModel):
    estudiantes: int = Field(gt=0, le=500)
    periodo: str = ""
    iniciar: bool = True


@router.post("/clases/{cid}/cursos")
def abrir_curso(cid: int, datos: CursoEntrada, u: Usuario = Depends(requiere(*GESTION)),
                db: Session = Depends(obtener_sesion), empresa: str = Depends(empresas.activa)):
    c = _clase(db, u, cid)
    periodo = datos.periodo.strip() or _periodo(db)
    activo = next((x for x in c.cursos if x.periodo == periodo and x.estado in ("preparando", "conversando")), None)
    if activo:
        raise HTTPException(409, f"Ya hay una conversación abierta para {periodo}")
    curso = Curso(clase=c, periodo=periodo, estudiantes=datos.estudiantes, empresa=empresa)
    db.add(curso)
    db.flush()
    if datos.iniciar:
        conversacion.iniciar(db, curso, u)
    db.commit()
    return curso_dict(curso, True)


@router.get("/cursos")
def cursos(estado: str = "", u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    consulta = select(Curso).order_by(Curso.actualizado_en.desc())
    if estado:
        consulta = consulta.where(Curso.estado.in_(estado.split(",")))
    return [curso_dict(c) for c in db.scalars(consulta.limit(300)) if _puede_ver_clase(u, c.clase)]


@router.get("/cursos/{cid}")
def ver_curso(cid: int, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    return curso_dict(_curso(db, u, cid), True)


class MensajeEntrada(BaseModel):
    texto: str = Field(min_length=1, max_length=4000)


@router.post("/cursos/{cid}/mensajes")
def enviar_mensaje(cid: int, datos: MensajeEntrada, u: Usuario = Depends(usuario_actual),
                   db: Session = Depends(obtener_sesion)):
    """El profesor responde (o financiera/admin simula su respuesta mientras no hay WhatsApp)."""
    c = _curso(db, u, cid)
    conversacion.responder(db, c, datos.texto, canal="web", usuario=u)
    db.commit()
    return curso_dict(c, True)


@router.post("/cursos/{cid}/confirmar")
def confirmar(cid: int, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    c = _curso(db, u, cid)
    if c.estado != "conversando":
        raise HTTPException(409, "El curso no está esperando confirmación")
    db.add(conversacion.Mensaje(curso=c, autor="profesor", texto="✅ Aprobado desde la aplicación", canal="web"))
    conversacion.confirmar(db, c, u)
    db.commit()
    return curso_dict(c, True)


@router.post("/cursos/{cid}/cancelar")
def cancelar(cid: int, u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    c = _curso(db, u, cid)
    if c.estado in ("en_compra",):
        raise HTTPException(409, "El requerimiento ya está en curso; cancélelo desde el requerimiento")
    c.estado = "cancelado"
    servicios.registrar(db, "curso", c.id, u, "cancelado")
    db.commit()
    return curso_dict(c, True)
