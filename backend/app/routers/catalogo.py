"""Catalogo central de productos y presentaciones (empaques) + inventario.

Las presentaciones se cargan de tres formas: a mano (formulario), por archivo
(lista de precios en PDF/Excel) o con la pre-busqueda web (IA, en segundo plano,
sin navegador). Alimentan el empaque de compra de los materiales de cocina, que
la calculadora de platos usa para decidir cuantos empaques comprar.
"""
from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from agente_compras.extraccion import leer_presentaciones
from agente_compras.mercado import presentaciones as P

from .. import memoria, servicios
from ..bd import obtener_sesion, sesion
from ..modelos import Clase, MaterialClase, Presentacion, Producto, Usuario
from ..seguridad import requiere, usuario_actual
from .requerimientos import guardar_archivo

log = logging.getLogger("compras.catalogo")
router = APIRouter(prefix="/api/catalogo", tags=["catalogo"])

GESTION = ("financiera", "revisor")  # admin queda incluido por Usuario.tiene
EXT = {".pdf", ".xlsx", ".xlsm", ".docx", ".csv", ".txt"}
_BASE = {"masa": "G", "volumen": "ML", "longitud": "CM"}
# Pre-busquedas web en segundo plano: una a la vez (no usa navegador).
_BUSCADOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="presentaciones")


# ---------------------------------------------------------------------------
# Normalizacion de medidas
# ---------------------------------------------------------------------------
def normalizar(contenido: Optional[float], unidad: str) -> tuple[str, str, float]:
    """(contenido, unidad escrita) -> (dimension, unidad base, contenido en base).

    "1 LITRO" -> ("volumen", "ML", 1000). "500 G" -> ("masa", "G", 500).
    Lo que no es masa/volumen/longitud se trata como conteo (UND)."""
    u = P._plano(unidad or "").strip().rstrip(".")
    medida = P._MEDIDAS.get(u)
    if medida and contenido:
        dim, factor = medida
        return dim, _BASE[dim], round(contenido * factor, 4)
    return "conteo", "UND", float(contenido or 0)


def _num(v: float) -> str:
    return f"{v:g}".replace(".", ",")


def auto_empaque(db: Session, material: MaterialClase) -> bool:
    """Si el material no tiene empaque pero hay un producto del catalogo que coincide
    por nombre con presentaciones compatibles, le pone la mas pequena y lo enlaza.
    Se usa al leer una guia o guardar materiales. Devuelve True si aplico algo."""
    if material.empaque or material.producto_id:
        return False
    clave = memoria.clave(material.descripcion)
    if not clave:
        return False
    prod = db.scalars(select(Producto).where(Producto.clave == clave)).first()
    if prod is None:
        return False
    compat = [p for p in prod.presentaciones if p.unidad == (material.unidad or "").upper() and p.contenido > 0]
    if not compat:
        material.producto_id = prod.id  # queda enlazado aunque aun no haya presentacion util
        return False
    elegida = min(compat, key=lambda p: p.contenido)  # la mas pequena: menos sobrecompra
    material.empaque = elegida.contenido
    material.empaque_nombre = (elegida.nombre.split(" ")[0] or "EMPAQUE").upper()[:40]
    material.producto_id = prod.id
    return True


# ---------------------------------------------------------------------------
# Serializacion
# ---------------------------------------------------------------------------
def presentacion_dict(p: Presentacion) -> dict:
    return {"id": p.id, "nombre": p.nombre, "contenido": p.contenido, "unidad": p.unidad,
            "precio": p.precio, "precio_unitario": p.precio_unitario, "origen": p.origen,
            "fuente": p.fuente, "veces": p.veces}


def producto_dict(db: Session, prod: Producto) -> dict:
    materiales = db.scalars(select(MaterialClase).where(MaterialClase.producto_id == prod.id)).all()
    return {"id": prod.id, "nombre": prod.nombre, "dimension": prod.dimension, "unidad": prod.unidad,
            "notas": prod.notas, "busqueda_estado": prod.busqueda_estado,
            "presentaciones": [presentacion_dict(x) for x in prod.presentaciones],
            # Inventario: materiales de cocina que usan este producto y su reserva.
            "materiales": [{"id": m.id, "clase_id": m.clase_id, "clase": m.clase.nombre,
                            "descripcion": m.descripcion, "unidad": m.unidad, "reserva": m.reserva,
                            "empaque": m.empaque, "empaque_nombre": m.empaque_nombre}
                           for m in materiales]}


