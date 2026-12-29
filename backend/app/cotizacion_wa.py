"""Cotizaciones por WhatsApp con proveedores locales (plaza, fruver, carniceria,
distribuidores) que no tienen tienda en linea.

El agente escribe la solicitud; el proveedor responde en lenguaje natural
("el tomate a 3.500 el kilo, la cebolla a 2.800, se lo llevo mañana") y el
agente extrae los precios y los registra como cotizaciones del proveedor, que
aparecen como opciones en el estudio de cada item.

Canales, mientras no hay Kapso:
- "simulado": el proveedor abre un enlace con apariencia de chat de WhatsApp y
  responde ahi. Sirve para la demostracion y tambien en serio: financiera le
  manda el enlace desde su WhatsApp (boton "Abrir en WhatsApp").
- "manual": financiera pega en la app lo que el proveedor respondio por WhatsApp.
Con Kapso, el webhook llamara a `recibir(..., canal="whatsapp")` y el envio
saldra por `canales`.
"""
from __future__ import annotations

import logging
import re
import secrets
import unicodedata
from datetime import datetime, timezone
from typing import List, Optional
from urllib.parse import quote

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import servicios
from .modelos import CotizacionManual, ItemRequerimiento, Proveedor, Requerimiento, SolicitudCotizacion, Usuario

log = logging.getLogger("compras.cotizacion_wa")

ESTADOS_REQ = ("en_estudio", "estudio_listo")
# El enlace publico llama a la IA en cada mensaje: tope por conversacion.
MAX_MENSAJES_PROVEEDOR = 15


def _ahora_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _pesos(v: float) -> str:
    return f"${v:,.0f}".replace(",", ".")


def _msg(de: str, texto: str) -> dict:
    return {"de": de, "texto": texto, "en": _ahora_iso()}


def solo_digitos(numero: str) -> str:
    """Numero para wa.me: solo digitos y con indicativo. Colombia por defecto:
    "3046432398", "+57 304 643 2398", "573046432398" y "0057..." dan 573046432398."""
    d = re.sub(r"\D", "", numero or "")
    if d.startswith("00"):  # prefijo internacional marcado desde un fijo
        d = d[2:]
    if len(d) == 10 and d.startswith("3"):  # celular colombiano sin indicativo
        d = "57" + d
    return d


def normalizar_whatsapp(numero: str) -> str:
    """Como se guarda en el proveedor: "+573046432398". Vacio si no hay numero."""
    if not (numero or "").strip():
        return ""
    d = solo_digitos(numero)
    if len(d) < 11 or len(d) > 15:
        raise HTTPException(400, "El WhatsApp no parece válido. Use un celular de 10 dígitos (3xx…) o el número con indicativo.")
    return "+" + d


# ---------------------------------------------------------------------------
# Crear y enviar
# ---------------------------------------------------------------------------
def crear(db: Session, req: Requerimiento, prov: Proveedor, item_ids: list[int], canal: str,
          usuario: Usuario) -> SolicitudCotizacion:
    if req.estado not in ESTADOS_REQ:
        raise HTTPException(409, "Solo se piden cotizaciones mientras el requerimiento está en estudio")
    items = [i for i in req.items if not i.excluido and (not item_ids or i.id in item_ids)]
    if not items:
        raise HTTPException(400, "Elija al menos un ítem")
    from .empresas import datos as datos_empresa

    emp = datos_empresa(db, req.empresa)
    lineas = "\n".join(f"{n}. {i.descripcion} — {i.cantidad:g} {i.unidad.lower()}"
                       + (f" ({i.especificaciones})" if i.especificaciones else "")
                       for n, i in enumerate(items, start=1))
    # "KOBA COLOMBIA S.A.S. (Tiendas D1)" -> "Tiendas D1": el parentesis solo se usa si
    # lo de afuera es una razon social; "Fruver La Cosecha (prueba)" -> "Fruver La Cosecha".
    base, _, resto = prov.nombre.partition("(")
    comercial = resto.rstrip(") ").strip()
    razon_social = re.search(r"\b(S\.?A\.?S?|LTDA|E\.?U|S\.?C\.?A)\b\.?", base.upper())
    saludo = comercial if comercial and razon_social else base.strip()
    texto = (f"Hola, {saludo} 👋. Le escribe el agente de compras de "
             f"{emp['nombre']}. ¿Nos puede dar el precio de esto?\n\n{lineas}\n\n"
             "Por favor indíquenos el precio por unidad (por kilo, libra o unidad, según el caso), si lo tiene "
             "disponible y cuándo lo podría entregar. ¡Gracias!")
    sol = SolicitudCotizacion(
        requerimiento_id=req.id, proveedor_id=prov.id, token=secrets.token_urlsafe(18), canal=canal,
        items=[{"item_id": i.id, "descripcion": i.descripcion, "cantidad": i.cantidad, "unidad": i.unidad}
               for i in items],
        mensajes=[_msg("agente", texto)], creada_por_id=usuario.id,
    )
    db.add(sol)
    db.flush()
    servicios.registrar(db, "requerimiento", req.id, usuario, "cotizacion_whatsapp_pedida",
                        f"{prov.nombre}: {len(items)} ítem(s) por {canal}")
    return sol


