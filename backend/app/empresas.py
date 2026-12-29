"""Razones sociales con las que compra la institucion.

UPARSISTEM SAS y UPARSISTEMAS SAS comparten usuarios, clases, proveedores y
direccion, pero cada una lleva sus propios requerimientos, ordenes, facturas,
consecutivos y memoria de compras. La interfaz manda la empresa activa en la
cabecera `X-Empresa`; sin cabecera se asume la principal.
"""
from __future__ import annotations

from typing import Optional

from fastapi import Header
from sqlalchemy.orm import Session

PRINCIPAL = "uparsistem"
IDS = ("uparsistem", "uparsistemas")


def normalizar(eid: Optional[str]) -> str:
    eid = (eid or "").strip().lower()
    return eid if eid in IDS else PRINCIPAL


def activa(x_empresa: Optional[str] = Header(None)) -> str:
    """Dependencia de FastAPI: la empresa que el usuario tiene seleccionada."""
    return normalizar(x_empresa)


def datos(db: Session, eid: Optional[str]) -> dict:
    """Encabezado de documentos (nombre, NIT, direccion...) de una empresa. Las
    demas toman los datos de la principal y cambian solo lo que difiere."""
    from . import servicios

    base = servicios.config(db, "empresa")
    eid = normalizar(eid)
    if eid != PRINCIPAL:
        propios = (servicios.config(db, "empresas") or {}).get(eid) or {}
        base.update({k: v for k, v in propios.items() if v not in (None, "")})
        base.setdefault("nit", "")
        if not propios.get("nit"):
            base["nit"] = "por definir"
    base["id"] = eid
    return base


def lista(db: Session) -> list[dict]:
    return [{"id": e, "nombre": datos(db, e)["nombre"], "nit": datos(db, e)["nit"]} for e in IDS]


def clave_consecutivos(eid: Optional[str]) -> str:
    eid = normalizar(eid)
    return "consecutivos" if eid == PRINCIPAL else f"consecutivos_{eid}"
