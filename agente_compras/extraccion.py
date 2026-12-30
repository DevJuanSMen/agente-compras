"""Lectura de documentos: guias de clase, requerimientos y compras historicas.

Primero se saca el texto del archivo (PDF, Excel, Word, CSV). Si un PDF no
trae texto (escaneado), se le entrega el PDF completo a Gemini, que lo lee
como imagen. La IA solo estructura lo que dice el documento: no inventa
cantidades; si el documento no las trae, lo marca.
"""
from __future__ import annotations

import csv
import io
import re
from typing import Callable, List, Literal, Optional

from pydantic import BaseModel, Field

from . import config
from .llm import CadenaLLM

Progreso = Callable[[str], None]
MAX_TEXTO = 60_000  # caracteres que se le pasan a la IA por documento
MIN_TEXTO_UTIL = 120  # menos que esto en un PDF = probablemente escaneado


def _nada(_: str) -> None:
    return None


# ---------------------------------------------------------------------------
# Esquemas de salida
# ---------------------------------------------------------------------------
class MaterialExtraido(BaseModel):
    descripcion: str = Field(description="Nombre del material como se compraria en una tienda")
    especificaciones: str = Field("", description="Referencia, medida, norma, marca o presentacion")
    unidad: str = Field("UND", description="Unidad EXACTA del documento: G, KG, ML, LITRO, CM, METRO, "
                                           "UND, GALON, PAR, CAJA, PAQ, ROLLO, KIT. No la cambies por otra.")
    por_estudiante: Optional[float] = Field(
        None, description="Cantidad EXACTA que consume UN estudiante (en cocina, un plato = un estudiante), "
                          "con la misma unidad y el mismo numero del documento. null si el documento no lo dice")
    cantidad_documento: Optional[float] = Field(None, description="Cantidad tal como aparece en el documento")
    base_documento: Literal["estudiante", "grupo", "curso", "desconocida"] = Field(
        "desconocida", description="A que se refiere la cantidad del documento")
    tamano_grupo: Optional[int] = Field(None, description="Si la cantidad es por grupo: estudiantes por grupo")
    actividad: str = Field("", description="Practica o tema de la guia donde se usa")
    consumible: bool = Field(True, description="false si es herramienta o equipo que se reutiliza cada semestre")


class GuiaExtraida(BaseModel):
    clase: str = ""
    programa: str = ""
    resumen: str = Field("", description="Una o dos frases de que trata la guia")
    estudiantes_referencia: Optional[int] = Field(None, description="Numero de estudiantes si la guia lo menciona")
    materiales: List[MaterialExtraido] = Field(default_factory=list)


class ItemExtraido(BaseModel):
    cantidad: float = 1
    unidad: str = "UND"
    descripcion: str
    especificaciones: str = ""
    marca_preferida: str = ""
    programa: str = ""
    observaciones: str = ""


class RequerimientoExtraido(BaseModel):
    nombre_cargo: str = ""
    destino: str = ""
    area: str = ""
    justificacion: str = ""
    fecha_requerida: str = Field("", description="AAAA-MM-DD o vacio")
    items: List[ItemExtraido] = Field(default_factory=list)


class CompraHistorica(BaseModel):
    fecha: str = Field("", description="AAAA-MM-DD o vacio")
    descripcion: str
    cantidad: Optional[float] = None
    unidad: str = "UND"
    precio_unitario: Optional[float] = Field(None, description="Valor unitario en pesos, sin separadores")
    proveedor: str = ""
    nit: str = ""
    programa: str = Field("", description="Programa, clase o laboratorio para el que se compro")
    referencia: str = Field("", description="Numero de orden de compra o factura")
    # Razon social que compro, si el archivo lo dice (encabezado de los informes de Siigo).
    empresa: str = ""
    codigo: str = ""


class HistoricoExtraido(BaseModel):
    compras: List[CompraHistorica] = Field(default_factory=list)


class PresentacionItem(BaseModel):
    producto: str = Field(description="Nombre del producto, como se compra (ej: 'Aceite de oliva')")
    etiqueta: str = Field("", description="Tipo de empaque: Frasco, Bolsa, Botella, Caja, Paquete, Galon...")
    contenido: Optional[float] = Field(None, description="Cuanto trae el empaque, solo el numero (500, 1, 100)")
    unidad: str = Field("", description="Unidad del contenido tal como aparece: G, KG, ML, LITRO, CM, METRO, UND")
    precio: Optional[float] = Field(None, description="Precio del empaque en pesos, sin separadores de miles. null si no hay")


