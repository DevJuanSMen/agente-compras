export type Rol = 'solicitante' | 'revisor' | 'financiera' | 'admin'

export interface Usuario {
  id: number
  nombre: string
  email: string
  cargo: string
  area: string
  roles: Rol[]
  activo: boolean
  debe_cambiar_clave: boolean
  notificar_correo: boolean
  whatsapp: string
}

export interface Fuente {
  clave: string
  nombre: string
  dominio: string
  tipo: string
  rubros: string[]
  verificable: boolean
}

export interface Catalogos {
  areas: string[]
  laboratorios: string[]
  tipos: string[]
  unidades: string[]
  fuentes: Fuente[]
  rubros: Record<string, string>
  estados_req: Record<string, string>
  estados_oc: Record<string, string>
  roles: Record<Rol, string>
  flujo: { verificacion_area: boolean; horas_validez_precio: number; tolerancia_precio_pct: number; autonomo: boolean; elegir_solo: boolean; margen_preferido_pct: number; umbral_habitual_pct: number }
  academico: { periodo_actual: string; saludo: string }
  retenciones: ConceptoRetencion[]
  tipos_retencion: Record<TipoRetencion, string>
  iva_defecto_pct: number
  programas: ProgramaCatalogo[]
}

/** Programa con sus asignaturas, para los selectores (catálogos). */
export interface ProgramaCatalogo {
  id: number
  nombre: string
  asignaturas: { id: number; nombre: string }[]
}

export interface Programa {
  id: number
  nombre: string
  codigo: string
  activo: boolean
  notas: string
  n_asignaturas: number
  asignaturas: Asignatura[]
}

export interface Asignatura {
  id: number
  programa_id: number
  nombre: string
  codigo: string
  activa: boolean
  n_clases?: number
}

export interface Docente {
  id: number
  nombre: string
  email: string
  telefono: string
  whatsapp: string
  programa_id: number | null
  programa: string | null
  activo: boolean
  notas: string
}

export type TipoRetencion = 'renta' | 'iva' | 'ica' | 'otra'

/** Concepto del catálogo de retenciones (lista libre de la configuración). */
export interface ConceptoRetencion {
  id: string
  nombre: string
  tipo: TipoRetencion
  tarifa: number
  unidad: 'pct' | 'x_mil'
  base_minima: number
  aplica_a: 'bienes' | 'servicios' | 'todos'
  por_defecto: boolean
}

/** Retención aplicada en una orden: a qué líneas (posiciones) y cuánto dio. */
export interface RetencionOrden extends Omit<ConceptoRetencion, 'por_defecto'> {
  por_defecto?: boolean
  lineas: number[]
  base: number
  valor: number
  nota: string
}

export interface PerfilFiscal {
  tiene_rut: boolean
  autorretenedor: boolean | null
  regimen_simple: boolean | null
  responsable_iva: boolean | null
  gran_contribuyente: boolean | null
  revisado: boolean
}

export interface Item {
  id: number
  orden: number
  cantidad: number
  unidad: string
  programa: string
  descripcion: string
  especificaciones: string
  marca_preferida: string
  acepta_equivalentes: boolean
  observaciones: string
  imagen: string
  seleccion: Oferta | null
  excluido: boolean
  memoria: Sugerencia | null
  pendiente: boolean
  recompra_linea_id: number | null
  no_cotizar: boolean
  precio_acordado: number | null
  proveedor_acordado_id: number | null
  proveedor_acordado_nombre: string
}

export interface Sugerencia {
  proveedor_nombre: string
  proveedor_id: number | null
  fuente: string
  url: string
  precio_unitario: number | null
  unidad: string
  fecha: string | null
  descripcion: string
  veces: number
  similitud: number
  origen: string
  referencia: string
  alternativas: string[]
  empresa?: string
  de_otra_empresa?: boolean
}

export interface EstudioResumen {
  estado: 'en_cola' | 'en_proceso' | 'listo' | 'error' | 'cancelado'
  progreso: number
  paso: string
  version: number
}

export interface RequerimientoResumen {
  id: number
  consecutivo: string
  empresa?: string
  estado: string
  estado_texto: string
  solicitante: string
  nombre_cargo: string
  area: string
  destino: string
  tipo: string
  prioridad: string
  fecha_solicitud: string
  fecha_requerida: string | null
  n_items: number
  creado_en: string
  estudio: EstudioResumen | null
  total_ordenes: number
  origen: 'manual' | 'clase' | 'recompra'
  curso_id: number | null
  documento: string
  programa_id: number | null
  asignatura_id: number | null
  programa: string | null
  asignatura: string | null
}