def enlace_wa(sol: SolicitudCotizacion, prov: Proveedor, url_publica: str) -> str:
    """wa.me con el mensaje y el enlace para responder. Vacio si no hay numero."""
    numero = solo_digitos(prov.whatsapp or prov.telefono.split("/")[0])
    if len(numero) < 10:
        return ""
    texto = sol.mensajes[0]["texto"] + f"\n\nPuede responder aquí: {url_publica}"
    return f"https://wa.me/{numero}?text={quote(texto)}"


# ---------------------------------------------------------------------------
# Recibir la respuesta del proveedor
# ---------------------------------------------------------------------------
class PrecioExtraido(BaseModel):
    item_id: int
    precio: Optional[float] = Field(None, description="Pesos que dijo el proveedor por la presentacion")
    presentacion_cantidad: float = Field(1, description="Cuanto trae lo que cuesta ese precio: 20 si es 'sobre de 20 g', 1 si es 'el kilo'")
    presentacion_unidad: str = Field("", description="g, kg, lb, ml, l, unidad, atado, sobre, bolsa...")
    empaque: str = Field("", description="Nombre del empaque si lo dice: sobre, bolsa, caja, frasco, paquete")
    equivalencia_unidad_pedida: Optional[float] = Field(
        None, description="Solo si la presentacion no es una medida (caja, bolsa sin peso): cuantas unidades pedidas trae")
    disponible: Optional[bool] = Field(None, description="false solo si el proveedor DIJO que no tiene")
    observacion: str = ""


class RespuestaProveedor(BaseModel):
    precios: List[PrecioExtraido] = Field(default_factory=list)
    plazo_entrega: str = ""
    forma_pago: str = ""
    otra_informacion: str = ""


SISTEMA = """Lees el ÚLTIMO mensaje de un proveedor colombiano en una conversación de WhatsApp sobre una cotización.
Reglas:
- Incluye en "precios" SOLO los ítems de los que habla el último mensaje. Si no menciona un ítem, NO lo incluyas:
  callar no significa que no lo tenga.
- disponible = false solo si dice expresamente que no tiene, no le llega o está agotado. Si da precio, true.
- precio: el valor tal como lo dijo, en pesos. "3.500", "3500", "3,5 mil", "3 mil 500" = 3500; "4 mil" = 4000;
  "mil" = 1000. "Lukas"/"barras" son miles.
- presentacion_cantidad y presentacion_unidad: a qué corresponde ese precio. "a 3000 el kilo" → 1 kg;
  "sobres de 20gr a 300" → 20 g; "la libra a 1.800" → 1 lb; "el atado a mil" → 1 atado; "bolsa de 500 g" → 500 g.
  Si no dice nada, usa la unidad pedida del ítem con cantidad 1. empaque: "sobre", "bolsa", etc. si lo nombra.
- No conviertas unidades ni calcules totales: eso lo hace el sistema.
- Usa la conversación anterior solo para entender a qué ítem se refiere (p. ej. "el otro", "ese mismo").
Devuelve SOLO JSON con la forma pedida."""


# Medidas convertibles. Lo demas (atado, sobre, caja...) se compara por nombre.
_MASA = {"g": 1, "gr": 1, "grs": 1, "gramo": 1, "gramos": 1, "kg": 1000, "k": 1000, "kilo": 1000, "kilos": 1000,
         "kilogramo": 1000, "kilogramos": 1000, "lb": 453.6, "lbs": 453.6, "libra": 453.6, "libras": 453.6,
         "onza": 28.35, "onzas": 28.35, "oz": 28.35, "arroba": 11340, "arrobas": 11340}
