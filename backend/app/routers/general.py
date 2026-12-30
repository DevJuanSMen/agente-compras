"""Proveedores, notificaciones, configuracion, catalogos, tablero y archivos."""
from __future__ import annotations

import mimetypes
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from agente_compras import config as config_ia
from agente_compras.mercado import fuentes as catalogo_fuentes
from agente_compras.mercado import navegador

from .. import VERSION, empresas, retenciones, servicios
from ..ajustes import CONFIG_INICIAL, DIR_ARCHIVOS, SMTP_HOST
from ..bd import obtener_sesion
from ..modelos import (
    ESTADOS_OC, ESTADOS_REQ, ROLES, EstudioMercado, Evento, Notificacion, OrdenCompra, Proveedor, Requerimiento,
    Usuario,
)
from ..seguridad import requiere, usuario_actual, usuario_por_token
from ..trabajador import trabajador
from ..vistas import oc_resumen, req_resumen

router = APIRouter(prefix="/api", tags=["general"])


# --- Catalogos y salud ------------------------------------------------------
@router.get("/catalogos")
def catalogos(_: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    return {
        "areas": servicios.config(db, "areas"), "laboratorios": servicios.config(db, "laboratorios"),
        "tipos": servicios.config(db, "tipos"), "unidades": servicios.config(db, "unidades"),
        "fuentes": catalogo_fuentes.describir(), "rubros": catalogo_fuentes.RUBROS,
        "estados_req": ESTADOS_REQ, "estados_oc": ESTADOS_OC, "roles": ROLES,
        "flujo": servicios.config(db, "flujo"), "academico": servicios.config(db, "academico"),
        "retenciones": retenciones.catalogo(db), "tipos_retencion": retenciones.TIPOS,
        "iva_defecto_pct": servicios.config(db, "impuestos").get("iva_defecto_pct", 19),
        "programas": _programas_catalogo(db),
    }


def _programas_catalogo(db: Session) -> list[dict]:
    """Programas y asignaturas activos para los selectores (requerimiento, clase)."""
    from ..modelos import Asignatura, Programa

    salida = []
    for p in db.scalars(select(Programa).where(Programa.activo.is_(True)).order_by(Programa.nombre)):
        salida.append({"id": p.id, "nombre": p.nombre,
                       "asignaturas": [{"id": a.id, "nombre": a.nombre} for a in p.asignaturas if a.activa]})
    return salida


@router.get("/empresa")
def empresa(_: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion),
            eid: str = Depends(empresas.activa)):
    return empresas.datos(db, eid)


