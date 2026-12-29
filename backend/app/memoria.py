"""Memoria del agente: donde se compra cada cosa.

Se alimenta del historico de compras que entrega UPARSISTEM y de cada orden
que financiera aprueba. Cuando llega un item nuevo, el agente busca compras
parecidas y sabe a que proveedor ir; igual cotiza en la web, pero con esa
referencia: el proveedor habitual se recomienda salvo que haya otra opcion
verificada claramente mas barata.
"""
from __future__ import annotations

import math
import re
import unicodedata
from collections import defaultdict
from datetime import date
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.orm import Session

from agente_compras.extraccion import CompraHistorica
from agente_compras.mercado import fuentes as F
from agente_compras.mercado.modelos import EstudioItem, Oferta, Verificacion

from .modelos import MemoriaCompra, OrdenCompra, Proveedor

UMBRAL_SIMILITUD = 0.55

_VACIAS = set("""de del la las el los y o para con sin en por un una x und unidad unidades marca ref referencia
tipo color pack paquete caja cajas presentacion a al""".split())
_SINONIMOS = {"galon": "galon", "galones": "galon", "gl": "galon", "gal": "galon", "litros": "litro", "lt": "litro",
              "lts": "litro", "l": "litro", "kilos": "kg", "kilo": "kg", "kilogramo": "kg", "metros": "metro",
              "mts": "metro", "mt": "metro", "m": "metro", "pares": "par", "rollos": "rollo"}


def _ascii(t: str) -> str:
    return unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()


def fichas(texto: str) -> list[str]:
    """Palabras significativas, sin tildes ni plurales simples."""
    salida = []
    for p in re.findall(r"[a-z0-9]+", _ascii(texto)):
        p = _SINONIMOS.get(p, p)
        if p in _VACIAS or (len(p) < 2 and not p.isdigit()):
            continue
        if len(p) > 4 and p.endswith("es") and not p.isdigit():
            p = p[:-2]
        elif len(p) > 3 and p.endswith("s") and not p.isdigit():
            p = p[:-1]
        salida.append(p)
    return salida


def clave(texto: str) -> str:
    return " ".join(sorted(set(fichas(texto))))[:300]


def similitud(a: str, b: str) -> float:
    """Mezcla de Jaccard y contencion: "refrigerante verde galon" debe parecerse
    a "refrigerante para radiador verde 1 galon prestone"."""
    fa, fb = set(fichas(a)), set(fichas(b))
    # Los numeros sueltos (1, 4, 500) pesan poco: casi siempre son presentacion.
    pa = {f for f in fa if not f.isdigit()}
    pb = {f for f in fb if not f.isdigit()}
    if not pa or not pb:
        return 0.0
    comun = len(pa & pb)
    jaccard = comun / len(pa | pb)
    contencion = comun / min(len(pa), len(pb))
    return round(0.4 * jaccard + 0.6 * contencion, 3)


# ---------------------------------------------------------------------------
# Consulta
# ---------------------------------------------------------------------------
def sugerencia(db: Session, descripcion: str, especificaciones: str = "", clase_id: int | None = None,
               empresa: str | None = None) -> dict | None:
    """El proveedor al que iria el agente para este item, o None si no lo conoce.

    Con `empresa`, primero busca en lo que compro esa razon social; si nunca lo ha
    comprado, usa lo que compro la otra (comparten proveedores) y lo dice."""
    if empresa:
        propia = _sugerencia(db, descripcion, especificaciones, clase_id, empresa)
        if propia:
            return propia
        otra = _sugerencia(db, descripcion, especificaciones, clase_id, None)
        if otra:
            otra["de_otra_empresa"] = True
        return otra
    return _sugerencia(db, descripcion, especificaciones, clase_id, None)


