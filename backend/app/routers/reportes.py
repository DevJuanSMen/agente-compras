"""Reportes y metricas para decisiones: gasto por programa, asignatura, clase,
proveedor y mes, mas el estado de las validaciones de los docentes."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import empresas, servicios
from ..bd import obtener_sesion
from ..modelos import (
    Asignatura, Clase, Curso, MemoriaCompra, OrdenCompra, Programa, Proveedor, Requerimiento, Usuario,
)
from ..seguridad import requiere

router = APIRouter(prefix="/api/reportes", tags=["reportes"])

VER = ("financiera", "revisor")
# Ordenes que ya comprometen gasto (compradas, cumplan o no con lo pedido).
COMPRADAS = ("aprobada", "pagada", "recibida", "recibida_novedad")


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _ranking(acc: dict, etiquetas: dict, limite: int | None = None) -> list[dict]:
    filas = [{"id": k, "nombre": etiquetas.get(k, "(sin asignar)"), "total": round(v["total"], 2),
              "ordenes": v["ordenes"]} for k, v in acc.items()]
    filas.sort(key=lambda f: f["total"], reverse=True)
    return filas[:limite] if limite else filas


@router.get("")
def reportes(u: Usuario = Depends(requiere(*VER)), db: Session = Depends(obtener_sesion),
             eid: str = Depends(empresas.activa)):
    ordenes = db.scalars(select(OrdenCompra).where(OrdenCompra.empresa == eid,
                                                   OrdenCompra.estado.in_(COMPRADAS))).all()
    reqs = {r.id: r for r in db.scalars(select(Requerimiento).where(Requerimiento.empresa == eid))}
    cursos = {c.id: c for c in db.scalars(select(Curso).where(Curso.empresa == eid))}
    prog_nombre = {p.id: p.nombre for p in db.scalars(select(Programa))}
    asig = {a.id: a for a in db.scalars(select(Asignatura))}
    clase_nombre = {c.id: c.nombre for c in db.scalars(select(Clase))}

    por_programa: dict = defaultdict(lambda: {"total": 0.0, "ordenes": 0})
    por_asignatura: dict = defaultdict(lambda: {"total": 0.0, "ordenes": 0})
    por_clase: dict = defaultdict(lambda: {"total": 0.0, "ordenes": 0})
    por_proveedor: dict = defaultdict(lambda: {"total": 0.0, "ordenes": 0})
    por_mes: dict = defaultdict(lambda: {"total": 0.0, "ordenes": 0})
    por_tipo: dict = defaultdict(lambda: {"total": 0.0, "ordenes": 0})
    total = 0.0

    for o in ordenes:
        req = reqs.get(o.requerimiento_id)
        monto = o.total_pagar or 0
        total += monto
        # Programa / asignatura: del requerimiento, o de la clase del curso.
        prog_id = req.programa_id if req else None
        asig_id = req.asignatura_id if req else None
        clase_id = None
        if req and req.curso_id and cursos.get(req.curso_id):
            clase_id = cursos[req.curso_id].clase_id
            if asig_id is None and clase_id and clase_nombre.get(clase_id):
                cl = db.get(Clase, clase_id)
                asig_id = cl.asignatura_id if cl else None
        if asig_id and prog_id is None and asig.get(asig_id):
            prog_id = asig[asig_id].programa_id
        for acc, key in ((por_programa, prog_id), (por_asignatura, asig_id), (por_clase, clase_id),
                         (por_proveedor, o.proveedor_nombre), (por_tipo, (req.tipo if req else "") or "(sin tipo)")):
            acc[key]["total"] += monto
            acc[key]["ordenes"] += 1
        mes = _aware(o.fecha and datetime(o.fecha.year, o.fecha.month, 1) or o.creada_en).strftime("%Y-%m")
        por_mes[mes]["total"] += monto
        por_mes[mes]["ordenes"] += 1

    asig_nombre = {a.id: a.nombre for a in asig.values()}
    meses = [{"mes": k, "total": round(v["total"], 2), "ordenes": v["ordenes"]}
             for k, v in sorted(por_mes.items())][-12:]

    cursos_todos = list(cursos.values())
    validaciones = {
        "en_validacion": sum(1 for c in cursos_todos if c.estado in ("en_validacion", "conversando")),
        "validado": sum(1 for c in cursos_todos if c.estado == "validado"),
        "preparando": sum(1 for c in cursos_todos if c.estado == "preparando"),
    }

    return {
        "periodo": servicios.config(db, "academico").get("periodo_actual"),
        "kpis": {
            "gasto_total": round(total, 2), "ordenes": len(ordenes),
            "programas": sum(1 for v in por_programa if v is not None),
            "clases_con_gasto": sum(1 for v in por_clase if v is not None),
            "proveedores": len(por_proveedor),
            "memoria": db.scalar(select(func.count()).select_from(MemoriaCompra)
                                 .where(MemoriaCompra.empresa == eid)) or 0,
        },
        "por_programa": _ranking(por_programa, prog_nombre),
        "por_asignatura": _ranking(por_asignatura, asig_nombre),
        "por_clase": _ranking(por_clase, clase_nombre),
        "por_proveedor": _ranking(por_proveedor, {k: k for k in por_proveedor}, limite=12),
        "por_tipo": _ranking(por_tipo, {k: k for k in por_tipo}),
        "por_mes": meses,
        "validaciones": validaciones,
    }
