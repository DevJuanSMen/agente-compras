"""Estructura academica: programas (carreras), asignaturas (materias) y docentes.

Programa -> Asignatura -> Clase. El gasto de cada requerimiento se carga a un
programa/asignatura para los reportes. Los docentes son contactos (sin login)
que validan la propuesta de materiales por un enlace (ver flujo de validacion).
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import servicios
from ..bd import obtener_sesion
from ..modelos import Asignatura, Clase, Docente, Programa, Usuario
from ..seguridad import requiere, usuario_actual

router = APIRouter(prefix="/api/academico", tags=["academico"])

# Financiera y el revisor academico administran la estructura academica.
GESTION = ("financiera", "revisor")


# ---------------------------------------------------------------------------
# Serializacion
# ---------------------------------------------------------------------------
def asignatura_dict(a: Asignatura, n_clases: int = 0) -> dict:
    return {"id": a.id, "programa_id": a.programa_id, "nombre": a.nombre, "codigo": a.codigo,
            "activa": a.activa, "n_clases": n_clases}


def programa_dict(p: Programa, clases_por_asig: dict[int, int] | None = None) -> dict:
    cpa = clases_por_asig or {}
    return {"id": p.id, "nombre": p.nombre, "codigo": p.codigo, "activo": p.activo, "notas": p.notas,
            "n_asignaturas": sum(1 for a in p.asignaturas if a.activa),
            "asignaturas": [asignatura_dict(a, cpa.get(a.id, 0)) for a in p.asignaturas]}


def docente_dict(d: Docente) -> dict:
    return {"id": d.id, "nombre": d.nombre, "email": d.email, "telefono": d.telefono, "whatsapp": d.whatsapp,
            "programa_id": d.programa_id, "programa": d.programa.nombre if d.programa else None,
            "activo": d.activo, "notas": d.notas}


def _clases_por_asignatura(db: Session) -> dict[int, int]:
    filas = db.execute(select(Clase.asignatura_id, func.count()).where(Clase.asignatura_id.is_not(None))
                       .group_by(Clase.asignatura_id)).all()
    return {aid: n for aid, n in filas}


# ---------------------------------------------------------------------------
# Programas
# ---------------------------------------------------------------------------
@router.get("/programas")
def listar_programas(incluir_inactivos: bool = False, _: Usuario = Depends(usuario_actual),
                     db: Session = Depends(obtener_sesion)):
    consulta = select(Programa).order_by(Programa.nombre)
    if not incluir_inactivos:
        consulta = consulta.where(Programa.activo.is_(True))
    cpa = _clases_por_asignatura(db)
    return [programa_dict(p, cpa) for p in db.scalars(consulta)]


class ProgramaEntrada(BaseModel):
    nombre: str = Field(min_length=2, max_length=200)
    codigo: str = ""
    notas: str = ""
    activo: bool = True


@router.post("/programas")
def crear_programa(datos: ProgramaEntrada, u: Usuario = Depends(requiere(*GESTION)),
                   db: Session = Depends(obtener_sesion)):
    p = Programa(**datos.model_dump())
    db.add(p)
    db.flush()
    servicios.registrar(db, "programa", p.id, u, "creado", p.nombre)
    db.commit()
    return programa_dict(p, _clases_por_asignatura(db))


@router.put("/programas/{pid}")
def editar_programa(pid: int, datos: ProgramaEntrada, u: Usuario = Depends(requiere(*GESTION)),
                    db: Session = Depends(obtener_sesion)):
    p = db.get(Programa, pid)
    if not p:
        raise HTTPException(404, "Programa no encontrado")
    for k, v in datos.model_dump().items():
        setattr(p, k, v)
    servicios.registrar(db, "programa", p.id, u, "editado", p.nombre)
    db.commit()
    return programa_dict(p, _clases_por_asignatura(db))


# ---------------------------------------------------------------------------
# Asignaturas
# ---------------------------------------------------------------------------
class AsignaturaEntrada(BaseModel):
    programa_id: int
    nombre: str = Field(min_length=2, max_length=200)
    codigo: str = ""
    activa: bool = True


@router.post("/asignaturas")
def crear_asignatura(datos: AsignaturaEntrada, u: Usuario = Depends(requiere(*GESTION)),
                     db: Session = Depends(obtener_sesion)):
    if not db.get(Programa, datos.programa_id):
        raise HTTPException(404, "Programa no encontrado")
    a = Asignatura(**datos.model_dump())
    db.add(a)
    db.flush()
    servicios.registrar(db, "asignatura", a.id, u, "creada", a.nombre)
    db.commit()
    return asignatura_dict(a)


@router.put("/asignaturas/{aid}")
def editar_asignatura(aid: int, datos: AsignaturaEntrada, u: Usuario = Depends(requiere(*GESTION)),
                      db: Session = Depends(obtener_sesion)):
    a = db.get(Asignatura, aid)
    if not a:
        raise HTTPException(404, "Asignatura no encontrada")
    if not db.get(Programa, datos.programa_id):
        raise HTTPException(404, "Programa no encontrado")
    for k, v in datos.model_dump().items():
        setattr(a, k, v)
    servicios.registrar(db, "asignatura", a.id, u, "editada", a.nombre)
    db.commit()
    cpa = _clases_por_asignatura(db)
    return asignatura_dict(a, cpa.get(a.id, 0))


# ---------------------------------------------------------------------------
# Docentes (contactos sin login)
# ---------------------------------------------------------------------------
@router.get("/docentes")
def listar_docentes(incluir_inactivos: bool = False, _: Usuario = Depends(usuario_actual),
                    db: Session = Depends(obtener_sesion)):
    consulta = select(Docente).order_by(Docente.nombre)
    if not incluir_inactivos:
        consulta = consulta.where(Docente.activo.is_(True))
    return [docente_dict(d) for d in db.scalars(consulta)]


class DocenteEntrada(BaseModel):
    nombre: str = Field(min_length=2, max_length=200)
    email: str = ""
    telefono: str = ""
    whatsapp: str = ""
    programa_id: Optional[int] = None
    notas: str = ""
    activo: bool = True


@router.post("/docentes")
def crear_docente(datos: DocenteEntrada, u: Usuario = Depends(requiere(*GESTION)),
                  db: Session = Depends(obtener_sesion)):
    d = Docente(**datos.model_dump())
    db.add(d)
    db.flush()
    servicios.registrar(db, "docente", d.id, u, "creado", d.nombre)
    db.commit()
    return docente_dict(d)


@router.put("/docentes/{did}")
def editar_docente(did: int, datos: DocenteEntrada, u: Usuario = Depends(requiere(*GESTION)),
                   db: Session = Depends(obtener_sesion)):
    d = db.get(Docente, did)
    if not d:
        raise HTTPException(404, "Docente no encontrado")
    for k, v in datos.model_dump().items():
        setattr(d, k, v)
    servicios.registrar(db, "docente", d.id, u, "editado", d.nombre)
    db.commit()
    return docente_dict(d)