def _sugerencia(db: Session, descripcion: str, especificaciones: str, clase_id: int | None,
                empresa: str | None) -> dict | None:
    texto = f"{descripcion} {especificaciones}".strip()
    candidatos: list[tuple[float, MemoriaCompra]] = []
    objetivo = set(fichas(texto))  # filtro rapido: al menos una palabra en comun
    if not objetivo:
        return None
    consulta = select(MemoriaCompra)
    if empresa:
        consulta = consulta.where(MemoriaCompra.empresa == empresa)
    for m in db.scalars(consulta):
        if not objetivo & set(m.clave.split()):
            continue
        # Las especificaciones ("uno por practica", "si no tiene") a veces solo
        # diluyen: se toma la mejor de las dos comparaciones.
        s = max(similitud(texto, m.descripcion), similitud(descripcion, m.descripcion))
        if m.clase_id and clase_id and m.clase_id == clase_id:
            s += 0.1  # lo que ya se compro para esta misma clase pesa mas
        if s >= UMBRAL_SIMILITUD:
            candidatos.append((min(s, 1.0), m))
    if not candidatos:
        return None
    por_proveedor: dict[str, list[tuple[float, MemoriaCompra]]] = defaultdict(list)
    for s, m in candidatos:
        por_proveedor[_ascii(m.proveedor_nombre).strip()].append((s, m))

    def peso(grupo):
        mejor = max(s for s, _ in grupo)
        fechas = [m.fecha for _, m in grupo if m.fecha]
        reciente = max(fechas) if fechas else date(2000, 1, 1)
        return (round(mejor, 1), len(grupo), reciente)

    grupo = max(por_proveedor.values(), key=peso)
    grupo.sort(key=lambda x: (x[1].fecha or date(2000, 1, 1), x[0]), reverse=True)
    s_max, ultima = max(grupo, key=lambda x: x[0])[0], grupo[0][1]
    return {
        "proveedor_nombre": ultima.proveedor_nombre, "proveedor_id": ultima.proveedor_id,
        "fuente": ultima.fuente, "url": ultima.url, "precio_unitario": ultima.precio_unitario,
        "unidad": ultima.unidad, "fecha": ultima.fecha.isoformat() if ultima.fecha else None,
        "descripcion": ultima.descripcion, "veces": len(grupo), "similitud": s_max,
        "origen": ultima.origen, "referencia": ultima.referencia, "empresa": ultima.empresa,
        "alternativas": sorted({g[0][1].proveedor_nombre for g in por_proveedor.values()} - {ultima.proveedor_nombre})[:3],
    }


# ---------------------------------------------------------------------------
# Aprendizaje
# ---------------------------------------------------------------------------
def fuente_de_proveedor(nombre: str, url: str = "") -> str:
    """Clave del catalogo si el proveedor es una tienda en linea conocida."""
    n = _ascii(nombre)
    dominio = urlparse(url).netloc.replace("www.", "") if url else ""
    from .flujo import RAZON_SOCIAL

    for f in F.CATALOGO:
        if f.tipo == "web":
            continue
        if dominio and f.dominio and f.dominio.replace("www.", "") in dominio:
            return f.clave
        if re.search(rf"\b{re.escape(_ascii(f.nombre))}\b", n):
            return f.clave
    for clave_f, razon in RAZON_SOCIAL.items():
        if _ascii(razon) in n and clave_f in F.POR_CLAVE:
            return clave_f
    if "sodimac" in n:
        return "homecenter"
    return ""


def buscar_proveedor(db: Session, nombre: str, nit: str = "") -> Proveedor | None:
    nit_limpio = re.sub(r"\D", "", nit or "")
    if nit_limpio:
        for p in db.scalars(select(Proveedor)):
            if p.identificacion and re.sub(r"\D", "", p.identificacion) in (nit_limpio, nit_limpio[:-1]):
                return p
    objetivo = clave(nombre)
    if len(objetivo) < 4:
        return None
    mejor, puntaje = None, 0.0
    for p in db.scalars(select(Proveedor).where(Proveedor.activo.is_(True))):
        s = similitud(nombre, p.nombre)
        if s > puntaje:
            mejor, puntaje = p, s
    return mejor if puntaje >= 0.75 else None


