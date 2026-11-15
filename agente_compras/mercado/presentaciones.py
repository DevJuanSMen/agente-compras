"""Cuantas unidades del pedido trae cada producto, leido del titulo de la tienda.

La conversion la hace el codigo, no la IA: un error aqui cambia cuanto se paga.
Reglas:
- Pedido por medida (kg, litro, metro): se necesita saber cuanto trae el producto.
  "Cebolla x 500 g" son 0,5 kg. "Cebolla 1 und" NO se puede comparar contra kilos
  y queda como no comparable, sin inventar un peso.
- Pedido por conteo (unidad, par, caja, rollo...): manda lo que el titulo diga
  explicitamente. Un "x 12" suelto puede ser un modelo (Impresora X 200), asi que
  ese caso se le deja a la clasificacion de la IA.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

MASA = {"mg": .001, "g": 1, "gr": 1, "grs": 1, "gramo": 1, "gramos": 1, "kg": 1000, "kgs": 1000, "kilo": 1000,
        "kilos": 1000, "kilogramo": 1000, "kilogramos": 1000, "lb": 453.6, "lbs": 453.6, "libra": 453.6,
        "libras": 453.6, "oz": 28.35, "onza": 28.35, "onzas": 28.35, "arroba": 11340, "arrobas": 11340}
VOLUMEN = {"ml": 1, "mililitro": 1, "mililitros": 1, "cc": 1, "l": 1000, "lt": 1000, "lts": 1000, "ltr": 1000,
           "ltrs": 1000, "litro": 1000, "litros": 1000, "gal": 3785, "gl": 3785, "gls": 3785, "galon": 3785, "galones": 3785, "cunete": 18925, "cunetes": 18925}
# "mm" no: casi siempre es un calibre o un diametro, no el largo del producto.
LONGITUD = {"cm": 1, "m": 100, "mt": 100, "mts": 100, "metro": 100, "metros": 100}
_MEDIDAS = {**{k: ("masa", v) for k, v in MASA.items()}, **{k: ("volumen", v) for k, v in VOLUMEN.items()},
            **{k: ("longitud", v) for k, v in LONGITUD.items()}}

# Unidades pequenas: "1.000 g" son mil gramos, pero "1.5 kg" es kilo y medio.
_PEQUENAS = {"mg", "g", "gr", "grs", "gramo", "gramos", "ml", "mililitro", "mililitros", "cc", "cm"}

_ETIQUETAS = {
    "und": "und", "unds": "und", "unid": "und", "unidad": "und", "unidades": "und", "ud": "und", "uds": "und",
    "u": "und", "pieza": "und", "piezas": "und", "pza": "und", "pzas": "und",
    "par": "par", "pares": "par", "rollo": "rollo", "rollos": "rollo", "resma": "resma", "resmas": "resma",
    "caja": "caja", "cajas": "caja", "paq": "paq", "paquete": "paq", "paquetes": "paq", "bolsa": "bolsa",
    "bolsas": "bolsa", "sobre": "sobre", "sobres": "sobre", "docena": "docena", "docenas": "docena",
    "kit": "kit", "kits": "kit", "juego": "juego", "juegos": "juego", "bulto": "bulto", "bultos": "bulto",
    "hoja": "hoja", "hojas": "hoja", "botella": "und", "botellas": "und", "lata": "und", "latas": "und",
    "tarro": "und", "tarros": "und", "frasco": "und", "frascos": "und",
}
_CONTENEDORES = {"caja", "paq", "resma", "rollo", "kit", "juego", "bolsa", "bulto", "sobre"}

_NUM = r"\d+/\d+|\d+(?:[.,]\d+)?"
_U = "|".join(sorted(map(re.escape, _MEDIDAS), key=len, reverse=True))
_E = "|".join(sorted(map(re.escape, _ETIQUETAS), key=len, reverse=True))
_ANTES = r"(?<![\d.,/])"


def _plano(texto: str) -> str:
    """Minusculas y sin tildes. Quita lo que parece medida pero no lo es."""
    t = unicodedata.normalize("NFD", texto or "").encode("ascii", "ignore").decode().lower()
    t = re.sub(r"\d+\s*(?:g|gr|grs)\s*/\s*m2?\b", " ", t)  # gramaje del papel
    t = re.sub(rf"(?:{_NUM})\s*(?:cm|mm|pulg|pulgadas|\")?\s*[x*]\s*(?:{_NUM})\s*(?:cm|mm|pulg|pulgadas|\")", " ", t)  # 60x40 cm
    return re.sub(r"\b3m\b", " ", t)  # la marca, no tres metros


def _numero(s: str, unidad: str = "") -> float:
    if "/" in s:
        a, b = s.split("/")
        return float(a) / float(b) if float(b) else 0
    m = re.fullmatch(r"(\d+)[.,](\d{3})", s)
    if m and unidad in _PEQUENAS:  # 1.000 g
        return float(m.group(1) + m.group(2))
    return float(s.replace(",", "."))


def _bonito(v: float) -> str:
    return f"{v:g}".replace(".", ",")


@dataclass
class Presentacion:
    dimension: str = ""  # masa | volumen | longitud
    medida: float = 0  # lo que trae UNA pieza, en la unidad base de la dimension
    medida_texto: str = ""  # "500 ml"
    piezas: int = 1  # multiempaque cuando hay medida: 6 x 500 ml
    conteos: dict[str, float] = field(default_factory=dict)  # explicitos: {"rollo": 12}
    empaque: int = 0  # "caja x 100", "pack de 6"
    generico: int = 0  # "x 12" suelto: puede ser un modelo
    es_par: bool = False  # dice "par" sin numero

    @property
    def total(self) -> float:
        return self.medida * self.piezas

    @property
    def texto(self) -> str:
        if self.medida_texto:
            return f"{self.piezas} x {self.medida_texto}" if self.piezas > 1 else self.medida_texto
        for etiqueta, n in self.conteos.items():
            if etiqueta != "hoja" and n > 1:
                return f"x {n:g} {etiqueta}"
        if self.conteos.get("hoja"):
            return f"{self.conteos['hoja']:g} hojas"
        if self.empaque:
            return f"x {self.empaque}"
        return "par" if self.es_par else ""

    def unidades_sueltas(self) -> int | float:
        """Cuantas piezas trae, si lo dice explicitamente (0 si no)."""
        for etiqueta in ("und", "sobre", "bolsa", "paq", "caja"):
            if self.conteos.get(etiqueta, 0) > 1:
                return self.conteos[etiqueta]
        return self.empaque


def _sigue_unidad(t: str, fin: int) -> bool:
    return bool(re.match(rf"\s*(?:{_U}|mm|pulg|pulgadas|\"|gb|tb|w|v)\b", t[fin:]))


def leer(titulo: str, medida_tienda: str = "") -> Presentacion:
    t = _plano(titulo)
    p = Presentacion()

    # --- Medida
    multi = re.search(rf"{_ANTES}(\d{{1,3}})\s*x\s*({_NUM})\s*({_U})\b", t)
    if not multi:
        multi = re.search(rf"{_ANTES}(\d{{1,3}})\s*(?:{_E})\s*(?:de|x)\s*({_NUM})\s*({_U})\b", t)
    if multi:
        p.piezas = int(multi.group(1))
        _poner_medida(p, _numero(multi.group(2), multi.group(3)), multi.group(3))
    else:
        halladas = [(_numero(m.group(1), m.group(2)), m.group(2))
                    for m in re.finditer(rf"{_ANTES}({_NUM})\s*({_U})\b(?!/)", t)]  # 062M/R es una referencia
        if halladas:
            # "2 m x 50 m": el largo es lo mayor. En lo demas manda la primera.
            largos = [h for h in halladas if h[1] in LONGITUD]
            if largos and len(largos) == len(halladas):
                _poner_medida(p, *max(largos, key=lambda h: h[0] * LONGITUD[h[1]]))
            else:
                _poner_medida(p, *halladas[0])
            atras = re.search(rf"(?:{_U})\s*x\s*(\d{{1,3}})(?![.,]\d)\b", t)
            if atras and not _sigue_unidad(t, atras.end()):
                p.piezas = int(atras.group(1))
    if not p.dimension:
        _medida_en_palabras(p, t)
    if not p.dimension and medida_tienda:  # VTEX: se vende por kg, por ejemplo
        tienda = leer(medida_tienda)
        p.dimension, p.medida, p.medida_texto = tienda.dimension, tienda.medida, tienda.medida_texto

    # --- Conteos
    for m in re.finditer(rf"{_ANTES}(\d{{1,4}})\s*({_E})\b", t):
        if multi and m.start() == multi.start():
            continue  # ya se conto: "6 botellas de 500 ml"
        etiqueta = _ETIQUETAS[m.group(2)]
        n = float(m.group(1))
        if etiqueta == "docena":
            etiqueta, n = "und", n * 12
        p.conteos.setdefault(etiqueta, n)
    if re.search(r"\bdocena\b", t) and "und" not in p.conteos:
        p.conteos["und"] = 12
    prefijo = re.match(r"\s*(\d{1,3})\s*x\s+[a-z]", t)  # "4 x Cebolla blanca"
    if prefijo:
        p.conteos.setdefault("und", float(prefijo.group(1)))
    lleve = re.search(r"\blleve\s+(\d{1,3})\b", t)
    if lleve:
        p.conteos.setdefault("und", float(lleve.group(1)))
    for m in re.finditer(r"\b(?:six\s*pack|pack|paquete|paq|caja|bolsa|set|kit|juego|estuche|combo|empaque|bulto|display)"
                         r"\s*(?:de|x|por)?\s*(\d{1,4})(?![.,]\d)\b", t):
        if not _sigue_unidad(t, m.end()):
            p.empaque = int(m.group(1))
            break
    if not p.empaque:
        for m in re.finditer(r"\b(?:x|por)\s*(\d{1,4})(?![.,]\d)\b", t):
            previo = t[:m.start()].rstrip()[-1:]
            if previo.isdigit() or previo == '"' or _sigue_unidad(t, m.end()):
                continue  # medida ("2 x 12", "x 3 kg")
            if re.match(rf"\s*(?:{_E})\b", t[m.end():]):
                continue  # ya esta en conteos
            p.generico = int(m.group(1))
            break
    p.es_par = bool(re.search(r"\bpar\b", t))
    if p.piezas == 1 and p.dimension:  # "pack x 6 330 ml", "x 20 sobres de 10 g"
        n = p.unidades_sueltas() or p.generico
        if n and n > 1:
            p.piezas = int(n)
    return p


def _poner_medida(p: Presentacion, valor: float, unidad: str) -> None:
    p.dimension, base = _MEDIDAS[unidad]
    p.medida = valor * base
    p.medida_texto = f"{_bonito(valor)} {unidad}"


def _medida_en_palabras(p: Presentacion, t: str) -> None:
    """Sin numero: "galon", "x kg", "cuarto de galon", "media libra"."""
    if re.search(r"\bcuarto\s+de\s+galon\b", t) or re.search(r"\b1/4\s+de\s+galon\b", t):
        _poner_medida(p, .25, "galon")
        return
    m = re.search(r"\b(?:medio|media)\s+(kilo|libra|litro|galon|metro)\b", t)
    if m:
        _poner_medida(p, .5, m.group(1))
        return
    m = re.search(r"\b(?:x|por|el|la)\s+(kg|kilo|lb|libra|lt|litro|galon|mt|metro)\b", t) \
        or re.search(r"\b(galon|cunete|litro|kilo|libra|kilogramo|kg)\b", t)
    if m:
        _poner_medida(p, 1, m.group(1))


def _unidad_pedida(unidad: str) -> tuple[str, float] | None:
    u = _plano(unidad).strip().rstrip(".")
    return _MEDIDAS.get(u)


@dataclass
class Conversion:
    unidades: float | None  # None: el titulo no alcanza, decide la clasificacion de la IA
    comparable: bool
    texto: str


def convertir(unidad: str, pedido: str, titulo: str, medida_tienda: str = "") -> Conversion:
    """`unidad` y `pedido` (descripcion + especificaciones) son del requerimiento."""
    p = leer(titulo, medida_tienda)
    medida = _unidad_pedida(unidad)
    if medida:
        if p.dimension == medida[0] and p.total > 0:
            return Conversion(p.total / medida[1], True, p.texto)
        return Conversion(None, False, p.texto)  # no dice cuanto pesa o mide: no se inventa

    u = _ETIQUETAS.get(_plano(unidad).strip().rstrip("."), "")
    referencia = leer(pedido)
    if u == "und":
        # "Aceite 1 L" por unidades: lo que cuenta es el contenido.
        if referencia.dimension in ("masa", "volumen") and p.dimension == referencia.dimension and p.total > 0:
            return Conversion(p.total / referencia.total, True, p.texto)
        n = p.conteos.get("und") or p.conteos.get("par") or p.conteos.get("rollo") or p.unidades_sueltas()
        return Conversion(float(n) if n else None, True, p.texto)
    if u == "par":
        if p.conteos.get("par"):
            return Conversion(p.conteos["par"], True, p.texto)
        if p.es_par:
            return Conversion(1, True, p.texto)
        n = p.conteos.get("und") or p.unidades_sueltas() or p.generico
        return Conversion(n / 2 if n else None, True, p.texto)
    if u == "docena":
        n = p.conteos.get("und") or p.unidades_sueltas() or p.generico
        return Conversion(n / 12 if n else None, True, p.texto)
    if u in _CONTENEDORES:
        if p.conteos.get(u):
            return Conversion(p.conteos[u], True, p.texto)
        # "Guantes caja x 100" contra "Guantes x 50": se necesitan dos.
        trae, cabe = _piezas(p), _piezas(referencia)
        if trae and cabe:
            return Conversion(trae / cabe, True, p.texto)
    return Conversion(None, True, p.texto)


def _piezas(p: Presentacion) -> float:
    return p.conteos.get("hoja") or p.conteos.get("und") or p.empaque or p.generico or 0


def unidades_sin_ia(titulo: str) -> float:
    """Respaldo cuando no hay modelo: sin la IA se acepta tambien el "x 12" suelto."""
    p = leer(titulo)
    n = p.conteos.get("und") or p.unidades_sueltas() or p.generico
    return float(n) if n and n <= 1000 else 1.0