export interface Evento {
  accion: string
  detalle: string
  fecha: string
  usuario: string
}

export interface Requerimiento extends RequerimientoResumen {
  justificacion: string
  fuentes: string[]
  sitios_extra: string[]
  proveedores_sugeridos: number[]
  motivo_rechazo: string
  solicitante_id: number
  items: Item[]
  estudios: (EstudioResumen & { id: number; instrucciones: string; creado_en: string; terminado_en: string | null; error: string })[]
  ordenes: OrdenResumen[]
  eventos: Evento[]
  acciones: string[]
}

export interface Verificacion {
  ok: boolean
  precio_pagina: number | null
  metodo: string
  momento: string
  detalle: string
}

export interface Oferta {
  id: string
  fuente: string
  tienda: string
  dominio: string
  url: string
  titulo: string
  marca: string
  vendedor: string
  imagen: string
  precio: number | null
  precio_antes: number | null
  moneda: string
  disponible: boolean | null
  stock: number | null
  calificacion: number | null
  resenas: number | null
  notas: string[]
  convenio?: string
  metodo: 'manual' | 'api_tienda' | 'marcado_estructurado' | 'navegador' | 'buscador' | 'historico'
  capturado_en: string
  verificacion: Verificacion | null
  relevancia: 'exacto' | 'equivalente' | 'relacionado' | 'descartado' | 'sin_clasificar'
  motivo: string
  unidades_paquete: number
  presentacion?: string
  comparable?: boolean
  precio_unitario: number | null
  paquetes_necesarios: number | null
  costo_total: number | null
  puntaje_precio: number
  puntaje_calidad: number
  puntaje: number
}

export interface EstadoFuente {
  fuente: string
  nombre: string
  estado: 'ok' | 'sin_resultados' | 'error' | 'omitida'
  resultados: number
  detalle: string
}

export interface LineaEstudio {
  item: Item
  plan: { nombre_normalizado: string; rubro: string; consultas: string[]; atributos_clave: string[]; unidad_compra: string; notas: string } | null
  resumen: string
  justificacion: string
  alertas: string[]
  estadisticas: {
    ofertas_validas?: number
    tiendas?: number
    precio_unitario_min?: number | null
    precio_unitario_max?: number | null
    precio_unitario_mediana?: number | null
    costo_total_recomendado?: number | null
    ahorro_vs_mediana?: number | null
  }
  fuentes: EstadoFuente[]
  recomendada_id: string | null
  mas_barata_id: string | null
  mejor_calificada_id: string | null
  error: string | null
  generado_en: string | null
  duracion_s: number | null
  ofertas: Oferta[]
  cotizaciones: { id: number; proveedor_nombre: string; precio_unitario: number; archivo: string }[]
}

export interface VistaEstudio {
  estudio: {
    id: number
    version: number
    estado: EstudioResumen['estado']
    progreso: number
    paso: string
    bitacora: { t: string; m: string }[]
    error: string
    creado_en: string
    iniciado_en: string | null
    terminado_en: string | null
    instrucciones: string
  } | null
  vigente_version: number | null
  lineas: LineaEstudio[]
}

export interface OrdenResumen {
  id: number
  numero: string
  empresa?: string
  estado: string
  estado_texto: string
  proveedor_nombre: string
  proveedor_nit: string
  canal: string
  fecha: string
  total_pagar: number
  forma_pago: string
  requerimiento_id: number
  requerimiento: string
  n_lineas: number
  precios_cambiaron: boolean
  verificada_en: string | null
  creada_en: string
}

export interface LineaOrden {
  id: number
  posicion: number
  item_id: number | null
  descripcion: string
  cantidad: number
  vr_unitario: number
  descuento: number
  iva_pct: number
  rete_pct: number
  total: number
  url_fuente: string
  tienda: string
  titulo: string
  verificacion: Verificacion | null
  iva_incluido: boolean
  tipo: 'bien' | 'servicio'
  base: number
  iva_valor: number
  vr_unitario_base: number
  descuento_base: number
}

export interface Factura {
  id: number
  numero: string
  orden_id: number
  orden: string
  proveedor_nombre: string
  fecha: string
  estado: string
  total_pagar: number
  numero_proveedor: string
  archivo_proveedor: string
  requerimiento: string
}

