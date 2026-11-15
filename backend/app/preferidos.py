"""Proveedores preferidos (con convenio) y trato especial de cocina.

El agente no se queda con la opcion mas barata a ciegas: si un proveedor con
convenio (p. ej. pago a cuotas) vende lo mismo por un poco mas, lo recomienda
dentro del margen configurado y explica por que. Igual es una recomendacion:
financiera elige.

Cocina es el programa que mas insumos pide (verduras, especias, carnes) y sus
precios cambian por dia, asi que el agente sugiere pedir cotizacion a los
proveedores locales que venden ese rubro, ademas de las tiendas en linea.
"""
from __future__ import annotations

import re
import unicodedata

from sqlalchemy import select
from sqlalchemy.orm import Session

from agente_compras.mercado.modelos import METODOS_CONFIABLES, EstudioItem, Oferta

from .modelos import Proveedor


def _normal(t: str) -> str:
    t = unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().upper()
    return re.sub(r"\s+", " ", re.sub(r"[^A-Z0-9 ]", " ", t)).strip()


def preferidos(db: Session) -> list[Proveedor]:
    return list(db.scalars(select(Proveedor).where(Proveedor.activo.is_(True), Proveedor.preferido.is_(True))))


def corresponde(p: Proveedor, o: Oferta) -> bool:
    """La oferta viene de este proveedor (por tienda del catalogo o por nombre)."""
    from .flujo import RAZON_SOCIAL  # aqui y no arriba: flujo importa trabajador, que importa este modulo

    if p.tienda and p.tienda == o.fuente:
        return True
    if o.metodo == "manual":
        return _normal(p.nombre) == _normal(o.tienda)
    nombre = _normal(p.nombre)
    razon = _normal(RAZON_SOCIAL.get(o.fuente, ""))
    return len(nombre) >= 4 and (bool(razon) and razon in nombre or nombre in _normal(o.tienda))


def _texto_convenio(p: Proveedor) -> str:
    return p.convenio.strip() or "convenio con UPARSISTEM"


def aplicar(resultado: EstudioItem, prefs: list[Proveedor], margen_pct: float) -> None:
    """Marca las ofertas de proveedores preferidos y ajusta la recomendacion."""
    if not prefs:
        return
    for o in resultado.ofertas:
        p = next((p for p in prefs if corresponde(p, o)), None)
        if p:
            o.convenio = f"{p.nombre}: {_texto_convenio(p)}"
    candidatas = [o for o in resultado.ofertas if o.convenio and o.relevancia in ("exacto", "equivalente")
                  and o.precio and o.metodo in METODOS_CONFIABLES and o.disponible is not False]
    if not candidatas:
        return
    mejor = max(candidatas, key=lambda o: o.puntaje)
    rec = resultado.oferta(resultado.recomendada_id)
    if rec is None:
        resultado.recomendada_id = mejor.id
        resultado.justificacion = f"Proveedor con convenio ({mejor.convenio})."
        return
    if rec.convenio:
        return
    base, pref = rec.costo_total or rec.precio_unitario, mejor.costo_total or mejor.precio_unitario
    if not base or not pref:
        return
    extra = (pref / base - 1) * 100
    if extra <= margen_pct:
        resultado.recomendada_id = mejor.id
        detalle = f"cuesta {extra:.0f} % más que {rec.tienda}" if extra > 0.5 else "tiene un precio similar"
        resultado.justificacion = (f"Se recomienda {mejor.tienda} por el convenio ({mejor.convenio}); {detalle}, "
                                   f"dentro del margen de {margen_pct:g} %. " + (resultado.justificacion or "")).strip()
    else:
        resultado.alertas.insert(0, f"{mejor.tienda} tiene convenio ({mejor.convenio}) pero cuesta {extra:.0f} % "
                                    f"más que {rec.tienda}. Se recomienda la otra; puede elegir la del convenio.")


def locales_para(db: Session, rubro: str) -> list[Proveedor]:
    """Proveedores sin tienda en linea que venden este rubro (se les cotiza por WhatsApp)."""
    salida = []
    for p in db.scalars(select(Proveedor).where(Proveedor.activo.is_(True))):
        if rubro in (p.rubros or []) and not p.tienda:
            salida.append(p)
    return sorted(salida, key=lambda p: (not p.preferido, p.nombre))


def tratar_cocina(resultado: EstudioItem, locales: list[Proveedor]) -> None:
    if not resultado.plan or resultado.plan.rubro != "cocina":
        return
    aviso = ("Insumo de cocina: el precio cambia según el día y la temporada. Comprar cerca de la fecha de la "
             "clase y revisar peso y estado al recibir.")
    if locales:
        nombres = ", ".join(p.nombre for p in locales[:4])
        aviso += f" Puede pedir cotización por WhatsApp a proveedores locales: {nombres}."
    else:
        aviso += (" Registre proveedores locales (plaza, fruver, carnicería) con el rubro «cocina» para que el "
                  "agente les pida cotización por WhatsApp.")
    resultado.alertas.append(aviso)
