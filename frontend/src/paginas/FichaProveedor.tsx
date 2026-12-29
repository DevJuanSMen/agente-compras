import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, ClipboardList, FileText, MessageSquarePlus, Package, Pencil, Plus, ShoppingBasket, Star, ThumbsDown, ThumbsUp, Trash2, Upload, X,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api, urlDescarga } from '../api'
import { useSesion } from '../auth'
import { InfoRut } from '../componentes/InfoRut'
import { Aviso, Boton, Campo, Cargando, Cifra, EncabezadoPagina, Etiqueta, Insignia, Tarjeta, Vacio } from '../componentes/ui'
import type { AnotacionProveedor, FichaProveedor as Ficha, ResultadoPedido } from '../tipos'
import { fecha, numero, pesos } from '../util'
import { ModalProveedor } from './Proveedores'

const RESULTADO: Record<ResultadoPedido, { texto: string; color: 'verde' | 'ambar' | 'rojo' | 'slate' | 'azul' }> = {
  cumplio: { texto: 'Cumplió', color: 'verde' },
  cumplio_tras_devolucion: { texto: 'Cumplió después de una devolución', color: 'ambar' },
  no_cumplio_aceptado: { texto: 'No cumplió, se aceptó', color: 'ambar' },
  devolucion: { texto: 'En devolución', color: 'rojo' },
  en_curso: { texto: 'Sin recibir aún', color: 'azul' },
  no_aplica: { texto: 'No aplica', color: 'slate' },
}

const TIPOS_NOTA = [
  { valor: 'observacion', texto: 'Observación', icono: <MessageSquarePlus className="size-3.5" /> },
  { valor: 'positiva', texto: 'Positiva', icono: <ThumbsUp className="size-3.5" /> },
  { valor: 'negativa', texto: 'Negativa', icono: <ThumbsDown className="size-3.5" /> },
] as const

export function FichaProveedor() {
  const { id } = useParams()
  const qc = useQueryClient()
  const { tiene } = useSesion()
  const [editando, setEditando] = useState(false)
  const { data: f, isLoading } = useQuery({
    queryKey: ['proveedor', id], enabled: tiene('financiera'),
    queryFn: () => api<Ficha>(`/proveedores/${id}/ficha`),
  })
  if (!tiene('financiera')) return <Aviso tipo="alerta">La ficha del proveedor es solo para financiera.</Aviso>
  if (isLoading || !f) return <Cargando />
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['proveedor', id] })
    qc.invalidateQueries({ queryKey: ['proveedores'] })
  }
  const { proveedor: p, resumen: r } = f

  return (
    <>
      <EncabezadoPagina
        antetitulo={<Link to="/proveedores" className="inline-flex items-center gap-1 hover:underline"><ArrowLeft className="size-3.5" /> Proveedores</Link>}
        titulo={<span className="inline-flex flex-wrap items-center gap-2">{p.preferido && <Star className="size-5 fill-amber-400 text-amber-400" aria-label="Preferido" />}{p.nombre}{!p.activo && <Etiqueta>Inactivo</Etiqueta>}</span>}
        subtitulo={[p.nit && `${p.tipo_identificacion === 'NIT' ? 'NIT' : 'CC'} ${p.nit}`, p.ciudad, p.telefono, p.email].filter(Boolean).join(' · ')}
        acciones={<Boton variante="secundario" icono={<Pencil className="size-4" />} onClick={() => setEditando(true)}>Editar datos</Boton>}
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Cifra acento etiqueta="Cumplimiento" valor={r.pct_cumplimiento === null ? '—' : `${r.pct_cumplimiento} %`}
          detalle={r.evaluados ? `${r.cumplidos} de ${r.evaluados} pedidos recibidos sin novedad` : 'Aún no hay pedidos recibidos'} />
        <Cifra etiqueta="Pedidos" valor={r.pedidos} detalle={`${pesos(r.valor_total)} en total${r.en_curso ? ` · ${r.en_curso} sin recibir` : ''}`} />
        <Cifra etiqueta="Novedades" valor={r.aceptados_con_novedad + r.devoluciones}
          detalle={`${r.aceptados_con_novedad} aceptados sin cumplir · ${r.devoluciones} con devolución`} />
        <Cifra etiqueta="Entrega promedio" valor={r.dias_entrega_promedio === null ? '—' : `${numero(r.dias_entrega_promedio)} días`}
          detalle={`De aprobado a recibido · última compra ${fecha(r.ultima_compra)}`} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          <Productos f={f} />
          <InfoRut proveedor={p} rut={f.rut} tieneRut={!!f.documentos.rut} alCambiar={refrescar} />
          <Pedidos f={f} />
          <Anotaciones f={f} proveedorId={p.id} alCambiar={refrescar} />
        </div>
        <div className="min-w-0 space-y-5">
          <Tarjeta titulo="Documentos" icono={<FileText className="size-4" />}>
            <div className="space-y-3">
              <Documento proveedorId={p.id} tipo="rut" nombre="RUT" doc={f.documentos.rut} alCambiar={refrescar} />
              <Documento proveedorId={p.id} tipo="certificado_bancario" nombre="Certificado bancario" doc={f.documentos.certificado_bancario} alCambiar={refrescar} />
            </div>
          </Tarjeta>
          <Responsabilidades proveedorId={p.id} lista={f.responsabilidades} alCambiar={refrescar} />
          <Tarjeta titulo="Datos">
            <dl className="space-y-1.5 text-sm">
              {p.direccion && <div><dt className="inline text-slate-500">Dirección: </dt><dd className="inline">{p.direccion}</dd></div>}
              {p.whatsapp && <div><dt className="inline text-slate-500">WhatsApp: </dt><dd className="inline">{p.whatsapp}</dd></div>}
              {p.sitio_web && <div className="break-words"><dt className="inline text-slate-500">Sitio web: </dt><dd className="inline">{p.sitio_web}</dd></div>}
              {p.preferido && p.convenio && <div><dt className="inline text-slate-500">Convenio: </dt><dd className="inline">{p.convenio}</dd></div>}
              {p.notas && <div><dt className="inline text-slate-500">Notas: </dt><dd className="inline">{p.notas}</dd></div>}
              <div><dt className="inline text-slate-500">Recurrente: </dt><dd className="inline">{p.recurrente ? 'Sí' : 'No'}</dd></div>
            </dl>
            {!!p.rubros.length && <div className="mt-2 flex flex-wrap gap-1">{p.rubros.map((x) => <Etiqueta key={x}>{x}</Etiqueta>)}</div>}
          </Tarjeta>
        </div>
      </div>
      {editando && <ModalProveedor p={p} alCerrar={() => setEditando(false)} alHecho={refrescar} />}
    </>
  )
}