class PresentacionesExtraidas(BaseModel):
    presentaciones: List[PresentacionItem] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Texto de cada tipo de archivo
# ---------------------------------------------------------------------------
def extension(nombre: str) -> str:
    return ("." + nombre.rsplit(".", 1)[-1].lower()) if "." in nombre else ""


def texto_de_archivo(datos: bytes, nombre: str) -> str:
    ext = extension(nombre)
    if ext == ".pdf":
        import fitz

        with fitz.open(stream=datos, filetype="pdf") as doc:
            return "\n\n".join(f"--- Pagina {n + 1} ---\n{p.get_text()}" for n, p in enumerate(doc))
    if ext in (".xlsx", ".xlsm"):
        return "\n\n".join(f"--- Hoja {t} ---\n" + "\n".join(" | ".join(f) for f in filas)
                           for t, filas in filas_excel(datos).items())
    if ext == ".csv":
        return "\n".join(" | ".join(f) for f in filas_csv(datos))
    if ext == ".docx":
        import docx

        d = docx.Document(io.BytesIO(datos))
        partes = [p.text for p in d.paragraphs if p.text.strip()]
        for tabla in d.tables:
            for fila in tabla.rows:
                partes.append(" | ".join(c.text.strip() for c in fila.cells))
        return "\n".join(partes)
    if ext in (".txt", ".md"):
        return datos.decode("utf-8", errors="replace")
    raise ValueError(f"No se puede leer archivos {ext or 'sin extension'}. Use PDF, Excel, Word o CSV.")


def filas_excel(datos: bytes) -> dict[str, list[list[str]]]:
    import openpyxl

    wb = openpyxl.load_workbook(io.BytesIO(datos), data_only=True, read_only=True)
    salida: dict[str, list[list[str]]] = {}
    for ws in wb.worksheets:
        filas: list[list[str]] = []
        vacias = 0
        for fila in ws.iter_rows(values_only=True):
            celdas = [_celda(c) for c in fila]
            while celdas and not celdas[-1]:
                celdas.pop()
            if not any(celdas):
                vacias += 1
                if vacias > 50:  # formatos con 1 048 576 filas "usadas"
                    break
                continue
            vacias = 0
            filas.append(celdas)
        if filas:
            salida[ws.title] = filas
    return salida


def filas_csv(datos: bytes) -> list[list[str]]:
    texto = datos.decode("utf-8-sig", errors="replace")
    try:
        dialecto = csv.Sniffer().sniff(texto[:4000], delimiters=",;\t|")
    except csv.Error:
        dialecto = csv.excel
    return [[c.strip() for c in f] for f in csv.reader(io.StringIO(texto), dialecto) if any(c.strip() for c in f)]


def _celda(c) -> str:
    if c is None:
        return ""
    if hasattr(c, "strftime"):
        return c.strftime("%Y-%m-%d")
    if isinstance(c, float) and c.is_integer():
        return str(int(c))
    return re.sub(r"\s+", " ", str(c)).strip()


# ---------------------------------------------------------------------------
# Extraccion con IA
# ---------------------------------------------------------------------------
SISTEMA_GUIA = """Eres el asistente de compras de UPARSISTEM, una institucion tecnica de Valledupar (Colombia).
Te entregan la guia o plan de una clase practica (una receta de cocina, un laboratorio, un taller). Extrae TODOS
los materiales, insumos e ingredientes que la clase necesita. Reglas:
- Copia la cantidad y la unidad EXACTAS como aparecen en el documento; NO las conviertas a presentaciones de tienda.
  Si la guia dice "15 ml", usa 15 y unidad ML. Si dice "2 g", usa 2 y unidad G. Si dice "40 cm", usa 40 y unidad CM.
  Si dice "1 galon", usa 1 y unidad GALON. NUNCA reemplaces gramos, mililitros o centimetros por "1 unidad":
  esa cantidad exacta es la que luego se multiplica por el numero de estudiantes.
- La cantidad es POR ESTUDIANTE. En cocina cada estudiante prepara su propio plato: una receta "para 1 plato"
  es la cantidad por estudiante. Si la guia da la cantidad por grupo ("para 4"), divide entre 4. Si da el total
  del curso y el numero de estudiantes, divide. Si la guia no da ninguna cantidad, deja por_estudiante en null.
- Las herramientas y equipos que se reutilizan (gato hidraulico, multimetro, ollas, cuchillos) van con
  consumible=false. Los insumos que se gastan (ingredientes, reactivos, guantes desechables, papel aluminio,
  vinipel) SI son consumibles.
- Describe cada material como se buscaria en una tienda colombiana, pero conserva la unidad de la receta.
- Une duplicados: si un material aparece en varias practicas, suma las cantidades en una sola linea.
- Unidades en mayusculas: G, KG, ML, LITRO, CM, METRO, UND, GALON, PAR, CAJA, PAQ, ROLLO, KIT, JUEGO."""