# ---------------------------------------------------------------------------
# Listado y alta de productos
# ---------------------------------------------------------------------------
@router.get("")
def listar(u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    productos = db.scalars(select(Producto).order_by(Producto.nombre)).all()
    return {"productos": [producto_dict(db, p) for p in productos]}


@router.get("/inventario")
def inventario(u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    """Todo lo que hay en reserva: materiales de clase con empaque o reserva."""
    mats = db.scalars(
        select(MaterialClase).join(Clase).where(
            (MaterialClase.reserva > 0) | (MaterialClase.empaque > 0)
        ).order_by(Clase.nombre, MaterialClase.orden)
    ).all()
    return {"materiales": [{"id": m.id, "clase_id": m.clase_id, "clase": m.clase.nombre,
                            "descripcion": m.descripcion, "unidad": m.unidad, "reserva": m.reserva,
                            "empaque": m.empaque, "empaque_nombre": m.empaque_nombre,
                            "producto_id": m.producto_id} for m in mats]}


class ProductoEntrada(BaseModel):
    nombre: str = Field(min_length=2)
    notas: str = ""


def _buscar_o_crear(db: Session, nombre: str) -> Producto:
    clave = memoria.clave(nombre)
    prod = db.scalars(select(Producto).where(Producto.clave == clave)).first() if clave else None
    if prod is None:
        prod = Producto(nombre=nombre.strip()[:200], clave=clave)
        db.add(prod)
        db.flush()
    return prod


@router.post("")
def crear(datos: ProductoEntrada, u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    prod = _buscar_o_crear(db, datos.nombre)
    prod.notas = datos.notas
    db.commit()
    return producto_dict(db, prod)


@router.put("/{pid}")
def editar(pid: int, datos: ProductoEntrada, u: Usuario = Depends(requiere(*GESTION)),
           db: Session = Depends(obtener_sesion)):
    prod = db.get(Producto, pid)
    if not prod:
        raise HTTPException(404, "Producto no encontrado")
    prod.nombre, prod.clave, prod.notas = datos.nombre.strip()[:200], memoria.clave(datos.nombre), datos.notas
    db.commit()
    return producto_dict(db, prod)


@router.delete("/{pid}")
def borrar(pid: int, u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    prod = db.get(Producto, pid)
    if not prod:
        raise HTTPException(404, "Producto no encontrado")
    db.delete(prod)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Presentaciones (alta manual)
# ---------------------------------------------------------------------------
class PresentacionEntrada(BaseModel):
    etiqueta: str = ""  # Frasco, Bolsa, Botella...
    contenido: float = Field(gt=0)
    unidad: str = Field(min_length=1)  # como se escribe: ml, L, g, kg, cm...
    precio: Optional[float] = Field(None, ge=0)


def _agregar_presentacion(prod: Producto, datos: PresentacionEntrada, origen: str, fuente: str = "") -> Presentacion:
    dim, base, contenido = normalizar(datos.contenido, datos.unidad)
    etiqueta = datos.etiqueta.strip()
    nombre = (f"{etiqueta} {_num(datos.contenido)} {datos.unidad.strip()}").strip()
    pres = Presentacion(producto=prod, nombre=nombre[:120], contenido=contenido, unidad=base,
                        precio=datos.precio, origen=origen, fuente=fuente[:200])
    prod.presentaciones.append(pres)
    if dim != "conteo" and (not prod.dimension or prod.dimension == "conteo"):
        prod.dimension, prod.unidad = dim, base
    return pres


@router.post("/{pid}/presentaciones")
def agregar_presentacion(pid: int, datos: PresentacionEntrada, u: Usuario = Depends(requiere(*GESTION)),
                         db: Session = Depends(obtener_sesion)):
    prod = db.get(Producto, pid)
    if not prod:
        raise HTTPException(404, "Producto no encontrado")
    _agregar_presentacion(prod, datos, "manual")
    db.commit()
    return producto_dict(db, prod)


@router.delete("/{pid}/presentaciones/{sid}")
def borrar_presentacion(pid: int, sid: int, u: Usuario = Depends(requiere(*GESTION)),
                        db: Session = Depends(obtener_sesion)):
    prod = db.get(Producto, pid)
    pres = db.get(Presentacion, sid)
    if not prod or not pres or pres.producto_id != pid:
        raise HTTPException(404, "Presentación no encontrada")
    prod.presentaciones.remove(pres)
    db.commit()
    return producto_dict(db, prod)


# ---------------------------------------------------------------------------
# Carga por archivo (PDF / Excel)
# ---------------------------------------------------------------------------
@router.post("/importar")
def importar(archivo: UploadFile = File(...), u: Usuario = Depends(requiere(*GESTION)),
             db: Session = Depends(obtener_sesion)):
    ruta = guardar_archivo(archivo, "catalogo", EXT)
    from ..ajustes import DIR_ARCHIVOS

    datos = (DIR_ARCHIVOS / ruta).read_bytes()
    try:
        items = leer_presentaciones(datos, archivo.filename or "lista")
    except Exception as exc:
        log.exception("No se pudo leer la lista de precios")
        raise HTTPException(422, f"No se pudo leer el archivo: {str(exc)[:300]}")
    nuevos_prod, nuevas_pres = 0, 0
    for it in items:
        if it.contenido is None or not it.unidad:
            continue  # sin tamano no sirve como presentacion
        antes = db.scalars(select(Producto).where(Producto.clave == memoria.clave(it.producto))).first()
        prod = _buscar_o_crear(db, it.producto)
        if antes is None:
            nuevos_prod += 1
        _agregar_presentacion(prod, PresentacionEntrada(etiqueta=it.etiqueta, contenido=it.contenido,
                              unidad=it.unidad, precio=it.precio), "archivo", archivo.filename or "")
        nuevas_pres += 1
    db.commit()
    return {"informe": {"productos_nuevos": nuevos_prod, "presentaciones": nuevas_pres,
                        "leidas": len(items)},
            "productos": [producto_dict(db, p) for p in db.scalars(select(Producto).order_by(Producto.nombre))]}


# ---------------------------------------------------------------------------
# Pre-busqueda web (IA, en segundo plano)
# ---------------------------------------------------------------------------
def _buscar_en_segundo_plano(producto_id: int, nombre: str) -> None:
    from agente_compras.llm import CadenaLLM
    from agente_compras.mercado.estudio import buscar_presentaciones
    from agente_compras.mercado.modelos import ItemSolicitud

    comunes, estado = None, "listo"
    try:
        comunes, _ = buscar_presentaciones(ItemSolicitud(descripcion=nombre, unidad="UND", cantidad=1),
                                           llm=CadenaLLM())
    except Exception:
        log.exception("Falló la pre-búsqueda de presentaciones de %s", nombre)
        estado = "error"
    try:
        with sesion() as db:
            prod = db.get(Producto, producto_id)
            if prod is None:
                return
            if comunes is not None:
                for viejo in [x for x in prod.presentaciones if x.origen == "web"]:
                    prod.presentaciones.remove(viejo)
                for c in comunes:
                    prod.presentaciones.append(Presentacion(
                        nombre=c.texto, contenido=c.contenido, unidad=c.unidad, precio=c.precio_aprox,
                        origen="web", fuente=", ".join(c.tiendas[:4]), veces=c.veces))
                if comunes and (not prod.dimension or prod.dimension == "conteo"):
                    prod.dimension, prod.unidad = comunes[0].dimension, comunes[0].unidad
            prod.busqueda_estado = estado
    except Exception:
        log.exception("No se pudo guardar la pre-búsqueda de %s", nombre)


@router.post("/{pid}/buscar")
def buscar_web(pid: int, u: Usuario = Depends(requiere(*GESTION)), db: Session = Depends(obtener_sesion)):
    prod = db.get(Producto, pid)
    if not prod:
        raise HTTPException(404, "Producto no encontrado")
    if prod.busqueda_estado == "buscando":
        raise HTTPException(409, "Ya hay una búsqueda en curso para este producto")
    prod.busqueda_estado = "buscando"
    nombre = prod.nombre
    db.commit()
    _BUSCADOR.submit(_buscar_en_segundo_plano, pid, nombre)
    return producto_dict(db, prod)
