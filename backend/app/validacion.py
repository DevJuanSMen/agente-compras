"""Validacion de la propuesta de un curso por el docente, mediante un enlace.

El revisor academico prepara la propuesta y genera un enlace personal para el
docente (contacto sin login). El docente ve los materiales y cantidades, comenta
(pide agregar/quitar/aclarar, NO edita) y da el visto bueno. El revisor ajusta
segun los comentarios y, con el OK del docente, aprueba y se crea el requerimiento.

Mismo patron de enlace publico por token que routers/publico.py (cotizaciones).
"""
from __future__ import annotations

import logging
import secrets
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import conversacion, servicios
from .modelos import Curso, Docente, ValidacionCurso

log = logging.getLogger("compras.validacion")

TIPOS_COMENTARIO = ("agregar", "quitar", "nota")


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


def validacion_vigente(db: Session, curso: Curso) -> ValidacionCurso | None:
    return db.scalar(select(ValidacionCurso).where(ValidacionCurso.curso_id == curso.id,
                                                    ValidacionCurso.estado != "cerrada")
                     .order_by(ValidacionCurso.id.desc()))


def iniciar(db: Session, curso: Curso, docente: Docente | None, usuario) -> ValidacionCurso:
    """Genera (o reusa) el enlace de validacion y pone el curso en validacion."""
    if not curso.propuesta:
        raise HTTPException(400, "El curso no tiene propuesta para validar")
    v = validacion_vigente(db, curso)
    if v is None:
        v = ValidacionCurso(curso_id=curso.id, token=secrets.token_urlsafe(24),
                            docente_id=docente.id if docente else None,
                            creada_por_id=usuario.id if usuario else None)
        db.add(v)
    elif docente is not None:
        v.docente_id = docente.id
    curso.estado = "en_validacion"
    db.flush()
    servicios.registrar(db, "curso", curso.id, usuario, "validacion_enviada",
                        f"Enlace de validación para {docente.nombre if docente else 'el docente'}")
    return v


def _propuesta_publica(curso: Curso) -> list[dict]:
    return [{"descripcion": l["descripcion"], "cantidad": l["cantidad"], "unidad": l["unidad"],
             "especificaciones": l.get("especificaciones", "")}
            for l in (curso.propuesta or []) if l.get("cantidad", 0) > 0]


def vista_publica(db: Session, v: ValidacionCurso) -> dict:
    from .empresas import datos as datos_empresa

    curso = v.curso
    clase = curso.clase
    emp = datos_empresa(db, curso.empresa)
    return {"empresa": emp["nombre"], "clase": clase.nombre,
            "programa": (clase.asignatura.programa.nombre if clase.asignatura and clase.asignatura.programa
                         else clase.programa),
            "asignatura": clase.asignatura.nombre if clase.asignatura else None,
            "periodo": curso.periodo, "estudiantes": curso.estudiantes, "estado": v.estado,
            "docente": v.docente.nombre if v.docente else None,
            "materiales": _propuesta_publica(curso), "comentarios": v.comentarios or []}


def vista_interna(db: Session, v: ValidacionCurso, enlace: str) -> dict:
    d = vista_publica(db, v)
    d.update({"id": v.id, "token": v.token, "enlace": enlace, "docente_id": v.docente_id,
              "ok_en": v.ok_en.isoformat() if v.ok_en else None,
              "creado_en": v.creado_en.isoformat()})
    return d


def comentar(db: Session, v: ValidacionCurso, texto: str, tipo: str, de: str = "docente") -> dict:
    if v.estado in ("cerrada",):
        raise HTTPException(409, "Esta validación ya está cerrada")
    texto = (texto or "").strip()
    if not texto:
        raise HTTPException(400, "Escriba el comentario")
    if tipo not in TIPOS_COMENTARIO:
        tipo = "nota"
    comentario = {"de": de, "tipo": tipo, "texto": texto[:1000], "en": _ahora().isoformat(timespec="seconds")}
    v.comentarios = list(v.comentarios or []) + [comentario]
    if de == "docente" and v.estado == "enviada":
        v.estado = "comentada"
    if de == "docente":
        servicios.notificar(db, servicios.usuarios_con_rol(db, "revisor"),
                            f"El docente comentó: {v.curso.clase.nombre}",
                            f"{tipo}: {texto[:140]}", f"/clases/{v.curso.clase_id}", tipo="info")
    return comentario


def marcar_ok(db: Session, v: ValidacionCurso) -> None:
    if v.estado == "cerrada":
        raise HTTPException(409, "Esta validación ya está cerrada")
    v.estado = "ok"
    v.ok_en = _ahora()
    v.curso.estado = "validado"
    servicios.registrar(db, "curso", v.curso_id, None, "validacion_ok",
                        f"El docente {v.docente.nombre if v.docente else ''} dio el visto bueno")
    servicios.notificar(db, servicios.usuarios_con_rol(db, "revisor"),
                        f"Docente validó: {v.curso.clase.nombre}",
                        f"El docente aprobó los materiales de {v.curso.clase.nombre} ({v.curso.periodo}). "
                        "Puede revisar y aprobar el requerimiento.", f"/clases/{v.curso.clase_id}", tipo="exito")


def aprobar(db: Session, curso: Curso, usuario) -> dict:
    """El revisor aprueba el curso validado: se crea el requerimiento y pasa a cotizar."""
    if curso.estado not in ("validado", "en_validacion", "preparando"):
        raise HTTPException(409, "El curso no está listo para aprobar")
    v = validacion_vigente(db, curso)
    if v is not None:
        v.estado = "cerrada"
    req = conversacion.crear_requerimiento_desde_curso(db, curso, usuario)
    if req is None:
        return {"requerimiento_id": None, "mensaje": "La propuesta quedó sin materiales"}
    return {"requerimiento_id": req.id, "consecutivo": req.consecutivo}