def empresa_de_texto(texto: str) -> str | None:
    """Razon social que dice el encabezado de un informe (nombre o NIT)."""
    from .empresas import PRINCIPAL

    t = _ascii(texto)
    if not t:
        return None
    if "uparsistemas" in t.replace(" ", ""):
        return "uparsistemas"
    if "901715627" in re.sub(r"\D", "", t) or "uparsistem" in t.replace(" ", ""):
        return PRINCIPAL
    return None


def digito_verificacion(nit: str) -> str:
    """DV de la DIAN (modulo 11) para un NIT o una cedula."""
    pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]
    digitos = re.sub(r"\D", "", nit or "")
    if not digitos or len(digitos) > len(pesos):
        return ""
    suma = sum(int(d) * pesos[i] for i, d in enumerate(reversed(digitos)))
    r = suma % 11
    return str(11 - r if r > 1 else r)


def importar(db: Session, compras: list[CompraHistorica], referencia: str = "", empresa: str | None = None,
             crear_proveedores: bool = False) -> dict:
    """Guarda compras viejas en la memoria. La empresa sale del encabezado del
    archivo (Siigo lo trae) y si no, de la que este activa. Con
    `crear_proveedores`, los terceros con NIT que no estan en el listado se crean
    (el NIT lo da la contabilidad, no se inventa)."""
    from .empresas import PRINCIPAL

    nuevas, omitidas = 0, 0
    creados: list[str] = []
    existentes = {(m.clave, _ascii(m.proveedor_nombre), m.fecha, m.precio_unitario, m.referencia, m.empresa)
                  for m in db.scalars(select(MemoriaCompra))}
    cache_prov: dict[str, Proveedor | None] = {}
    for c in compras:
        if not c.descripcion.strip() or not c.proveedor.strip():
            omitidas += 1
            continue
        k = f"{c.proveedor}|{c.nit}"
        if k not in cache_prov:
            prov = buscar_proveedor(db, c.proveedor, c.nit)
            if prov is None and crear_proveedores and re.sub(r"\D", "", c.nit or ""):
                nit = re.sub(r"\D", "", c.nit)
                prov = Proveedor(
                    nombre=c.proveedor.strip()[:200], tipo_identificacion="NIT" if len(nit) == 9 and nit[0] in "89"
                    else "Cédula de ciudadanía", identificacion=nit, dv=digito_verificacion(nit),
                    ciudad="Valledupar", recurrente=True, rubros=[],
                    notas=f"Creado desde el histórico de compras ({(c.referencia or referencia)[:80]}).")
                db.add(prov)
                db.flush()
                creados.append(prov.nombre)
            cache_prov[k] = prov
        prov = cache_prov[k]
        fecha = date.fromisoformat(c.fecha) if re.match(r"^\d{4}-\d{2}-\d{2}$", c.fecha or "") else None
        nombre = prov.nombre if prov else c.proveedor.strip()
        ref = (c.referencia or referencia)[:120]
        emp = empresa_de_texto(getattr(c, "empresa", "")) or empresa or PRINCIPAL
        firma = (clave(c.descripcion), _ascii(nombre), fecha, c.precio_unitario, ref, emp)
        if firma in existentes:
            omitidas += 1
            continue
        existentes.add(firma)
        db.add(MemoriaCompra(
            descripcion=c.descripcion.strip()[:1000], clave=firma[0], proveedor_id=prov.id if prov else None,
            proveedor_nombre=nombre[:200], fuente=fuente_de_proveedor(nombre, prov.sitio_web if prov else ""),
            precio_unitario=c.precio_unitario, unidad=(c.unidad or "UND")[:30], cantidad=c.cantidad, fecha=fecha,
            programa=c.programa[:200], origen="historico", referencia=ref, empresa=emp))
        nuevas += 1
    return {"nuevas": nuevas, "omitidas": omitidas, "proveedores_creados": creados}


