"""Requerimientos, estudio de mercado, seleccion y generacion de ordenes."""
from __future__ import annotations

import uuid
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from agente_compras.mercado import fuentes as catalogo_fuentes

from .. import empresas, flujo, servicios
from ..ajustes import DIR_ARCHIVOS
from ..bd import obtener_sesion
from ..documentos import excel, pdf
from ..modelos import CotizacionManual, ItemRequerimiento, Proveedor, Requerimiento, Usuario
from ..seguridad import requiere, usuario_actual, usuario_por_token
from ..vistas import puede_ver, req_detalle, req_resumen, estudio_vista

router = APIRouter(prefix="/api/requerimientos", tags=["requerimientos"])

EXT_IMAGEN = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
EXT_DOC = EXT_IMAGEN | {".pdf", ".xlsx", ".xls", ".docx", ".doc"}
MAX_ARCHIVO = 8 * 1024 * 1024


class ItemEntrada(BaseModel):
    cantidad: float = Field(gt=0)
    unidad: str = "UND"
    programa: str = ""
    descripcion: str = Field(min_length=2)
    especificaciones: str = ""
    marca_preferida: str = ""
    acepta_equivalentes: bool = True
    observaciones: str = ""
    # El agente no cotiza este item: precio acordado en persona (ver flujo.py).
    no_cotizar: bool = False
    precio_acordado: Optional[float] = None
    proveedor_acordado_id: Optional[int] = None
    proveedor_acordado_nombre: str = ""

    @model_validator(mode="after")
    def _validar_acordado(self):
        if self.no_cotizar:
            if not self.precio_acordado or self.precio_acordado <= 0:
                raise ValueError("Un ítem sin cotización necesita el precio acordado")
            if not (self.proveedor_acordado_nombre or "").strip() and not self.proveedor_acordado_id:
                raise ValueError("Un ítem sin cotización necesita el proveedor acordado")
        return self


class RequerimientoEntrada(BaseModel):
    nombre_cargo: str = Field(min_length=3)
    area: str = ""
    destino: str = Field(min_length=2)
    tipo: str = ""
    programa_id: Optional[int] = None
    asignatura_id: Optional[int] = None
    fecha_requerida: Optional[date] = None
    prioridad: str = "normal"
    justificacion: str = ""
    fuentes: list[str] = []
    sitios_extra: list[str] = []
    proveedores_sugeridos: list[int] = []
    items: list[ItemEntrada] = Field(min_length=1)
    documento: str = ""  # archivo del que se extrajo (si se subio)
    enviar: bool = False


def guardar_archivo(archivo: UploadFile, carpeta: str, permitidas: set[str]) -> str:
    nombre = (archivo.filename or "archivo").replace("\\", "/").split("/")[-1]
    ext = ("." + nombre.rsplit(".", 1)[-1].lower()) if "." in nombre else ""
    if ext not in permitidas:
        raise HTTPException(400, f"Tipo de archivo no permitido ({ext or 'sin extensión'})")
    datos = archivo.file.read(MAX_ARCHIVO + 1)
    if len(datos) > MAX_ARCHIVO:
        raise HTTPException(400, "El archivo supera 8 MB")
    destino = DIR_ARCHIVOS / carpeta
    destino.mkdir(parents=True, exist_ok=True)
    final = f"{uuid.uuid4().hex[:12]}{ext}"
    (destino / final).write_bytes(datos)
    return f"{carpeta}/{final}"


def obtener(db: Session, u: Usuario, rid: int) -> Requerimiento:
    req = db.get(Requerimiento, rid)
    if not req or not puede_ver(u, req):
        raise HTTPException(404, "Requerimiento no encontrado")
    return req


def _item(req: Requerimiento, item_id: int) -> ItemRequerimiento:
    item = next((i for i in req.items if i.id == item_id), None)
    if not item:
        raise HTTPException(404, "Ítem no encontrado")
    return item


def _validar_fuentes(datos: RequerimientoEntrada) -> None:
    malas = [f for f in datos.fuentes if f not in catalogo_fuentes.POR_CLAVE]
    if malas:
        raise HTTPException(400, f"Fuentes desconocidas: {', '.join(malas)}")


