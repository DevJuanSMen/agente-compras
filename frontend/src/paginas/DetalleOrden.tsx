import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BadgeCheck, Ban, CheckCircle2, CreditCard, ExternalLink, FileText, PackageCheck, Pencil, RefreshCw, Repeat, XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api, ErrorApi, urlDescarga } from '../api'
import { useSesion } from '../auth'
import logo from '../assets/logo.png'
import { BadgesFiscales, ModalEditarOrden } from '../componentes/EditorOrden'
import { ModalRecompra } from '../componentes/Recompra'
import { Aviso, Boton, Campo, Cargando, EncabezadoPagina, Insignia, Modal, Tarjeta } from '../componentes/ui'
import type { InformeVerificacion, Orden, ProductoHistorico } from '../tipos'
import { fecha, hace, pesos, TEXTO_ACCION } from '../util'
import { ModalMotivo } from './DetalleRequerimiento'

const n2 = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function DetalleOrden() {
  const { id } = useParams()
  const qc = useQueryClient()
  const { tiene } = useSesion()
  const [modal, setModal] = useState<'' | 'rechazar' | 'anular' | 'pagar' | 'recibir' | 'editar'>('')
  const [informes, setInformes] = useState<InformeVerificacion[] | null>(null)
  const [ocupado, setOcupado] = useState('')
  const [recompra, setRecompra] = useState<ProductoHistorico[] | null>(null)
  const { data: o, isLoading } = useQuery({ queryKey: ['orden', id], queryFn: () => api<Orden>(`/ordenes/${id}`) })
  const { data: emp } = useQuery({
    queryKey: ['empresa'], staleTime: 600_000,
    queryFn: () => api<{ nombre: string; nit: string; direccion: string; telefono: string; ciudad: string }>('/empresa'),
  })
  if (isLoading || !o) return <Cargando />
  const a = new Set(o.acciones)

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['orden', id] })
    qc.invalidateQueries({ queryKey: ['ordenes'] })
    qc.invalidateQueries({ queryKey: ['tablero'] })
    qc.invalidateQueries({ queryKey: ['requerimiento', String(o.requerimiento_id)] })
  }

  const hacer = async (ruta: string, cuerpo?: unknown, mensaje?: string) => {
    setOcupado(ruta)
    try {
      const r = await api<{ informes?: InformeVerificacion[]; precios_cambiaron?: boolean }>(`/ordenes/${id}${ruta}`, { metodo: 'POST', cuerpo })
      if (ruta === '/reverificar') {
        setInformes(r.informes ?? [])
        toast[r.precios_cambiaron ? 'warning' : 'success'](r.precios_cambiaron ? 'Hay cambios de precio frente a la orden' : 'Precios confirmados en las tiendas')
      } else if (mensaje) toast.success(mensaje)
      refrescar()
      return true
    } catch (e) {
      if (e instanceof ErrorApi && e.estado === 409 && e.detalle && typeof e.detalle === 'object' && 'informes' in e.detalle) {
        setInformes((e.detalle as { informes: InformeVerificacion[] }).informes)
        refrescar()
      }
      toast.error((e as Error).message)
      return false
    } finally {
      setOcupado('')
    }
  }

  const abrirRecompra = async () => {
    setOcupado('recompra')
    try { setRecompra(await api<ProductoHistorico[]>(`/ordenes/${o.id}/recompra`)) }
    catch (e) { toast.error((e as Error).message) }
    finally { setOcupado('') }
  }
  const nuevo = o.retenciones !== null
  const verif = o.verificacion?.informes ?? []
  const listaInformes = informes ?? (verif.length ? verif : null)

  return (
    <>
      <EncabezadoPagina
        titulo={<span className="flex flex-wrap items-center gap-2">{o.numero} <Insignia estado={o.estado} texto={o.estado_texto} /></span>}
        subtitulo={<>Requerimiento <Link className="text-marca-700 hover:underline" to={`/requerimientos/${o.requerimiento_id}`}>{o.requerimiento}</Link> · elaborada por {o.creada_por} {hace(o.creada_en)}</>}
        acciones={<>
          <a href={urlDescarga(`/ordenes/${o.id}/pdf`)} target="_blank" rel="noreferrer"><Boton variante="secundario" icono={<FileText className="size-4" />}>PDF</Boton></a>
          {a.has('reverificar') && <Boton variante="secundario" icono={<RefreshCw className="size-4" />} cargando={ocupado === '/reverificar'} onClick={() => hacer('/reverificar')}>Re-verificar precios</Boton>}
          {a.has('editar') && <Boton variante="secundario" icono={<Pencil className="size-4" />} onClick={() => setModal('editar')}>Ajustar</Boton>}
          {a.has('anular') && <Boton variante="fantasma" icono={<Ban className="size-4" />} onClick={() => setModal('anular')}>Anular</Boton>}
          {a.has('rechazar') && <Boton variante="peligro" icono={<XCircle className="size-4" />} onClick={() => setModal('rechazar')}>Rechazar</Boton>}
          {a.has('aprobar') && <Boton variante="exito" icono={<CheckCircle2 className="size-4" />} cargando={ocupado === '/aprobar'}
            onClick={() => confirm(`¿Aprobar el pago de ${pesos(o.total_pagar)} a ${o.proveedor_nombre}?`) && hacer('/aprobar', undefined, 'Pago aprobado: factura generada')}>Aprobar pago</Boton>}
          {a.has('pagar') && <Boton icono={<CreditCard className="size-4" />} onClick={() => setModal('pagar')}>Registrar pago</Boton>}
          {a.has('recibir') && <Boton variante="secundario" icono={<PackageCheck className="size-4" />} onClick={() => setModal('recibir')}>Registrar recepción</Boton>}
          {tiene('financiera') && <Boton variante="secundario" icono={<Repeat className="size-4" />} cargando={ocupado === 'recompra'} onClick={abrirRecompra}>Recomprar</Boton>}
        </>}
      />

      {o.estado === 'rechazada' && <Aviso tipo="error" className="mb-4"><b>Rechazada:</b> {o.motivo_rechazo}</Aviso>}
      {o.estado === 'anulada' && <Aviso tipo="alerta" className="mb-4"><b>Anulada:</b> {o.motivo_rechazo}</Aviso>}
      {o.estado === 'devolucion' && <Aviso tipo="error" className="mb-4"><b>Devolución en curso:</b> {o.notas_recepcion}</Aviso>}
      {o.estado === 'recibida_novedad' && <Aviso tipo="alerta" className="mb-4"><b>No cumplió con lo pedido, pero se aceptó:</b> {o.notas_recepcion}</Aviso>}
      {!o.proveedor_nit && o.estado === 'pendiente_aprobacion' && (
        <Aviso tipo="alerta" className="mb-4">El proveedor no tiene NIT registrado en el listado. Compras debe completarlo con <b>Ajustar</b> antes de la aprobación.</Aviso>
      )}
      {o.precios_cambiaron && o.estado === 'pendiente_aprobacion' && (
        <Aviso tipo="alerta" className="mb-4">La última verificación encontró precios distintos a los de la orden. Se recomienda rechazarla para que compras la ajuste.</Aviso>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          {/* Vista en el formato de orden de compra de UPARSISTEM */}
          <Tarjeta sinPadding>
            <div className="overflow-x-auto p-5">
              <div className="min-w-[640px]">
                <div className="flex justify-between gap-4 border border-slate-200 p-3">
                  <div className="text-center text-xs leading-snug">
                    <img src={logo} alt="" className="mx-auto h-14" />
                    <div className="font-bold">{emp?.nombre}</div><div>Nit {emp?.nit}</div>
                    <div className="mt-2">{emp?.direccion}</div><div>Tel: {emp?.telefono}</div><div>{emp?.ciudad}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold">Orden de compra</div>
                    <div className="mb-2">No. {o.numero}</div>
                    <table className="ml-auto text-xs">
                      <tbody>
                        <tr><th className="bg-slate-200 px-2 py-1 text-right">Para</th><td className="bg-slate-100 px-2 py-1 text-right">{o.proveedor_nombre}</td></tr>
                        <tr><th className="bg-slate-200 px-2 py-1 text-right">Nit</th><td className="bg-slate-100 px-2 py-1 text-right">{o.proveedor_nit || <span className="text-red-600">POR COMPLETAR</span>}</td></tr>
                        <tr><th className="bg-slate-200 px-2 py-1 text-right">Fecha</th><td className="bg-slate-100 px-2 py-1 text-right">{o.fecha}</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>
                <table className="mt-4 w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-200">{['Ítem', 'Descripción', 'Cantidad', 'Vr. Unitario', 'Valor desc.', 'Impto. Cargo', 'Impto. Rete.', 'Vr. Total'].map((h) => <th key={h} className="border border-slate-300 px-2 py-1.5">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {o.lineas.map((l, n) => (
                      <tr key={l.id} className="odd:bg-slate-50 even:bg-slate-50">
                        <td className="border border-slate-200 px-2 py-1 text-center">{n + 1}</td>
                        <td className="border border-slate-200 px-2 py-1">{l.descripcion}{nuevo && l.tipo === 'servicio' && <span className="ml-1 text-[10px] text-slate-500">(servicio)</span>}</td>
                        <td className="border border-slate-200 px-2 py-1 text-right">{n2(l.cantidad)}</td>
                        <td className="border border-slate-200 px-2 py-1 text-right" title={nuevo && l.iva_incluido ? `Precio con IVA: ${n2(l.vr_unitario)}` : undefined}>{n2(nuevo ? l.vr_unitario_base : l.vr_unitario)}</td>
                        <td className="border border-slate-200 px-2 py-1 text-right">{n2(nuevo ? l.descuento_base : l.descuento)}</td>
                        <td className="border border-slate-200 px-2 py-1 text-right">{l.iva_pct} %</td>
                        <td className="border border-slate-200 px-2 py-1 text-right">{String(l.rete_pct).replace('.', ',')} %</td>
                        <td className="border border-slate-200 px-2 py-1 text-right">{n2(l.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-3 flex justify-between gap-4 text-xs">
                  <div className="self-center"><b>Observaciones:</b><p>{o.observaciones}</p></div>
                  <table className="min-w-60">
                    <tbody>
                      {((nuevo
                        ? [['Total Bruto', o.total_bruto], ['Descuentos', o.descuentos], ['Subtotal', o.subtotal], ['IVA', o.iva_total],
                          ...(o.retenciones ?? []).filter((r) => r.lineas.length).map((r) => [`${r.nombre} ${String(r.tarifa).replace('.', ',')}${r.unidad === 'x_mil' ? ' x mil' : '%'}`, r.valor])]
                        : [['Total Bruto', o.total_bruto], ['Descuentos', o.descuentos], ['Subtotal', o.subtotal],
                          ...(o.iva_total ? [['IVA', o.iva_total]] : []),
                          [`Retefuente ${String(o.retefuente_pct).replace('.', ',')}%`, o.retefuente], [`ReteICA ${o.reteica_x_mil}`, o.reteica]]) as [string, number][]).map(([k, v]) => (
                        <tr key={k}><th className="px-2 py-1 text-right">{k}</th><td className="px-2 py-1 text-right">{n2(v)}</td></tr>
                      ))}
                      <tr className="bg-slate-200 font-bold"><th className="px-2 py-1.5 text-right">Total a Pagar COP</th><td className="px-2 py-1.5 text-right">{n2(o.total_pagar)}</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </Tarjeta>

          <Tarjeta titulo="Soporte de cada precio" sinPadding>
            <div className="overflow-x-auto">
              <table className="tabla">
                <thead><tr><th>#</th><th>Tienda / proveedor</th><th>Producto publicado</th><th>Verificación al generar</th></tr></thead>
                <tbody>
                  {o.lineas.map((l, n) => (
                    <tr key={l.id}>
                      <td>{n + 1}</td><td>{l.tienda}</td>
                      <td>{l.url_fuente ? <a className="inline-flex items-center gap-1 text-marca-700 hover:underline" href={l.url_fuente} target="_blank" rel="noreferrer">{l.titulo} <ExternalLink className="size-3" /></a> : l.titulo}</td>
                      <td className="text-xs">{l.verificacion?.ok ? <span className="inline-flex items-center gap-1 text-marca-700"><BadgeCheck className="size-3.5" /> {fecha(l.verificacion.momento, true)} · {l.verificacion.metodo}</span>
                        : <span className="text-amber-700">{l.verificacion?.detalle ?? 'Sin verificación'}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Tarjeta>

          {listaInformes && (
            <Tarjeta titulo={`Última verificación en tienda ${o.verificada_en ? `(${hace(o.verificada_en)})` : ''}`}>
              <ul className="space-y-1.5 text-sm">
                {listaInformes.map((inf, i) => {
                  const malo = inf.agotado || (inf.precio_orden != null && inf.precio_ahora != null && Math.abs(inf.precio_ahora - inf.precio_orden) > 1)
                  return (
                    <li key={i} className={`flex flex-wrap justify-between gap-2 rounded-md px-2.5 py-1.5 ${malo ? 'bg-amber-50 text-amber-900' : 'bg-marca-50 text-marca-900'}`}>
                      <span>Línea {inf.linea ?? i + 1}: {inf.detalle}</span>
                      {inf.precio_ahora != null && <span>Tienda: <b>{pesos(inf.precio_ahora)}</b>{inf.precio_orden != null && <> · Orden: {pesos(inf.precio_orden)}</>}</span>}
                    </li>
                  )
                })}
              </ul>
            </Tarjeta>
          )}
        </div>

        <div className="min-w-0 space-y-5">
          <Tarjeta titulo="Proveedor">
            <p className="font-medium">{o.proveedor_id && tiene('financiera')
              ? <Link className="text-marca-700 hover:underline" to={`/proveedores/${o.proveedor_id}`}>{o.proveedor_nombre}</Link>
              : o.proveedor_nombre}</p>
            <p className="text-sm text-slate-600">NIT {o.proveedor_nit || '—'}</p>
            {o.proveedor_contacto && <p className="mt-1 text-xs text-slate-500">{o.proveedor_contacto}</p>}
            <p className="mt-2 text-xs text-slate-500">Canal: {o.canal === 'tienda_en_linea' ? 'Tienda en línea' : 'Proveedor directo (cotización formal)'} · Pago {o.forma_pago}</p>
            <div className="mt-2 border-t border-slate-100 pt-2"><BadgesFiscales fiscal={o.proveedor_fiscal} /></div>
          </Tarjeta>
          {nuevo && (
            <Tarjeta titulo="IVA y retenciones">
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between"><dt className="text-slate-500">Base (sin IVA)</dt><dd>{pesos(o.subtotal, 2)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">IVA discriminado</dt><dd>{pesos(o.iva_total, 2)}</dd></div>
                {(o.retenciones ?? []).map((r, i) => (
                  <div key={i} className={r.lineas.length ? '' : 'text-slate-400'}>
                    <div className="flex justify-between gap-2"><dt>{r.nombre} <span className="text-xs text-slate-500">{String(r.tarifa).replace('.', ',')}{r.unidad === 'x_mil' ? ' ‰' : ' %'}{r.lineas.length && r.lineas.length < o.lineas.length ? ` · líneas ${r.lineas.map((p) => p + 1).join(', ')}` : ''}</span></dt><dd className="whitespace-nowrap">−{pesos(r.valor, 2)}</dd></div>
                    {r.nota && <p className="text-xs text-violet-700">{r.nota}</p>}
                  </div>
                ))}
                {!(o.retenciones ?? []).length && <p className="text-xs text-slate-500">Sin retenciones.</p>}
                <div className="flex justify-between border-t border-slate-100 pt-1 font-semibold"><dt>Total a pagar</dt><dd>{pesos(o.total_pagar, 2)}</dd></div>
              </dl>
              {a.has('editar') && <Boton tamano="sm" variante="secundario" className="mt-3 w-full" icono={<Pencil className="size-3.5" />} onClick={() => setModal('editar')}>Ajustar IVA y retenciones</Boton>}
            </Tarjeta>
          )}
          {o.facturas.length > 0 && (
            <Tarjeta titulo="Factura">
              {o.facturas.map((f) => (
                <div key={f.id} className="flex items-center justify-between text-sm">
                  <span><b>{f.numero}</b> · <Insignia estado={f.estado} texto={f.estado === 'pagada' ? 'Pagada' : f.estado === 'anulada' ? 'Anulada' : 'Pendiente de pago'} /></span>
                  <a href={urlDescarga(`/facturas/${f.id}/pdf`)} target="_blank" rel="noreferrer" className="text-marca-700 hover:underline">PDF</a>
                </div>
              ))}
              {o.referencia_pago && <p className="mt-2 text-xs text-slate-500">Pago: {o.referencia_pago} · {fecha(o.pagada_en, true)}
                {o.soporte_pago && <> · <a className="text-marca-700 hover:underline" target="_blank" rel="noreferrer" href={urlDescarga(`/archivos/${o.soporte_pago}`)}>soporte</a></>}</p>}
            </Tarjeta>
          )}
          <Tarjeta titulo="Historial">
            <ol className="space-y-2.5">
              {o.eventos.map((e, i) => (
                <li key={i} className="text-sm">
                  <b>{e.usuario}</b> · {TEXTO_ACCION[e.accion] ?? e.accion}
                  {e.detalle && <div className="text-xs text-slate-600">{e.detalle}</div>}
                  <div className="text-[11px] text-slate-400">{fecha(e.fecha, true)}</div>
                </li>
              ))}
            </ol>
          </Tarjeta>
        </div>
      </div>

      <ModalMotivo abierto={modal === 'rechazar'} alCerrar={() => setModal('')} titulo="Rechazar orden" boton="Rechazar"
        texto="La orden vuelve a compras para que genere otra cotización que se ajuste a lo indicado."
        alConfirmar={(m) => hacer('/rechazar', { motivo: m }, 'Orden rechazada')} />
      <ModalMotivo abierto={modal === 'anular'} alCerrar={() => setModal('')} titulo="Anular orden" boton="Anular"
        alConfirmar={(m) => hacer('/anular', { motivo: m }, 'Orden anulada')} />
      <ModalPago abierto={modal === 'pagar'} alCerrar={() => setModal('')} orden={o} alHecho={refrescar} />
      <ModalRecepcion abierto={modal === 'recibir'} alCerrar={() => setModal('')} hacer={hacer} responsabilidades={o.proveedor_responsabilidades} />
      <ModalEditarOrden abierto={modal === 'editar'} alCerrar={() => setModal('')} orden={o} alHecho={refrescar} />
      <ModalRecompra abierto={!!recompra} alCerrar={() => setRecompra(null)} productos={recompra ?? []}
        origen={recompra?.[0] ? { destino: recompra[0].destino, area: recompra[0].area } : undefined} />
    </>
  )
}

function ModalPago({ abierto, alCerrar, orden, alHecho }: { abierto: boolean; alCerrar: () => void; orden: Orden; alHecho: () => void }) {
  const [ref, setRef] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [cargando, setCargando] = useState(false)
  const guardar = async () => {
    setCargando(true)
    try {
      const fd = new FormData()
      fd.append('referencia', ref)
      if (archivo) fd.append('soporte', archivo)
      await api(`/ordenes/${orden.id}/pago`, { formulario: fd })
      toast.success('Pago registrado')
      alHecho(); alCerrar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo={`Registrar pago · ${pesos(orden.total_pagar)}`} pie={<>
      <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      <Boton cargando={cargando} disabled={ref.trim().length < 2} onClick={guardar}>Registrar pago</Boton>
    </>}>
      <div className="space-y-3">
        <Campo etiqueta="Referencia del pago *" ayuda="Número de transferencia, comprobante de egreso o voucher">
          <input className="entrada" value={ref} onChange={(e) => setRef(e.target.value)} />
        </Campo>
        <Campo etiqueta="Soporte de pago (opcional)"><input type="file" className="entrada" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></Campo>
      </div>
    </Modal>
  )
}

function ModalRecepcion({ abierto, alCerrar, hacer, responsabilidades }: { abierto: boolean; alCerrar: () => void; hacer: (r: string, c?: unknown, m?: string) => Promise<boolean>; responsabilidades: string[] }) {
  const [cumple, setCumple] = useState(true)
  // Si no cumple hay que decidir a conciencia: nada viene marcado.
  const [decision, setDecision] = useState<'' | 'aceptar' | 'devolver'>('')
  const [notas, setNotas] = useState('')
  const [cargando, setCargando] = useState(false)
  const listo = cumple || (decision !== '' && notas.trim().length > 0)
  const boton = cumple ? 'Confirmar recepción' : decision === 'aceptar' ? 'Aceptar con novedad' : decision === 'devolver' ? 'Iniciar devolución' : 'Elija qué se hace'
  const mensaje = cumple ? 'Recibido a satisfacción' : decision === 'aceptar' ? 'Recibido con novedad' : 'Devolución iniciada'
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo="Recepción del pedido" pie={<>
      <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      <Boton variante={cumple ? 'exito' : decision === 'devolver' ? 'peligro' : 'primario'} cargando={cargando} disabled={!listo} onClick={async () => {
        setCargando(true)
        const ok = await hacer('/recepcion', { cumple, aceptar: !cumple && decision === 'aceptar', notas }, mensaje)
        setCargando(false)
        if (ok) alCerrar()
      }}>{boton}</Boton>
    </>}>
      <p className="mb-3 text-sm text-slate-600">Compare el elemento recibido con la factura y con el requerimiento.</p>
      {responsabilidades.length > 0 && (
        <div className="mb-3 rounded-lg border border-slate-200 p-3 text-sm">
          <b className="text-xs">Compromisos de entrega de este proveedor</b>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600">{responsabilidades.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
      <div className="mb-3 flex gap-2">
        <button onClick={() => setCumple(true)} className={`flex-1 rounded-lg border p-3 text-sm ${cumple ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200'}`}>Cumple</button>
        <button onClick={() => setCumple(false)} className={`flex-1 rounded-lg border p-3 text-sm ${!cumple ? 'border-red-400 bg-red-50' : 'border-slate-200'}`}>No cumple</button>
      </div>
      {!cumple && (
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <button onClick={() => setDecision('aceptar')} className={`rounded-lg border p-3 text-left text-sm ${decision === 'aceptar' ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}>
            <b>Se acepta de todas formas</b>
            <span className="mt-0.5 block text-xs text-slate-500">Por urgencia el pedido se queda. La novedad queda en el historial del proveedor.</span>
          </button>
          <button onClick={() => setDecision('devolver')} className={`rounded-lg border p-3 text-left text-sm ${decision === 'devolver' ? 'border-red-400 bg-red-50' : 'border-slate-200'}`}>
            <b>Se devuelve</b>
            <span className="mt-0.5 block text-xs text-slate-500">Se inicia la devolución al proveedor.</span>
          </button>
        </div>
      )}
      <Campo etiqueta={cumple ? 'Notas (opcional)' : decision === 'aceptar' ? 'Qué no cumple y por qué se acepta *' : 'Qué no cumple *'}><textarea className="entrada" rows={3} value={notas} onChange={(e) => setNotas(e.target.value)} /></Campo>
    </Modal>
  )
}
