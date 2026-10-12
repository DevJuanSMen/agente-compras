"""Genera documentos de EJEMPLO (ficticios) para probar la v2 sin Q10:

    scripts/ejemplos/Guia_refrigeracion_mecanica_automotriz.pdf  guia de clase
    scripts/ejemplos/Historico_compras_ejemplo.xlsx               compras viejas con su proveedor

Uso: python scripts/crear_ejemplos.py
"""
from __future__ import annotations

import pathlib

import openpyxl
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

SALIDA = pathlib.Path(__file__).parent / "ejemplos"
SALIDA.mkdir(exist_ok=True)


def guia() -> pathlib.Path:
    ruta = SALIDA / "Guia_refrigeracion_mecanica_automotriz.pdf"
    ss = getSampleStyleSheet()
    doc = SimpleDocTemplate(str(ruta), pagesize=letter, leftMargin=20 * mm, rightMargin=20 * mm)
    h = [
        Paragraph("UPARSISTEM — Programa Técnico Laboral en Mecánica Automotriz", ss["Title"]),
        Paragraph("GUÍA DE APRENDIZAJE N.º 4: Mantenimiento del sistema de refrigeración del motor", ss["Heading2"]),
        Paragraph("Documento de EJEMPLO generado para pruebas del agente de compras.", ss["Italic"]),
        Spacer(1, 6 * mm),
        Paragraph("<b>Competencia:</b> Realizar el mantenimiento preventivo del sistema de refrigeración de "
                  "motores de combustión interna según el manual del fabricante.", ss["Normal"]),
        Paragraph("<b>Duración:</b> 4 semanas (16 horas de práctica en taller).", ss["Normal"]),
        Spacer(1, 4 * mm),
        Paragraph("Práctica 1 — Inspección y prueba de presión del sistema", ss["Heading3"]),
        Paragraph("Los estudiantes trabajan en grupos de 4 por vehículo. Cada grupo revisa mangueras, "
                  "abrazaderas y tapa del radiador con el probador de presión del taller.", ss["Normal"]),
        Paragraph("Práctica 2 — Drenaje y cambio de refrigerante", ss["Heading3"]),
        Paragraph("Cada grupo drena el sistema, lo lava con limpiador y lo llena con refrigerante nuevo. "
                  "Se cambia el termostato y las mangueras que estén en mal estado.", ss["Normal"]),
        Paragraph("Práctica 3 — Purga de aire y prueba en ruta", ss["Heading3"]),
        Paragraph("Purga del sistema, verificación de temperatura de operación y fugas.", ss["Normal"]),
        Spacer(1, 5 * mm),
        Paragraph("Materiales e insumos", ss["Heading2"]),
    ]
    filas = [
        ["Material", "Cantidad", "Observación"],
        ["Refrigerante para radiador verde (galón)", "1 galón por grupo", "Concentrado, etilenglicol"],
        ["Limpiador de radiador", "1 frasco de 500 ml por grupo", ""],
        ["Termostato para motor 1.6", "1 por grupo", "Referencia según vehículo de práctica"],
        ["Manguera de radiador superior", "1 por grupo", ""],
        ["Abrazaderas metálicas 1 1/2\"", "2 por estudiante", ""],
        ["Guantes de nitrilo", "4 pares por estudiante", "Uno por práctica"],
        ["Bayetilla / trapo industrial", "1 kg por grupo", ""],
        ["Gafas de seguridad", "1 por estudiante", "Si no tiene"],
        ["Probador de presión de radiador", "1 para el taller", "Herramienta del taller (no consumible)"],
    ]
    t = Table(filas, colWidths=[75 * mm, 45 * mm, 50 * mm])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#46691C")),
                           ("TEXTCOLOR", (0, 0), (-1, 0), colors.white), ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                           ("GRID", (0, 0), (-1, -1), 0.3, colors.grey)]))
    h += [t, Spacer(1, 5 * mm),
          Paragraph("Instructor: Docente de prueba. Grupo de referencia: 24 estudiantes.", ss["Normal"])]
    doc.build(h)
    return ruta


def historico() -> pathlib.Path:
    ruta = SALIDA / "Historico_compras_ejemplo.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Compras 2025-2026"
    ws.append(["Fecha", "Descripción", "Cantidad", "Unidad", "Valor unitario", "Proveedor", "NIT",
               "Programa / clase", "Orden de compra"])
    datos = [
        ("2025-08-04", "Refrigerante para radiador verde galón", 6, "GALON", 36900, "Homecenter", "800242106",
         "Mecánica automotriz", "OC-1-3410"),
        ("2026-02-09", "Refrigerante radiador verde concentrado 1 galón", 7, "GALON", 38900, "Homecenter",
         "800242106", "Mecánica automotriz", "OC-1-3502"),
        ("2026-02-09", "Guantes de nitrilo talla M caja x 50 pares", 2, "CAJA", 32500, "Homecenter", "800242106",
         "Mecánica automotriz", "OC-1-3502"),
        ("2026-02-11", "Termostato motor 1.6", 6, "UND", 45000, "Repuestos El Cesar (local)", "",
         "Mecánica automotriz", "OC-1-3505"),
        ("2026-02-11", "Manguera superior radiador", 6, "UND", 52000, "Repuestos El Cesar (local)", "",
         "Mecánica automotriz", "OC-1-3505"),
        ("2026-02-11", "Abrazadera metálica 1 1/2 pulgada", 60, "UND", 2500, "Repuestos El Cesar (local)", "",
         "Mecánica automotriz", "OC-1-3505"),
        ("2026-03-02", "Resma papel carta 75 g", 20, "RESMA", 21900, "Panamericana", "830037946",
         "Papelería", "OC-1-3530"),
        ("2026-03-15", "Computador portátil Core i5 16GB RAM 512GB SSD", 2, "UND", 2899000, "Alkosto",
         "890900943", "Sistemas", "OC-1-3551"),
    ]
    for f in datos:
        ws.append(list(f))
    wb.save(ruta)
    return ruta


if __name__ == "__main__":
    print(guia())
    print(historico())
