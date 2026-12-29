"""Rutas sin sesion: el proveedor responde la cotizacion por un enlace personal.

El token es largo y aleatorio; solo da acceso a esa conversacion. No expone
precios de otros proveedores ni datos del requerimiento fuera de los items pedidos.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import cotizacion_wa, servicios
from ..bd import obtener_sesion
from ..modelos import Proveedor, SolicitudCotizacion

router = APIRouter(prefix="/api/publico", tags=["publico"])


def _solicitud(db: Session, token: str) -> SolicitudCotizacion:
    s = db.scalar(select(SolicitudCotizacion).where(SolicitudCotizacion.token == token))
    if not s:
        raise HTTPException(404, "Enlace no válido")
    return s


def _vista(db: Session, s: SolicitudCotizacion) -> dict:
    prov = db.get(Proveedor, s.proveedor_id)
    from ..empresas import datos as datos_empresa
    from ..modelos import Requerimiento

    req = db.get(Requerimiento, s.requerimiento_id)
    emp = datos_empresa(db, req.empresa if req else None)
    return {"empresa": emp["nombre"], "proveedor": prov.nombre if prov else "", "estado": s.estado,
            "mensajes": s.mensajes or [], "items": [{k: i[k] for k in ("descripcion", "cantidad", "unidad")}
                                                    for i in s.items or []]}


@router.get("/cotizar/{token}")
def ver(token: str, db: Session = Depends(obtener_sesion)):
    return _vista(db, _solicitud(db, token))


class Mensaje(BaseModel):
    texto: str = Field(min_length=1, max_length=3000)


@router.post("/cotizar/{token}")
def responder(token: str, datos: Mensaje, db: Session = Depends(obtener_sesion)):
    s = _solicitud(db, token)
    cotizacion_wa.recibir(db, s, datos.texto, canal=s.canal)
    db.commit()
    return _vista(db, s)