def aprender_de_orden(db: Session, oc: OrdenCompra) -> int:
    """Al aprobarse una orden, cada linea queda en la memoria."""
    req = oc.requerimiento
    clase_id = None
    if req and req.curso_id:
        from .modelos import Curso

        curso = db.get(Curso, req.curso_id)
        clase_id = curso.clase_id if curso else None
    n = 0
    for l in oc.lineas:
        item = next((i for i in req.items if i.id == l.item_id), None) if req else None
        descripcion = item.descripcion if item else l.descripcion
        oferta = l.oferta or {}
        unidades = float(oferta.get("unidades_paquete") or 1)
        db.add(MemoriaCompra(
            descripcion=descripcion[:1000], clave=clave(descripcion), proveedor_id=oc.proveedor_id,
            proveedor_nombre=oc.proveedor_nombre[:200],
            fuente=oferta.get("fuente", "") if oferta.get("fuente") not in ("manual", "memoria", "web") else
            fuente_de_proveedor(oc.proveedor_nombre),
            url=(l.url_fuente or "")[:600], precio_unitario=l.vr_unitario / unidades if unidades else l.vr_unitario,
            unidad=item.unidad if item else "UND", cantidad=item.cantidad if item else l.cantidad,
            fecha=oc.fecha, clase_id=clase_id, programa=(item.programa if item else "")[:200],
            origen="compra", referencia=oc.numero, empresa=oc.empresa))
        n += 1
    return n


# ---------------------------------------------------------------------------
# Uso en el estudio de mercado
# ---------------------------------------------------------------------------
def preparar_opciones(sug: dict | None, opciones):
    """Pone primero la tienda del proveedor habitual en la busqueda."""
    if not sug:
        return opciones
    cambios: dict = {}
    if sug.get("fuente") and sug["fuente"] in F.POR_CLAVE:
        cambios["fuentes"] = [sug["fuente"]] + [f for f in opciones.fuentes if f != sug["fuente"]]
    elif sug.get("url"):
        dominio = urlparse(sug["url"]).netloc
        if dominio and dominio not in opciones.sitios_extra:
            cambios["sitios_extra"] = [dominio] + list(opciones.sitios_extra)
    return opciones.model_copy(update=cambios) if cambios else opciones


def aplicar(resultado: EstudioItem, sug: dict | None, umbral_pct: float) -> None:
    """Ajusta la recomendacion del estudio con lo que el agente recuerda."""
    if not sug:
        return
    nombre = sug["proveedor_nombre"]
    fecha = sug.get("fecha") or "sin fecha"
    validas = [o for o in resultado.ofertas if o.relevancia in ("exacto", "equivalente") and o.precio
               and o.disponible is not False and o.metodo != "buscador"]
    habitual: Oferta | None = None
    if sug.get("fuente"):
        propias = [o for o in validas if o.fuente == sug["fuente"]]
        if propias:
            habitual = max(propias, key=lambda o: o.puntaje)
    if habitual is None and not sug.get("fuente"):
        habitual = _oferta_historica(resultado, sug)
        if habitual is not None:
            resultado.ofertas.insert(0, habitual)

    rec = resultado.oferta(resultado.recomendada_id)
    quien = "UPARSISTEMAS" if sug.get("empresa") == "uparsistemas" else "UPARSISTEM"
    texto_hab = (f"Proveedor habitual de {quien} para este ítem: {nombre} "
                 f"({sug['veces']} compra(s) parecida(s), la última {fecha}).")
    if sug.get("de_otra_empresa"):
        texto_hab += " (Lo compró la otra razón social; esta no lo ha comprado antes.)"
    if habitual is None:
        resultado.alertas.insert(0, texto_hab + " Esta vez no se encontró ese producto en su tienda; "
                                 "se recomienda la mejor opción verificada.")
        return
    if habitual.metodo == "historico" and not habitual.precio:
        resultado.alertas.insert(0, texto_hab + " No hay precio de la última compra: pedirle cotización.")
        if rec is None:
            resultado.recomendada_id = habitual.id
        return
    if rec and rec.id != habitual.id and rec.precio_unitario and habitual.precio_unitario and \
            habitual.precio_unitario > rec.precio_unitario * (1 + umbral_pct / 100):
        diferencia = (habitual.precio_unitario / rec.precio_unitario - 1) * 100
        resultado.alertas.insert(0, texto_hab + f" Esta vez {rec.tienda} está {diferencia:.0f} % más barato "
                                 "y se recomienda en su lugar.")
        return
    resultado.recomendada_id = habitual.id
    resultado.justificacion = (texto_hab + " " + (resultado.justificacion or "")).strip()
    if habitual.metodo == "historico":
        resultado.alertas.insert(0, "El precio es el de la última compra al proveedor habitual: confirmarlo "
                                 "al comprar.")


