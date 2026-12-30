"""Tablas de la base de datos."""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import (
    JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

from .bd import Base


def ahora() -> datetime:
    return datetime.now(timezone.utc)


class FechaUTC(TypeDecorator):
    """SQLite guarda las fechas sin zona horaria; aqui se devuelven como UTC
    para que la interfaz las muestre en hora de Colombia sin correrlas."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, valor, dialecto):
        if valor is not None and valor.tzinfo is None:
            valor = valor.replace(tzinfo=timezone.utc)
        return valor.astimezone(timezone.utc) if valor is not None else None

    def process_result_value(self, valor, dialecto):
        if valor is not None and valor.tzinfo is None:
            valor = valor.replace(tzinfo=timezone.utc)
        return valor


# --- Roles -----------------------------------------------------------------
# v2.1: el agente hace el trabajo de compras; las personas piden, validan y aprueban.
ROLES = {
    "solicitante": "Solicitante (pide compras administrativas fuera de clases)",
    "revisor": "Revisor académico (valida los requerimientos de clase con los docentes)",
    "financiera": "Financiera (aprueba el gasto, pago y recepción)",
    "admin": "Administrador del sistema",
}


class Usuario(Base):
    __tablename__ = "usuarios"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(160), unique=True, index=True)
    cargo: Mapped[str] = mapped_column(String(120), default="")
    area: Mapped[str] = mapped_column(String(160), default="")
    clave_hash: Mapped[str] = mapped_column(String(300))
    roles: Mapped[list] = mapped_column(JSON, default=list)
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    debe_cambiar_clave: Mapped[bool] = mapped_column(Boolean, default=True)
    notificar_correo: Mapped[bool] = mapped_column(Boolean, default=True)
    whatsapp: Mapped[str] = mapped_column(String(30), default="")
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    def tiene(self, *roles: str) -> bool:
        return "admin" in (self.roles or []) or any(r in (self.roles or []) for r in roles)


# --- Requerimientos --------------------------------------------------------
ESTADOS_REQ = {
    "borrador": "Borrador",
    "pendiente_verificacion": "Pendiente de verificación del área",
    "rechazado": "Rechazado",
    "en_estudio": "El agente está cotizando",
    "estudio_listo": "Cotizado - falta elegir opciones",
    "en_aprobacion": "Esperando aprobación de financiera",
    "aprobado": "Aprobado - en compra",
    "cerrado": "Recibido y cerrado",
    "cancelado": "Cancelado",
}


class Requerimiento(Base):
    __tablename__ = "requerimientos"
    id: Mapped[int] = mapped_column(primary_key=True)
    consecutivo: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    # Razon social que compra (ver empresas.py).
    empresa: Mapped[str] = mapped_column(String(30), default="uparsistem", index=True)
    solicitante_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"))
    nombre_cargo: Mapped[str] = mapped_column(String(200))
    area: Mapped[str] = mapped_column(String(160), default="")
    destino: Mapped[str] = mapped_column(String(300), default="")
    tipo: Mapped[str] = mapped_column(String(60), default="")
    fecha_solicitud: Mapped[date] = mapped_column(Date, default=date.today)
    fecha_requerida: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    prioridad: Mapped[str] = mapped_column(String(20), default="normal")
    justificacion: Mapped[str] = mapped_column(Text, default="")
    estado: Mapped[str] = mapped_column(String(40), default="borrador", index=True)

    # "manual" (fuera de clases) o "clase" (lo armo el agente desde la guia)
    origen: Mapped[str] = mapped_column(String(20), default="manual")
    curso_id: Mapped[Optional[int]] = mapped_column(ForeignKey("cursos.id"), nullable=True)
    # Carrera y materia a las que se carga el gasto (ver academico / reportes).
    programa_id: Mapped[Optional[int]] = mapped_column(ForeignKey("programas.id"), nullable=True)
    asignatura_id: Mapped[Optional[int]] = mapped_column(ForeignKey("asignaturas.id"), nullable=True)
    documento: Mapped[str] = mapped_column(String(300), default="")  # archivo del que se extrajo

    fuentes: Mapped[list] = mapped_column(JSON, default=list)
    sitios_extra: Mapped[list] = mapped_column(JSON, default=list)
    proveedores_sugeridos: Mapped[list] = mapped_column(JSON, default=list)

    verificado_por_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    motivo_rechazo: Mapped[str] = mapped_column(Text, default="")
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)
    actualizado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora, onupdate=ahora)

    solicitante: Mapped[Usuario] = relationship(foreign_keys=[solicitante_id])
    programa_academico: Mapped[Optional["Programa"]] = relationship()
    asignatura: Mapped[Optional["Asignatura"]] = relationship()
    items: Mapped[list["ItemRequerimiento"]] = relationship(
        back_populates="requerimiento", cascade="all, delete-orphan", order_by="ItemRequerimiento.orden")
    estudios: Mapped[list["EstudioMercado"]] = relationship(
        back_populates="requerimiento", cascade="all, delete-orphan", order_by="EstudioMercado.version")
    ordenes: Mapped[list["OrdenCompra"]] = relationship(back_populates="requerimiento")


class ItemRequerimiento(Base):
    __tablename__ = "items_requerimiento"
    id: Mapped[int] = mapped_column(primary_key=True)
    requerimiento_id: Mapped[int] = mapped_column(ForeignKey("requerimientos.id", ondelete="CASCADE"))
    orden: Mapped[int] = mapped_column(Integer, default=0)
    cantidad: Mapped[float] = mapped_column(Float, default=1)
    unidad: Mapped[str] = mapped_column(String(30), default="UND")
    programa: Mapped[str] = mapped_column(String(200), default="")
    descripcion: Mapped[str] = mapped_column(Text)
    especificaciones: Mapped[str] = mapped_column(Text, default="")
    marca_preferida: Mapped[str] = mapped_column(String(120), default="")
    acepta_equivalentes: Mapped[bool] = mapped_column(Boolean, default=True)
    observaciones: Mapped[str] = mapped_column(Text, default="")
    imagen: Mapped[str] = mapped_column(String(300), default="")
    # El agente NO cotiza este item: se acordo en persona (p. ej. transporte de
    # arena). Entra a la orden con el precio acordado, sin estudio de mercado.
    no_cotizar: Mapped[bool] = mapped_column(Boolean, default=False)
    precio_acordado: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    proveedor_acordado_id: Mapped[Optional[int]] = mapped_column(ForeignKey("proveedores.id"), nullable=True)
    proveedor_acordado_nombre: Mapped[str] = mapped_column(String(200), default="")
    # Eleccion de compras: copia congelada de la oferta (precio, tienda, URL,
    # verificacion). Se congela para que un re-estudio no cambie lo elegido.
    seleccion: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, default=False)  # no se compra
    # Lo que el agente recordo de compras anteriores (proveedor habitual, precio).
    memoria: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # Quedo sin opcion comprable al generar las ordenes: no se compro en esta ronda.
    pendiente: Mapped[bool] = mapped_column(Boolean, default=False)
    # Recompra: linea de la orden de la que se copio el item.
    recompra_linea_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    requerimiento: Mapped[Requerimiento] = relationship(back_populates="items")


class EstudioMercado(Base):
    __tablename__ = "estudios"
    id: Mapped[int] = mapped_column(primary_key=True)
    requerimiento_id: Mapped[int] = mapped_column(ForeignKey("requerimientos.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    estado: Mapped[str] = mapped_column(String(20), default="en_cola", index=True)
    progreso: Mapped[float] = mapped_column(Float, default=0)
    paso: Mapped[str] = mapped_column(String(300), default="En cola")
    bitacora: Mapped[list] = mapped_column(JSON, default=list)
    opciones: Mapped[dict] = mapped_column(JSON, default=dict)
    instrucciones: Mapped[str] = mapped_column(Text, default="")
    items_ids: Mapped[list] = mapped_column(JSON, default=list)  # vacio = todos
    resultado: Mapped[dict] = mapped_column(JSON, default=dict)  # {item_id: EstudioItem}
    error: Mapped[str] = mapped_column(Text, default="")
    solicitado_por_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)
    iniciado_en: Mapped[Optional[datetime]] = mapped_column(FechaUTC(), nullable=True)
    terminado_en: Mapped[Optional[datetime]] = mapped_column(FechaUTC(), nullable=True)

    requerimiento: Mapped[Requerimiento] = relationship(back_populates="estudios")


class CotizacionManual(Base):
    """Cotizacion formal de un proveedor (local, sin tienda en linea)."""

    __tablename__ = "cotizaciones_manuales"
    id: Mapped[int] = mapped_column(primary_key=True)
    requerimiento_id: Mapped[int] = mapped_column(ForeignKey("requerimientos.id", ondelete="CASCADE"))
    item_id: Mapped[int] = mapped_column(ForeignKey("items_requerimiento.id", ondelete="CASCADE"))
    proveedor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("proveedores.id"), nullable=True)
    proveedor_nombre: Mapped[str] = mapped_column(String(200))
    descripcion: Mapped[str] = mapped_column(Text, default="")
    precio_unitario: Mapped[float] = mapped_column(Float)
    unidades_paquete: Mapped[float] = mapped_column(Float, default=1)
    incluye_iva: Mapped[bool] = mapped_column(Boolean, default=True)
    vigencia: Mapped[str] = mapped_column(String(60), default="")
    plazo_entrega: Mapped[str] = mapped_column(String(120), default="")
    forma_pago: Mapped[str] = mapped_column(String(120), default="")
    garantia: Mapped[str] = mapped_column(String(160), default="")
    observaciones: Mapped[str] = mapped_column(Text, default="")
    archivo: Mapped[str] = mapped_column(String(300), default="")
    creado_por_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"))
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)


# --- Proveedores -----------------------------------------------------------
class Proveedor(Base):
    __tablename__ = "proveedores"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(200), index=True)
    tipo_identificacion: Mapped[str] = mapped_column(String(60), default="NIT")
    identificacion: Mapped[str] = mapped_column(String(40), default="", index=True)
    dv: Mapped[str] = mapped_column(String(4), default="")
    direccion: Mapped[str] = mapped_column(String(200), default="")
    ciudad: Mapped[str] = mapped_column(String(80), default="")
    telefono: Mapped[str] = mapped_column(String(80), default="")
    email: Mapped[str] = mapped_column(String(160), default="")
    sitio_web: Mapped[str] = mapped_column(String(200), default="")
    rubros: Mapped[list] = mapped_column(JSON, default=list)
    recurrente: Mapped[bool] = mapped_column(Boolean, default=True)
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    notas: Mapped[str] = mapped_column(Text, default="")
    # Preferido: tiene convenio con UPARSISTEM (p. ej. pago a cuotas). El agente lo
    # recomienda aunque sea algo mas caro, dentro del margen de la configuracion.
    preferido: Mapped[bool] = mapped_column(Boolean, default=False)
    convenio: Mapped[str] = mapped_column(String(300), default="")
    # Tienda en linea del catalogo que corresponde a este proveedor (p. ej. "olimpica").
    tienda: Mapped[str] = mapped_column(String(60), default="")
    # Numero para pedirle cotizaciones por WhatsApp (solo digitos, con indicativo).
    whatsapp: Mapped[str] = mapped_column(String(30), default="")
    # {"rut" | "certificado_bancario": {"archivo", "nombre", "cargado_en"}}. Solo financiera.
    documentos: Mapped[Optional[dict]] = mapped_column(JSON, default=dict, nullable=True)
    responsabilidades: Mapped[Optional[list]] = mapped_column(JSON, default=list, nullable=True)  # lista de textos
    # Lo que se leyo del RUT cargado (ver rut.py): NIT, responsabilidades fiscales,
    # autorretenedor, etc. Financiera lo puede corregir; el PDF queda en `documentos`.
    rut_datos: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    @property
    def nit_completo(self) -> str:
        if not self.identificacion:
            return ""
        try:
            base = f"{int(self.identificacion):,}".replace(",", ".")
        except ValueError:
            base = self.identificacion
        return f"{base}-{self.dv}" if self.dv not in ("", None) else base


class AnotacionProveedor(Base):
    """Lo que financiera observa de un proveedor, en general o sobre un pedido."""

    __tablename__ = "anotaciones_proveedor"
    id: Mapped[int] = mapped_column(primary_key=True)
    proveedor_id: Mapped[int] = mapped_column(ForeignKey("proveedores.id", ondelete="CASCADE"), index=True)
    orden_id: Mapped[Optional[int]] = mapped_column(ForeignKey("ordenes.id", ondelete="SET NULL"), nullable=True)
    tipo: Mapped[str] = mapped_column(String(20), default="observacion")  # observacion | positiva | negativa
    texto: Mapped[str] = mapped_column(Text)
    autor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    autor: Mapped[Optional[Usuario]] = relationship()
    orden: Mapped[Optional["OrdenCompra"]] = relationship()


class SolicitudCotizacion(Base):
    """El agente le pide precios a un proveedor sin tienda en linea (plaza,
    fruver, distribuidor local) por WhatsApp. Hoy el canal es "simulado" (el
    proveedor responde en una pagina con apariencia de chat, a la que llega por
    un enlace) o "manual" (alguien pega en la app lo que respondio por WhatsApp).
    Con Kapso, el webhook escribira en esta misma conversacion."""

    __tablename__ = "solicitudes_cotizacion"
    id: Mapped[int] = mapped_column(primary_key=True)
    requerimiento_id: Mapped[int] = mapped_column(ForeignKey("requerimientos.id", ondelete="CASCADE"), index=True)
    proveedor_id: Mapped[int] = mapped_column(ForeignKey("proveedores.id"))
    token: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    canal: Mapped[str] = mapped_column(String(20), default="simulado")
    estado: Mapped[str] = mapped_column(String(20), default="enviada", index=True)  # enviada | respondida | cerrada
    items: Mapped[list] = mapped_column(JSON, default=list)  # [{item_id, descripcion, cantidad, unidad}]
    mensajes: Mapped[list] = mapped_column(JSON, default=list)  # [{de: agente|proveedor, texto, en}]
    registradas: Mapped[list] = mapped_column(JSON, default=list)  # ids de CotizacionManual creadas
    creada_por_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)
    actualizado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora, onupdate=ahora)


class NotaRuta(Base):
    """Comentario sobre la ruta de compra (y su PDF): general, de una parada o de
    una linea. `quitar` marca una linea que ya no se compra (se consiguio aparte)."""

    __tablename__ = "notas_ruta"
    id: Mapped[int] = mapped_column(primary_key=True)
    requerimiento_id: Mapped[int] = mapped_column(ForeignKey("requerimientos.id", ondelete="CASCADE"), index=True)
    orden_id: Mapped[Optional[int]] = mapped_column(ForeignKey("ordenes.id", ondelete="CASCADE"), nullable=True)
    linea_id: Mapped[Optional[int]] = mapped_column(ForeignKey("lineas_orden.id", ondelete="CASCADE"), nullable=True)
    texto: Mapped[str] = mapped_column(Text, default="")
    quitar: Mapped[bool] = mapped_column(Boolean, default=False)
    autor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)


# --- Ordenes de compra -----------------------------------------------------
ESTADOS_OC = {
    "pendiente_aprobacion": "Pendiente de aprobación de pago",
    "aprobada": "Aprobada",
    "rechazada": "Rechazada",
    "pagada": "Pagada",
    "recibida": "Recibida a satisfacción",
    "recibida_novedad": "Recibida con novedad (no cumple, se aceptó)",
    "devolucion": "En devolución",
    "anulada": "Anulada",
}
# El pedido ya se quedo en la universidad, haya cumplido o no con lo pedido.
RECIBIDAS = ("recibida", "recibida_novedad")


class OrdenCompra(Base):
    __tablename__ = "ordenes"
    id: Mapped[int] = mapped_column(primary_key=True)
    numero: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    # Razon social que compra (ver empresas.py).
    empresa: Mapped[str] = mapped_column(String(30), default="uparsistem", index=True)
    requerimiento_id: Mapped[int] = mapped_column(ForeignKey("requerimientos.id"))
    proveedor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("proveedores.id"), nullable=True)
    proveedor_nombre: Mapped[str] = mapped_column(String(200))
    proveedor_nit: Mapped[str] = mapped_column(String(60), default="")
    proveedor_contacto: Mapped[str] = mapped_column(String(300), default="")
    canal: Mapped[str] = mapped_column(String(30), default="tienda_en_linea")  # o proveedor_directo
    fecha: Mapped[date] = mapped_column(Date, default=date.today)
    estado: Mapped[str] = mapped_column(String(30), default="pendiente_aprobacion", index=True)
    forma_pago: Mapped[str] = mapped_column(String(20), default="contado")
    observaciones: Mapped[str] = mapped_column(Text, default="")

    retefuente_pct: Mapped[float] = mapped_column(Float, default=2.5)
    reteica_x_mil: Mapped[float] = mapped_column(Float, default=10.0)
    total_bruto: Mapped[float] = mapped_column(Float, default=0)
    descuentos: Mapped[float] = mapped_column(Float, default=0)
    subtotal: Mapped[float] = mapped_column(Float, default=0)
    iva_total: Mapped[float] = mapped_column(Float, default=0)
    retefuente: Mapped[float] = mapped_column(Float, default=0)
    reteica: Mapped[float] = mapped_column(Float, default=0)
    total_pagar: Mapped[float] = mapped_column(Float, default=0)
    # Retenciones aplicadas (ver retenciones.py): [{id, nombre, tipo, tarifa, unidad,
    # base_minima, lineas: [posiciones], base, valor, nota}]. None = orden anterior al
    # cambio, que se calcula con retefuente_pct por linea y reteica_x_mil.
    retenciones: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    reteiva: Mapped[float] = mapped_column(Float, default=0)
    otras_retenciones: Mapped[float] = mapped_column(Float, default=0)
    total_retenciones: Mapped[float] = mapped_column(Float, default=0)

    verificacion: Mapped[dict] = mapped_column(JSON, default=dict)  # ultimo informe de precios
    verificada_en: Mapped[Optional[datetime]] = mapped_column(FechaUTC(), nullable=True)
    precios_cambiaron: Mapped[bool] = mapped_column(Boolean, default=False)

    creada_por_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"))
    creada_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)
    aprobada_por_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    aprobada_en: Mapped[Optional[datetime]] = mapped_column(FechaUTC(), nullable=True)
    motivo_rechazo: Mapped[str] = mapped_column(Text, default="")
    pagada_por_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    pagada_en: Mapped[Optional[datetime]] = mapped_column(FechaUTC(), nullable=True)
    referencia_pago: Mapped[str] = mapped_column(String(200), default="")
    soporte_pago: Mapped[str] = mapped_column(String(300), default="")
    recibida_por_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    recibida_en: Mapped[Optional[datetime]] = mapped_column(FechaUTC(), nullable=True)
    notas_recepcion: Mapped[str] = mapped_column(Text, default="")

    requerimiento: Mapped[Requerimiento] = relationship(back_populates="ordenes")
    lineas: Mapped[list["LineaOrden"]] = relationship(
        back_populates="orden_compra", cascade="all, delete-orphan", order_by="LineaOrden.posicion")
    facturas: Mapped[list["Factura"]] = relationship(back_populates="orden")
    creada_por: Mapped[Usuario] = relationship(foreign_keys=[creada_por_id])
    aprobada_por: Mapped[Optional[Usuario]] = relationship(foreign_keys=[aprobada_por_id])

    @property
    def por_pagar(self) -> bool:
        """Se puede recibir antes de pagar (compras a credito). En devolucion no se
        paga hasta que se resuelva."""
        return self.pagada_en is None and self.estado in ("aprobada", *RECIBIDAS)


class LineaOrden(Base):
    __tablename__ = "lineas_orden"
    id: Mapped[int] = mapped_column(primary_key=True)
    orden_id: Mapped[int] = mapped_column(ForeignKey("ordenes.id", ondelete="CASCADE"))
    item_id: Mapped[Optional[int]] = mapped_column(ForeignKey("items_requerimiento.id"), nullable=True)
    posicion: Mapped[int] = mapped_column(Integer, default=0)
    descripcion: Mapped[str] = mapped_column(Text)
    cantidad: Mapped[float] = mapped_column(Float)
    vr_unitario: Mapped[float] = mapped_column(Float)
    descuento: Mapped[float] = mapped_column(Float, default=0)
    iva_pct: Mapped[float] = mapped_column(Float, default=0)
    rete_pct: Mapped[float] = mapped_column(Float, default=0)
    total: Mapped[float] = mapped_column(Float, default=0)
    # IVA discriminado: si el valor unitario ya trae el IVA (precio de tienda), la base
    # se saca dividiendo; si no (cotizacion sin IVA), el IVA se suma.
    iva_incluido: Mapped[bool] = mapped_column(Boolean, default=False)
    tipo: Mapped[str] = mapped_column(String(20), default="bien")  # bien | servicio
    base: Mapped[float] = mapped_column(Float, default=0)  # valor sin IVA, despues del descuento
    iva_valor: Mapped[float] = mapped_column(Float, default=0)
    url_fuente: Mapped[str] = mapped_column(String(600), default="")
    oferta: Mapped[dict] = mapped_column(JSON, default=dict)

    orden_compra: Mapped[OrdenCompra] = relationship(back_populates="lineas")


class Factura(Base):
    __tablename__ = "facturas"
    id: Mapped[int] = mapped_column(primary_key=True)
    numero: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    orden_id: Mapped[int] = mapped_column(ForeignKey("ordenes.id"))
    fecha: Mapped[date] = mapped_column(Date, default=date.today)
    estado: Mapped[str] = mapped_column(String(20), default="pendiente_pago")
    total_pagar: Mapped[float] = mapped_column(Float, default=0)
    numero_proveedor: Mapped[str] = mapped_column(String(80), default="")  # factura real del proveedor
    archivo_proveedor: Mapped[str] = mapped_column(String(300), default="")
    creada_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    orden: Mapped[OrdenCompra] = relationship(back_populates="facturas")


# --- Soporte ---------------------------------------------------------------
class Notificacion(Base):
    __tablename__ = "notificaciones"
    id: Mapped[int] = mapped_column(primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    titulo: Mapped[str] = mapped_column(String(200))
    mensaje: Mapped[str] = mapped_column(Text, default="")
    enlace: Mapped[str] = mapped_column(String(300), default="")
    tipo: Mapped[str] = mapped_column(String(30), default="info")
    leida: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    creada_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)


class Evento(Base):
    """Bitacora de auditoria: quien hizo que y cuando. No se borra."""

    __tablename__ = "eventos"
    id: Mapped[int] = mapped_column(primary_key=True)
    entidad: Mapped[str] = mapped_column(String(40), index=True)
    entidad_id: Mapped[int] = mapped_column(Integer, index=True)
    usuario_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    accion: Mapped[str] = mapped_column(String(80))
    detalle: Mapped[str] = mapped_column(Text, default="")
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    usuario: Mapped[Optional[Usuario]] = relationship()


class Configuracion(Base):
    __tablename__ = "configuracion"
    __table_args__ = (UniqueConstraint("clave"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    clave: Mapped[str] = mapped_column(String(60))
    valor: Mapped[dict | list] = mapped_column(JSON)


# --- Clases (v2) -------------------------------------------------------------
class Clase(Base):
    """Una clase o asignatura que consume materiales. Viene de Q10 o se crea a mano."""

    __tablename__ = "clases"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(200))
    programa: Mapped[str] = mapped_column(String(200), default="")  # texto libre (compatibilidad)
    # Materia del pensum a la que pertenece la clase (ver academico.py).
    asignatura_id: Mapped[Optional[int]] = mapped_column(ForeignKey("asignaturas.id"), nullable=True)
    codigo_q10: Mapped[str] = mapped_column(String(60), default="")
    # profesor: usuario con login (legado). docente: contacto sin login que valida por link.
    profesor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    docente_id: Mapped[Optional[int]] = mapped_column(ForeignKey("docentes.id"), nullable=True)
    activa: Mapped[bool] = mapped_column(Boolean, default=True)
    notas: Mapped[str] = mapped_column(Text, default="")
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    profesor: Mapped[Optional[Usuario]] = relationship()
    docente: Mapped[Optional["Docente"]] = relationship()
    asignatura: Mapped[Optional["Asignatura"]] = relationship()
    guias: Mapped[list["GuiaClase"]] = relationship(back_populates="clase", cascade="all, delete-orphan",
                                                     order_by="GuiaClase.creado_en")
    materiales: Mapped[list["MaterialClase"]] = relationship(
        back_populates="clase", cascade="all, delete-orphan", order_by="MaterialClase.orden")
    cursos: Mapped[list["Curso"]] = relationship(back_populates="clase", cascade="all, delete-orphan",
                                                 order_by="Curso.creado_en")


class GuiaClase(Base):
    """Guia o plan de clase de donde el agente saca los materiales."""

    __tablename__ = "guias"
    id: Mapped[int] = mapped_column(primary_key=True)
    clase_id: Mapped[int] = mapped_column(ForeignKey("clases.id", ondelete="CASCADE"))
    nombre: Mapped[str] = mapped_column(String(300))
    archivo: Mapped[str] = mapped_column(String(300), default="")
    origen: Mapped[str] = mapped_column(String(20), default="subida")  # subida | q10
    texto: Mapped[str] = mapped_column(Text, default="")
    resumen: Mapped[str] = mapped_column(Text, default="")
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    clase: Mapped[Clase] = relationship(back_populates="guias")


class MaterialClase(Base):
    """Receta de la clase: lo que se gasta por estudiante. Se repite cada semestre."""

    __tablename__ = "materiales_clase"
    id: Mapped[int] = mapped_column(primary_key=True)
    clase_id: Mapped[int] = mapped_column(ForeignKey("clases.id", ondelete="CASCADE"))
    orden: Mapped[int] = mapped_column(Integer, default=0)
    descripcion: Mapped[str] = mapped_column(Text)
    especificaciones: Mapped[str] = mapped_column(Text, default="")
    unidad: Mapped[str] = mapped_column(String(30), default="UND")  # unidad de la receta (G, ML, CM, UND...)
    por_estudiante: Mapped[float] = mapped_column(Float, default=1)
    # Compra por empaque (cocina): la receta se mide en G/ML/CM pero se compra por empaque (bolsa 500 g,
    # frasco 100 ml). empaque = tamano del empaque en la unidad de la receta; 0 = se compra por la unidad.
    empaque: Mapped[float] = mapped_column(Float, default=0)
    empaque_nombre: Mapped[str] = mapped_column(String(40), default="")  # Bolsa, Frasco, Paquete...
    # Inventario: lo que queda en reserva (en la unidad de la receta), para no recomprar de mas.
    reserva: Mapped[float] = mapped_column(Float, default=0)
    # Producto del catalogo central del que se toma la presentacion de compra.
    producto_id: Mapped[Optional[int]] = mapped_column(ForeignKey("productos.id", ondelete="SET NULL"), nullable=True)
    # Lo ultimo que aprobo el profesor: el agente aprende la proporcion real.
    ultima_cantidad: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    ultimos_estudiantes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    guia_id: Mapped[Optional[int]] = mapped_column(ForeignKey("guias.id", ondelete="SET NULL"), nullable=True)
    actividad: Mapped[str] = mapped_column(String(300), default="")  # para que practica se usa
    activo: Mapped[bool] = mapped_column(Boolean, default=True)

    clase: Mapped[Clase] = relationship(back_populates="materiales")
    producto: Mapped[Optional["Producto"]] = relationship()

    @property
    def proporcion(self) -> float:
        if self.ultima_cantidad is not None and self.ultimos_estudiantes:
            return self.ultima_cantidad / self.ultimos_estudiantes
        return self.por_estudiante


class Producto(Base):
    """Catalogo central de productos y las presentaciones en que se venden.

    Independiente de la clase: un mismo producto (aceite, sal) sirve a muchas
    recetas. Las presentaciones se cargan a mano, por archivo o con la
    pre-busqueda web, y alimentan el empaque de compra de los materiales.
    """

    __tablename__ = "productos"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(200))
    clave: Mapped[str] = mapped_column(String(200), index=True, default="")  # normalizada, para emparejar
    # masa | volumen | longitud | conteo. La unidad base es G / ML / CM / UND.
    dimension: Mapped[str] = mapped_column(String(20), default="")
    unidad: Mapped[str] = mapped_column(String(20), default="UND")  # unidad base de las presentaciones
    notas: Mapped[str] = mapped_column(Text, default="")
    # Estado de la pre-busqueda web: "" | buscando | listo | error
    busqueda_estado: Mapped[str] = mapped_column(String(20), default="")
    busqueda_en: Mapped[Optional[datetime]] = mapped_column(FechaUTC(), nullable=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)
    actualizado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora, onupdate=ahora)

    presentaciones: Mapped[list["Presentacion"]] = relationship(
        back_populates="producto", cascade="all, delete-orphan", order_by="Presentacion.contenido")


class Presentacion(Base):
    """Una presentacion de compra de un producto: 'Frasco 100 ml', 'Bolsa 500 g'."""

    __tablename__ = "presentaciones"
    id: Mapped[int] = mapped_column(primary_key=True)
    producto_id: Mapped[int] = mapped_column(ForeignKey("productos.id", ondelete="CASCADE"))
    nombre: Mapped[str] = mapped_column(String(120), default="")  # etiqueta: Frasco, Bolsa, Botella...
    contenido: Mapped[float] = mapped_column(Float, default=0)  # cuanto trae, en la unidad base del producto
    unidad: Mapped[str] = mapped_column(String(20), default="UND")  # G / ML / CM / UND
    precio: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # COP aproximado del empaque
    origen: Mapped[str] = mapped_column(String(20), default="manual")  # manual | archivo | web
    fuente: Mapped[str] = mapped_column(String(200), default="")  # tienda(s) o archivo de donde salio
    veces: Mapped[int] = mapped_column(Integer, default=0)  # frecuencia en la pre-busqueda web
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    producto: Mapped[Producto] = relationship(back_populates="presentaciones")

    @property
    def precio_unitario(self) -> float | None:
        return round(self.precio / self.contenido, 4) if self.precio and self.contenido else None


ESTADOS_CURSO = {
    "preparando": "Preparando propuesta",
    "conversando": "En validación del docente",  # legado: se trata como en_validacion
    "en_validacion": "En validación del docente",
    "validado": "Validado por el docente",
    "confirmado": "Validado por el docente",  # legado
    "aprobado": "Aprobado por el revisor",
    "en_compra": "Requerimiento en curso",
    "cancelado": "Cancelado",
}


class Curso(Base):
    """La clase en un semestre concreto: cuantos estudiantes y que se va a comprar."""

    __tablename__ = "cursos"
    id: Mapped[int] = mapped_column(primary_key=True)
    clase_id: Mapped[int] = mapped_column(ForeignKey("clases.id", ondelete="CASCADE"))
    periodo: Mapped[str] = mapped_column(String(20), index=True)
    # Razon social que compra (ver empresas.py).
    empresa: Mapped[str] = mapped_column(String(30), default="uparsistem", index=True)
    estudiantes: Mapped[int] = mapped_column(Integer, default=0)
    estado: Mapped[str] = mapped_column(String(20), default="preparando", index=True)
    # Propuesta vigente: [{material_id, descripcion, unidad, cantidad, por_estudiante, ajustado}]
    propuesta: Mapped[list] = mapped_column(JSON, default=list)
    requerimiento_id: Mapped[Optional[int]] = mapped_column(ForeignKey("requerimientos.id"), nullable=True)
    canal: Mapped[str] = mapped_column(String(20), default="web")  # web | whatsapp
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)
    actualizado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora, onupdate=ahora)

    clase: Mapped[Clase] = relationship(back_populates="cursos")
    mensajes: Mapped[list["Mensaje"]] = relationship(back_populates="curso", cascade="all, delete-orphan",
                                                     order_by="Mensaje.id")


class Mensaje(Base):
    """Conversacion agente <-> profesor (web hoy, WhatsApp despues)."""

    __tablename__ = "mensajes"
    id: Mapped[int] = mapped_column(primary_key=True)
    curso_id: Mapped[int] = mapped_column(ForeignKey("cursos.id", ondelete="CASCADE"), index=True)
    autor: Mapped[str] = mapped_column(String(20))  # agente | profesor | sistema
    texto: Mapped[str] = mapped_column(Text)
    canal: Mapped[str] = mapped_column(String(20), default="web")
    datos: Mapped[dict] = mapped_column(JSON, default=dict)  # propuesta adjunta, intencion detectada
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    curso: Mapped[Curso] = relationship(back_populates="mensajes")


# --- Memoria del agente (v2) -------------------------------------------------
class MemoriaCompra(Base):
    """Donde se compro cada cosa. Sale del historico que entrega UPARSISTEM y de
    cada orden aprobada. Es lo que le permite al agente saber a donde ir."""

    __tablename__ = "memoria_compras"
    id: Mapped[int] = mapped_column(primary_key=True)
    descripcion: Mapped[str] = mapped_column(Text)
    clave: Mapped[str] = mapped_column(String(300), index=True)  # descripcion normalizada
    proveedor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("proveedores.id"), nullable=True)
    proveedor_nombre: Mapped[str] = mapped_column(String(200))
    fuente: Mapped[str] = mapped_column(String(40), default="")  # clave del catalogo si es tienda en linea
    url: Mapped[str] = mapped_column(String(600), default="")
    precio_unitario: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    unidad: Mapped[str] = mapped_column(String(30), default="UND")
    cantidad: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fecha: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    clase_id: Mapped[Optional[int]] = mapped_column(ForeignKey("clases.id", ondelete="SET NULL"), nullable=True)
    programa: Mapped[str] = mapped_column(String(200), default="")
    origen: Mapped[str] = mapped_column(String(20), default="historico")  # historico | compra | manual
    referencia: Mapped[str] = mapped_column(String(120), default="")  # OC o archivo de origen
    # Razon social que compra (ver empresas.py).
    empresa: Mapped[str] = mapped_column(String(30), default="uparsistem", index=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    proveedor: Mapped[Optional[Proveedor]] = relationship()


# --- Estructura academica (v2.1) --------------------------------------------
class Programa(Base):
    """Carrera o programa academico. Agrupa asignaturas y sirve para medir el
    gasto por programa."""

    __tablename__ = "programas"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(200), index=True)
    codigo: Mapped[str] = mapped_column(String(60), default="")
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    notas: Mapped[str] = mapped_column(Text, default="")
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    asignaturas: Mapped[list["Asignatura"]] = relationship(
        back_populates="programa", cascade="all, delete-orphan", order_by="Asignatura.nombre")


class Asignatura(Base):
    """Materia del pensum. Una clase (instancia dictada) pertenece a una asignatura."""

    __tablename__ = "asignaturas"
    id: Mapped[int] = mapped_column(primary_key=True)
    programa_id: Mapped[int] = mapped_column(ForeignKey("programas.id", ondelete="CASCADE"), index=True)
    nombre: Mapped[str] = mapped_column(String(200), index=True)
    codigo: Mapped[str] = mapped_column(String(60), default="")
    activa: Mapped[bool] = mapped_column(Boolean, default=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    programa: Mapped[Programa] = relationship(back_populates="asignaturas")


class Docente(Base):
    """Contacto del profesor que dicta una clase. NO es un usuario con login:
    valida la propuesta de materiales por un enlace personal (ver ValidacionCurso)."""

    __tablename__ = "docentes"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(200), index=True)
    email: Mapped[str] = mapped_column(String(160), default="")
    telefono: Mapped[str] = mapped_column(String(80), default="")
    whatsapp: Mapped[str] = mapped_column(String(30), default="")
    programa_id: Mapped[Optional[int]] = mapped_column(ForeignKey("programas.id"), nullable=True)
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    notas: Mapped[str] = mapped_column(Text, default="")
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)

    programa: Mapped[Optional[Programa]] = relationship()


ESTADOS_VALIDACION = {
    "enviada": "Enviada al docente",
    "comentada": "El docente dejó comentarios",
    "ok": "El docente dio el visto bueno",
    "cerrada": "Cerrada",
}


class ValidacionCurso(Base):
    """Enlace por el que el docente valida la propuesta de materiales de un curso.

    El docente no edita cantidades: solo comenta (pide agregar/quitar/aclarar) y
    da el visto bueno. El revisor ajusta la propuesta segun esos comentarios.
    Mismo patron que SolicitudCotizacion + routers/publico.py (token aleatorio)."""

    __tablename__ = "validaciones_curso"
    id: Mapped[int] = mapped_column(primary_key=True)
    curso_id: Mapped[int] = mapped_column(ForeignKey("cursos.id", ondelete="CASCADE"), index=True)
    docente_id: Mapped[Optional[int]] = mapped_column(ForeignKey("docentes.id"), nullable=True)
    token: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    estado: Mapped[str] = mapped_column(String(20), default="enviada", index=True)
    # [{de: 'docente'|'revisor', tipo: 'agregar'|'quitar'|'nota', texto, en}]
    comentarios: Mapped[list] = mapped_column(JSON, default=list)
    ok_en: Mapped[Optional[datetime]] = mapped_column(FechaUTC(), nullable=True)
    creada_por_id: Mapped[Optional[int]] = mapped_column(ForeignKey("usuarios.id"), nullable=True)
    creado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora)
    actualizado_en: Mapped[datetime] = mapped_column(FechaUTC(), default=ahora, onupdate=ahora)

    curso: Mapped["Curso"] = relationship()
    docente: Mapped[Optional[Docente]] = relationship()