export interface InformeVerificacion {
  item_id: number
  linea?: number
  ok: boolean
  cambio: boolean
  agotado: boolean
  precio_antes: number | null
  precio_ahora: number | null
  precio_orden?: number
  detalle: string
}

export interface Orden extends OrdenResumen {
  proveedor_id: number | null
  proveedor_responsabilidades: string[]
  proveedor_fiscal: PerfilFiscal
  retenciones: RetencionOrden[] | null
  reteiva: number
  otras_retenciones: number
  total_retenciones: number
  proveedor_contacto: string
  observaciones: string
  retefuente_pct: number
  reteica_x_mil: number
  total_bruto: number
  descuentos: number
  subtotal: number
  iva_total: number
  retefuente: number
  reteica: number
  motivo_rechazo: string
  verificacion: { informes?: InformeVerificacion[]; momento?: string }
  referencia_pago: string
  soporte_pago: string
  notas_recepcion: string
  creada_por: string
  aprobada_por: string
  aprobada_en: string | null
  pagada_en: string | null
  recibida_en: string | null
  lineas: LineaOrden[]
  facturas: Factura[]
  eventos: Evento[]
  acciones: string[]
}

export interface Proveedor {
  id: number
  nombre: string
  tipo_identificacion: string
  identificacion: string
  dv: string
  nit: string
  direccion: string
  ciudad: string
  telefono: string
  email: string
  sitio_web: string
  rubros: string[]
  recurrente: boolean
  activo: boolean
  notas: string
  preferido: boolean
  convenio: string
  tienda: string
  whatsapp: string
  tiene_rut?: boolean
  tiene_certificado?: boolean
  fiscal?: PerfilFiscal
  productos_comprados?: number
}

export interface ProductoProveedor {
  descripcion: string
  veces: number
  cantidad: number
  unidad: string
  empresas: string[]
  ultima: string | null
  precio_min: number | null
  precio_max: number | null
  precio_prom: number | null
  rubro: string
}

export type ResultadoPedido = 'cumplio' | 'cumplio_tras_devolucion' | 'no_cumplio_aceptado' | 'devolucion' | 'en_curso' | 'no_aplica'

export interface PedidoProveedor {
  id: number
  numero: string
  fecha: string
  estado: string
  estado_texto: string
  requerimiento: string
  requerimiento_id: number
  total_pagar: number
  resultado: ResultadoPedido
  devuelto: boolean
  dias_entrega: number | null
  recibida_en: string | null
  notas_recepcion: string
  lineas: string[]
  novedades: { accion: string; detalle: string; fecha: string; usuario: string }[]
}

export interface AnotacionProveedor {
  id: number
  tipo: 'observacion' | 'positiva' | 'negativa'
  texto: string
  fecha: string
  autor: string
  orden_id: number | null
  orden: string
  puede_borrar: boolean
}

export interface DocumentoProveedor { nombre: string; cargado_en: string | null }

export interface FichaProveedor {
  proveedor: Proveedor
  documentos: { rut: DocumentoProveedor | null; certificado_bancario: DocumentoProveedor | null }
  responsabilidades: string[]
  rut: DatosRut | null
  resumen: {
    pedidos: number
    valor_total: number
    evaluados: number
    en_curso: number
    cumplidos: number
    aceptados_con_novedad: number
    devoluciones: number
    pct_cumplimiento: number | null
    dias_entrega_promedio: number | null
    ultima_compra: string | null
    anotaciones_positivas: number
    anotaciones_negativas: number
  }
  pedidos: PedidoProveedor[]
  anotaciones: AnotacionProveedor[]
  productos: ProductoProveedor[]
}

export interface Notificacion {
  id: number
  titulo: string
  mensaje: string
  enlace: string
  tipo: string
  leida: boolean
  creada_en: string
}

// --- v2: clases, conversacion y memoria -------------------------------------
export interface Material {
  id: number | null
  orden?: number
  descripcion: string
  especificaciones: string
  unidad: string
  por_estudiante: number
  proporcion?: number
  empaque?: number
  empaque_nombre?: string
  reserva?: number
  producto_id?: number | null
  ultima_cantidad?: number | null
  ultimos_estudiantes?: number | null
  actividad: string
  activo: boolean
  guia_id?: number | null
}