def _oferta_historica(resultado: EstudioItem, sug: dict) -> Oferta | None:
    item = resultado.item
    precio = sug.get("precio_unitario")
    cantidad = max(item.cantidad, 1)
    o = Oferta(
        fuente="memoria", tienda=sug["proveedor_nombre"], titulo=sug["descripcion"][:200],
        url=sug.get("url") or "", sku=f"prov-{sug['proveedor_id']}" if sug.get("proveedor_id") else "",
        precio=precio, metodo="historico", relevancia="exacto", disponible=True,
        motivo="Proveedor habitual según el histórico de compras",
        unidades_paquete=1, precio_unitario=precio, paquetes_necesarios=math.ceil(cantidad),
        costo_total=(precio * math.ceil(cantidad)) if precio else None,
        notas=[f"Última compra: {sug.get('fecha') or 'sin fecha'}"
               + (f" a ${precio:,.0f} c/u".replace(",", ".") if precio else "")
               + (f" ({sug['referencia']})" if sug.get("referencia") else "")],
    )
    o.verificacion = Verificacion(ok=bool(precio), precio_pagina=precio, metodo="historico",
                                  detalle="Precio de la última compra (proveedor sin tienda en línea)")
    o.puntaje = 1.0
    return o


# ---------------------------------------------------------------------------
# Que vende cada proveedor (rubros a partir de lo que se le ha comprado)
# ---------------------------------------------------------------------------
# Complementa las palabras del estudio de mercado con lo que aparece en Siigo.
_RUBROS_EXTRA = {
    "cocina": ("albahaca", "arracacha", "berenjena", "brocoli", "cebollin", "cogollito", "espinaca", "fresa",
               "hierba buena", "kiwi", "manzana", "pera", "pina", "uchuva", "aji", "apio", "arandano", "tabasco",
               "nacho", "crema de leche", "guayaba", "guineo", "hielo", "jengibre", "lechuga", "menta", "mora",
               "paprika", "perejil", "maracuya", "vijao", "romero", "semilla", "tomillo", "aceituna", "alcaparra",
               "champinon", "jamon", "langostino", "mayonesa", "panko", "parmesano", "pasta", "penne", "peperoni",
               "pizza", "quesillo", "salami", "salchicha", "suero", "tocineta", "tocino", "vino", "almeja",
               "calamar", "camaron", "carvina", "corvina", "mejillon", "marisco", "palmito", "pulpo", "salmon",
               "tilapia", "bocadillo", "bunuelo", "capacillo", "cereza", "chocolate", "durazno", "fecula",
               "gelatina", "levadura", "margarina", "merengue", "pan ", "pan de", "polvo para hornear", "relleno",
               "topping", "uvas pasas", "hojaldre", "masa", "trigo", "yogurt", "chivo", "costilla", "emparejadura",
               "panceta", "pechuga", "punta gorda", "tripa", "azafran", "leche", "oleoflor", "pimenton", "papa",
               "repostería", "reposteria", "manga pastelera", "brandy", "campari", "cerveza", "coctail", "whisky",
               "whiskey", "licor", "baileys", "ginebra", "tequila", "tonica", "soda", "gaseosa", "sirope",
               "mostaza", "esencia", "dagusto", "cerdo", "carne", "pescado"),
    "electricidad": ("alambre", "awg", "bloque distribucion", "bombillo", "cable", "caja tipo rawell", "cofre",
                     "conector", "prensa cable", "pulsador", "terminal", "bornera", "conduleta", "fusible", "riel",
                     "temporizador", "relay", "rele", "suiche", "termico", "termofusible", "bimetalico", "sensor",
                     "taimer", "bateria", "broche", "solar", "resistencia", "cinta aislante", "motor"),
    "ferreteria": ("tornillo", "tuerca", "arandela", "varilla", "platina", "segueta", "soldadura", "hidrosolda",
                   "chazo", "grapa", "drywall", "curva", "dobladora", "amarre plastico", "pie de amigo",
                   "nivelador", "nylon", "rubatex", "vinilo", "r134", "butano", "aceite sintetico", "filtro"),
    "salud": ("mascarilla", "protector auditivo", "tapaoido", "tapabocas", "guante"),
    "hogar": ("papel aluminio", "papel pelicula", "toalla cocina", "bolsa reutilizable", "copa", "vaso de cristal",
              "contenedor", "base circular", "palos de pincho"),
}