function Productos({ f }: { f: Ficha }) {
  const [todos, setTodos] = useState(false)
  const lista = todos ? f.productos : f.productos.slice(0, 12)
  return (
    <Tarjeta titulo={`Qué le compramos (${f.productos.length})`} icono={<ShoppingBasket className="size-4" />} sinPadding>
      {!f.productos.length ? <Vacio titulo="Sin compras registradas"><p className="text-sm text-slate-500">Al importar el histórico de Siigo o aprobar órdenes, aquí aparece lo que vende este proveedor.</p></Vacio> : (
        <>
          <div className="overflow-x-auto">
            <table className="tabla">
              <thead><tr><th>Producto</th><th className="text-right">Veces</th><th className="text-right">Cantidad</th><th className="text-right">Precio (con IVA)</th><th>Razón social</th></tr></thead>
              <tbody>
                {lista.map((x) => (
                  <tr key={x.descripcion}>
                    <td className="font-medium">{x.descripcion}<div className="text-[11px] font-normal text-slate-500">{x.rubro}</div></td>
                    <td className="text-right">{x.veces}</td>
                    <td className="whitespace-nowrap text-right">{numero(x.cantidad)}{x.unidad !== 'UND' || Number.isInteger(x.cantidad) ? ` ${x.unidad}` : ''}</td>
                    <td className="whitespace-nowrap text-right">{x.precio_min === null ? '—' : x.precio_min === x.precio_max ? pesos(x.precio_min) : `${pesos(x.precio_min)} – ${pesos(x.precio_max)}`}</td>
                    <td className="whitespace-nowrap text-xs">{x.empresas.map((e) => e === 'uparsistemas' ? 'UPARSISTEMAS' : 'UPARSISTEM').join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {f.productos.length > 12 && (
            <button onClick={() => setTodos(!todos)} className="w-full border-t border-slate-100 py-2 text-sm font-medium text-marca-700 hover:bg-slate-50">
              {todos ? 'Ver menos' : `Ver los ${f.productos.length} productos`}
            </button>
          )}
        </>
      )}
    </Tarjeta>
  )
}

function Pedidos({ f }: { f: Ficha }) {
  return (
    <Tarjeta titulo="Historial de pedidos" icono={<Package className="size-4" />} sinPadding>
      {!f.pedidos.length ? <Vacio titulo="Sin pedidos todavía"><p className="text-sm text-slate-500">Aquí aparecerá cada orden de compra y si cumplió con lo pedido.</p></Vacio> : (
        <div className="overflow-x-auto">
          <table className="tabla">
            <thead><tr><th>Orden</th><th>Qué se pidió</th><th>Valor</th><th>Resultado</th></tr></thead>
            <tbody>
              {f.pedidos.map((o) => {
                const res = RESULTADO[o.resultado]
                return (
                  <tr key={o.id}>
                    <td className="whitespace-nowrap align-top">
                      <Link className="font-medium text-marca-700 hover:underline" to={`/ordenes/${o.id}`}>{o.numero}</Link>
                      <div className="text-xs text-slate-500">{fecha(o.fecha)}</div>
                    </td>
                    <td className="min-w-56 align-top text-xs">
                      {o.lineas.slice(0, 3).map((l, i) => <div key={i} className="line-clamp-1">{l}</div>)}
                      {o.lineas.length > 3 && <div className="text-slate-500">y {o.lineas.length - 3} más</div>}
                    </td>
                    <td className="whitespace-nowrap align-top">{pesos(o.total_pagar)}</td>
                    <td className="min-w-56 align-top">
                      {o.resultado === 'en_curso' || o.resultado === 'no_aplica'
                        ? <Insignia estado={o.estado} texto={o.estado_texto} />
                        : <Etiqueta color={res.color}>{res.texto}</Etiqueta>}
                      {o.dias_entrega !== null && <span className="ml-1.5 text-xs text-slate-500">{numero(o.dias_entrega)} días</span>}
                      {o.novedades.map((n, i) => (
                        <div key={i} className="mt-1 text-xs text-slate-600">
                          <b>{n.accion === 'devolucion' ? 'Devolución' : 'Se aceptó'}</b> ({fecha(n.fecha)}, {n.usuario}): {n.detalle}
                        </div>
                      ))}
                      {o.resultado === 'cumplio' && o.notas_recepcion && <div className="mt-1 text-xs text-slate-600">{o.notas_recepcion}</div>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  )
}

function Anotaciones({ f, proveedorId, alCambiar }: { f: Ficha; proveedorId: number; alCambiar: () => void }) {
  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState<AnotacionProveedor['tipo']>('observacion')
  const [orden, setOrden] = useState('')
  const [cargando, setCargando] = useState(false)
  const guardar = async () => {
    setCargando(true)
    try {
      await api(`/proveedores/${proveedorId}/anotaciones`, { cuerpo: { texto, tipo, orden_id: orden ? Number(orden) : null } })
      setTexto(''); setOrden(''); setTipo('observacion')
      alCambiar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  const borrar = async (a: AnotacionProveedor) => {
    if (!confirm('¿Borrar esta anotación?')) return
    try {
      await api(`/proveedores/${proveedorId}/anotaciones/${a.id}`, { metodo: 'DELETE' })
      alCambiar()
    } catch (e) { toast.error((e as Error).message) }
  }
  return (
    <Tarjeta titulo="Anotaciones" icono={<MessageSquarePlus className="size-4" />}>
      <div className="space-y-2">
        <textarea className="entrada" rows={2} placeholder="¿Cómo es este proveedor? P. ej. «Entrega a tiempo pero hay que confirmarle por teléfono»"
          value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          {TIPOS_NOTA.map((t) => (
            <button key={t.valor} type="button" onClick={() => setTipo(t.valor)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition ${tipo === t.valor ? 'border-marca-500 bg-marca-500/20 text-slate-950' : 'border-slate-200 text-slate-500 hover:text-slate-900'}`}>
              {t.icono}{t.texto}
            </button>
          ))}
          <select className="entrada w-auto min-w-40 flex-1 py-1 text-xs" aria-label="Pedido relacionado" value={orden} onChange={(e) => setOrden(e.target.value)}>
            <option value="">Sobre el proveedor en general</option>
            {f.pedidos.map((o) => <option key={o.id} value={o.id}>Sobre {o.numero} · {fecha(o.fecha)}</option>)}
          </select>
          <Boton tamano="sm" cargando={cargando} disabled={texto.trim().length < 2} onClick={guardar}>Anotar</Boton>
        </div>
      </div>
      {f.anotaciones.length > 0 && (
        <ol className="mt-4 space-y-2.5 border-t border-slate-100 pt-3">
          {f.anotaciones.map((a) => (
            <li key={a.id} className="group flex gap-2 text-sm">
              <span className={`mt-0.5 ${a.tipo === 'positiva' ? 'text-emerald-500' : a.tipo === 'negativa' ? 'text-red-500' : 'text-slate-400'}`}>
                {TIPOS_NOTA.find((t) => t.valor === a.tipo)?.icono}
              </span>
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-wrap break-words">{a.texto}</p>
                <div className="text-[11px] text-slate-400">
                  {a.autor} · {fecha(a.fecha, true)}{a.orden && <> · <Link className="text-marca-700 hover:underline" to={`/ordenes/${a.orden_id}`}>{a.orden}</Link></>}
                </div>
              </div>
              {a.puede_borrar && <button onClick={() => borrar(a)} aria-label="Borrar anotación" className="self-start text-slate-400 hover:text-red-500"><Trash2 className="size-3.5" /></button>}
            </li>
          ))}
        </ol>
      )}
    </Tarjeta>
  )
}

function Documento({ proveedorId, tipo, nombre, doc, alCambiar }: {
  proveedorId: number; tipo: string; nombre: string; doc: Ficha['documentos']['rut']; alCambiar: () => void
}) {
  const [cargando, setCargando] = useState(false)
  const subir = async (archivo: File) => {
    setCargando(true)
    try {
      const fd = new FormData()
      fd.append('archivo', archivo)
      const r = await api<{ rut?: { error?: string; autorretenedor?: boolean } | null }>(`/proveedores/${proveedorId}/documentos/${tipo}`, { formulario: fd })
      if (tipo === 'rut' && r.rut && !r.rut.error) toast.success(`RUT cargado y leído${r.rut.autorretenedor ? ': es autorretenedor' : ''}. Revise los datos en «Información del RUT».`)
      else if (tipo === 'rut' && r.rut?.error) toast.warning(`RUT cargado, pero no se pudo leer: ${r.rut.error}`)
      else toast.success(`${nombre} cargado`)
      alCambiar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  const quitar = async () => {
    if (!confirm(`¿Quitar el ${nombre} de este proveedor? El archivo se borra.`)) return
    try {
      await api(`/proveedores/${proveedorId}/documentos/${tipo}`, { metodo: 'DELETE' })
      alCambiar()
    } catch (e) { toast.error((e as Error).message) }
  }
  return (
    <div className="rounded-lg border border-slate-200 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <b>{nombre}</b>
        {doc ? <Etiqueta color="verde">Cargado</Etiqueta> : <Etiqueta color="ambar">Falta</Etiqueta>}
      </div>
      {doc && (
        <div className="mt-1 text-xs text-slate-500">
          <a className="break-all text-marca-700 hover:underline" target="_blank" rel="noreferrer" href={urlDescarga(`/proveedores/${proveedorId}/documentos/${tipo}`)}>{doc.nombre}</a>
          <div>Cargado el {fecha(doc.cargado_en)}</div>
        </div>
      )}
      <div className="mt-2 flex items-center gap-3 text-xs">
        <label className={`inline-flex cursor-pointer items-center gap-1 text-marca-700 hover:underline ${cargando ? 'pointer-events-none opacity-50' : ''}`}>
          <Upload className="size-3.5" /> {cargando ? (tipo === 'rut' ? 'Cargando y leyendo…' : 'Cargando…') : doc ? 'Reemplazar' : 'Cargar PDF'}
          <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ''; if (a) subir(a) }} />
        </label>
        {doc && <button onClick={quitar} className="text-slate-500 hover:text-red-500">Quitar</button>}
      </div>
    </div>
  )
}

function Responsabilidades({ proveedorId, lista, alCambiar }: { proveedorId: number; lista: string[]; alCambiar: () => void }) {
  const [nueva, setNueva] = useState('')
  const [cargando, setCargando] = useState(false)
  const guardar = async (responsabilidades: string[]) => {
    setCargando(true)
    try {
      await api(`/proveedores/${proveedorId}/responsabilidades`, { metodo: 'PUT', cuerpo: { responsabilidades } })
      setNueva('')
      alCambiar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  const agregar = () => { if (nueva.trim()) guardar([...lista, nueva.trim()]) }
  return (
    <Tarjeta titulo="Compromisos de entrega" icono={<ClipboardList className="size-4" />}>
      {lista.length > 0 ? (
        <ul className="mb-3 space-y-1.5 text-sm">
          {lista.map((r, i) => (
            <li key={i} className="flex items-start justify-between gap-2">
              <span className="break-words">{r}</span>
              <button aria-label={`Quitar: ${r}`} disabled={cargando} onClick={() => guardar(lista.filter((_, j) => j !== i))} className="mt-0.5 text-slate-400 hover:text-red-500"><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      ) : <p className="mb-3 text-sm text-slate-500">Sin registrar. Se muestran al recibir cada pedido para compararlos. Las responsabilidades fiscales salen del RUT.</p>}
      <Campo etiqueta="Agregar responsabilidad">
        <div className="flex gap-2">
          <input className="entrada" placeholder="P. ej. «Entregar en la sede con factura electrónica»" value={nueva}
            onChange={(e) => setNueva(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') agregar() }} />
          <Boton tamano="sm" variante="secundario" aria-label="Agregar" icono={<Plus className="size-4" />} cargando={cargando} disabled={!nueva.trim()} onClick={agregar} />
        </div>
      </Campo>
    </Tarjeta>
  )
}
