"""Historico de productos comprados y recompras.

Cada linea de una orden aprobada es un producto que ya se compro, con su
proveedor y su precio. Desde aqui (o desde la orden) se recompra toda la orden
o solo algunos productos: se arma un requerimiento nuevo con esos productos
para no digitarlos otra vez. Hay dos modos:

- directo: queda listo para generar la orden con el mismo proveedor y la misma
  referencia (al generarla el agente re-verifica el precio en la tienda).
  Si se quiere buscar un precio mas bajo, se le da Re-cotizar.
- cotizar: el agente cotiza de nuevo (la memoria le recuerda el proveedor de
  la ultima compra).

Los items que quedaron pendientes en un requerimiento (sin opcion comprable)
se pasan igual a un requerimiento nuevo, en modo cotizar.
"""
from __future__ import annotations

import math
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import empresas, flujo, servicios
from ..bd import obtener_sesion
from ..modelos import (
    ESTADOS_OC, RECIBIDAS, ItemRequerimiento, LineaOrden, OrdenCompra, Requerimiento, Usuario,
)
from ..seguridad import requiere
from ..vistas import req_detalle

router = APIRouter(prefix="/api", tags=["historico"])

# La orden ya se aprobo: el producto se compro (o se esta comprando).
COMPRADAS = ("aprobada", "pagada", *RECIBIDAS, "devolucion")
# Metodos de precio que se pueden reutilizar tal cual en una recompra directa.
REUTILIZABLES = ("manual", "historico", "api_tienda", "marcado_estructurado", "navegador")


def _item_origen(db: Session, l: LineaOrden) -> ItemRequerimiento | None:
    return db.get(ItemRequerimiento, l.item_id) if l.item_id else None


def fila_linea(l: LineaOrden, o: OrdenCompra, item: ItemRequerimiento | None) -> dict:
    of = l.oferta or {}
    return {
        "linea_id": l.id, "orden_id": o.id, "orden": o.numero, "estado": o.estado,
        "estado_texto": ESTADOS_OC.get(o.estado, o.estado), "fecha": o.fecha.isoformat(),
        "requerimiento_id": o.requerimiento_id,
        "requerimiento": o.requerimiento.consecutivo if o.requerimiento else "",
        "area": o.requerimiento.area if o.requerimiento else "",
        "destino": o.requerimiento.destino if o.requerimiento else "",
        "descripcion": item.descripcion if item else l.descripcion,
        "especificaciones": item.especificaciones if item else "",
        "programa": item.programa if item else "",
        "descripcion_orden": l.descripcion,
        "cantidad_pedida": item.cantidad if item else l.cantidad,
        "unidad": item.unidad if item else "UND",
        "cantidad": l.cantidad, "vr_unitario": l.vr_unitario, "total": l.total,
        "presentacion": of.get("presentacion") or (f"x{of['unidades_paquete']:g}" if (of.get("unidades_paquete") or 1) != 1 else ""),
        "proveedor_id": o.proveedor_id, "proveedor_nombre": o.proveedor_nombre, "proveedor_nit": o.proveedor_nit,
        "tienda": of.get("tienda", ""), "producto": of.get("titulo", ""), "url": l.url_fuente,
        "canal": o.canal, "metodo": of.get("metodo", ""),
        "recomprable_directo": bool(of.get("precio")) and of.get("metodo") in REUTILIZABLES,
    }


@router.get("/historico/productos")
def productos(q: str = "", proveedor: str = "", desde: Optional[date] = None, hasta: Optional[date] = None,
              limite: int = 1000, _: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion),
              eid: str = Depends(empresas.activa)):
    consulta = (select(LineaOrden, OrdenCompra).join(OrdenCompra, LineaOrden.orden_id == OrdenCompra.id)
                .where(OrdenCompra.estado.in_(COMPRADAS), OrdenCompra.empresa == eid)
                .order_by(OrdenCompra.fecha.desc(), OrdenCompra.id.desc(), LineaOrden.posicion))
    if desde:
        consulta = consulta.where(OrdenCompra.fecha >= desde)
    if hasta:
        consulta = consulta.where(OrdenCompra.fecha <= hasta)
    if proveedor:
        consulta = consulta.where(OrdenCompra.proveedor_nombre.ilike(f"%{proveedor}%"))
    filas = []
    palabras = [p for p in flujo._normal(q).split() if p]
    for l, o in db.execute(consulta.limit(max(1, min(limite, 3000)))).all():
        f = fila_linea(l, o, _item_origen(db, l))
        if palabras:
            texto = flujo._normal(" ".join([f["descripcion"], f["descripcion_orden"], f["producto"], f["orden"],
                                            f["requerimiento"], f["proveedor_nombre"], f["programa"]]))
            if not all(p in texto for p in palabras):
                continue
        filas.append(f)
    return filas


@router.get("/ordenes/{oid}/recompra")
def lineas_orden(oid: int, _: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion)):
    """Las lineas de una orden, en el formato del historico, para recomprarla."""
    o = db.get(OrdenCompra, oid)
    if not o:
        raise HTTPException(404, "Orden no encontrada")
    return [fila_linea(l, o, _item_origen(db, l)) for l in o.lineas]


class LineaRecompra(BaseModel):
    linea_id: int
    cantidad: float = Field(gt=0)


class ItemRecompra(BaseModel):
    item_id: int
    cantidad: float = Field(gt=0)


class Recompra(BaseModel):
    lineas: list[LineaRecompra] = []
    items: list[ItemRecompra] = []  # pendientes de otro requerimiento
    modo: str = Field("directo", pattern="^(directo|cotizar)$")
    destino: str = ""
    area: str = ""
    justificacion: str = ""
    fecha_requerida: Optional[date] = None
    prioridad: str = "normal"