def _aplicar(req: Requerimiento, datos: RequerimientoEntrada) -> None:
    req.nombre_cargo, req.area, req.destino, req.tipo = datos.nombre_cargo, datos.area, datos.destino, datos.tipo
    req.programa_id, req.asignatura_id = datos.programa_id, datos.asignatura_id
    req.fecha_requerida, req.prioridad, req.justificacion = datos.fecha_requerida, datos.prioridad, datos.justificacion
    req.fuentes = datos.fuentes
    req.sitios_extra = [s.strip() for s in datos.sitios_extra if s.strip()][:8]
    req.proveedores_sugeridos = datos.proveedores_sugeridos
    if datos.documento:
        req.documento = datos.documento
    imagenes = {i.orden: i.imagen for i in req.items}
    req.items.clear()
    for n, it in enumerate(datos.items):
        req.items.append(ItemRequerimiento(orden=n, imagen=imagenes.get(n, ""), **it.model_dump()))


# ---------------------------------------------------------------------------
@router.get("")
def listar(estado: str = "", q: str = "", mios: bool = False, u: Usuario = Depends(usuario_actual),
           db: Session = Depends(obtener_sesion), empresa: str = Depends(empresas.activa)):
    consulta = select(Requerimiento).where(Requerimiento.empresa == empresa).order_by(Requerimiento.creado_en.desc())
    if mios or not u.tiene("financiera"):
        consulta = consulta.where(Requerimiento.solicitante_id == u.id)
    if estado:
        consulta = consulta.where(Requerimiento.estado.in_(estado.split(",")))
    if q:
        like = f"%{q}%"
        consulta = consulta.where(or_(Requerimiento.consecutivo.ilike(like), Requerimiento.destino.ilike(like),
                                      Requerimiento.nombre_cargo.ilike(like), Requerimiento.area.ilike(like)))
    return [req_resumen(r) for r in db.scalars(consulta.limit(500))]


@router.post("")
def crear(datos: RequerimientoEntrada, u: Usuario = Depends(requiere("solicitante", "financiera")),
          db: Session = Depends(obtener_sesion), empresa: str = Depends(empresas.activa)):
    _validar_fuentes(datos)
    req = Requerimiento(consecutivo=servicios.siguiente_consecutivo(db, "requerimiento", empresa), empresa=empresa,
                        solicitante_id=u.id,
                        fecha_solicitud=date.today())
    _aplicar(req, datos)
    db.add(req)
    db.flush()
    servicios.registrar(db, "requerimiento", req.id, u, "creado", f"{len(req.items)} ítem(s)")
    if datos.enviar:
        flujo.enviar(db, req, u)
    db.commit()
    return req_detalle(db, u, req)


EXT_REQ = {".pdf", ".xlsx", ".xlsm", ".docx", ".csv", ".txt"}


@router.post("/extraer")
def extraer(archivo: UploadFile = File(...), u: Usuario = Depends(requiere("solicitante", "financiera"))):
    """Lee un requerimiento en PDF/Excel/Word y devuelve los datos para llenar el formulario."""
    from agente_compras.extraccion import leer_requerimiento

    ruta = guardar_archivo(archivo, "requerimientos", EXT_REQ)
    try:
        datos = leer_requerimiento((DIR_ARCHIVOS / ruta).read_bytes(), archivo.filename or "requerimiento")
    except Exception as exc:
        raise HTTPException(422, f"No se pudo leer el documento: {str(exc)[:300]}")
    if not datos.items:
        raise HTTPException(422, "No encontré elementos para comprar en el documento")
    return {"documento": ruta, "nombre": archivo.filename, **datos.model_dump()}


