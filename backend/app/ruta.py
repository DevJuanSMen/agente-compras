"""Ruta de compra: lo que financiera le pasa a quien va a comprar.

"Vaya a este sitio y a este otro a comprar esto": una parada por proveedor,
con direccion o enlace, que llevar, a que precio y el total a pagar ahi.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from sqlalchemy import select

from .modelos import NotaRuta, OrdenCompra, Proveedor, Requerimiento, Usuario

VIGENTES = ("pendiente_aprobacion", "aprobada", "pagada", "recibida", "recibida_novedad")


def _pesos(v: float | None) -> str:
    return "n/d" if v is None else f"${v:,.0f}".replace(",", ".")


def construir(db: Session, req: Requerimiento) -> dict:
    notas = list(db.scalars(select(NotaRuta).where(NotaRuta.requerimiento_id == req.id).order_by(NotaRuta.id)))
    autores = {u.id: u.nombre for u in db.scalars(select(Usuario).where(
        Usuario.id.in_({n.autor_id for n in notas if n.autor_id} or {-1})))}

    def vista_nota(n: NotaRuta) -> dict:
        return {"id": n.id, "texto": n.texto, "quitar": n.quitar, "orden_id": n.orden_id, "linea_id": n.linea_id,
                "autor": autores.get(n.autor_id, ""), "creado_en": n.creado_en.isoformat()}

    paradas = []
    for oc in sorted(req.ordenes, key=lambda o: o.numero):
        if oc.estado not in VIGENTES:
            continue
        prov = db.get(Proveedor, oc.proveedor_id) if oc.proveedor_id else None
        en_linea = oc.canal == "tienda_en_linea"
        lineas = []
        for l in oc.lineas:
            o = l.oferta or {}
            quitada = next((n for n in notas if n.linea_id == l.id and n.quitar), None)
            lineas.append({
                "id": l.id, "descripcion": l.descripcion, "producto": o.get("titulo") or l.descripcion,
                "cantidad": l.cantidad, "unidades_paquete": o.get("unidades_paquete") or 1,
                "precio": l.vr_unitario, "total": l.cantidad * l.vr_unitario, "url": l.url_fuente,
                "imagen": o.get("imagen", ""), "metodo": o.get("metodo", ""),
                "verificado": (o.get("verificacion") or {}).get("momento"),
                "quitada": quitada is not None, "motivo_quitada": quitada.texto if quitada else "",
                "nota_quitada_id": quitada.id if quitada else None,
                "notas": [vista_nota(n) for n in notas if n.linea_id == l.id and not n.quitar],
            })
        vigente = sum(x["total"] for x in lineas if not x["quitada"])
        paradas.append({
            "orden_id": oc.id, "orden": oc.numero, "estado": oc.estado, "aprobada": oc.estado != "pendiente_aprobacion",
            "proveedor": oc.proveedor_nombre, "nit": oc.proveedor_nit,
            "tipo": "en_linea" if en_linea else "presencial",
            "direccion": prov.direccion if prov else "", "ciudad": prov.ciudad if prov else "",
            "telefono": prov.telefono if prov else "", "email": prov.email if prov else "",
            "convenio": prov.convenio if prov and prov.preferido else "",
            "sitio": (prov.sitio_web if prov and prov.sitio_web else "") or
                     next((l["url"] for l in lineas if l["url"]), ""),
            "lineas": lineas, "total_bruto": vigente, "total_orden": sum(x["total"] for x in lineas),
            "total_pagar": oc.total_pagar,
            "toda_quitada": bool(lineas) and all(x["quitada"] for x in lineas),
            "notas": [vista_nota(n) for n in notas if n.orden_id == oc.id and not n.linea_id],
        })
    total = sum(p["total_bruto"] for p in paradas)
    generales = [vista_nota(n) for n in notas if not n.orden_id and not n.linea_id]
    return {"requerimiento": req.consecutivo, "destino": req.destino, "paradas": paradas, "total": total,
            "notas": generales,
            "listo": bool(paradas) and all(p["aprobada"] for p in paradas),
            "texto": texto(req, paradas, total, generales)}


def texto(req: Requerimiento, paradas: list[dict], total: float, notas: list[dict] | None = None) -> str:
    """Version para pegar en WhatsApp (~texto~ sale tachado)."""
    partes = [f"*Ruta de compra {req.consecutivo}* — {req.destino}"]
    for n in notas or []:
        partes.append(f"📝 {n['texto']}")
    for n, p in enumerate(paradas, start=1):
        donde = "🛒 En línea" if p["tipo"] == "en_linea" else "📍 " + ", ".join(
            x for x in (p["direccion"], p["ciudad"]) if x) if p["direccion"] or p["ciudad"] else "📍 Presencial"
        partes.append(f"\n*{n}. {p['proveedor']}* ({p['orden']})\n{donde}"
                      + (f"\n☎️ {p['telefono']}" if p["telefono"] else "")
                      + (" — ❌ *YA NO SE VA A ESTA PARADA*" if p["toda_quitada"] else ""))
        for c in p["notas"]:
            partes.append(f"📝 {c['texto']}")
        for l in p["lineas"]:
            linea = f"• {l['cantidad']:g} × {l['producto'][:70]} a {_pesos(l['precio'])}"
            if l["quitada"]:
                partes.append(f"~{linea}~ ❌ *YA NO VA*" + (f": {l['motivo_quitada']}" if l["motivo_quitada"] else ""))
                continue
            partes.append(linea + (f"\n  {l['url']}" if l["url"] and p["tipo"] == "en_linea" else ""))
            for c in l["notas"]:
                partes.append(f"  📝 {c['texto']}")
        if not p["toda_quitada"]:
            partes.append(f"Total aquí: *{_pesos(p['total_bruto'])}*")
    partes.append(f"\n*Total de la compra: {_pesos(total)}*")
    return "\n".join(partes)


def pdf(datos: dict, empresa: dict) -> bytes:
    import io

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.units import mm
    from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    from .documentos.pdf import E_H2, E_NEG, E_NORMAL, E_PEQ, E_TIT, VERDE, _esc, _logo

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=12 * mm,
                            bottomMargin=12 * mm, title=f"Ruta de compra {datos['requerimiento']}")
    h = []
    cab = Table([[_logo(28), Paragraph(f"RUTA DE COMPRA<br/><font size=10>{_esc(datos['requerimiento'])} · "
                                       f"{_esc(datos['destino'])}</font>", E_TIT)]], colWidths=[50 * mm, None])
    cab.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    h += [cab, Spacer(1, 4 * mm),
          Paragraph(f"{_esc(empresa.get('nombre', ''))} · NIT {_esc(empresa.get('nit', ''))}. "
                    "Precios verificados por el agente de compras; confirmar al pagar.", E_PEQ), Spacer(1, 3 * mm)]
    for c in datos.get("notas") or []:
        h.append(_nota_pdf(c, E_NORMAL, _esc))
    if datos.get("notas"):
        h.append(Spacer(1, 3 * mm))
    for n, p in enumerate(datos["paradas"], start=1):
        donde = "Compra en línea" if p["tipo"] == "en_linea" else "Compra presencial"
        contacto = " · ".join(x for x in (p["direccion"], p["ciudad"], p["telefono"], p["email"]) if x)
        filas = [["Cant.", "Producto", "Precio", "Total"]]
        quitadas = []
        for l in p["lineas"]:
            prod = _esc(l["producto"][:120])
            if l["url"] and not l["quitada"]:
                prod += f"<br/><font size=6 color='#2563eb'>{_esc(l['url'][:110])}</font>"
            if l["quitada"]:
                prod = (f"<strike>{prod}</strike><br/><font size=7 color='#B91C1C'><b>YA NO VA</b>"
                        + (f": {_esc(l['motivo_quitada'])}" if l["motivo_quitada"] else "") + "</font>")
                quitadas.append(len(filas))
            for c in l["notas"]:
                prod += f"<br/><font size=7 color='#92400E'>Nota: {_esc(c['texto'])}</font>"
            filas.append([f"{l['cantidad']:g}", Paragraph(prod, E_NORMAL),
                          f"${l['precio']:,.0f}".replace(",", "."), f"${l['total']:,.0f}".replace(",", ".")])
        filas.append(["", Paragraph("<b>Total en esta parada</b>", E_NORMAL), "",
                      f"${p['total_bruto']:,.0f}".replace(",", ".")])
        t = Table(filas, colWidths=[14 * mm, None, 26 * mm, 28 * mm], repeatRows=1)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), VERDE), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"), ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ("ALIGN", (2, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LINEBELOW", (0, 1), (-1, -2), 0.3, colors.HexColor("#DDDDDD")),
            ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
        ] + [x for f in quitadas for x in (("TEXTCOLOR", (0, f), (-1, f), colors.HexColor("#9CA3AF")),
                                            ("BACKGROUND", (0, f), (-1, f), colors.HexColor("#FEF2F2")))]))
        h.append(KeepTogether([
            Paragraph(f"{n}. {_esc(p['proveedor'])} <font size=8 color='#666666'>({_esc(p['orden'])} · {donde}"
                      + (f" · NIT {_esc(p['nit'])}" if p["nit"] else "") + ")</font>", E_H2),
            Paragraph(_esc(contacto) or (_esc(p["sitio"]) if p["sitio"] else "Sin datos de contacto"), E_PEQ),
            *([Paragraph("<font color='#B91C1C'><b>YA NO SE VA A ESTA PARADA</b>: todo se consiguió por "
                         "aparte.</font>", E_NORMAL)] if p["toda_quitada"] else []),
            *[_nota_pdf(c, E_NORMAL, _esc) for c in p["notas"]],
            Spacer(1, 2 * mm), t, Spacer(1, 5 * mm)]))
    h.append(Paragraph(f"Total de la compra: ${datos['total']:,.0f}".replace(",", "."), E_NEG))
    doc.build(h)
    return buf.getvalue()


def _nota_pdf(c: dict, estilo, esc):
    from reportlab.platypus import Paragraph

    autor = f" <font size=7 color='#666666'>({esc(c['autor'])})</font>" if c.get("autor") else ""
    return Paragraph(f"<font color='#92400E'><b>Nota:</b> {esc(c['texto'])}</font>{autor}", estilo)