SISTEMA_REQUERIMIENTO = """Eres el asistente de compras de UPARSISTEM (Valledupar, Colombia). Te entregan un
requerimiento de compra (formato de la institucion, una lista, un correo o una cotizacion). Extrae los datos del
solicitante si aparecen y cada elemento pedido con su cantidad, unidad y especificaciones. Reglas:
- No inventes elementos ni cantidades. Si un elemento no trae cantidad, usa 1 y dilo en observaciones.
- Copia las especificaciones tecnicas tal cual (referencias, medidas, capacidades, marcas).
- Ignora encabezados, firmas, notas del formato y filas vacias."""

SISTEMA_HISTORICO = """Eres el asistente de compras de UPARSISTEM. Te entregan compras ya hechas por la
institucion (ordenes de compra, facturas o una tabla). Extrae una linea por cada elemento comprado con su
proveedor, precio unitario, cantidad, fecha y para que programa o clase fue si aparece. Reglas:
- El precio unitario en pesos colombianos como numero (sin $, sin puntos de miles).
- Si la orden tiene un solo proveedor, repitelo en cada linea.
- No inventes datos: deja vacio o null lo que no aparezca."""

SISTEMA_PRESENTACIONES = """Eres el asistente de compras de UPARSISTEM (Valledupar, Colombia). Te entregan una
lista de precios o catalogo de un proveedor. Extrae CADA producto con la presentacion (empaque) en que se vende y
su precio. Reglas:
- `producto`: el nombre del producto sin el tamano (ej: "Aceite de oliva", no "Aceite de oliva x 500 ml").
- `etiqueta`: el tipo de empaque si aparece (Frasco, Botella, Bolsa, Caja, Paquete, Galon, Lata, Bandeja). Vacio si no.
- `contenido` y `unidad`: cuanto trae el empaque, como aparece. "500 g" -> contenido 500, unidad G. "1 L" -> 1, LITRO.
  "x 12 und" -> 12, UND. Si no dice el tamano, deja contenido en null.
- `precio`: el precio del empaque en pesos, solo el numero (sin $, sin puntos de miles). null si no hay precio.
- Un mismo producto puede tener varias presentaciones: una linea por cada una.
- No inventes datos: deja null o vacio lo que el documento no diga."""


def _recortar(texto: str) -> str:
    texto = re.sub(r"[ \t]+", " ", texto)
    texto = re.sub(r"\n{3,}", "\n\n", texto)
    return texto[:MAX_TEXTO]


def _pdf_con_gemini(datos: bytes, sistema: str, pedido: str, esquema: type[BaseModel],
                    progreso: Progreso) -> BaseModel:
    """PDF escaneado: Gemini lo lee directamente (texto + imagen de cada pagina)."""
    import json

    from google import genai
    from google.genai import types

    clave = config.clave_de("gemini")
    if not clave:
        raise RuntimeError("El PDF parece escaneado (no tiene texto) y para leerlo hace falta GEMINI_API_KEY.")
    cliente = genai.Client(api_key=clave)
    instruccion = (f"{sistema}\n\nResponde SOLO con json que cumpla este JSON Schema:\n"
                   f"{json.dumps(esquema.model_json_schema(), ensure_ascii=False)}")
    r = cliente.models.generate_content(
        model=config.MODELO_GEMINI,
        contents=[types.Part.from_bytes(data=datos, mime_type="application/pdf"), pedido],
        config=types.GenerateContentConfig(system_instruction=instruccion, temperature=0.1,
                                           response_mime_type="application/json", max_output_tokens=8000),
    )
    return esquema.model_validate_json(r.text or "{}")


