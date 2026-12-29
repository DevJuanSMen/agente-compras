"""Ficha del proveedor: documentos, responsabilidades, anotaciones e historial de pedidos.
Todo es de financiera: incluye datos bancarios y observaciones internas."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .. import memoria, retenciones, rut, servicios
from ..ajustes import DIR_ARCHIVOS
from ..bd import obtener_sesion
from ..modelos import ESTADOS_OC, AnotacionProveedor, Evento, OrdenCompra, Proveedor, Usuario
from ..seguridad import requiere
from .general import proveedor_dict
from .requerimientos import _usuario_descarga, guardar_archivo

router = APIRouter(prefix="/api/proveedores", tags=["proveedores"])

DOCUMENTOS = {"rut": "RUT", "certificado_bancario": "Certificado bancario"}
TIPOS_ANOTACION = ("observacion", "positiva", "negativa")
NO_CUENTAN = ("anulada", "rechazada")  # esos pedidos nunca llegaron a entregarse


def _proveedor(db: Session, pid: int) -> Proveedor:
    p = db.get(Proveedor, pid)
    if not p:
        raise HTTPException(404, "Proveedor no encontrado")
    return p


def _tipo_documento(tipo: str) -> str:
    if tipo not in DOCUMENTOS:
        raise HTTPException(404, "Documento desconocido")
    return tipo


def _ordenes(db: Session, p: Proveedor) -> list[OrdenCompra]:
    """Las del proveedor. Las que no quedaron enlazadas al listado se reconocen por el nombre."""
    return list(db.scalars(select(OrdenCompra).where(or_(
        OrdenCompra.proveedor_id == p.id,
        OrdenCompra.proveedor_id.is_(None) & (func.lower(OrdenCompra.proveedor_nombre) == p.nombre.lower())),
    ).order_by(OrdenCompra.fecha.desc(), OrdenCompra.id.desc())))


def _pedido(o: OrdenCompra, novedades: list[Evento]) -> dict:
    devuelto = any(e.accion == "devolucion" for e in novedades)
    if o.estado == "recibida":
        resultado = "cumplio_tras_devolucion" if devuelto else "cumplio"
    elif o.estado == "recibida_novedad":
        resultado = "no_cumplio_aceptado"
    elif o.estado == "devolucion":
        resultado = "devolucion"
    elif o.estado in NO_CUENTAN:
        resultado = "no_aplica"
    else:
        resultado = "en_curso"
    dias = None
    if o.recibida_en and o.aprobada_en and resultado != "devolucion":
        dias = max((o.recibida_en - o.aprobada_en).total_seconds() / 86400, 0)
    return {"id": o.id, "numero": o.numero, "fecha": o.fecha.isoformat(), "estado": o.estado,
            "estado_texto": ESTADOS_OC.get(o.estado, o.estado), "requerimiento": o.requerimiento.consecutivo if o.requerimiento else "",
            "requerimiento_id": o.requerimiento_id, "total_pagar": o.total_pagar, "resultado": resultado,
            "devuelto": devuelto, "dias_entrega": dias, "recibida_en": o.recibida_en.isoformat() if o.recibida_en else None,
            "notas_recepcion": o.notas_recepcion, "lineas": [l.descripcion for l in o.lineas],
            "novedades": [{"accion": e.accion, "detalle": e.detalle, "fecha": e.creado_en.isoformat(),
                           "usuario": e.usuario.nombre if e.usuario else "Agente"} for e in novedades]}


def _resumen(pedidos: list[dict], anotaciones: list[AnotacionProveedor]) -> dict:
    validos = [x for x in pedidos if x["resultado"] != "no_aplica"]
    evaluados = [x for x in validos if x["resultado"] != "en_curso"]
    cumplidos = sum(1 for x in evaluados if x["resultado"] == "cumplio")
    dias = [x["dias_entrega"] for x in evaluados if x["dias_entrega"] is not None]
    return {
        "pedidos": len(validos), "valor_total": sum(x["total_pagar"] for x in validos),
        "evaluados": len(evaluados), "en_curso": len(validos) - len(evaluados), "cumplidos": cumplidos,
        "aceptados_con_novedad": sum(1 for x in evaluados if x["resultado"] == "no_cumplio_aceptado"),
        "devoluciones": sum(1 for x in evaluados if x["devuelto"]),
        "pct_cumplimiento": round(100 * cumplidos / len(evaluados)) if evaluados else None,
        "dias_entrega_promedio": sum(dias) / len(dias) if dias else None,
        "ultima_compra": validos[0]["fecha"] if validos else None,
        "anotaciones_positivas": sum(1 for a in anotaciones if a.tipo == "positiva"),
        "anotaciones_negativas": sum(1 for a in anotaciones if a.tipo == "negativa"),
    }


def _anotacion(a: AnotacionProveedor, u: Usuario) -> dict:
    return {"id": a.id, "tipo": a.tipo, "texto": a.texto, "fecha": a.creado_en.isoformat(),
            "autor": a.autor.nombre if a.autor else "", "orden_id": a.orden_id,
            "orden": a.orden.numero if a.orden else "", "puede_borrar": a.autor_id == u.id or u.tiene("admin")}


@router.get("/{pid}/ficha")
def ficha(pid: int, u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion)):
    p = _proveedor(db, pid)
    ordenes = _ordenes(db, p)
    novedades: dict[int, list[Evento]] = {}
    if ordenes:
        for e in db.scalars(select(Evento).where(
                Evento.entidad == "orden", Evento.entidad_id.in_([o.id for o in ordenes]),
                Evento.accion.in_(["devolucion", "recibida_novedad"])).order_by(Evento.creado_en)):
            novedades.setdefault(e.entidad_id, []).append(e)
    pedidos = [_pedido(o, novedades.get(o.id, [])) for o in ordenes]
    anotaciones = list(db.scalars(select(AnotacionProveedor).where(AnotacionProveedor.proveedor_id == p.id)
                                  .order_by(AnotacionProveedor.creado_en.desc(), AnotacionProveedor.id.desc())))
    docs = p.documentos or {}
    return {
        "proveedor": proveedor_dict(p),
        "documentos": {t: ({"nombre": docs[t].get("nombre", ""), "cargado_en": docs[t].get("cargado_en")} if t in docs else None)
                       for t in DOCUMENTOS},
        "responsabilidades": p.responsabilidades or [],
        "rut": _rut_vista(p),
        "resumen": _resumen(pedidos, anotaciones),
        "pedidos": pedidos,
        "anotaciones": [_anotacion(a, u) for a in anotaciones],
        # Que le ha comprado la institucion (historico de Siigo y ordenes aprobadas).
        "productos": memoria.productos_de_proveedor(db, p.id),
    }


# --- Documentos (solo PDF) ---------------------------------------------------
def _borrar_archivo(ruta: str) -> None:
    (DIR_ARCHIVOS / ruta).unlink(missing_ok=True)


@router.post("/{pid}/documentos/{tipo}")
def subir_documento(pid: int, tipo: str, archivo: UploadFile = File(...), u: Usuario = Depends(requiere("financiera")),
                    db: Session = Depends(obtener_sesion)):
    p = _proveedor(db, pid)
    _tipo_documento(tipo)
    if archivo.file.read(5) != b"%PDF-":
        raise HTTPException(400, f"El {DOCUMENTOS[tipo]} debe ser un archivo PDF")
    archivo.file.seek(0)
    ruta = guardar_archivo(archivo, f"proveedores/{p.id}", {".pdf"})
    docs = dict(p.documentos or {})
    anterior = (docs.get(tipo) or {}).get("archivo")
    docs[tipo] = {"archivo": ruta, "nombre": archivo.filename or f"{tipo}.pdf",
                  "cargado_en": datetime.now(timezone.utc).isoformat()}
    p.documentos = docs
    servicios.registrar(db, "proveedor", p.id, u, "documento_cargado", DOCUMENTOS[tipo])
    db.commit()
    if anterior:
        _borrar_archivo(anterior)
    if tipo == "rut":
        _leer_rut(db, p, u)
        db.commit()
        return {"ok": True, "rut": _rut_vista(p)}
    return {"ok": True}


@router.delete("/{pid}/documentos/{tipo}")
def quitar_documento(pid: int, tipo: str, u: Usuario = Depends(requiere("financiera")),
                     db: Session = Depends(obtener_sesion)):
    p = _proveedor(db, pid)
    _tipo_documento(tipo)
    docs = dict(p.documentos or {})
    actual = docs.pop(tipo, None)
    if actual:
        p.documentos = docs
        if tipo == "rut":
            p.rut_datos = None  # lo leido era de ese PDF
        servicios.registrar(db, "proveedor", p.id, u, "documento_quitado", DOCUMENTOS[tipo])
        db.commit()
        _borrar_archivo(actual["archivo"])
    return {"ok": True}


@router.get("/{pid}/documentos/{tipo}")
def ver_documento(pid: int, tipo: str, token: str = Query(...), db: Session = Depends(obtener_sesion)):
    u = _usuario_descarga(token, db)
    if not u.tiene("financiera"):
        raise HTTPException(404, "Documento no encontrado")
    p = _proveedor(db, pid)
    doc = (p.documentos or {}).get(_tipo_documento(tipo))
    destino = DIR_ARCHIVOS / doc["archivo"] if doc else None
    if not destino or not destino.is_file():
        raise HTTPException(404, "Documento no encontrado")
    return FileResponse(destino, media_type="application/pdf", filename=f"{DOCUMENTOS[tipo]} - {p.nombre}.pdf",
                        content_disposition_type="inline")


# --- Responsabilidades -------------------------------------------------------
class Responsabilidades(BaseModel):
    responsabilidades: list[str]


@router.put("/{pid}/responsabilidades")
def guardar_responsabilidades(pid: int, datos: Responsabilidades, u: Usuario = Depends(requiere("financiera")),
                              db: Session = Depends(obtener_sesion)):
    p = _proveedor(db, pid)
    p.responsabilidades = [t for t in (x.strip() for x in datos.responsabilidades) if t]
    servicios.registrar(db, "proveedor", p.id, u, "responsabilidades", "; ".join(p.responsabilidades)[:1000])
    db.commit()
    return {"responsabilidades": p.responsabilidades}


# --- Anotaciones -------------------------------------------------------------
class AnotacionEntrada(BaseModel):
    texto: str = Field(min_length=2)
    tipo: str = "observacion"
    orden_id: Optional[int] = None


@router.post("/{pid}/anotaciones")
def anotar(pid: int, datos: AnotacionEntrada, u: Usuario = Depends(requiere("financiera")),
           db: Session = Depends(obtener_sesion)):
    p = _proveedor(db, pid)
    if datos.tipo not in TIPOS_ANOTACION:
        raise HTTPException(400, "Tipo de anotación inválido")
    if datos.orden_id and datos.orden_id not in {o.id for o in _ordenes(db, p)}:
        raise HTTPException(400, "Ese pedido no es de este proveedor")
    a = AnotacionProveedor(proveedor_id=p.id, orden_id=datos.orden_id, tipo=datos.tipo, texto=datos.texto.strip(),
                           autor_id=u.id)
    db.add(a)
    db.flush()
    servicios.registrar(db, "proveedor", p.id, u, "anotacion", a.texto[:1000])
    db.commit()
    return _anotacion(a, u)


@router.delete("/{pid}/anotaciones/{aid}")
def borrar_anotacion(pid: int, aid: int, u: Usuario = Depends(requiere("financiera")),
                     db: Session = Depends(obtener_sesion)):
    a = db.get(AnotacionProveedor, aid)
    if not a or a.proveedor_id != pid:
        raise HTTPException(404, "Anotación no encontrada")
    if a.autor_id != u.id and not u.tiene("admin"):
        raise HTTPException(403, "Solo quien la escribió o un administrador puede borrarla")
    servicios.registrar(db, "proveedor", pid, u, "anotacion_borrada", a.texto[:1000])
    db.delete(a)
    db.commit()
    return {"ok": True}


# --- Informacion del RUT -----------------------------------------------------
def _rut_vista(p: Proveedor) -> dict | None:
    if not p.rut_datos:
        return None
    return {**p.rut_datos, "diferencias": rut.comparar(p.rut_datos, p),
            "codigos": rut.CODIGOS, "fiscal": retenciones.perfil_fiscal(p)}


def _leer_rut(db: Session, p: Proveedor, u: Usuario) -> None:
    doc = (p.documentos or {}).get("rut")
    if not doc:
        raise HTTPException(404, "Primero cargue el RUT en PDF")
    try:
        datos = rut.leer((DIR_ARCHIVOS / doc["archivo"]).read_bytes(), doc.get("nombre") or "rut.pdf")
    except Exception as exc:
        datos = {"error": f"No se pudo leer el RUT: {str(exc)[:300]}", "extraido_en": datetime.now(timezone.utc).isoformat()}
    p.rut_datos = datos
    servicios.registrar(db, "proveedor", p.id, u, "rut_leido",
                        datos.get("error") or f"{len(datos.get('responsabilidades', []))} responsabilidad(es)"
                        + (" · autorretenedor" if datos.get("autorretenedor") else ""))


@router.post("/{pid}/rut/leer")
def leer_rut(pid: int, u: Usuario = Depends(requiere("financiera")), db: Session = Depends(obtener_sesion)):
    p = _proveedor(db, pid)
    _leer_rut(db, p, u)
    db.commit()
    return _rut_vista(p)


class RespRut(BaseModel):
    codigo: str = Field(min_length=1, max_length=3)
    descripcion: str = ""


class DatosRut(BaseModel):
    nit: str = ""
    dv: str = ""
    tipo_contribuyente: str = ""
    razon_social: str = ""
    nombre_comercial: str = ""
    sigla: str = ""
    pais: str = ""
    departamento: str = ""
    ciudad: str = ""
    direccion: str = ""
    email: str = ""
    telefono: str = ""
    actividad_principal: str = ""
    actividades_secundarias: list[str] = []
    responsabilidades: list[RespRut] = []
    fecha_documento: str = ""
    numero_formulario: str = ""


@router.put("/{pid}/rut")
def corregir_rut(pid: int, datos: DatosRut, u: Usuario = Depends(requiere("financiera")),
                 db: Session = Depends(obtener_sesion)):
    """Financiera revisa y corrige lo leido. Queda marcado como revisado."""
    p = _proveedor(db, pid)
    if "rut" not in (p.documentos or {}):
        raise HTTPException(409, "Primero cargue el RUT en PDF")
    anterior = dict(p.rut_datos or {})
    nuevo = rut.completar({**anterior, **datos.model_dump(exclude_unset=True), "error": None})
    nuevo.update({"revisado": True, "revisado_por": u.nombre, "revisado_en": datetime.now(timezone.utc).isoformat()})
    nuevo.pop("error", None)
    p.rut_datos = nuevo
    servicios.registrar(db, "proveedor", p.id, u, "rut_revisado",
                        "Responsabilidades: " + ", ".join(r["codigo"] for r in nuevo["responsabilidades"]))
    db.commit()
    return _rut_vista(p)


class AplicarRut(BaseModel):
    campos: list[str] = ["nit", "nombre", "direccion", "ciudad", "telefono", "email"]


@router.post("/{pid}/rut/aplicar")
def aplicar_rut(pid: int, datos: AplicarRut, u: Usuario = Depends(requiere("financiera")),
                db: Session = Depends(obtener_sesion)):
    """Pasa a la ficha del proveedor los datos del RUT que financiera elija."""
    p = _proveedor(db, pid)
    r = p.rut_datos or {}
    if not r or r.get("error"):
        raise HTTPException(409, "No hay datos del RUT para aplicar")
    cambios = []
    def poner(campo: str, valor: str, limite: int) -> None:
        valor = (valor or "").strip()[:limite]
        if valor and getattr(p, campo) != valor:
            cambios.append(f"{campo}: {getattr(p, campo) or '—'} → {valor}")
            setattr(p, campo, valor)
    if "nit" in datos.campos and r.get("nit"):
        poner("identificacion", r["nit"], 40)
        poner("dv", r.get("dv", ""), 4)
        p.tipo_identificacion = "NIT"
    if "nombre" in datos.campos:
        poner("nombre", r.get("razon_social", ""), 200)
    if "direccion" in datos.campos:
        poner("direccion", r.get("direccion", ""), 200)
    if "ciudad" in datos.campos:
        poner("ciudad", (r.get("ciudad") or "").title(), 80)
    if "telefono" in datos.campos:
        poner("telefono", r.get("telefono", ""), 80)
    if "email" in datos.campos:
        poner("email", (r.get("email") or "").lower(), 160)
    servicios.registrar(db, "proveedor", p.id, u, "rut_aplicado", "; ".join(cambios)[:1000] or "Sin cambios")
    db.commit()
    return {"cambios": cambios, "proveedor": proveedor_dict(p)}
