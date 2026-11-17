"""Aritmetica de la orden de compra, identica al formato de UPARSISTEM.

Comprobado contra la orden OC-1-3621 del formato entregado:

    linea:  base  = cantidad x vr_unitario - descuento
            total = base + IVA - retencion      (1 x 33.000 con 2,5 % -> 32.175)
    orden:  Total bruto = suma de cantidad x vr_unitario          2.627.200
            Subtotal    = bruto - descuentos                      2.627.200
            Retefuente  = suma de retenciones de linea (2,5 %)       65.680
            ReteICA     = subtotal x tarifa por mil (10)             26.272
            Total a pagar = subtotal + IVA - retefuente - reteICA  2.535.248

Se redondea a pesos en cada paso, como la factura electronica.
"""
from __future__ import annotations

from .modelos import LineaOrden, OrdenCompra


def _r(v: float) -> float:
    return float(round(v + 1e-9, 2))


def calcular_linea(l: LineaOrden) -> None:
    base = l.cantidad * l.vr_unitario - (l.descuento or 0)
    iva = base * (l.iva_pct or 0) / 100
    rete = base * (l.rete_pct or 0) / 100
    l.total = _r(base + iva - rete)


def recalcular(oc: OrdenCompra, base_minima_retencion: float = 0) -> None:
    if oc.retenciones is not None:
        return recalcular_v2(oc)
    bruto = sum(l.cantidad * l.vr_unitario for l in oc.lineas)
    # Si la compra no alcanza la base minima, no se practica retencion.
    aplica_retencion = bruto >= (base_minima_retencion or 0)
    for l in oc.lineas:
        if not aplica_retencion:
            l.rete_pct = 0
        calcular_linea(l)
    descuentos = sum(l.descuento or 0 for l in oc.lineas)
    subtotal = bruto - descuentos
    iva = sum((l.cantidad * l.vr_unitario - (l.descuento or 0)) * (l.iva_pct or 0) / 100 for l in oc.lineas)
    retefuente = sum((l.cantidad * l.vr_unitario - (l.descuento or 0)) * (l.rete_pct or 0) / 100
                     for l in oc.lineas)
    reteica = subtotal * (oc.reteica_x_mil or 0) / 1000 if aplica_retencion else 0
    oc.total_bruto = _r(bruto)
    oc.descuentos = _r(descuentos)
    oc.subtotal = _r(subtotal)
    oc.iva_total = _r(iva)
    oc.retefuente = _r(retefuente)
    oc.reteica = _r(reteica)
    oc.total_pagar = _r(subtotal + iva - retefuente - reteica)
    oc.reteiva, oc.otras_retenciones = 0, 0
    oc.total_retenciones = _r(retefuente + reteica)
    for l in oc.lineas:
        l.base = _r(l.cantidad * l.vr_unitario - (l.descuento or 0))
        l.iva_valor = _r(l.base * (l.iva_pct or 0) / 100)


# ---------------------------------------------------------------------------
# Desde 2026-11: IVA discriminado por linea y retenciones como lista libre.
#
#   linea:  neto = cantidad x vr_unitario - descuento
#           si el precio trae IVA:  base = neto / (1 + IVA)   iva = neto - base
#           si no:                  base = neto               iva = base x IVA
#           total = base + iva                     (la retencion va en la orden)
#   orden:  Total bruto  = suma de bases antes del descuento (sin IVA)
#           Subtotal     = suma de bases;  IVA = suma de IVA por linea
#           cada retencion: base = suma de las bases de sus lineas (reteIVA: suma
#           de su IVA) x tarifa (% o por mil); 0 si no alcanza la base minima
#           Total a pagar = subtotal + IVA - retenciones
# ---------------------------------------------------------------------------
def partes_linea(l: LineaOrden) -> dict:
    bruto = l.cantidad * l.vr_unitario
    desc = l.descuento or 0
    t = (l.iva_pct or 0) / 100
    if l.iva_incluido and t:
        f = 1 + t
        base, bruto_sin, desc_sin = (bruto - desc) / f, bruto / f, desc / f
        iva = (bruto - desc) - base
    else:
        base, bruto_sin, desc_sin = bruto - desc, bruto, desc
        iva = base * t
    unit = (l.vr_unitario / (1 + t)) if (l.iva_incluido and t) else l.vr_unitario
    return {"base": base, "iva": iva, "bruto_sin_iva": bruto_sin, "descuento_sin_iva": desc_sin,
            "vr_unitario_base": unit}


def recalcular_v2(oc: OrdenCompra) -> None:
    partes = {}
    for l in oc.lineas:
        p = partes_linea(l)
        partes[l.posicion] = p
        l.base, l.iva_valor = _r(p["base"]), _r(p["iva"])
        l.total = _r(p["base"] + p["iva"])
    por_tipo = {"renta": 0.0, "iva": 0.0, "ica": 0.0, "otra": 0.0}
    nuevas = []
    for r in oc.retenciones or []:
        r = dict(r)
        sel = [partes[pos] for pos in r.get("lineas", []) if pos in partes]
        base = sum(p["iva"] if r.get("tipo") == "iva" else p["base"] for p in sel)
        divisor = 1000 if r.get("unidad") == "x_mil" else 100
        valor = base * float(r.get("tarifa") or 0) / divisor
        nota = r.get("nota", "") or ""
        if nota.startswith("No alcanza la base mínima"):
            nota = ""
        if sel and r.get("base_minima") and base < float(r["base_minima"]):
            valor = 0
            nota = f"No alcanza la base mínima (${float(r['base_minima']):,.0f})".replace(",", ".")
        r["base"], r["valor"], r["nota"] = _r(base), _r(valor), nota
        por_tipo[r.get("tipo") if r.get("tipo") in por_tipo else "otra"] += r["valor"]
        nuevas.append(r)
    oc.retenciones = nuevas  # lista nueva: SQLAlchemy detecta el cambio del JSON
    # Columna "Impto. Rete." del formato: % de retefuente que se le aplica a cada linea.
    for l in oc.lineas:
        l.rete_pct = sum(float(r.get("tarifa") or 0) for r in nuevas
                         if r.get("tipo") == "renta" and r.get("unidad") != "x_mil" and l.posicion in r.get("lineas", []))
    oc.total_bruto = _r(sum(p["bruto_sin_iva"] for p in partes.values()))
    oc.descuentos = _r(sum(p["descuento_sin_iva"] for p in partes.values()))
    oc.subtotal = _r(sum(p["base"] for p in partes.values()))
    oc.iva_total = _r(sum(p["iva"] for p in partes.values()))
    oc.retefuente, oc.reteiva = _r(por_tipo["renta"]), _r(por_tipo["iva"])
    oc.reteica, oc.otras_retenciones = _r(por_tipo["ica"]), _r(por_tipo["otra"])
    oc.total_retenciones = _r(sum(por_tipo.values()))
    oc.total_pagar = _r(oc.subtotal + oc.iva_total - oc.total_retenciones)