export interface LineaPropuesta {
  material_id: number | null
  descripcion: string
  especificaciones?: string
  unidad: string
  por_estudiante: number
  cantidad: number
  ajustado: boolean
  aprendido?: boolean
  nuevo?: boolean
  empaque?: number
  empaque_nombre?: string
  unidad_receta?: string
  necesario?: number
  reserva?: number
  sobrante?: number
  mezcla?: { nombre: string; contenido: number; packs: number; precio: number }[] | null
  costo?: number | null
}

export interface PlanCompra {
  necesario: number
  reserva: number
  falta: number
  empaque: number
  empaque_nombre: string
  empaques: number | null
  cantidad: number
  adquirido: number
  sobrante: number
  unidad_receta: string
}

export interface FilaCalculadora {
  id: number
  descripcion: string
  unidad: string
  empaque: number
  empaque_nombre: string
  plan: PlanCompra
  decision: string
}

export interface Calculadora {
  estudiantes: number
  materiales: FilaCalculadora[]
}

export interface Presentacion {
  id: number
  nombre: string
  contenido: number
  unidad: string
  precio: number | null
  precio_unitario: number | null
  origen: 'manual' | 'archivo' | 'web'
  fuente: string
  veces: number
}

export interface ProductoMaterial {
  id: number
  clase_id: number
  clase: string
  descripcion: string
  unidad: string
  reserva: number
  empaque: number
  empaque_nombre: string
  producto_id?: number | null
}

export interface Producto {
  id: number
  nombre: string
  dimension: string
  unidad: string
  notas: string
  busqueda_estado: '' | 'buscando' | 'listo' | 'error'
  presentaciones: Presentacion[]
  materiales: ProductoMaterial[]
}

export interface PresentacionMaterial {
  producto: { id: number; nombre: string; unidad: string } | null
  presentaciones: Presentacion[]
}

export interface Mensaje {
  id: number
  autor: 'agente' | 'profesor' | 'sistema'
  texto: string
  canal: string
  datos: { tipo?: string; propuesta?: LineaPropuesta[]; cambios?: string[]; requerimiento_id?: number; consecutivo?: string }
  creado_en: string
}

export type EstadoCurso = 'preparando' | 'en_validacion' | 'validado' | 'aprobado' | 'en_compra' | 'cancelado' | 'conversando'

export interface ComentarioValidacion {
  de: 'docente' | 'revisor'
  tipo: 'agregar' | 'quitar' | 'nota'
  texto: string
  en: string
}

export interface ValidacionResumen {
  id: number
  estado: 'enviada' | 'comentada' | 'ok' | 'cerrada'
  token: string
  docente_id: number | null
  docente: string | null
  comentarios: ComentarioValidacion[]
  ok_en: string | null
}

export interface Curso {
  id: number
  clase_id: number
  clase: string
  programa: string
  periodo: string
  estudiantes: number
  estado: EstadoCurso
  estado_texto: string
  propuesta: LineaPropuesta[]
  requerimiento_id: number | null
  canal: string
  docente: string | null
  validacion: ValidacionResumen | null
  creado_en: string
  actualizado_en: string | null
  mensajes?: Mensaje[]
}

export interface ClaseResumen {
  id: number
  nombre: string
  programa: string
  codigo_q10: string
  activa: boolean
  profesor_id: number | null
  profesor: string | null
  asignatura_id: number | null
  asignatura: string | null
  programa_id: number | null
  programa_nombre: string | null
  docente_id: number | null
  docente: string | null
  n_materiales: number
  n_guias: number
  curso_actual: Curso | null
  semestres: number
}

export interface GastoClase {
  total: number
  estudiantes: number
  por_estudiante: number | null
  semestres_con_compra: number
}

/** Lo que ve el docente al abrir el enlace de validación. */
export interface VistaValidacion {
  empresa: string
  clase: string
  programa: string | null
  asignatura: string | null
  periodo: string
  estudiantes: number
  estado: 'enviada' | 'comentada' | 'ok' | 'cerrada'
  docente: string | null
  materiales: { descripcion: string; cantidad: number; unidad: string; especificaciones: string }[]
  comentarios: ComentarioValidacion[]
}

export interface FilaGasto {
  id: number | string | null
  nombre: string
  total: number
  ordenes: number
}

export interface Reportes {
  periodo: string | null
  kpis: {
    gasto_total: number
    ordenes: number
    programas: number
    clases_con_gasto: number
    proveedores: number
    memoria: number
  }
  por_programa: FilaGasto[]
  por_asignatura: FilaGasto[]
  por_clase: FilaGasto[]
  por_proveedor: FilaGasto[]
  por_tipo: FilaGasto[]
  por_mes: { mes: string; total: number; ordenes: number }[]
  validaciones: { en_validacion: number; validado: number; preparando: number }
}