_VOLUMEN = {"ml": 1, "cc": 1, "mililitro": 1, "mililitros": 1, "l": 1000, "lt": 1000, "lts": 1000, "litro": 1000,
            "litros": 1000, "galon": 3785, "galones": 3785}
_UNIDAD = {"und", "un", "unidad", "unidades", "u", "pieza", "piezas"}


def _medida(unidad: str) -> tuple[str, float] | None:
    u = _ascii(unidad).strip().rstrip(".")
    if u in _MASA:
        return "masa", _MASA[u]
    if u in _VOLUMEN:
        return "volumen", _VOLUMEN[u]
    return None


def _misma_unidad(a: str, b: str) -> bool:
    a, b = _ascii(a).strip().rstrip("s"), _ascii(b).strip().rstrip("s")
    return a == b or (a in _UNIDAD and b in _UNIDAD) or (not a and b in _UNIDAD)


def convertir(p: PrecioExtraido, unidad_pedida: str) -> tuple[float | None, bool]:
    """Cuantas unidades pedidas trae la presentacion del precio, y si es a granel.

    A granel ("el kilo", "la libra"): se puede comprar la cantidad exacta, asi que el
    precio se pasa a la unidad pedida. Empacado ("sobre de 20 g"): se compran
    presentaciones enteras. None si no se pudo convertir."""
    cant = p.presentacion_cantidad or 1
    pres, ped = _medida(p.presentacion_unidad), _medida(unidad_pedida)
    if pres and ped and pres[0] == ped[0]:
        return cant * pres[1] / ped[1], cant == 1
    if _misma_unidad(p.presentacion_unidad, unidad_pedida):
        return cant, False
    if p.equivalencia_unidad_pedida:
        return p.equivalencia_unidad_pedida, False
    return None, False


def _extraer_con_ia(sol: SolicitudCotizacion, texto: str, previas: dict) -> RespuestaProveedor | None:
    from agente_compras.llm import CadenaLLM

    llm = CadenaLLM()
    if not llm.hay_modelo:
        return None
    pedidos = "\n".join(
        f"- item_id {i['item_id']}: {i['descripcion']} (pedido: {i['cantidad']:g} {i['unidad']})"
        + (f" — ya cotizado a {_pesos(previas[i['item_id']].precio_unitario)}" if i["item_id"] in previas else "")
        + (" — dijo que no tiene" if i.get("sin_stock") else "")
        for i in sol.items)
    historia = "\n".join(f"{'Agente' if m['de'] == 'agente' else 'Proveedor'}: {m['texto'][:600]}"
                         for m in (sol.mensajes or [])[-7:-1])
    try:
        return llm.json(sistema=SISTEMA, esquema=RespuestaProveedor, usuario=(
            f"Ítems de la cotización:\n{pedidos}\n\nConversación anterior:\n{historia or '(ninguna)'}\n\n"
            f"ÚLTIMO mensaje del proveedor:\n{texto}"))
    except Exception as exc:
        log.warning("No se pudo extraer con IA: %s", exc)
        return None


def _ascii(t: str) -> str:
    return unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()


_NUM = re.compile(r"(\d{1,3}(?:[.,]\d{3})+|\d{1,7})(?:\s*(mil))?|\b(mil)\b")
_PRES = re.compile(r"(\d+(?:[.,]\d+)?)\s*(gramos|grs|gr|g|kilos?|kg|libras?|lbs?|ml|litros?|lt)\b")
_POR = re.compile(r"\b(?:el|la|por|x)\s+(kilo|libra|gramo|litro|atado|unidad|und)\b")


