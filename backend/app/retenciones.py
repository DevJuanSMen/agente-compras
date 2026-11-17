"""Retenciones de la orden de compra (lista libre) e IVA discriminado.

La configuracion trae un catalogo de conceptos ("retenciones"): nombre, tipo
(renta, iva, ica u otra), tarifa, si es por ciento o por mil, base minima y a que
lineas se aplica por defecto (bienes, servicios o todas). En cada orden financiera
decide cuales aplican, con que tarifa y a que lineas; la orden guarda su propia
copia, asi que cambiar el catalogo no altera ordenes ya hechas.

El RUT del proveedor cambia los valores por defecto:
- Autorretenedor (15) o Regimen Simple (47): no se le practica retencion en la
  fuente a titulo de renta.
- No responsable de IVA (49 / 53): sus lineas van sin IVA.
"""
from __future__ import annotations

import copy

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import ajustes
from .modelos import Configuracion, LineaOrden, OrdenCompra, Proveedor

TIPOS = {"renta": "Retención en la fuente (renta)", "iva": "ReteIVA", "ica": "ReteICA", "otra": "Otra"}
UNIDADES = ("pct", "x_mil")
APLICA_A = ("bienes", "servicios", "todos")


def catalogo(db: Session) -> list[dict]:
    """Conceptos de la configuracion. Si nunca se guardo la lista, las tarifas de
    retefuente y reteICA salen de la configuracion de impuestos anterior."""
    fila = db.scalar(select(Configuracion).where(Configuracion.clave == "retenciones"))
    if fila is not None and isinstance(fila.valor, list):
        return [normalizar_concepto(c) for c in fila.valor]
    base = copy.deepcopy(ajustes.CONFIG_INICIAL["retenciones"])
    imp_fila = db.scalar(select(Configuracion).where(Configuracion.clave == "impuestos"))
    imp = imp_fila.valor if imp_fila is not None and isinstance(imp_fila.valor, dict) else {}
    for c in base:
        if c["id"] == "rf_compras" and "retefuente_pct" in imp:
            c["tarifa"] = float(imp["retefuente_pct"])
        if c["id"] == "reteica" and "reteica_x_mil" in imp:
            c["tarifa"] = float(imp["reteica_x_mil"])
        if c["id"] in ("rf_compras", "reteica") and imp.get("base_minima_retencion"):
            c["base_minima"] = float(imp["base_minima_retencion"])
    return base


def normalizar_concepto(c: dict) -> dict:
    tipo = c.get("tipo") if c.get("tipo") in TIPOS else "otra"
    unidad = c.get("unidad") if c.get("unidad") in UNIDADES else "pct"
    aplica = c.get("aplica_a") if c.get("aplica_a") in APLICA_A else "todos"
    return {
        "id": str(c.get("id") or "").strip()[:40] or _id(c.get("nombre", "")),
        "nombre": str(c.get("nombre") or "Retención").strip()[:120],
        "tipo": tipo, "tarifa": max(float(c.get("tarifa") or 0), 0), "unidad": unidad,
        "base_minima": max(float(c.get("base_minima") or 0), 0), "aplica_a": aplica,
        "por_defecto": bool(c.get("por_defecto", False)),
    }


def _id(nombre: str) -> str:
    import re
    import unicodedata

    t = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "_", t).strip("_")[:40] or "retencion"


# --- Perfil fiscal del proveedor (sale del RUT) -------------------------------
def perfil_fiscal(p: Proveedor | None) -> dict:
    d = (p.rut_datos or {}) if p else {}
    return {
        "tiene_rut": bool(d) and not d.get("error"),
        "autorretenedor": d.get("autorretenedor"),
        "regimen_simple": d.get("regimen_simple"),
        "responsable_iva": d.get("responsable_iva"),
        "gran_contribuyente": d.get("gran_contribuyente"),
        "revisado": bool(d.get("revisado")),
    }


def no_retener_renta(p: Proveedor | None) -> str:
    """Motivo para no practicar retefuente a este proveedor, o ''."""
    f = perfil_fiscal(p)
    if f["autorretenedor"]:
        return "Autorretenedor según el RUT: no se le practica retención en la fuente"
    if f["regimen_simple"]:
        return "Régimen Simple de Tributación según el RUT: no se le practica retención en la fuente"
    return ""


def iva_proveedor(p: Proveedor | None, defecto: float) -> float:
    return 0.0 if perfil_fiscal(p)["responsable_iva"] is False else defecto


# --- Valores por defecto de una orden nueva -----------------------------------
def _lineas_para(concepto: dict, lineas: list[LineaOrden]) -> list[int]:
    if concepto["aplica_a"] == "todos":
        return [l.posicion for l in lineas]
    tipo = "servicio" if concepto["aplica_a"] == "servicios" else "bien"
    return [l.posicion for l in lineas if (l.tipo or "bien") == tipo]


def por_defecto(db: Session, oc: OrdenCompra, proveedor: Proveedor | None) -> list[dict]:
    salida = []
    motivo_renta = no_retener_renta(proveedor)
    for c in catalogo(db):
        if not c["por_defecto"]:
            continue
        lineas = _lineas_para(c, oc.lineas)
        if not lineas:
            continue  # p. ej. retencion de servicios en una orden solo de bienes
        r = {**c, "lineas": lineas, "base": 0.0, "valor": 0.0, "nota": ""}
        if c["tipo"] == "renta" and motivo_renta:
            r["lineas"], r["nota"] = [], motivo_renta
        salida.append(r)
    return salida


def desde_entrada(conceptos: list[dict], oc: OrdenCompra) -> list[dict]:
    """Lo que financiera dejo en el editor de la orden, validado."""
    posiciones = {l.posicion for l in oc.lineas}
    salida = []
    for c in conceptos:
        n = normalizar_concepto(c)
        n["lineas"] = sorted({int(x) for x in (c.get("lineas") or []) if int(x) in posiciones})
        n["nota"] = str(c.get("nota") or "")[:300]
        n["base"], n["valor"] = 0.0, 0.0
        salida.append(n)
    return salida


def tipo_de_unidad(unidad: str) -> str:
    return "servicio" if (unidad or "").strip().upper() in ("SERVICIO", "SERV", "SERVICIOS") else "bien"
