"""Datos iniciales: usuarios por rol y proveedores recurrentes del Excel."""
from __future__ import annotations

import logging

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .ajustes import CLAVE_INICIAL, LISTADO_PROVEEDORES
from .modelos import Proveedor, Usuario
from .seguridad import hashear

log = logging.getLogger("compras.semilla")

# Cuentas iniciales. v2.1: solicitante (compras administrativas), revisor academico
# (valida las clases con los docentes) y financiera (aprueba el dinero); el resto lo
# hace el agente. Todas deben cambiar la clave en el primer ingreso.
USUARIOS_INICIALES = [
    ("Administrador del sistema", "admin@uparsistem.edu.co", "Administrador", "Sistemas", ["admin"]),
    ("Solicitante", "solicitante@uparsistem.edu.co", "Solicitante", "Administrativo", ["solicitante"]),
    ("Revisor académico", "revisor@uparsistem.edu.co", "Revisor académico", "Sede principal - Académica",
     ["revisor"]),
    ("Financiera", "financiera@uparsistem.edu.co", "Dirección financiera", "Gerencia", ["financiera"]),
]
EMAIL_AGENTE = "agente@sistema.local"

# Tiendas de descuento con sede en Valledupar (pedido del 2026-10-30). El NIT no
# se inventa: lo completa financiera. D1 tiene tienda en linea en el catalogo;
# Ara no vende en linea, asi que se le cotiza por WhatsApp o en la tienda.
SUPERMERCADOS_LOCALES = [
    dict(nombre="KOBA COLOMBIA S.A.S. (Tiendas D1)", ciudad="Valledupar", tienda="d1", sitio_web="www.d1.com.co",
         rubros=["cocina", "cafeteria", "aseo"], recurrente=False,
         notas="Tiendas D1. Precio de la tienda en línea (nacional); en tienda física puede variar."),
    dict(nombre="JERONIMO MARTINS COLOMBIA S.A.S. (Tiendas Ara)", ciudad="Valledupar", sitio_web="aratiendas.com",
         rubros=["cocina", "cafeteria", "aseo"], recurrente=False,
         notas="Tiendas Ara. No vende en línea: cotizar por WhatsApp o en la tienda. Registrar el número del "
               "administrador de la tienda más cercana."),
]


# Tiendas en linea de empresas que ya estan en el listado: se enlazan, no se duplican.
# Solo se llena lo que este vacio, para no pisar lo que haya corregido financiera.
ENLACES_TIENDA = [
    dict(nombre="SOLUCIONES MAF SAS", tienda="tauro", sitio_web="tauro.com.co", rubros=["papeleria", "oficina"],
         notas="Papelería Tauro: cuadernos, bolígrafos, marcadores. Tiene dos tiendas en Valledupar (Cra 19A No. 13B-05 "
               "y Cra 7A No. 19A-03). El precio es el de la tienda en línea; en la tienda física puede variar."),
]


HOSTS_INTERNOS = {"https://tienda.exito.com/": "https://www.exito.com/",
                  "https://secure.carulla.com/": "https://www.carulla.com/"}


def _corregir(valor):
    if isinstance(valor, str):
        for viejo, nuevo in HOSTS_INTERNOS.items():
            valor = valor.replace(viejo, nuevo)
        return valor
    if isinstance(valor, dict):
        return {k: _corregir(v) for k, v in valor.items()}
    if isinstance(valor, list):
        return [_corregir(v) for v in valor]
    return valor


def corregir_enlaces(db: Session) -> int:
    """Enlaces guardados con el host interno de VTEX (redirigian al inicio)."""
    from .modelos import EstudioMercado, ItemRequerimiento, LineaOrden

    n = 0
    for e in db.scalars(select(EstudioMercado)):
        nuevo = _corregir(e.resultado or {})
        if nuevo != e.resultado:
            e.resultado = nuevo
            n += 1
    for i in db.scalars(select(ItemRequerimiento).where(ItemRequerimiento.seleccion.is_not(None))):
        nuevo = _corregir(i.seleccion)
        if nuevo != i.seleccion:
            i.seleccion = nuevo
            n += 1
    for l in db.scalars(select(LineaOrden)):
        url, oferta = _corregir(l.url_fuente), _corregir(l.oferta or {})
        if url != l.url_fuente or oferta != l.oferta:
            l.url_fuente, l.oferta = url, oferta
            n += 1
    return n