def _extraer_basico(items: list[dict], texto: str) -> RespuestaProveedor:
    """Sin IA: parte la respuesta en fragmentos (renglones, comas, "y") y en el
    fragmento que nombra cada item busca precio, presentacion o un "no hay"."""
    precios = []
    trozos = [_ascii(t) for t in re.split(r"[\n;,]+|\s+y\s+", texto) if t.strip()]
    for it in items:
        clave = next((p for p in _ascii(it["descripcion"]).split() if len(p) > 3), "")
        for t in trozos:
            if not clave or clave not in t:
                continue
            resto = t[t.index(clave):]
            if re.search(r"\bno (hay|tengo|me lleg|tenemos)|agotad", resto):
                precios.append(PrecioExtraido(item_id=it["item_id"], disponible=False))
                break
            pres = _PRES.search(resto)
            sin_pres = _PRES.sub(" ", resto)  # para no confundir "20 gr" con el precio
            valores = []
            for m in _NUM.finditer(sin_pres):
                v = 1000.0 if m.group(3) else float(m.group(1).replace(".", "").replace(",", "")) * (1000 if m.group(2) else 1)
                valores.append(v)
            valores = [v for v in valores if v >= 50]
            if valores:
                por = _POR.search(resto)
                precios.append(PrecioExtraido(
                    item_id=it["item_id"], precio=max(valores), disponible=True,
                    empaque=next((e for e in ("sobre", "bolsa", "caja", "paquete", "frasco") if e in resto), ""),
                    presentacion_cantidad=float(pres.group(1).replace(",", ".")) if pres else 1,
                    presentacion_unidad=pres.group(2) if pres else (por.group(1) if por else it["unidad"])))
            break
    return RespuestaProveedor(precios=precios)


def _describir(item: dict, p: PrecioExtraido, factor: float, granel: bool) -> tuple[str, float]:
    """Texto para el proveedor y costo total del item."""
    import math

    unidad = item["unidad"].lower()
    if granel:
        por_unidad = p.precio / factor
        dijo = f" ({_pesos(p.precio)} por {p.presentacion_unidad})" if abs(factor - 1) > 1e-6 else ""
        return f"{_pesos(por_unidad)} por {unidad}{dijo}", por_unidad * item["cantidad"]
    n = math.ceil(item["cantidad"] / factor - 1e-9)
    pres = f"{p.presentacion_cantidad:g} {p.presentacion_unidad}".strip()
    nombre = (p.empaque.strip().rstrip("s") or "presentación") if _medida(p.presentacion_unidad) \
        else (p.presentacion_unidad or "unidad")
    if _misma_unidad(p.presentacion_unidad, unidad) and p.presentacion_cantidad == 1:
        return f"{_pesos(p.precio)} por {unidad}", p.precio * n
    plural = nombre if n == 1 or nombre.endswith("s") else nombre + ("es" if nombre[-1] in "nrld" else "s")
    return (f"{nombre} de {pres} a {_pesos(p.precio)} → para {item['cantidad']:g} {unidad} se necesitan {n} "
            f"{plural} ({_pesos(p.precio * n)})"), p.precio * n