def rubro_de_producto(descripcion: str) -> str:
    from agente_compras.mercado.estudio import _rubro_por_palabras

    t = f" {_ascii(descripcion)} "
    for rubro, palabras in _RUBROS_EXTRA.items():
        if any(p in t for p in palabras):
            return rubro
    return _rubro_por_palabras(t)


def asignar_rubros(db: Session, minimo_pct: float = 15) -> list[dict]:
    """A cada proveedor del historico le agrega los rubros que suman al menos el
    `minimo_pct` % de sus productos distintos (o 3 productos). No quita rubros que
    financiera haya puesto a mano."""
    productos: dict[int, dict[str, str]] = defaultdict(dict)
    for m in db.scalars(select(MemoriaCompra).where(MemoriaCompra.proveedor_id.is_not(None))):
        productos[m.proveedor_id][m.clave] = m.descripcion
    cambios = []
    for pid, claves in productos.items():
        prov = db.get(Proveedor, pid)
        if prov is None or not claves:
            continue
        conteo: dict[str, int] = defaultdict(int)
        for descripcion in claves.values():
            conteo[rubro_de_producto(descripcion)] += 1
        nuevos = [r for r, n in sorted(conteo.items(), key=lambda x: -x[1])
                  if r != "general" and (n * 100 / len(claves) >= minimo_pct or n >= 3)]
        actuales = list(prov.rubros or [])
        agregar = [r for r in nuevos if r not in actuales]
        if not actuales and not nuevos:
            agregar = ["general"]
        if agregar:
            prov.rubros = actuales + agregar
            cambios.append({"proveedor": prov.nombre, "rubros": prov.rubros})
    return cambios


def productos_de_proveedor(db: Session, proveedor_id: int, empresa: str | None = None) -> list[dict]:
    """Lo que se le ha comprado a un proveedor, agrupado por producto."""
    consulta = select(MemoriaCompra).where(MemoriaCompra.proveedor_id == proveedor_id)
    if empresa:
        consulta = consulta.where(MemoriaCompra.empresa == empresa)
    grupos: dict[str, dict] = {}
    for m in db.scalars(consulta):
        g = grupos.setdefault(m.clave, {"descripcion": m.descripcion, "veces": 0, "cantidad": 0.0, "precios": [],
                                        "unidad": m.unidad, "empresas": set(), "ultima": None})
        g["veces"] += 1
        g["cantidad"] += m.cantidad or 0
        if m.precio_unitario:
            g["precios"].append(m.precio_unitario)
        g["empresas"].add(m.empresa)
        if m.fecha and (g["ultima"] is None or m.fecha > g["ultima"]):
            g["ultima"] = m.fecha
    salida = []
    for g in grupos.values():
        precios = g.pop("precios")
        salida.append({**g, "empresas": sorted(g["empresas"]), "ultima": g["ultima"].isoformat() if g["ultima"] else None,
                       "precio_min": min(precios) if precios else None, "precio_max": max(precios) if precios else None,
                       "precio_prom": sum(precios) / len(precios) if precios else None,
                       "rubro": rubro_de_producto(g["descripcion"])})
    salida.sort(key=lambda x: (-x["veces"], x["descripcion"]))
    return salida