export interface Guia {
  id: number
  nombre: string
  archivo: string
  origen: string
  resumen: string
  creado_en: string
}

export interface Clase extends ClaseResumen {
  notas: string
  guias: Guia[]
  materiales: Material[]
  cursos: Curso[]
  gasto?: GastoClase
}

export interface InformeGuia {
  guia_id: number
  nuevos: number
  actualizados: number
  herramientas: string[]
  sin_cantidad: string[]
  resumen: string
  estudiantes_referencia: number | null
}

export interface FilaMemoria {
  id: number
  descripcion: string
  proveedor_nombre: string
  proveedor_id: number | null
  fuente: string
  url: string
  precio_unitario: number | null
  unidad: string
  cantidad: number | null
  fecha: string | null
  programa: string
  origen: 'historico' | 'compra' | 'manual'
  referencia: string
  clase_id: number | null
  empresa?: string
}

export interface NotaRuta {
  id: number
  texto: string
  quitar: boolean
  orden_id: number | null
  linea_id: number | null
  autor: string
  creado_en: string
}

export interface LineaRuta {
  id: number
  descripcion: string
  producto: string
  cantidad: number
  unidades_paquete: number
  precio: number
  total: number
  url: string
  imagen: string
  metodo: string
  verificado: string | null
  quitada: boolean
  motivo_quitada: string
  nota_quitada_id: number | null
  notas: NotaRuta[]
}

export interface ParadaRuta {
  orden_id: number
  orden: string
  estado: string
  aprobada: boolean
  proveedor: string
  nit: string
  tipo: 'en_linea' | 'presencial'
  direccion: string
  ciudad: string
  telefono: string
  email: string
  sitio: string
  convenio: string
  total_bruto: number
  total_orden: number
  total_pagar: number
  toda_quitada: boolean
  lineas: LineaRuta[]
  notas: NotaRuta[]
}

export interface Ruta {
  requerimiento: string
  destino: string
  paradas: ParadaRuta[]
  notas: NotaRuta[]
  total: number
  listo: boolean
  texto: string
}

export interface MensajeWA {
  de: 'agente' | 'proveedor'
  texto: string
  en: string
}

export interface SolicitudWA {
  id: number
  proveedor_id: number
  proveedor: string
  convenio: string
  preferido: boolean
  whatsapp: string
  canal: 'simulado' | 'manual'
  estado: 'enviada' | 'respondida' | 'cerrada'
  items: { item_id: number; descripcion: string; cantidad: number; unidad: string }[]
  mensajes: MensajeWA[]
  registradas: number[]
  enlace: string
  enlace_whatsapp: string
  creado_en: string
}

export interface ResponsabilidadRut { codigo: string; descripcion: string; nombre?: string }

export interface DatosRut {
  error?: string
  nit: string
  dv: string
  tipo_contribuyente: string
  razon_social: string
  nombre_comercial: string
  sigla: string
  pais: string
  departamento: string
  ciudad: string
  direccion: string
  email: string
  telefono: string
  actividad_principal: string
  actividades_secundarias: string[]
  responsabilidades: ResponsabilidadRut[]
  fecha_documento: string
  numero_formulario: string
  autorretenedor: boolean
  gran_contribuyente: boolean
  regimen_simple: boolean
  responsable_iva: boolean | null
  agente_retencion_iva: boolean
  facturador_electronico: boolean
  obligado_contabilidad: boolean
  metodo: string
  extraido_en: string
  revisado: boolean
  revisado_por?: string
  revisado_en?: string
  avisos: string[]
  diferencias: string[]
  codigos: Record<string, string>
}

/** Una línea de orden ya comprada (histórico de productos). */
export interface ProductoHistorico {
  linea_id: number
  orden_id: number
  orden: string
  estado: string
  estado_texto: string
  fecha: string
  requerimiento_id: number
  requerimiento: string
  area: string
  destino: string
  descripcion: string
  especificaciones: string
  programa: string
  descripcion_orden: string
  cantidad_pedida: number
  unidad: string
  cantidad: number
  vr_unitario: number
  total: number
  presentacion: string
  proveedor_id: number | null
  proveedor_nombre: string
  proveedor_nit: string
  tienda: string
  producto: string
  url: string
  canal: string
  metodo: string
  recomprable_directo: boolean
}