@router.get("/{rid}")
def detalle(rid: int, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    return req_detalle(db, u, obtener(db, u, rid))


@router.put("/{rid}")
def editar(rid: int, datos: RequerimientoEntrada, u: Usuario = Depends(usuario_actual),
           db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    if "editar" not in req_detalle(db, u, req)["acciones"]:
        raise HTTPException(403, "Solo el solicitante puede editar un borrador o un requerimiento rechazado")
    _validar_fuentes(datos)
    _aplicar(req, datos)
    servicios.registrar(db, "requerimiento", req.id, u, "editado")
    if datos.enviar:
        flujo.enviar(db, req, u)
    db.commit()
    return req_detalle(db, u, req)


@router.post("/{rid}/enviar")
def enviar(rid: int, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    if req.solicitante_id != u.id and not u.tiene("admin"):
        raise HTTPException(403, "Solo el solicitante puede enviar el requerimiento")
    flujo.enviar(db, req, u)
    db.commit()
    return req_detalle(db, u, req)


class Decision(BaseModel):
    aprobado: bool
    motivo: str = ""


@router.post("/{rid}/verificar")
def verificar(rid: int, datos: Decision, u: Usuario = Depends(requiere("financiera")),
              db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    flujo.verificar(db, req, u, datos.aprobado, datos.motivo)
    db.commit()
    return req_detalle(db, u, req)


class Motivo(BaseModel):
    motivo: str = ""


@router.post("/{rid}/cancelar")
def cancelar(rid: int, datos: Motivo, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    from ..vistas import acciones_req

    if "cancelar" not in acciones_req(u, req):
        raise HTTPException(403, "No puede cancelar este requerimiento")
    flujo.cancelar(db, req, u, datos.motivo)
    db.commit()
    return req_detalle(db, u, req)


@router.post("/{rid}/items/{item_id}/imagen")
def subir_imagen(rid: int, item_id: int, archivo: UploadFile = File(...), u: Usuario = Depends(usuario_actual),
                 db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    if req.solicitante_id != u.id and not u.tiene("financiera"):
        raise HTTPException(403, "No puede modificar este requerimiento")
    item = _item(req, item_id)
    item.imagen = guardar_archivo(archivo, f"req{req.id}", EXT_IMAGEN)
    db.commit()
    return {"imagen": item.imagen}


# --- Estudio de mercado -----------------------------------------------------
@router.get("/{rid}/estudio")
def ver_estudio(rid: int, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    return estudio_vista(db, obtener(db, u, rid))


class Reestudio(BaseModel):
    instrucciones: str = ""
    items_ids: list[int] = []


@router.post("/{rid}/estudio")
def reestudiar(rid: int, datos: Reestudio, u: Usuario = Depends(requiere("financiera")),
               db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    if req.estado not in ("estudio_listo",) and not (req.estado == "en_estudio" and req.estudios
                                                    and req.estudios[-1].estado == "error"):
        raise HTTPException(409, "Solo se puede re-estudiar cuando el estudio está listo")
    flujo.iniciar_estudio(db, req, u, datos.instrucciones.strip(), datos.items_ids or None)
    db.commit()
    return estudio_vista(db, req)


class Seleccion(BaseModel):
    oferta_id: Optional[str] = None


@router.post("/{rid}/items/{item_id}/seleccion")
def seleccionar(rid: int, item_id: int, datos: Seleccion, u: Usuario = Depends(requiere("financiera")),
                db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    flujo.seleccionar(db, req, _item(req, item_id), datos.oferta_id, u)
    db.commit()
    return {"ok": True}


class Exclusion(BaseModel):
    excluido: bool
    motivo: str = ""


@router.post("/{rid}/items/{item_id}/excluir")
def excluir(rid: int, item_id: int, datos: Exclusion, u: Usuario = Depends(requiere("financiera")),
            db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    flujo.exigir_estado(req, "estudio_listo")
    item = _item(req, item_id)
    item.excluido = datos.excluido
    if datos.excluido:
        item.seleccion = None
    servicios.registrar(db, "requerimiento", req.id, u, "item_excluido" if datos.excluido else "item_incluido",
                        f"Ítem {item.orden + 1}: {datos.motivo}")
    db.commit()
    return {"ok": True}


@router.post("/{rid}/usar-recomendadas")
def usar_recomendadas(rid: int, u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    n = flujo.usar_recomendadas(db, req, u)
    db.commit()
    return {"seleccionados": n}


@router.post("/{rid}/cotizaciones")
def agregar_cotizacion(
    rid: int, item_id: int = Form(...), proveedor_id: Optional[int] = Form(None),
    proveedor_nombre: str = Form(""), descripcion: str = Form(""), precio_unitario: float = Form(..., gt=0),
    unidades_paquete: float = Form(1, gt=0), incluye_iva: bool = Form(True), vigencia: str = Form(""),
    plazo_entrega: str = Form(""), forma_pago: str = Form(""), garantia: str = Form(""),
    observaciones: str = Form(""), archivo: Optional[UploadFile] = File(None),
    u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion),
):
    req = obtener(db, u, rid)
    flujo.exigir_estado(req, "estudio_listo", "en_estudio")
    item = _item(req, item_id)
    prov = db.get(Proveedor, proveedor_id) if proveedor_id else None
    nombre = prov.nombre if prov else proveedor_nombre.strip()
    if not nombre:
        raise HTTPException(400, "Indique el proveedor")
    c = CotizacionManual(requerimiento_id=req.id, item_id=item.id, proveedor_id=prov.id if prov else None,
                         proveedor_nombre=nombre, descripcion=descripcion, precio_unitario=precio_unitario,
                         unidades_paquete=unidades_paquete, incluye_iva=incluye_iva, vigencia=vigencia,
                         plazo_entrega=plazo_entrega, forma_pago=forma_pago, garantia=garantia,
                         observaciones=observaciones, creado_por_id=u.id)
    if archivo and archivo.filename:
        c.archivo = guardar_archivo(archivo, f"req{req.id}", EXT_DOC)
    db.add(c)
    servicios.registrar(db, "requerimiento", req.id, u, "cotizacion_manual",
                        f"Ítem {item.orden + 1}: {nombre} ${precio_unitario:,.0f}".replace(",", "."))
    db.commit()
    return {"id": c.id, "oferta_id": f"manual-{c.id}"}


@router.delete("/{rid}/cotizaciones/{cid}")
def borrar_cotizacion(rid: int, cid: int, u: Usuario = Depends(requiere("financiera")),
                      db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    c = db.get(CotizacionManual, cid)
    if not c or c.requerimiento_id != req.id:
        raise HTTPException(404, "Cotización no encontrada")
    for i in req.items:
        if (i.seleccion or {}).get("id") == f"manual-{cid}":
            i.seleccion = None
    db.delete(c)
    servicios.registrar(db, "requerimiento", req.id, u, "cotizacion_eliminada", c.proveedor_nombre)
    db.commit()
    return {"ok": True}


class GenerarOrdenes(BaseModel):
    forma_pago: str = "contado"
    observaciones: str = ""
    confirmar_cambios: bool = False
    dejar_pendientes: bool = False  # generar sin los items que no tienen opcion


@router.post("/{rid}/ordenes")
def generar_ordenes(rid: int, datos: GenerarOrdenes, u: Usuario = Depends(requiere("financiera")),
                    db: Session = Depends(obtener_sesion)):
    req = obtener(db, u, rid)
    if datos.forma_pago not in ("contado", "credito"):
        raise HTTPException(400, "Forma de pago inválida")
    r = flujo.generar_ordenes(db, req, u, forma_pago=datos.forma_pago, observaciones=datos.observaciones,
                              confirmar_cambios=datos.confirmar_cambios, dejar_pendientes=datos.dejar_pendientes)
    db.commit()
    return r


@router.get("/{rid}/solicitud-cotizacion")
def solicitud_cotizacion(rid: int, proveedor_id: Optional[int] = None, u: Usuario = Depends(requiere("financiera")),
                         db: Session = Depends(obtener_sesion)):
    """Texto de solicitud de cotizacion para proveedores locales (paso "enviar
    solicitud de cotizacion al proveedor" del flujograma)."""
    req = obtener(db, u, rid)
    emp = empresas.datos(db, req.empresa)
    prov = db.get(Proveedor, proveedor_id) if proveedor_id else None
    lineas = "\n".join(
        f"{n}. {i.cantidad:g} {i.unidad} - {i.descripcion}" + (f" ({i.especificaciones})" if i.especificaciones else "")
        for n, i in enumerate([i for i in req.items if not i.excluido], start=1))
    cuerpo = (f"Señores {prov.nombre if prov else '[proveedor]'}:\n\n"
              f"{emp['nombre']} (NIT {emp['nit']}) solicita cotización de los siguientes elementos "
              f"(requerimiento {req.consecutivo}):\n\n{lineas}\n\n"
              "Por favor indicar valor unitario, IVA, vigencia de la oferta, plazo de entrega, forma de pago y "
              "garantía. Adjuntar RUT y certificado de cámara de comercio si no son proveedores registrados.\n\n"
              f"Cordialmente,\n{u.nombre}\n{u.cargo or 'Compras'} - {emp['nombre']}\n{emp['telefono']}")
    return {"asunto": f"Solicitud de cotización {req.consecutivo} - {emp['nombre']}", "cuerpo": cuerpo,
            "para": prov.email if prov else ""}


@router.post("/{rid}/reabrir")
def reabrir(rid: int, u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion)):
    """Financiera quiere cambiar alguna opcion antes de aprobar."""
    req = obtener(db, u, rid)
    flujo.reabrir(db, req, u)
    db.commit()
    return req_detalle(db, u, req)


@router.get("/{rid}/ruta")
def ver_ruta(rid: int, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    from .. import ruta

    return ruta.construir(db, obtener(db, u, rid))


@router.get("/{rid}/documentos/ruta.pdf")
def doc_ruta(rid: int, token: str = Query(...), db: Session = Depends(obtener_sesion)):
    from .. import ruta

    u = _usuario_descarga(token, db)
    req = obtener(db, u, rid)
    datos = ruta.pdf(ruta.construir(db, req), empresas.datos(db, req.empresa))
    return _archivo(datos, f"Ruta_compra_{req.consecutivo}.pdf", "application/pdf")


# --- Documentos -------------------------------------------------------------
def _usuario_descarga(token: str, db: Session) -> Usuario:
    u = usuario_por_token(token, db)
    if not u:
        raise HTTPException(401, "Sesión vencida")
    return u


def _archivo(datos: bytes, nombre: str, tipo: str) -> Response:
    return Response(datos, media_type=tipo, headers={"Content-Disposition": f'inline; filename="{nombre}"'})


@router.get("/{rid}/documentos/estudio.pdf")
def doc_estudio(rid: int, token: str = Query(...), db: Session = Depends(obtener_sesion)):
    u = _usuario_descarga(token, db)
    req = obtener(db, u, rid)
    e = flujo.estudio_vigente(req)
    if not e:
        raise HTTPException(404, "Aún no hay estudio de mercado")
    datos = pdf.pdf_estudio(req, e.resultado or {}, [i for i in req.items], empresas.datos(db, req.empresa),
                            e.version, e.terminado_en)
    return _archivo(datos, f"Estudio_mercado_{req.consecutivo}.pdf", "application/pdf")


@router.get("/{rid}/documentos/cuadro.xlsx")
def doc_cuadro(rid: int, token: str = Query(...), db: Session = Depends(obtener_sesion)):
    u = _usuario_descarga(token, db)
    req = obtener(db, u, rid)
    filas = []
    for i in req.items:
        if i.excluido:
            continue
        validas = [o.model_dump(mode="json") for o in flujo.ofertas_item(db, req, i)
                   if o.relevancia in ("exacto", "equivalente") and o.metodo != "buscador" and o.precio]
        validas.sort(key=lambda o: o.get("precio_unitario") or 1e18)
        filas.append({"item": i, "ofertas": validas, "seleccion": i.seleccion})
    datos = excel.cuadro_comparativo(req, filas, empresas.datos(db, req.empresa), servicios.config(db, "firmas"))
    return _archivo(datos, f"Cuadro_comparativo_{req.consecutivo}.xlsx",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


@router.get("/{rid}/documentos/requerimiento.xlsx")
def doc_requerimiento(rid: int, token: str = Query(...), db: Session = Depends(obtener_sesion)):
    u = _usuario_descarga(token, db)
    req = obtener(db, u, rid)
    datos = excel.formato_requerimiento(req, empresas.datos(db, req.empresa))
    return _archivo(datos, f"Requerimiento_{req.consecutivo}.xlsx",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


# --- Cotizaciones por WhatsApp con proveedores locales ----------------------
def _origen(request: Request) -> str:
    return str(request.headers.get("origin") or request.base_url).rstrip("/")


def _vista_solicitud(db: Session, s, request: Request) -> dict:
    from .. import cotizacion_wa

    prov = db.get(Proveedor, s.proveedor_id)
    return cotizacion_wa.vista(s, prov, f"{_origen(request)}/cotizar/{s.token}")


@router.get("/{rid}/whatsapp")
def solicitudes_whatsapp(rid: int, request: Request, u: Usuario = Depends(requiere("financiera")),
                         db: Session = Depends(obtener_sesion)):
    from ..modelos import SolicitudCotizacion

    req = obtener(db, u, rid)
    filas = db.scalars(select(SolicitudCotizacion).where(SolicitudCotizacion.requerimiento_id == req.id)
                       .order_by(SolicitudCotizacion.id.desc()))
    return [_vista_solicitud(db, s, request) for s in filas]


class NuevaSolicitudWA(BaseModel):
    proveedor_id: int
    item_ids: list[int] = []
    canal: str = Field("simulado", pattern="^(simulado|manual)$")


@router.post("/{rid}/whatsapp")
def pedir_whatsapp(rid: int, datos: NuevaSolicitudWA, request: Request,
                   u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion)):
    from .. import cotizacion_wa

    req = obtener(db, u, rid)
    prov = db.get(Proveedor, datos.proveedor_id)
    if not prov or not prov.activo:
        raise HTTPException(404, "Proveedor no encontrado")
    s = cotizacion_wa.crear(db, req, prov, datos.item_ids, datos.canal, u)
    db.commit()
    return _vista_solicitud(db, s, request)


class RespuestaWA(BaseModel):
    texto: str = Field(min_length=1, max_length=3000)


@router.post("/{rid}/whatsapp/{sid}/respuesta")
def pegar_respuesta_whatsapp(rid: int, sid: int, datos: RespuestaWA, request: Request,
                             u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion)):
    """Financiera pega lo que el proveedor contesto por WhatsApp."""
    from .. import cotizacion_wa
    from ..modelos import SolicitudCotizacion

    req = obtener(db, u, rid)
    s = db.get(SolicitudCotizacion, sid)
    if not s or s.requerimiento_id != req.id:
        raise HTTPException(404, "Solicitud no encontrada")
    r = cotizacion_wa.recibir(db, s, datos.texto, canal="manual")
    db.commit()
    return {**r, "solicitud": _vista_solicitud(db, s, request)}


@router.post("/{rid}/whatsapp/{sid}/cerrar")
def cerrar_whatsapp(rid: int, sid: int, request: Request, u: Usuario = Depends(requiere("financiera")),
                    db: Session = Depends(obtener_sesion)):
    from ..modelos import SolicitudCotizacion

    req = obtener(db, u, rid)
    s = db.get(SolicitudCotizacion, sid)
    if not s or s.requerimiento_id != req.id:
        raise HTTPException(404, "Solicitud no encontrada")
    s.estado = "cerrada"
    db.commit()
    return _vista_solicitud(db, s, request)


# --- Notas sobre la ruta de compra -------------------------------------------
class NuevaNotaRuta(BaseModel):
    texto: str = Field("", max_length=500)
    orden_id: Optional[int] = None
    linea_id: Optional[int] = None
    quitar: bool = False  # la linea ya no se compra (se consiguio aparte)


@router.post("/{rid}/ruta/notas")
def agregar_nota_ruta(rid: int, datos: NuevaNotaRuta, u: Usuario = Depends(requiere("financiera")),
                      db: Session = Depends(obtener_sesion)):
    from .. import ruta
    from ..modelos import LineaOrden, NotaRuta, OrdenCompra

    req = obtener(db, u, rid)
    orden_id = datos.orden_id
    if datos.linea_id:
        linea = db.get(LineaOrden, datos.linea_id)
        if not linea:
            raise HTTPException(404, "Línea no encontrada")
        orden_id = linea.orden_id
    if orden_id:
        oc = db.get(OrdenCompra, orden_id)
        if not oc or oc.requerimiento_id != req.id:
            raise HTTPException(404, "Orden no encontrada")
    if datos.quitar and not datos.linea_id:
        raise HTTPException(400, "Para marcar «ya no va» indique la línea")
    texto = datos.texto.strip()
    if not texto and not datos.quitar:
        raise HTTPException(400, "Escriba el comentario")
    nota = None
    if datos.quitar:
        nota = db.scalar(select(NotaRuta).where(NotaRuta.linea_id == datos.linea_id, NotaRuta.quitar.is_(True)))
    if nota is None:
        nota = NotaRuta(requerimiento_id=req.id, orden_id=orden_id, linea_id=datos.linea_id,
                        quitar=datos.quitar, autor_id=u.id)
        db.add(nota)
    nota.texto = texto
    servicios.registrar(db, "requerimiento", req.id, u, "ruta_ya_no_va" if datos.quitar else "ruta_nota",
                        texto[:200] or "Sin motivo")
    db.commit()
    return ruta.construir(db, req)


@router.delete("/{rid}/ruta/notas/{nid}")
def borrar_nota_ruta(rid: int, nid: int, u: Usuario = Depends(requiere("financiera")),
                     db: Session = Depends(obtener_sesion)):
    from .. import ruta
    from ..modelos import NotaRuta

    req = obtener(db, u, rid)
    nota = db.get(NotaRuta, nid)
    if not nota or nota.requerimiento_id != req.id:
        raise HTTPException(404, "Nota no encontrada")
    db.delete(nota)
    servicios.registrar(db, "requerimiento", req.id, u, "ruta_nota_borrada",
                        "Vuelve a la ruta" if nota.quitar else nota.texto[:200])
    db.commit()
    return ruta.construir(db, req)
