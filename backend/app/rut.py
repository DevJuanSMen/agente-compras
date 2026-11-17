"""Lectura del RUT (formulario 001 de la DIAN) que se carga en la ficha del proveedor.

Se saca el texto del PDF. Las responsabilidades (casilla 53: "05- Impto. renta y
compl. régimen ordinario", "15- Autorretenedor"...) se leen con expresiones
regulares contra la tabla de codigos de la DIAN; el resto de datos (NIT, razon
social, direccion, actividad economica) los estructura la IA, que tambien lee el
RUT escaneado. Nada se aplica solo: financiera revisa, corrige y decide si pasa
los datos a la ficha del proveedor. El PDF queda guardado para validarlo.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timezone
from typing import List

from pydantic import BaseModel, Field

# Codigos de responsabilidades, calidades y atributos del RUT (casilla 53).
CODIGOS = {
    "01": "Aporte especial para la administración de justicia",
    "02": "Gravamen a los movimientos financieros",
    "03": "Impuesto al patrimonio",
    "04": "Impuesto renta y complementarios régimen especial",
    "05": "Impuesto renta y complementarios régimen ordinario",
    "06": "Ingresos y patrimonio",
    "07": "Retención en la fuente a título de renta",
    "08": "Retención timbre nacional",
    "09": "Retención en la fuente en el impuesto sobre las ventas",
    "10": "Obligado aduanero",
    "11": "Ventas régimen común",
    "12": "Ventas régimen simplificado",
    "13": "Gran contribuyente",
    "14": "Informante de exógena",
    "15": "Autorretenedor",
    "16": "Obligación facturar por ingresos de bienes y/o servicios excluidos",
    "17": "Profesionales de compra y venta de divisas",
    "18": "Precios de transferencia",
    "19": "Productor de bienes y/o servicios exentos",
    "20": "Obtención NIT",
    "21": "Declarar ingreso o salida del país de divisas o moneda legal colombiana",
    "22": "Obligado a cumplir deberes formales a nombre de terceros",
    "23": "Agente de retención en ventas",
    "24": "Declaración consolidada precios de transferencia",
    "26": "Declaración individual precios de transferencia",
    "32": "Impuesto nacional a la gasolina y al ACPM",
    "33": "Impuesto nacional al consumo",
    "34": "Régimen simplificado impuesto nacional consumo restaurantes y bares",
    "35": "Impuesto sobre la renta y complementarios régimen tributario especial",
    "36": "Establecimiento permanente",
    "37": "Obligado a facturar electrónicamente",
    "38": "Facturación electrónica voluntaria",
    "39": "Proveedor de servicios tecnológicos",
    "41": "Declaración anual de activos en el exterior",
    "42": "Obligado a llevar contabilidad",
    "45": "Autorretenedor de rendimientos financieros",
    "46": "IVA prestadores de servicios desde el exterior",
    "47": "Régimen Simple de Tributación - SIMPLE",
    "48": "Impuesto sobre las ventas - IVA",
    "49": "No responsable de IVA",
    "50": "No responsable de consumo restaurantes y bares",
    "51": "Agente de retención impoconsumo de bienes inmuebles",
    "52": "Facturador electrónico",
    "53": "Persona jurídica no responsable de IVA",
    "54": "Agente de retención impoconsumo bebidas y bolsas plásticas",
    "55": "Informante de beneficiarios finales",
}


class ResponsabilidadRut(BaseModel):
    codigo: str = Field(description="Codigo de dos digitos, ej. 05")
    descripcion: str = ""


class RutExtraido(BaseModel):
    nit: str = Field("", description="NIT sin digito de verificacion, solo digitos")
    dv: str = Field("", description="Digito de verificacion (casilla 6)")
    tipo_contribuyente: str = Field("", description="Persona juridica o Persona natural o sucesion iliquida")
    razon_social: str = Field("", description="Razon social (casilla 35) o nombres y apellidos si es persona natural")
    nombre_comercial: str = ""
    sigla: str = ""
    pais: str = ""
    departamento: str = ""
    ciudad: str = Field("", description="Ciudad o municipio")
    direccion: str = Field("", description="Direccion principal")
    email: str = ""
    telefono: str = Field("", description="Telefono 1 (y 2 separado por ' / ' si hay)")
    actividad_principal: str = Field("", description="Codigo CIIU de 4 digitos de la actividad principal")
    actividades_secundarias: List[str] = Field(default_factory=list, description="Codigos CIIU de 4 digitos")
    responsabilidades: List[ResponsabilidadRut] = Field(default_factory=list)
    fecha_documento: str = Field("", description="Fecha de generacion o expedicion del documento, AAAA-MM-DD")
    numero_formulario: str = ""


SISTEMA_RUT = """Te entregan el texto de un RUT colombiano (Registro Unico Tributario, formulario 001 de la
DIAN). Extrae los datos del contribuyente. Ubicacion habitual de las casillas: 4 numero de formulario,
5 NIT, 6 DV, 24 tipo de contribuyente, 31-34 apellidos y nombres (persona natural), 35 razon social,
36 nombre comercial, 37 sigla, 38 pais, 39 departamento, 40 ciudad/municipio, 41 direccion principal,
42 correo electronico, 44-45 telefonos, 46 actividad economica principal (codigo CIIU), 48 actividad
secundaria, 50 otras actividades, 53 responsabilidades, calidades y atributos (codigos de 2 digitos
con su descripcion, ej. "05- Impto. renta y compl. regimen ordinario", "15- Autorretenedor").
Reglas: copia los valores tal como aparecen; los digitos del NIT pueden venir separados por espacios
(uno por casilla): unelos. No inventes nada: deja vacio lo que no aparezca."""


def _normal(t: str) -> str:
    t = unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9 ]", " ", t)


def _palabras(t: str) -> set[str]:
    return {w for w in _normal(t).split() if len(w) >= 4}


def responsabilidades_del_texto(texto: str) -> list[dict]:
    """Busca "NN- Descripcion" y se queda con los codigos conocidos cuya descripcion
    se parece a la de la tabla (evita confundir fechas o direcciones)."""
    encontradas: dict[str, str] = {}
    texto = texto or ""
    marcas = list(re.finditer(r"(?<![\d/.:-])(\d{1,2})\s?-\s*(?=[A-Za-zÁÉÍÓÚÑáéíóúñ])", texto))
    for n, m in enumerate(marcas):
        codigo = m.group(1).zfill(2)
        if codigo not in CODIGOS or codigo in encontradas:
            continue
        fin = marcas[n + 1].start() if n + 1 < len(marcas) else len(texto)
        desc = texto[m.end():min(fin, m.end() + 90)].split("\n")[0]
        desc = re.sub(r"\s+\d{1,2}\s*$", "", desc).strip(" .,-")  # el numero de orden de la siguiente
        if _palabras(desc) & _palabras(CODIGOS[codigo]) or _normal(desc).startswith(_normal(CODIGOS[codigo])[:6]):
            encontradas[codigo] = desc
    return [{"codigo": c, "descripcion": d} for c, d in sorted(encontradas.items())]


def banderas(codigos: set[str]) -> dict:
    """Lo que interesa para comprar, a partir de los codigos de responsabilidad."""
    if "48" in codigos:
        iva = True
    elif codigos & {"49", "53"}:
        iva = False
    else:
        iva = None  # el RUT no lo dice (o no se pudo leer)
    return {
        "autorretenedor": "15" in codigos,
        "gran_contribuyente": "13" in codigos,
        "regimen_simple": "47" in codigos,
        "responsable_iva": iva,
        "agente_retencion_iva": bool(codigos & {"09", "23"}),
        "facturador_electronico": bool(codigos & {"52", "37"}),
        "obligado_contabilidad": "42" in codigos,
    }


def _solo_digitos(t: str) -> str:
    return re.sub(r"\D", "", t or "")


def completar(datos: dict) -> dict:
    """Normaliza lo extraido (o lo corregido a mano) y recalcula las banderas."""
    resp = []
    vistos = set()
    for r in datos.get("responsabilidades") or []:
        codigo = _solo_digitos(str(r.get("codigo", "")))[:2].zfill(2) if isinstance(r, dict) else ""
        if not codigo or codigo in vistos:
            continue
        vistos.add(codigo)
        resp.append({"codigo": codigo, "descripcion": (r.get("descripcion") or "").strip() or CODIGOS.get(codigo, ""),
                     "nombre": CODIGOS.get(codigo, "")})
    resp.sort(key=lambda r: r["codigo"])
    datos = {**datos, "responsabilidades": resp, "nit": _solo_digitos(datos.get("nit", "")),
             "dv": _solo_digitos(datos.get("dv", ""))[:1]}
    datos.update(banderas({r["codigo"] for r in resp}))
    return datos


def leer(datos_pdf: bytes, nombre: str = "rut.pdf") -> dict:
    """Devuelve el diccionario que se guarda en `Proveedor.rut_datos`."""
    from agente_compras.extraccion import _extraer, texto_de_archivo
    from agente_compras.llm import CadenaLLM

    avisos: list[str] = []
    texto = ""
    try:
        texto = texto_de_archivo(datos_pdf, nombre)
    except Exception as exc:  # PDF danado
        avisos.append(f"No se pudo leer el texto del PDF: {str(exc)[:150]}")
    regex = responsabilidades_del_texto(texto)
    extraido: dict = {}
    metodo = "texto"
    try:
        llm = CadenaLLM()
        salida, _ = _extraer(datos_pdf, nombre, SISTEMA_RUT, "Extrae los datos de este RUT.", RutExtraido, llm,
                             lambda _m: None)
        extraido = salida.model_dump()
        metodo = "ia"
    except Exception as exc:
        avisos.append("La IA no pudo leer el RUT; revise y complete los datos a mano. "
                      f"({str(exc)[:160]})")
    if not extraido:
        extraido = RutExtraido().model_dump()
        correo = re.search(r"[\w.+-]+@[\w-]+\.[\w.-]+", texto)
        if correo:
            extraido["email"] = correo.group(0)
    if regex:
        # Las del texto son literales; la IA solo completa descripciones que falten.
        de_ia = {_solo_digitos(r["codigo"]).zfill(2): r.get("descripcion", "") for r in extraido["responsabilidades"]}
        extraido["responsabilidades"] = [{"codigo": r["codigo"], "descripcion": r["descripcion"] or de_ia.get(r["codigo"], "")}
                                         for r in regex]
        metodo = "ia+texto" if metodo == "ia" else "texto"
    if not extraido["responsabilidades"]:
        avisos.append("No se encontraron responsabilidades (casilla 53). Agréguelas a mano si el RUT las tiene.")
    datos = completar(extraido)
    datos.update({"metodo": metodo, "extraido_en": datetime.now(timezone.utc).isoformat(),
                  "revisado": False, "avisos": avisos, "texto_util": len(re.sub(r"\s", "", texto))})
    return datos


def comparar(datos: dict, proveedor) -> list[str]:
    """Diferencias entre el RUT y la ficha del proveedor, para avisarle a financiera."""
    dif = []
    if datos.get("nit") and proveedor.identificacion and _solo_digitos(proveedor.identificacion) != datos["nit"]:
        dif.append(f"El NIT del RUT ({datos['nit']}) no coincide con el de la ficha ({proveedor.identificacion}).")
    if datos.get("dv") and proveedor.dv not in ("", None) and str(proveedor.dv) != datos["dv"]:
        dif.append(f"El DV del RUT ({datos['dv']}) no coincide con el de la ficha ({proveedor.dv}).")
    return dif