def _seleccion_recompra(l: LineaOrden, o: OrdenCompra, cantidad_antes: float, cantidad: float) -> dict | None:
    """La misma referencia de la orden, ajustada a la cantidad nueva. Se toma el valor
    unitario de la orden (el ultimo verificado) y se recalcula cuantas presentaciones
    comprar con la misma proporcion que la vez pasada."""
    of = dict(l.oferta or {})
    if not of.get("precio") or of.get("metodo") not in REUTILIZABLES:
        return None
    paquetes_antes = float(of.get("paquetes_necesarios") or l.cantidad or 1)
    proporcion = cantidad / cantidad_antes if cantidad_antes else 1
    paquetes = max(1, math.ceil(paquetes_antes * proporcion - 1e-9))
    unidades = float(of.get("unidades_paquete") or 1)
    of.update({
        "precio": float(l.vr_unitario), "paquetes_necesarios": paquetes,
        "costo_total": paquetes * float(l.vr_unitario),
        "precio_unitario": float(l.vr_unitario) / unidades if unidades else float(l.vr_unitario),
        "recompra_de": o.numero,
    })
    notas = [n for n in (of.get("notas") or []) if not str(n).startswith("Recompra de ")]
    of["notas"] = notas + [f"Recompra de {o.numero} ({o.fecha.isoformat()})"]
    return of


@router.post("/recompras")
def recomprar(datos: Recompra, u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion),
              empresa: str = Depends(empresas.activa)):
    if not datos.lineas and not datos.items:
        raise HTTPException(400, "Elija al menos un producto")
    if datos.items and datos.modo == "directo" and not datos.lineas:
        datos.modo = "cotizar"  # los pendientes no tienen proveedor: hay que cotizarlos
    nuevos: list[ItemRequerimiento] = []
    origenes: list[str] = []
    referencia: Requerimiento | None = None
    sin_referencia: list[str] = []

    for e in datos.lineas:
        l = db.get(LineaOrden, e.linea_id)
        if not l:
            raise HTTPException(404, f"No existe la línea {e.linea_id}")
        o = l.orden_compra
        item = _item_origen(db, l)
        referencia = referencia or o.requerimiento
        nuevo = ItemRequerimiento(
            orden=len(nuevos), cantidad=e.cantidad, unidad=item.unidad if item else "UND",
            programa=item.programa if item else "", descripcion=item.descripcion if item else l.descripcion,
            especificaciones=item.especificaciones if item else "",
            marca_preferida=item.marca_preferida if item else "",
            acepta_equivalentes=item.acepta_equivalentes if item else True,
            observaciones=f"Recompra de {o.numero}", imagen=item.imagen if item else "",
            recompra_linea_id=l.id)
        if datos.modo == "directo":
            nuevo.seleccion = _seleccion_recompra(l, o, item.cantidad if item else l.cantidad, e.cantidad)
            if nuevo.seleccion is None:
                sin_referencia.append(nuevo.descripcion)
        nuevos.append(nuevo)
        if o.numero not in origenes:
            origenes.append(o.numero)

    for e in datos.items:
        i = db.get(ItemRequerimiento, e.item_id)
        if not i:
            raise HTTPException(404, f"No existe el ítem {e.item_id}")
        referencia = referencia or i.requerimiento
        nuevos.append(ItemRequerimiento(
            orden=len(nuevos), cantidad=e.cantidad, unidad=i.unidad, programa=i.programa, descripcion=i.descripcion,
            especificaciones=i.especificaciones, marca_preferida=i.marca_preferida,
            acepta_equivalentes=i.acepta_equivalentes, imagen=i.imagen,
            observaciones=f"Pendiente de {i.requerimiento.consecutivo}"))
        if i.requerimiento.consecutivo not in origenes:
            origenes.append(i.requerimiento.consecutivo)

    destino = datos.destino.strip() or (referencia.destino if referencia else "") or "Recompra"
    req = Requerimiento(
        consecutivo=servicios.siguiente_consecutivo(db, "requerimiento", empresa), empresa=empresa,
        solicitante_id=u.id, nombre_cargo=f"{u.nombre}{' - ' + u.cargo if u.cargo else ''}"[:200],
        area=datos.area.strip() or (referencia.area if referencia else ""), destino=destino,
        tipo=referencia.tipo if referencia else "", fecha_solicitud=date.today(),
        fecha_requerida=datos.fecha_requerida, prioridad=datos.prioridad,
        justificacion=(datos.justificacion.strip() + "\n" if datos.justificacion.strip() else "")
        + f"Recompra de {', '.join(origenes)}.",
        origen="recompra", fuentes=list(referencia.fuentes or []) if referencia else [],
        sitios_extra=list(referencia.sitios_extra or []) if referencia else [])
    req.items = nuevos
    db.add(req)
    db.flush()
    servicios.registrar(db, "requerimiento", req.id, u, "recompra_creada",
                        f"{len(nuevos)} ítem(s) de {', '.join(origenes)} · "
                        + ("mismo proveedor y precio" if datos.modo == "directo" else "cotizar de nuevo"))
    if datos.modo == "directo":
        # Sin estudio: las opciones ya vienen de la compra anterior. Financiera revisa,
        # puede re-cotizar si quiere buscar un precio mas bajo, y genera las ordenes.
        req.estado = "estudio_listo"
        if sin_referencia:
            servicios.registrar(db, "requerimiento", req.id, u, "agente_necesita_ayuda",
                                "Sin referencia reutilizable: " + "; ".join(x[:60] for x in sin_referencia))
    else:
        flujo.enviar(db, req, u)
    db.commit()
    return req_detalle(db, u, req)