def _extraer(datos: bytes, nombre: str, sistema: str, pedido: str, esquema: type[BaseModel],
             llm: CadenaLLM | None, progreso: Progreso) -> tuple[BaseModel, str]:
    texto = texto_de_archivo(datos, nombre)
    util = re.sub(r"--- (Pagina|Hoja) [^\n]* ---|\s", "", texto)
    if extension(nombre) == ".pdf" and len(util) < MIN_TEXTO_UTIL:
        progreso("El PDF no tiene texto seleccionable: se lee como imagen con Gemini")
        return _pdf_con_gemini(datos, sistema, pedido, esquema, progreso), texto
    llm = llm or CadenaLLM()
    if not llm.hay_modelo:
        raise RuntimeError("No hay clave de IA configurada para leer el documento (GEMINI_API_KEY).")
    progreso(f"Leyendo {nombre} ({len(texto):,} caracteres)".replace(",", "."))
    salida = llm.json(sistema=sistema, usuario=f"{pedido}\n\nDOCUMENTO ({nombre}):\n{_recortar(texto)}",
                      esquema=esquema, progreso=progreso)
    return salida, texto


def _con_cantidad(guia: GuiaExtraida) -> int:
    return sum(1 for m in guia.materiales if m.por_estudiante or m.cantidad_documento)


def leer_guia(datos: bytes, nombre: str, *, clase: str = "", llm: CadenaLLM | None = None,
              progreso: Progreso = _nada) -> tuple[GuiaExtraida, str]:
    pedido = "Extrae los materiales de esta guia de clase" + (f" ({clase})" if clase else "") + "."
    guia, texto = _extraer(datos, nombre, SISTEMA_GUIA, pedido, GuiaExtraida, llm, progreso)
    # Muchas guias traen la tabla de cantidades como imagen (una ficha de la receta):
    # el texto lista los materiales pero sin cantidades. Si quedaron materiales sin
    # cantidad, se relee el PDF como imagen con Gemini, que si ve la tabla.
    faltan = sum(1 for m in guia.materiales if not m.por_estudiante and not m.cantidad_documento)
    if (extension(nombre) == ".pdf" and guia.materiales and faltan >= 0.5 * len(guia.materiales)
            and config.clave_de("gemini")):
        try:
            progreso("La guía trae las cantidades en una imagen: se relee el PDF con Gemini")
            visual = _pdf_con_gemini(datos, SISTEMA_GUIA, pedido, GuiaExtraida, progreso)
            if _con_cantidad(visual) > _con_cantidad(guia):
                guia = visual
        except Exception:
            pass  # si falla la relectura visual, se conserva lo leido del texto
    for m in guia.materiales:
        m.unidad = (m.unidad or "UND").upper().strip()[:30]
        if m.por_estudiante is None and m.cantidad_documento:
            if m.base_documento == "grupo" and m.tamano_grupo:
                m.por_estudiante = m.cantidad_documento / m.tamano_grupo
            elif m.base_documento in ("curso",) and guia.estudiantes_referencia:
                m.por_estudiante = m.cantidad_documento / guia.estudiantes_referencia
            elif m.base_documento == "estudiante":
                m.por_estudiante = m.cantidad_documento
    return guia, texto


def leer_requerimiento(datos: bytes, nombre: str, *, llm: CadenaLLM | None = None,
                       progreso: Progreso = _nada) -> RequerimientoExtraido:
    req, _ = _extraer(datos, nombre, SISTEMA_REQUERIMIENTO, "Extrae el requerimiento de compra.",
                      RequerimientoExtraido, llm, progreso)
    req.items = [i for i in req.items if i.descripcion.strip() and i.cantidad > 0]
    for i in req.items:
        i.unidad = (i.unidad or "UND").upper().strip()[:30]
    return req