def recibir(db: Session, sol: SolicitudCotizacion, texto: str, canal: str = "simulado") -> dict:
    """Guarda lo que escribio el proveedor, registra los precios y contesta."""
    texto = texto.strip()[:3000]
    if not texto:
        raise HTTPException(400, "Mensaje vacío")
    if sol.estado == "cerrada":
        raise HTTPException(409, "Esta solicitud de cotización ya se cerró")
    if sum(1 for m in sol.mensajes or [] if m.get("de") == "proveedor") >= MAX_MENSAJES_PROVEEDOR:
        raise HTTPException(429, "Esta conversación llegó al límite de mensajes. Comuníquese por teléfono.")
    req = db.get(Requerimiento, sol.requerimiento_id)
    prov = db.get(Proveedor, sol.proveedor_id)
    sol.mensajes = list(sol.mensajes or []) + [_msg("proveedor", texto)]
    if req is None or req.estado not in ESTADOS_REQ:
        respuesta = ("Gracias por responder. Este pedido ya se cerró, así que no registré los precios; "
                     "lo tendremos en cuenta para la próxima.")
        sol.estado = "cerrada"
        sol.mensajes = list(sol.mensajes) + [_msg("agente", respuesta)]
        return {"respuesta": respuesta, "registrados": 0}

    previas = {c.item_id: c for c in db.scalars(select(CotizacionManual).where(
        CotizacionManual.id.in_(sol.registradas or [-1])))}
    extraido = _extraer_con_ia(sol, texto, previas) or _extraer_basico(sol.items, texto)
    items = [dict(i) for i in sol.items]  # copia: el JSON se reasigna al final para que se guarde
    pedidos = {i["item_id"]: i for i in items}
    registrados, sin_stock, dudas = [], [], []
    for p in extraido.precios:
        it = pedidos.get(p.item_id)
        item = db.get(ItemRequerimiento, p.item_id) if it else None
        if item is None or item.requerimiento_id != req.id:
            continue
        if p.disponible is False and not p.precio:
            it["sin_stock"] = True
            sin_stock.append(it["descripcion"])
            continue
        if not p.precio or p.precio <= 0:
            continue
        factor, granel = convertir(p, it["unidad"])
        if not factor:
            dudas.append(f"{it['descripcion']} (dio el precio por {p.presentacion_unidad or 'otra unidad'}; "
                         f"¿cuánto trae en {it['unidad'].lower()}?)")
            continue
        it.pop("sin_stock", None)
        texto_precio, total = _describir(it, p, factor, granel)
        obs = "; ".join(x for x in (
            f"Presentación: {p.presentacion_cantidad:g} {p.presentacion_unidad}" if not granel else "",
            p.observacion, extraido.otra_informacion) if x)
        c = previas.get(item.id)
        if c is None:
            c = CotizacionManual(requerimiento_id=req.id, item_id=item.id, proveedor_id=prov.id,
                                 proveedor_nombre=prov.nombre, creado_por_id=sol.creada_por_id or req.solicitante_id)
            db.add(c)
        c.descripcion = f"{item.descripcion} (cotización por WhatsApp)"
        # A granel: precio por unidad pedida. Empacado: precio de la presentacion y
        # cuantas unidades pedidas trae (asi el estudio calcula cuantas comprar).
        c.precio_unitario = round(p.precio / factor) if granel else p.precio
        c.unidades_paquete = 1 if granel else factor
        c.incluye_iva = True
        c.plazo_entrega = extraido.plazo_entrega[:120] or c.plazo_entrega
        c.forma_pago = (extraido.forma_pago or prov.convenio or "")[:120]
        c.vigencia = "Precio del día"
        c.observaciones = obs[:1000]
        db.flush()
        previas[item.id] = c
        registrados.append((it, texto_precio, total))
    sol.items = items
    sol.registradas = sorted({c.id for c in previas.values()})

    faltan = [i for i in items if i["item_id"] not in previas and not i.get("sin_stock")]
    partes = []
    if registrados:
        partes.append("¡Gracias! Registré:\n" + "\n".join(f"• {i['descripcion']}: {t}" for i, t, _ in registrados))
    if sin_stock:
        partes.append("Anoto que no tiene: " + ", ".join(sin_stock) + ".")
    if dudas:
        partes.append("Me falta un dato de: " + "; ".join(dudas))
    if not registrados and not sin_stock and not dudas:
        partes.append("Gracias. No logré identificar precios en su mensaje. ¿Me los puede enviar así?\n"
                      + "\n".join(f"{i['descripcion']}: $____ por {i['unidad'].lower()}" for i in faltan or items))
    elif faltan:
        partes.append("¿Y de esto tiene? " + ", ".join(f"{i['descripcion']} ({i['cantidad']:g} {i['unidad'].lower()})"
                                                       for i in faltan))
    if not faltan and not dudas:
        partes.append("Con esto queda completa la cotización. Si se aprueba la compra le confirmamos el pedido.")
    respuesta = "\n\n".join(partes)
    sol.mensajes = list(sol.mensajes) + [_msg("agente", respuesta)]
    sol.estado = "respondida" if not faltan and not dudas else "enviada"
    if registrados:
        servicios.registrar(db, "requerimiento", req.id, None, "cotizacion_whatsapp_recibida",
                            f"{prov.nombre}: " + "; ".join(f"{i['descripcion'][:40]} {t}" for i, t, _ in registrados))
        servicios.notificar(db, servicios.usuarios_con_rol(db, "financiera"),
                            f"{prov.nombre} respondió la cotización de {req.consecutivo}",
                            f"El agente registró {len(registrados)} precio(s) por WhatsApp.",
                            f"/requerimientos/{req.id}", tipo="exito")
    return {"respuesta": respuesta, "registrados": len(registrados)}


def vista(sol: SolicitudCotizacion, prov: Proveedor, url_publica: str) -> dict:
    return {"id": sol.id, "proveedor_id": prov.id, "proveedor": prov.nombre, "convenio": prov.convenio or "",
            "preferido": bool(prov.preferido), "whatsapp": prov.whatsapp or "", "canal": sol.canal,
            "estado": sol.estado, "items": sol.items or [], "mensajes": sol.mensajes or [],
            "registradas": sol.registradas or [], "enlace": url_publica,
            "enlace_whatsapp": enlace_wa(sol, prov, url_publica), "creado_en": sol.creado_en.isoformat()}
