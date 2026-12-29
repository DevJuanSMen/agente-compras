"""Memoria del agente: historico de compras (donde se compro cada cosa)."""
from __future__ import annotations

import io
import logging
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from agente_compras.extraccion import CompraHistorica, leer_historico

from .. import empresas, memoria, servicios
from ..bd import obtener_sesion
from ..modelos import MemoriaCompra, Usuario
from ..seguridad import requiere

log = logging.getLogger("compras.memoria")
router = APIRouter(prefix="/api/memoria", tags=["memoria"])

EXT_HISTORICO = {".pdf", ".xlsx", ".xlsm", ".csv", ".docx"}
MAX_HISTORICO = 15 * 1024 * 1024


def fila(m: MemoriaCompra) -> dict:
    return {"id": m.id, "descripcion": m.descripcion, "proveedor_nombre": m.proveedor_nombre,
            "proveedor_id": m.proveedor_id, "fuente": m.fuente, "url": m.url, "precio_unitario": m.precio_unitario,
            "unidad": m.unidad, "cantidad": m.cantidad, "fecha": m.fecha.isoformat() if m.fecha else None,
            "programa": m.programa, "origen": m.origen, "referencia": m.referencia,
            "clase_id": m.clase_id, "empresa": m.empresa}


@router.get("")
def listar(q: str = "", proveedor: str = "", limite: int = 300, _: Usuario = Depends(requiere("financiera")),
           db: Session = Depends(obtener_sesion), eid: str = Depends(empresas.activa)):
    consulta = (select(MemoriaCompra).where(MemoriaCompra.empresa == eid)
                .order_by(MemoriaCompra.fecha.desc().nullslast(), MemoriaCompra.id.desc()))
    if q:
        like = f"%{q}%"
        consulta = consulta.where(or_(MemoriaCompra.descripcion.ilike(like), MemoriaCompra.proveedor_nombre.ilike(like),
                                      MemoriaCompra.programa.ilike(like)))
    if proveedor:
        consulta = consulta.where(MemoriaCompra.proveedor_nombre == proveedor)
    total = db.scalar(select(func.count()).select_from(MemoriaCompra).where(MemoriaCompra.empresa == eid)) or 0
    proveedores = db.execute(select(MemoriaCompra.proveedor_nombre, func.count())
                             .where(MemoriaCompra.empresa == eid)
                             .group_by(MemoriaCompra.proveedor_nombre)
                             .order_by(func.count().desc()).limit(12)).all()
    return {"total": total, "filas": [fila(m) for m in db.scalars(consulta.limit(min(limite, 1000)))],
            "top_proveedores": [{"nombre": n, "compras": c} for n, c in proveedores]}


@router.get("/consultar")
def consultar(descripcion: str, _: Usuario = Depends(requiere("financiera", "solicitante")),
              db: Session = Depends(obtener_sesion), eid: str = Depends(empresas.activa)):
    """¿Donde compraria el agente esto? (para probar la memoria)."""
    return {"sugerencia": memoria.sugerencia(db, descripcion, empresa=eid)}


class Entrada(BaseModel):
    descripcion: str = Field(min_length=2)
    proveedor_nombre: str = Field(min_length=2)
    precio_unitario: Optional[float] = None
    unidad: str = "UND"
    fecha: Optional[date] = None
    url: str = ""
    programa: str = ""


@router.post("")
def crear(datos: Entrada, u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion),
          eid: str = Depends(empresas.activa)):
    r = memoria.importar(db, [CompraHistorica(
        descripcion=datos.descripcion, proveedor=datos.proveedor_nombre, precio_unitario=datos.precio_unitario,
        unidad=datos.unidad, fecha=datos.fecha.isoformat() if datos.fecha else "", programa=datos.programa)],
        referencia="Registro manual", empresa=eid)
    m = db.scalar(select(MemoriaCompra).order_by(MemoriaCompra.id.desc()).limit(1))
    if m is not None and r["nuevas"]:
        m.origen = "manual"
        if datos.url:
            m.url = datos.url
            m.fuente = m.fuente or memoria.fuente_de_proveedor(m.proveedor_nombre, datos.url)
    servicios.registrar(db, "memoria", empresas.IDS.index(eid), u, "registro_manual", datos.descripcion[:200])
    db.commit()
    return r


@router.delete("/{mid}")
def borrar(mid: int, u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion)):
    m = db.get(MemoriaCompra, mid)
    if not m:
        raise HTTPException(404, "Registro no encontrado")
    db.delete(m)
    servicios.registrar(db, "memoria", mid, u, "borrado", m.descripcion[:200])
    db.commit()
    return {"ok": True}


@router.post("/importar")
def importar(archivos: list[UploadFile] = File(...), u: Usuario = Depends(requiere("financiera")),
             db: Session = Depends(obtener_sesion), eid: str = Depends(empresas.activa)):
    """Paquete de compras viejas: Excel/CSV (por columnas) u ordenes/facturas en PDF (con IA)."""
    informes = []
    for archivo in archivos:
        nombre = archivo.filename or "archivo"
        ext = ("." + nombre.rsplit(".", 1)[-1].lower()) if "." in nombre else ""
        if ext not in EXT_HISTORICO:
            informes.append({"archivo": nombre, "error": f"Tipo no soportado ({ext})"})
            continue
        datos = archivo.file.read(MAX_HISTORICO + 1)
        if len(datos) > MAX_HISTORICO:
            informes.append({"archivo": nombre, "error": "Supera 15 MB"})
            continue
        try:
            compras = leer_historico(datos, nombre)
            r = memoria.importar(db, compras, referencia=nombre[:120], empresa=eid, crear_proveedores=True)
            db.flush()
            r["rubros"] = memoria.asignar_rubros(db)
            informes.append({"archivo": nombre, "leidas": len(compras), **r})
        except Exception as exc:
            log.exception("No se pudo importar %s", nombre)
            informes.append({"archivo": nombre, "error": str(exc)[:300]})
    servicios.registrar(db, "memoria", empresas.IDS.index(eid), u, "importacion",
                        "; ".join(f"{i['archivo']}: {i.get('nuevas', 0)}" for i in informes)[:1000])
    db.commit()
    return {"informes": informes}


@router.get("/plantilla.xlsx")
def plantilla():  # sin datos: no requiere sesion (se descarga con un enlace normal)
    import openpyxl
    from openpyxl.styles import Font, PatternFill

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Compras"
    encabezados = ["Fecha", "Descripción", "Cantidad", "Unidad", "Valor unitario", "Proveedor", "NIT",
                   "Programa / clase", "Orden de compra"]
    ws.append(encabezados)
    ws.append(["2026-03-02", "Refrigerante para radiador verde 1 galón", 6, "GALON", 38900, "Homecenter",
               "800242106", "Mecánica automotriz", "OC-1-3500"])
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="46691C")
    for col, ancho in zip("ABCDEFGHI", (12, 46, 10, 10, 15, 30, 14, 26, 16)):
        ws.column_dimensions[col].width = ancho
    buf = io.BytesIO()
    wb.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="Plantilla_historico_compras.xlsx"'})