@router.get("/empresas")
def lista_empresas(_: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    return empresas.lista(db)


@router.get("/salud")
def salud(db: Session = Depends(obtener_sesion)):
    cola = db.scalar(select(func.count()).select_from(EstudioMercado).where(EstudioMercado.estado == "en_cola"))
    return {"version": VERSION, "trabajador_activo": trabajador.is_alive(), "estudio_en_proceso": trabajador.activo_id,
            "en_cola": cola, "ia": config_ia.proveedores_disponibles(), "navegador": navegador.disponible(),
            "correo": bool(SMTP_HOST)}


# --- Proveedores ------------------------------------------------------------
class ProveedorEntrada(BaseModel):
    nombre: str = Field(min_length=2)
    tipo_identificacion: str = "NIT"
    identificacion: str = ""
    dv: str = ""
    direccion: str = ""
    ciudad: str = "Valledupar"
    telefono: str = ""
    email: str = ""
    sitio_web: str = ""
    rubros: list[str] = []
    recurrente: bool = True
    activo: bool = True
    notas: str = ""
    preferido: bool = False
    convenio: str = ""
    tienda: str = ""
    whatsapp: str = ""


def proveedor_dict(p: Proveedor) -> dict:
    return {"id": p.id, "nombre": p.nombre, "tipo_identificacion": p.tipo_identificacion,
            "identificacion": p.identificacion, "dv": p.dv, "nit": p.nit_completo, "direccion": p.direccion,
            "ciudad": p.ciudad, "telefono": p.telefono, "email": p.email, "sitio_web": p.sitio_web,
            "rubros": p.rubros or [], "recurrente": p.recurrente, "activo": p.activo, "notas": p.notas,
            "preferido": bool(p.preferido), "convenio": p.convenio or "", "tienda": p.tienda or "",
            "whatsapp": p.whatsapp or "", "tiene_rut": "rut" in (p.documentos or {}),
            "tiene_certificado": "certificado_bancario" in (p.documentos or {}),
            "fiscal": retenciones.perfil_fiscal(p)}


@router.get("/proveedores")
def proveedores(q: str = "", ciudad: str = "", solo_activos: bool = True, limite: int = 400,
                solo_preferidos: bool = False, rubro: str = "",
                _: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    consulta = select(Proveedor).order_by(Proveedor.nombre)
    if solo_activos:
        consulta = consulta.where(Proveedor.activo.is_(True))
    if q:
        from ..modelos import MemoriaCompra

        like = f"%{q}%"
        venden = select(MemoriaCompra.proveedor_id).where(MemoriaCompra.descripcion.ilike(like),
                                                          MemoriaCompra.proveedor_id.is_not(None))
        consulta = consulta.where(or_(Proveedor.nombre.ilike(like), Proveedor.identificacion.ilike(like),
                                      Proveedor.email.ilike(like), Proveedor.notas.ilike(like),
                                      Proveedor.id.in_(venden)))
    if ciudad:
        consulta = consulta.where(Proveedor.ciudad.ilike(f"%{ciudad}%"))
    if solo_preferidos:
        consulta = consulta.where(Proveedor.preferido.is_(True))
    filas = list(db.scalars(consulta.limit(min(limite, 1000))))
    if rubro:  # JSON: se filtra en Python
        filas = [p for p in filas if rubro in (p.rubros or [])]
    # Preferidos primero, luego los que tienen compras registradas.
    from ..modelos import MemoriaCompra

    compras = dict(db.execute(select(MemoriaCompra.proveedor_id, func.count(func.distinct(MemoriaCompra.clave)))
                              .where(MemoriaCompra.proveedor_id.is_not(None))
                              .group_by(MemoriaCompra.proveedor_id)).all())
    filas.sort(key=lambda p: (not p.preferido, -compras.get(p.id, 0)))
    return [proveedor_dict(p) | {"productos_comprados": compras.get(p.id, 0)} for p in filas]


@router.post("/proveedores")
def crear_proveedor(datos: ProveedorEntrada, u: Usuario = Depends(requiere("financiera")),
                    db: Session = Depends(obtener_sesion)):
    from ..cotizacion_wa import normalizar_whatsapp

    p = Proveedor(**{**datos.model_dump(), "whatsapp": normalizar_whatsapp(datos.whatsapp)})
    db.add(p)
    db.flush()
    servicios.registrar(db, "proveedor", p.id, u, "creado", p.nombre)
    db.commit()
    return proveedor_dict(p)


@router.put("/proveedores/{pid}")
def editar_proveedor(pid: int, datos: ProveedorEntrada, u: Usuario = Depends(requiere("financiera")),
                     db: Session = Depends(obtener_sesion)):
    p = db.get(Proveedor, pid)
    if not p:
        raise HTTPException(404, "Proveedor no encontrado")
    from ..cotizacion_wa import normalizar_whatsapp

    for k, v in {**datos.model_dump(), "whatsapp": normalizar_whatsapp(datos.whatsapp)}.items():
        setattr(p, k, v)
    servicios.registrar(db, "proveedor", p.id, u, "editado", p.nombre)
    db.commit()
    return proveedor_dict(p)


# --- Notificaciones ---------------------------------------------------------
@router.get("/notificaciones")
def notificaciones(u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    filas = db.scalars(select(Notificacion).where(Notificacion.usuario_id == u.id)
                       .order_by(Notificacion.creada_en.desc()).limit(60)).all()
    no_leidas = db.scalar(select(func.count()).select_from(Notificacion)
                          .where(Notificacion.usuario_id == u.id, Notificacion.leida.is_(False)))
    return {"no_leidas": no_leidas,
            "items": [{"id": n.id, "titulo": n.titulo, "mensaje": n.mensaje, "enlace": n.enlace, "tipo": n.tipo,
                       "leida": n.leida, "creada_en": n.creada_en.isoformat()} for n in filas]}


@router.post("/notificaciones/{nid}/leer")
def leer(nid: int, u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    n = db.get(Notificacion, nid)
    if n and n.usuario_id == u.id:
        n.leida = True
        db.commit()
    return {"ok": True}


@router.post("/notificaciones/leer-todas")
def leer_todas(u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion)):
    for n in db.scalars(select(Notificacion).where(Notificacion.usuario_id == u.id, Notificacion.leida.is_(False))):
        n.leida = True
    db.commit()
    return {"ok": True}


# --- Configuracion ----------------------------------------------------------
@router.get("/configuracion")
def ver_config(_: Usuario = Depends(requiere("admin")), db: Session = Depends(obtener_sesion)):
    return {**servicios.config_completa(db), "retenciones": retenciones.catalogo(db)}


@router.put("/configuracion/{clave}")
def guardar_config(clave: str, valor: dict | list, u: Usuario = Depends(requiere("admin")),
                   db: Session = Depends(obtener_sesion)):
    if clave not in CONFIG_INICIAL:
        raise HTTPException(404, "Sección desconocida")
    if type(valor) is not type(CONFIG_INICIAL[clave]):
        raise HTTPException(400, "Formato inválido para esta sección")
    if clave == "retenciones":
        valor = [retenciones.normalizar_concepto(c) for c in valor if isinstance(c, dict)]
        vistos: set[str] = set()
        for c in valor:
            base, n = c["id"], 2
            while c["id"] in vistos:
                c["id"], n = f"{base}_{n}", n + 1
            vistos.add(c["id"])
    servicios.guardar_config(db, clave, valor)
    servicios.registrar(db, "configuracion", 0, u, f"config_{clave}", str(valor)[:1000])
    db.commit()
    return servicios.config(db, clave)


# --- Tablero ----------------------------------------------------------------
@router.get("/tablero")
def tablero(u: Usuario = Depends(usuario_actual), db: Session = Depends(obtener_sesion),
            eid: str = Depends(empresas.activa)):
    from ..modelos import Clase, Curso, MemoriaCompra
    from .clases import curso_dict

    ve_todo = u.tiene("financiera")
    ve_clases = u.tiene("financiera", "revisor")  # el revisor academico ve las clases y sus cursos
    reqs = db.scalars(select(Requerimiento).where(Requerimiento.empresa == eid)).all()
    if not ve_todo:
        reqs = [r for r in reqs if r.solicitante_id == u.id or (ve_clases and r.origen == "clase")]
    ordenes = db.scalars(select(OrdenCompra).where(OrdenCompra.empresa == eid)
                         .order_by(OrdenCompra.creada_en.desc())).all()
    if not ve_todo:
        mios = {r.id for r in reqs}
        ordenes = [o for o in ordenes if o.requerimiento_id in mios]
    cursos = db.scalars(select(Curso).where(Curso.empresa == eid).order_by(Curso.actualizado_en.desc())).all()
    if not ve_clases:
        cursos = [c for c in cursos if c.clase.profesor_id == u.id]

    tareas: list[dict] = []

    def tarea(clave: str, titulo: str, lista: list, tipo: str):
        if lista:
            tareas.append({"clave": clave, "titulo": titulo, "tipo": tipo, "elementos": lista[:8], "total": len(lista)})

    if ve_todo:
        tarea("aprobar", "Órdenes por aprobar", [oc_resumen(o) for o in ordenes if o.estado == "pendiente_aprobacion"], "oc")
        tarea("ayuda", "El agente necesita ayuda", [req_resumen(r) for r in reqs if r.estado == "estudio_listo"], "req")
        tarea("pagar", "Por pagar", [oc_resumen(o) for o in ordenes if o.por_pagar], "oc")
        tarea("recibir", "Por recibir", [oc_resumen(o) for o in ordenes if o.estado == "pagada"], "oc")
    if ve_clases:
        tarea("validados", "Validados por el docente (por aprobar)",
              [curso_dict(c) for c in cursos if c.estado == "validado"], "curso")
        tarea("validando", "En validación del docente",
              [curso_dict(c) for c in cursos if c.estado in ("en_validacion", "conversando")], "curso")
    tarea("borradores", "Mis borradores", [req_resumen(r) for r in reqs if r.solicitante_id == u.id
                                           and r.estado in ("borrador", "rechazado")], "req")

    inicio_mes = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    aware = lambda d: d if d.tzinfo else d.replace(tzinfo=timezone.utc)  # noqa: E731
    aprobadas_mes = [o for o in ordenes if o.estado in ("aprobada", "pagada", "recibida", "recibida_novedad") and o.aprobada_en
                     and aware(o.aprobada_en) >= inicio_mes]
    estudios = db.scalars(select(EstudioMercado).join(Requerimiento)
                          .where(EstudioMercado.estado == "listo", Requerimiento.empresa == eid)
                          .order_by(EstudioMercado.terminado_en.desc()).limit(50)).all()
    duraciones = [(e.terminado_en - e.iniciado_en).total_seconds() for e in estudios if e.terminado_en and e.iniciado_en]
    ahorro, items_cotizados, por_memoria = 0.0, 0, 0
    for e in estudios:
        for datos in (e.resultado or {}).values():
            if not isinstance(datos, dict):
                continue
            items_cotizados += 1
            a = (datos.get("estadisticas") or {}).get("ahorro_vs_mediana")
            if a and a > 0:
                ahorro += a
            if any("Proveedor habitual" in x for x in (datos.get("alertas") or []) + [datos.get("justificacion") or ""]):
                por_memoria += 1
    pendientes = [o for o in ordenes if o.estado == "pendiente_aprobacion"]
    actividad = db.scalars(select(Evento).where(Evento.entidad.in_(["requerimiento", "orden", "curso", "clase", "memoria"]))
                           .order_by(Evento.creado_en.desc()).limit(120)).all()
    visibles_req = {r.id for r in reqs}
    visibles_curso = {c.id for c in cursos}
    visibles_oc = {o.id for o in ordenes}

    def de_esta_empresa(e: Evento) -> bool:
        if e.entidad == "requerimiento":
            return e.entidad_id in visibles_req
        if e.entidad == "orden":
            return e.entidad_id in visibles_oc
        if e.entidad == "curso":
            return e.entidad_id in visibles_curso
        if e.entidad == "memoria" and e.accion in ("importacion", "registro_manual"):
            # entidad_id guarda la posicion de la empresa en empresas.IDS (0 = principal).
            return e.entidad_id == empresas.IDS.index(eid)
        return True
    actividad = [e for e in actividad if de_esta_empresa(e)]
    return {
        "kpis": {
            "por_aprobar": len(pendientes), "por_aprobar_valor": sum(o.total_pagar for o in pendientes),
            "comprometido_mes": sum(o.total_pagar for o in aprobadas_mes), "ordenes_mes": len(aprobadas_mes),
            "validando": sum(1 for c in cursos if c.estado in ("en_validacion", "conversando")),
            "validados": sum(1 for c in cursos if c.estado == "validado"),
            "cotizando": sum(1 for r in reqs if r.estado == "en_estudio"),
            "ahorro_estimado": ahorro, "items_cotizados": items_cotizados, "por_memoria": por_memoria,
            "duracion_media_estudio_s": sum(duraciones) / len(duraciones) if duraciones else None,
            "memoria": db.scalar(select(func.count()).select_from(MemoriaCompra)
                                 .where(MemoriaCompra.empresa == eid)) or 0,
            "clases": db.scalar(select(func.count()).select_from(Clase).where(Clase.activa.is_(True))) or 0,
        },
        "periodo": servicios.config(db, "academico").get("periodo_actual"),
        "tareas": tareas,
        "en_estudio": [req_resumen(r) for r in reqs if r.estado == "en_estudio"],
        "actividad": [{"accion": e.accion, "detalle": e.detalle, "fecha": e.creado_en.isoformat(),
                       "usuario": e.usuario.nombre if e.usuario else "Agente", "entidad": e.entidad,
                       "entidad_id": e.entidad_id} for e in actividad
                      if ve_todo or (e.entidad == "requerimiento" and e.entidad_id in visibles_req)
                      or (e.entidad == "curso" and e.entidad_id in visibles_curso)][:14],
    }


# --- Archivos subidos -------------------------------------------------------
@router.get("/archivos/{ruta:path}")
def archivo(ruta: str, token: str = Query(...), db: Session = Depends(obtener_sesion)):
    u = usuario_por_token(token, db)
    if not u:
        raise HTTPException(401, "Sesión vencida")
    destino = (DIR_ARCHIVOS / ruta).resolve()
    if DIR_ARCHIVOS.resolve() not in destino.parents or not destino.is_file():
        raise HTTPException(404, "Archivo no encontrado")
    # RUT y certificados bancarios: solo financiera.
    if destino.relative_to(DIR_ARCHIVOS.resolve()).parts[0].lower() == "proveedores" and not u.tiene("financiera"):
        raise HTTPException(404, "Archivo no encontrado")
    return FileResponse(destino, media_type=mimetypes.guess_type(destino.name)[0] or "application/octet-stream")