def sembrar(db: Session) -> None:
    if not db.scalar(select(func.count()).select_from(Usuario)):
        clave = hashear(CLAVE_INICIAL)
        for nombre, email, cargo, area, roles in USUARIOS_INICIALES:
            db.add(Usuario(nombre=nombre, email=email, cargo=cargo, area=area, roles=roles, clave_hash=clave,
                           debe_cambiar_clave=True))
        log.info("Usuarios iniciales creados (clave inicial: %s)", CLAVE_INICIAL)
    if not db.scalar(select(Usuario).where(Usuario.email == EMAIL_AGENTE)):
        # Autor de lo que hace el agente solo (ordenes, mensajes). No puede entrar.
        import secrets

        db.add(Usuario(nombre="Agente de compras", email=EMAIL_AGENTE, cargo="Agente", area="Compras",
                       roles=[], activo=False, debe_cambiar_clave=False, notificar_correo=False,
                       clave_hash=hashear(secrets.token_urlsafe(32))))
    if not db.scalar(select(func.count()).select_from(Proveedor)):
        n = importar_proveedores(db)
        log.info("Proveedores importados del listado: %s", n)
    for datos in SUPERMERCADOS_LOCALES:
        if not db.scalar(select(Proveedor).where(Proveedor.nombre == datos["nombre"])):
            db.add(Proveedor(**datos))
            log.info("Proveedor agregado: %s", datos["nombre"])
    for enlace in ENLACES_TIENDA:
        p = db.scalar(select(Proveedor).where(Proveedor.nombre == enlace["nombre"]))
        if p and not p.tienda:
            p.tienda = enlace["tienda"]
            p.sitio_web = p.sitio_web or enlace["sitio_web"]
            p.rubros = p.rubros or enlace["rubros"]
            p.notas = p.notas or enlace["notas"]
            log.info("Tienda enlazada al proveedor %s: %s", p.nombre, p.tienda)
    for p in db.scalars(select(Proveedor).where(Proveedor.activo.is_(True))):
        if p.identificacion and not _es_identificacion(p.identificacion):
            p.activo = False  # se desactiva, no se borra
            log.info("Proveedor desactivado (fila basura del listado): %s", p.nombre)
    completar_tipos_necesidad(db)
    corregidos = corregir_enlaces(db)
    if corregidos:
        log.info("Enlaces de tienda corregidos: %s registros", corregidos)
    db.commit()


def completar_tipos_necesidad(db: Session) -> None:
    """La config ya sembrada en una base en uso no cambia al tocar CONFIG_INICIAL.
    Aqui se agregan los tipos de necesidad nuevos (p. ej. "Administrativo") sin
    pisar los que haya editado financiera."""
    from . import servicios
    from .ajustes import CONFIG_INICIAL

    actuales = list(servicios.config(db, "tipos") or [])
    faltan = [t for t in CONFIG_INICIAL["tipos"] if t not in actuales]
    if faltan:
        servicios.guardar_config(db, "tipos", actuales + faltan)
        log.info("Tipos de necesidad agregados: %s", ", ".join(faltan))


def importar_proveedores(db: Session) -> int:
    if not LISTADO_PROVEEDORES.exists():
        return 0
    import openpyxl

    wb = openpyxl.load_workbook(LISTADO_PROVEEDORES, data_only=True, read_only=True)
    ws = wb.active
    existentes = {p.identificacion for p in db.scalars(select(Proveedor))}
    n = 0
    for fila in ws.iter_rows(min_row=8, values_only=True):
        nombre, tipo, ident, dv, direccion, ciudad, tel, email, recurrente = (list(fila) + [None] * 9)[:9]
        if not nombre or not ident:
            continue
        ident = str(ident).strip()
        if not _es_identificacion(ident):  # pie del Excel ("Procesado en: ...")
            continue
        if ident in existentes:
            continue
        existentes.add(ident)
        db.add(Proveedor(
            nombre=str(nombre).strip(), tipo_identificacion=str(tipo or "NIT").strip(), identificacion=ident,
            dv=str(dv).strip() if dv is not None else "", direccion=_limpio(direccion), ciudad=_limpio(ciudad),
            telefono=_telefono(tel), email=_email(email), recurrente=str(recurrente).strip().lower() == "si",
        ))
        n += 1
    return n


def _es_identificacion(t: str) -> bool:
    # Solo descarta el pie del reporte; los NIT extranjeros llevan letras (IE9692928F).
    return not t.lower().startswith("procesado en")


def _limpio(v) -> str:
    t = str(v or "").strip()
    return "" if t.lower() in ("no aplica", "none") else t


def _telefono(v) -> str:
    # El listado trae "605-3164807435-" o "605-0000000-": se deja solo lo util.
    partes = [p for p in str(v or "").replace("@", "-").split("-") if p.strip() and set(p.strip()) != {"0"}]
    partes = [p for p in partes if p.strip() not in ("605", "000")]
    return " / ".join(p.strip() for p in partes)


def _email(v) -> str:
    t = str(v or "").strip().lower()
    return "" if not t or t.startswith("notiene") or "@" not in t else t