def leer_historico(datos: bytes, nombre: str, *, llm: CadenaLLM | None = None,
                   progreso: Progreso = _nada) -> list[CompraHistorica]:
    """Tablas grandes: por columnas si se reconocen los encabezados (sin IA y sin
    limite de filas); si no, por bloques con IA."""
    ext = extension(nombre)
    if ext in (".xlsx", ".xlsm", ".csv"):
        hojas = filas_excel(datos) if ext != ".csv" else {"csv": filas_csv(datos)}
        directas: list[CompraHistorica] = []
        for filas in hojas.values():
            directas += _historico_siigo(filas) or _historico_por_columnas(filas)
        if directas:
            progreso(f"{len(directas)} compras leídas por columnas")
            return directas
        llm = llm or CadenaLLM()
        salida: list[CompraHistorica] = []
        for filas in hojas.values():
            for i in range(0, len(filas), 80):
                # Cada bloque lleva la primera fila (encabezados) para dar contexto.
                trozo = filas[i:i + 80] if i == 0 else [filas[0]] + filas[i:i + 80]
                bloque = "\n".join(" | ".join(f) for f in trozo)
                progreso(f"Leyendo filas {i + 1}-{min(i + 80, len(filas))}")
                r = llm.json(sistema=SISTEMA_HISTORICO, usuario=f"Extrae las compras:\n{bloque}",
                             esquema=HistoricoExtraido, progreso=progreso)
                salida += r.compras
        return salida
    r, _ = _extraer(datos, nombre, SISTEMA_HISTORICO, "Extrae las compras de este documento.",
                    HistoricoExtraido, llm, progreso)
    return r.compras


def leer_presentaciones(datos: bytes, nombre: str, *, llm: CadenaLLM | None = None,
                        progreso: Progreso = _nada) -> list[PresentacionItem]:
    """Lista de precios / catalogo de proveedor -> presentaciones por producto."""
    r, _ = _extraer(datos, nombre, SISTEMA_PRESENTACIONES, "Extrae las presentaciones y precios.",
                    PresentacionesExtraidas, llm, progreso)
    salida = []
    for p in r.presentaciones:
        if not p.producto.strip():
            continue
        p.unidad = (p.unidad or "").upper().strip()[:20]
        p.etiqueta = p.etiqueta.strip()[:120]
        salida.append(p)
    return salida


_COLUMNAS = {
    "descripcion": ("descripcion", "elemento", "producto", "articulo", "item", "insumo", "detalle", "concepto"),
    "proveedor": ("proveedor", "razon social", "tercero", "almacen", "tienda", "vendedor"),
    "precio_unitario": ("valor unitario", "vr unitario", "precio unitario", "vr. unitario", "costo unitario",
                        "precio", "valor unit"),
    "cantidad": ("cantidad", "cant"),
    "unidad": ("unidad", "und", "u/m", "medida"),
    "fecha": ("fecha",),
    "nit": ("nit", "identificacion", "documento"),
    "programa": ("programa", "clase", "laboratorio", "area", "proceso", "destino"),
    "referencia": ("orden", "oc", "factura", "consecutivo", "numero"),
}


def _sin_tildes(t: str) -> str:
    import unicodedata

    return unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower().strip()


def _historico_por_columnas(filas: list[list[str]]) -> list[CompraHistorica]:
    for n, fila in enumerate(filas[:15]):
        mapa: dict[str, int] = {}
        for j, celda in enumerate(fila):
            c = _sin_tildes(celda)
            if not c:
                continue
            for campo, nombres in _COLUMNAS.items():
                if campo not in mapa and any(c == x or c.startswith(x) for x in nombres):
                    mapa[campo] = j
                    break
        if {"descripcion", "proveedor"} <= mapa.keys():
            salida = []
            for f in filas[n + 1:]:
                val = lambda k: f[mapa[k]].strip() if k in mapa and mapa[k] < len(f) else ""  # noqa: E731
                if not val("descripcion") or not val("proveedor"):
                    continue
                salida.append(CompraHistorica(
                    descripcion=val("descripcion"), proveedor=val("proveedor"), nit=val("nit"),
                    precio_unitario=_numero(val("precio_unitario")), cantidad=_numero(val("cantidad")),
                    unidad=(val("unidad") or "UND").upper()[:30], fecha=_fecha(val("fecha")),
                    programa=val("programa"), referencia=val("referencia")))
            return salida
    return []


def _sin_reemplazo(t: str) -> str:
    """Siigo exporta la Ñ como caracter de reemplazo (BOLA�OS, COMPA��A)."""
    return re.sub("�+", "Ñ", t or "")


def _unidad_en_nombre(desc: str) -> str:
    """Siigo no trae unidad: "BROCOLI KG", "MORA KL" o "CILANTRO X KG" la dicen en el nombre."""
    d = desc.upper()
    if re.search(r"\d\s*(?:KG|KL|KILOS?|LB|LIBRAS?)\b", d):
        return "UND"  # "HIDROSOLDA 8 KILOS" es la presentacion, se compra por unidad
    if re.search(r"(?:^|\W)(?:X\s*)?(?:KG|KL|KILOS?)(?:\W|$)", d):
        return "KG"
    if re.search(r"(?:^|\W)(?:LB|LIBRAS?)(?:\W|$)", d):
        return "LB"
    return "UND"


def _historico_siigo(filas: list[list[str]]) -> list[CompraHistorica]:
    """Informe "Compras por producto por proveedor" de Siigo: encabezado con la
    empresa, el NIT y el periodo; una fila por producto y factura del proveedor.
    El precio se guarda con IVA (subtotal + impuesto cargo) / cantidad, que es lo
    que se compara contra el precio de las tiendas."""
    for n, fila in enumerate(filas[:15]):
        cab = [_sin_tildes(c) for c in fila]
        if "nombre producto" not in cab or "proveedor" not in cab:
            continue
        col = {c: j for j, c in enumerate(cab) if c}
        previo = [f[0] for f in filas[:n] if f and f[0]]
        empresa = " ".join(x for x in previo if re.search(r"\b(sas|s\.a\.s|ltda|sa)\b|\d{6,}", x, re.I)
                           and not x.lower().startswith("compras"))
        periodo = next((x for x in previo if re.match(r"^de\s", x, re.I)), "")
        abrev = {"enero": "ene", "febrero": "feb", "marzo": "mar", "abril": "abr", "mayo": "may", "junio": "jun",
                 "julio": "jul", "agosto": "ago", "septiembre": "sep", "octubre": "oct", "noviembre": "nov",
                 "diciembre": "dic"}
        meses = re.findall(r"(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|"
                           r"diciembre)\s+\d{1,2}\s+(\d{4})", periodo.lower())
        etiqueta = (f"Siigo {abrev[meses[0][0]]}-{abrev[meses[-1][0]]} {meses[-1][1]}" if meses else "Siigo")

        def num(f: list[str], nombre: str) -> float | None:
            j = col.get(nombre)
            if j is None or j >= len(f) or not f[j]:
                return None
            try:
                return float(f[j])  # las celdas numericas llegan como repr de float
            except ValueError:
                return _numero(f[j])

        def txt(f: list[str], nombre: str) -> str:
            j = col.get(nombre)
            return _sin_reemplazo(f[j]).strip() if j is not None and j < len(f) else ""

        salida = []
        for f in filas[n + 1:]:
            desc, prov = txt(f, "nombre producto"), txt(f, "proveedor")
            if not desc or not prov or txt(f, "codigo producto").lower().startswith(("total", "procesado")):
                continue
            cantidad = num(f, "cantidad")
            subtotal, iva = num(f, "subtotal"), num(f, "impuesto cargo") or 0
            if subtotal is None:
                subtotal = num(f, "valor bruto")
            unitario = None
            if cantidad and subtotal is not None:
                unitario = round((subtotal + iva) / cantidad, 2)
            elif num(f, "valor unitario") is not None:
                unitario = num(f, "valor unitario")
            factura = txt(f, "factura proveedor")
            salida.append(CompraHistorica(
                descripcion=desc, proveedor=prov, nit=txt(f, "identificacion"), precio_unitario=unitario,
                cantidad=cantidad, unidad=_unidad_en_nombre(desc), fecha="", programa=txt(f, "grupo inventario").title(),
                referencia=f"{factura} · {etiqueta}".strip(" ·")[:120], empresa=empresa,
                codigo=txt(f, "codigo producto")))
        return salida
    return []


def _numero(t: str) -> float | None:
    t = re.sub(r"[^\d,.\-]", "", t or "")
    if not t:
        return None
    if "," in t and "." in t:  # 1.234.567,89
        t = t.replace(".", "").replace(",", ".")
    elif t.count(".") > 1 or re.search(r"\.\d{3}$", t):  # 1.234.567
        t = t.replace(".", "")
    elif "," in t:
        t = t.replace(",", "." if re.search(r",\d{1,2}$", t) else "")
    try:
        return float(t)
    except ValueError:
        return None


def _fecha(t: str) -> str:
    t = (t or "").strip()
    if re.match(r"^\d{4}-\d{2}-\d{2}", t):
        return t[:10]
    m = re.match(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{4})", t)
    if m:
        d, mes, a = m.groups()
        return f"{a}-{int(mes):02d}-{int(d):02d}"
    return ""
