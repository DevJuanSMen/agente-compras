import { useQuery } from '@tanstack/react-query'
import { RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { api } from '../api'
import type { Catalogos, ConceptoRetencion, Orden, PerfilFiscal, Proveedor, RetencionOrden, TipoRetencion } from '../tipos'
import { pesos } from '../util'
import { Aviso, Boton, Campo, Modal } from './ui'

export interface LineaEdit { id: number; posicion: number; descripcion: string; cantidad: number; vr_unitario: number; descuento: number; iva_pct: number; iva_incluido: boolean; tipo: 'bien' | 'servicio' }
type RetEdit = Pick<RetencionOrden, 'id' | 'nombre' | 'tipo' | 'tarifa' | 'unidad' | 'base_minima' | 'aplica_a' | 'lineas' | 'nota'>

const TIPOS: Record<TipoRetencion, string> = { renta: 'Retefuente (renta)', iva: 'ReteIVA (sobre el IVA)', ica: 'ReteICA', otra: 'Otra' }

/** Mismo cálculo del servidor (calculos.recalcular_v2), para ver el efecto antes de guardar. */
export function calcular(lineas: LineaEdit[], rets: RetEdit[]) {
  const partes = new Map(lineas.map((l) => {
    const neto = l.cantidad * l.vr_unitario - (l.descuento || 0)
    const t = (l.iva_pct || 0) / 100
    const base = l.iva_incluido && t ? neto / (1 + t) : neto
    const iva = l.iva_incluido && t ? neto - base : base * t
    return [l.posicion, { base, iva }]
  }))
  const valores = rets.map((r) => {
    const sel = r.lineas.map((p) => partes.get(p)).filter(Boolean) as { base: number; iva: number }[]
    const base = sel.reduce((s, p) => s + (r.tipo === 'iva' ? p.iva : p.base), 0)
    let valor = base * (r.tarifa || 0) / (r.unidad === 'x_mil' ? 1000 : 100)
    const bajoMinimo = sel.length > 0 && r.base_minima > 0 && base < r.base_minima
    if (bajoMinimo) valor = 0
    return { base, valor, bajoMinimo }
  })
  const subtotal = [...partes.values()].reduce((s, p) => s + p.base, 0)
  const iva = [...partes.values()].reduce((s, p) => s + p.iva, 0)
  const retenido = valores.reduce((s, v) => s + v.valor, 0)
  return { partes, valores, subtotal, iva, retenido, total: subtotal + iva - retenido }
}

export function retencionesPorDefecto(catalogo: ConceptoRetencion[], lineas: LineaEdit[], fiscal?: PerfilFiscal): RetEdit[] {
  const salida: RetEdit[] = []
  for (const c of catalogo) {
    if (!c.por_defecto) continue
    const ls = lineas.filter((l) => c.aplica_a === 'todos' || (c.aplica_a === 'servicios' ? l.tipo === 'servicio' : l.tipo === 'bien')).map((l) => l.posicion)
    if (!ls.length) continue
    const noRenta = c.tipo === 'renta' && (fiscal?.autorretenedor || fiscal?.regimen_simple)
    salida.push({ id: c.id, nombre: c.nombre, tipo: c.tipo, tarifa: c.tarifa, unidad: c.unidad, base_minima: c.base_minima, aplica_a: c.aplica_a,
      lineas: noRenta ? [] : ls,
      nota: noRenta ? (fiscal?.autorretenedor ? 'Autorretenedor según el RUT: no se le practica retención en la fuente' : 'Régimen Simple según el RUT: no se le practica retención en la fuente') : '' })
  }
  return salida
}

/** Orden anterior al cambio (retefuente por línea + reteICA): se pasa a la lista equivalente. */
function desdeOrdenAnterior(o: Orden, catalogo: ConceptoRetencion[]): RetEdit[] {
  const rf = catalogo.find((c) => c.tipo === 'renta')
  const ica = catalogo.find((c) => c.tipo === 'ica')
  const lineasRf = o.lineas.filter((l) => l.rete_pct > 0).map((l) => l.posicion)
  const r: RetEdit[] = []
  if (lineasRf.length) r.push({ id: rf?.id ?? 'rf_compras', nombre: rf?.nombre ?? 'Retención en la fuente', tipo: 'renta', tarifa: o.retefuente_pct, unidad: 'pct', base_minima: 0, aplica_a: 'todos', lineas: lineasRf, nota: '' })
  if (o.reteica_x_mil > 0 && o.reteica > 0) r.push({ id: ica?.id ?? 'reteica', nombre: ica?.nombre ?? 'ReteICA', tipo: 'ica', tarifa: o.reteica_x_mil, unidad: 'x_mil', base_minima: 0, aplica_a: 'todos', lineas: o.lineas.map((l) => l.posicion), nota: '' })
  return r
}

export function BadgesFiscales({ fiscal }: { fiscal?: PerfilFiscal | null }) {
  if (!fiscal?.tiene_rut) return <span className="text-xs text-slate-500">Sin RUT leído: cárguelo en la ficha del proveedor para saber si es autorretenedor.</span>
  const b: [string, string][] = []
  if (fiscal.autorretenedor) b.push(['Autorretenedor', 'bg-violet-100 text-violet-800'])
  if (fiscal.regimen_simple) b.push(['Régimen Simple', 'bg-violet-100 text-violet-800'])
  if (fiscal.gran_contribuyente) b.push(['Gran contribuyente', 'bg-sky-100 text-sky-800'])
  if (fiscal.responsable_iva === true) b.push(['Responsable de IVA', 'bg-slate-100 text-slate-700'])
  if (fiscal.responsable_iva === false) b.push(['No responsable de IVA', 'bg-amber-100 text-amber-800'])
  if (!fiscal.autorretenedor && !fiscal.regimen_simple) b.push(['Se le practica retefuente', 'bg-slate-100 text-slate-700'])
  return (
    <span className="flex flex-wrap gap-1">
      {b.map(([t, c]) => <span key={t} className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${c}`}>{t}</span>)}
      {!fiscal.revisado && <span className="text-[11px] text-slate-500">(RUT leído por el agente, sin revisar)</span>}
    </span>
  )
}

export function ModalEditarOrden({ abierto, alCerrar, orden, alHecho }: { abierto: boolean; alCerrar: () => void; orden: Orden; alHecho: () => void }) {
  const { data: cat } = useQuery({ queryKey: ['catalogos'], queryFn: () => api<Catalogos>('/catalogos'), staleTime: 300_000 })
  const [f, setF] = useState({ proveedor_id: orden.proveedor_id as number | null, proveedor_nombre: orden.proveedor_nombre, proveedor_nit: orden.proveedor_nit, forma_pago: orden.forma_pago, observaciones: orden.observaciones })
  const [fiscal, setFiscal] = useState<PerfilFiscal | undefined>(orden.proveedor_fiscal)
  const [lineas, setLineas] = useState<LineaEdit[]>([])
  const [rets, setRets] = useState<RetEdit[]>([])
  const [q, setQ] = useState('')
  const [cargando, setCargando] = useState(false)
  const catalogo = cat?.retenciones ?? []
  const { data: provs } = useQuery({
    queryKey: ['proveedores', 'buscar', q], enabled: q.length >= 2,
    queryFn: () => api<Proveedor[]>(`/proveedores?q=${encodeURIComponent(q)}&limite=10`),
  })

  useEffect(() => {
    if (!abierto || !cat) return
    setF({ proveedor_id: orden.proveedor_id, proveedor_nombre: orden.proveedor_nombre, proveedor_nit: orden.proveedor_nit, forma_pago: orden.forma_pago, observaciones: orden.observaciones })
    setFiscal(orden.proveedor_fiscal)
    setLineas(orden.lineas.map((l) => ({ id: l.id, posicion: l.posicion, descripcion: l.descripcion, cantidad: l.cantidad, vr_unitario: l.vr_unitario, descuento: l.descuento, iva_pct: l.iva_pct, iva_incluido: l.iva_incluido, tipo: l.tipo })))
    setRets(orden.retenciones ? orden.retenciones.map((r) => ({ ...r })) : desdeOrdenAnterior(orden, cat.retenciones))
  }, [abierto, cat]) // eslint-disable-line react-hooks/exhaustive-deps

  const calc = useMemo(() => calcular(lineas, rets), [lineas, rets])
  const setLinea = (i: number, c: Partial<LineaEdit>) => setLineas(lineas.map((l, j) => (j === i ? { ...l, ...c } : l)))
  const setRet = (i: number, c: Partial<RetEdit>) => setRets(rets.map((r, j) => (j === i ? { ...r, ...c } : r)))
  const alternarLinea = (i: number, pos: number) => {
    const r = rets[i]
    setRet(i, { lineas: r.lineas.includes(pos) ? r.lineas.filter((x) => x !== pos) : [...r.lineas, pos].sort((a, b) => a - b) })
  }
  const agregar = (id: string) => {
    if (id === '__libre') {
      setRets([...rets, { id: '', nombre: 'Retención', tipo: 'otra', tarifa: 0, unidad: 'pct', base_minima: 0, aplica_a: 'todos', lineas: lineas.map((l) => l.posicion), nota: '' }])
      return
    }
    const c = catalogo.find((x) => x.id === id)
    if (!c) return
    const ls = lineas.filter((l) => c.aplica_a === 'todos' || (c.aplica_a === 'servicios' ? l.tipo === 'servicio' : l.tipo === 'bien')).map((l) => l.posicion)
    setRets([...rets, { id: c.id, nombre: c.nombre, tipo: c.tipo, tarifa: c.tarifa, unidad: c.unidad, base_minima: c.base_minima, aplica_a: c.aplica_a, lineas: ls.length ? ls : lineas.map((l) => l.posicion), nota: '' }])
  }
  const restablecer = () => {
    const ls = fiscal?.responsable_iva === false ? lineas.map((l) => ({ ...l, iva_pct: 0 })) : lineas
    setLineas(ls)
    setRets(retencionesPorDefecto(catalogo, ls, fiscal))
  }

  const rentaAplicada = rets.some((r) => r.tipo === 'renta' && r.lineas.length > 0)
  const ivaConNoResponsable = fiscal?.responsable_iva === false && lineas.some((l) => l.iva_pct > 0)

  const guardar = async () => {
    setCargando(true)
    try {
      await api(`/ordenes/${orden.id}`, {
        metodo: 'PUT', cuerpo: {
          ...f, retefuente_pct: orden.retefuente_pct, reteica_x_mil: orden.reteica_x_mil,
          lineas: lineas.map((l) => ({ id: l.id, descuento: l.descuento, iva_pct: l.iva_pct, rete_pct: 0, iva_incluido: l.iva_incluido, tipo: l.tipo })),
          retenciones: rets,
        },
      })
      toast.success('Orden actualizada')
      alHecho(); alCerrar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }

  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo="Ajustar orden: proveedor, IVA y retenciones" ancho="max-w-5xl" pie={<>
      <span className="mr-auto self-center text-sm">Total a pagar: <b className="text-base">{pesos(calc.total, 2)}</b></span>
      <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      <Boton cargando={cargando} onClick={guardar}>Guardar y recalcular</Boton>
    </>}>
      <div className="space-y-5">
        <section>
          <span className="etiqueta">Proveedor del listado</span>
          <input className="entrada" placeholder="Buscar para reemplazar (nombre o NIT)…" value={q} onChange={(e) => setQ(e.target.value)} />
          {q.length >= 2 && provs && (
            <ul className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-slate-200">
              {provs.map((p) => <li key={p.id}><button className="w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                onClick={() => { setF({ ...f, proveedor_id: p.id, proveedor_nombre: p.nombre, proveedor_nit: p.nit }); setFiscal(p.fiscal); setQ('') }}>{p.nombre} · {p.nit}{p.fiscal?.autorretenedor ? ' · autorretenedor' : ''}</button></li>)}
            </ul>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Campo etiqueta="Nombre / razón social"><input className="entrada" value={f.proveedor_nombre} onChange={(e) => { setF({ ...f, proveedor_nombre: e.target.value, proveedor_id: null }); setFiscal(undefined) }} /></Campo>
            <Campo etiqueta="NIT"><input className="entrada" value={f.proveedor_nit} onChange={(e) => { setF({ ...f, proveedor_nit: e.target.value, proveedor_id: null }); setFiscal(undefined) }} /></Campo>
            <Campo etiqueta="Forma de pago"><select className="entrada" value={f.forma_pago} onChange={(e) => setF({ ...f, forma_pago: e.target.value })}><option value="contado">Contado</option><option value="credito">Crédito</option></select></Campo>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span className="text-slate-500">Según el RUT:</span><BadgesFiscales fiscal={fiscal} /></div>
        </section>

        <section>
          <h4 className="mb-2 text-sm font-semibold text-slate-900">Líneas: tipo e IVA</h4>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="tabla">
              <thead><tr><th>Línea</th><th className="text-right">Vr. unitario</th><th>Tipo</th><th>IVA %</th><th>Precio con IVA</th><th>Descuento $</th><th className="text-right">Base</th><th className="text-right">IVA</th></tr></thead>
              <tbody>{lineas.map((l, i) => {
                const p = calc.partes.get(l.posicion)
                return (
                  <tr key={l.id}>
                    <td className="max-w-60"><span className="line-clamp-2">{i + 1}. {l.descripcion}</span></td>
                    <td className="whitespace-nowrap text-right">{pesos(l.vr_unitario)}<div className="text-[11px] text-slate-500">× {l.cantidad}</div></td>
                    <td><select className="entrada w-28" value={l.tipo} onChange={(e) => setLinea(i, { tipo: e.target.value as LineaEdit['tipo'] })}><option value="bien">Bien</option><option value="servicio">Servicio</option></select></td>
                    <td><div className="flex items-center gap-1">
                      <select className="entrada w-20" value={[0, 5, 19].includes(l.iva_pct) ? l.iva_pct : 'otro'} onChange={(e) => e.target.value !== 'otro' && setLinea(i, { iva_pct: Number(e.target.value) })}>
                        <option value={0}>0</option><option value={5}>5</option><option value={19}>19</option><option value="otro">Otro</option>
                      </select>
                      {![0, 5, 19].includes(l.iva_pct) && <input type="number" min={0} max={100} step="any" className="entrada w-16" value={l.iva_pct} onChange={(e) => setLinea(i, { iva_pct: Number(e.target.value) })} />}
                    </div></td>
                    <td className="text-center"><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={l.iva_incluido} aria-label="El precio incluye IVA" onChange={(e) => setLinea(i, { iva_incluido: e.target.checked })} /></td>
                    <td><input type="number" step="any" min={0} className="entrada w-24" value={l.descuento} onChange={(e) => setLinea(i, { descuento: Number(e.target.value) })} /></td>
                    <td className="whitespace-nowrap text-right">{pesos(p?.base ?? 0)}</td>
                    <td className="whitespace-nowrap text-right">{pesos(p?.iva ?? 0)}</td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">El valor unitario no se edita: es el precio verificado en la tienda o el de la cotización. Los precios de tienda ya traen el IVA («Precio con IVA»): la base se saca dividiendo. Revise la tarifa: algunos alimentos son 0 % o 5 %.</p>
          {ivaConNoResponsable && <Aviso tipo="alerta" className="mt-2">El RUT dice que el proveedor <b>no es responsable de IVA</b>, pero hay líneas con IVA.</Aviso>}
        </section>

        <section>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-900">Retenciones</h4>
            <div className="flex flex-wrap gap-2">
              <select className="entrada w-auto text-xs" value="" onChange={(e) => { agregar(e.target.value); e.target.value = '' }} aria-label="Agregar retención">
                <option value="">+ Agregar retención…</option>
                {catalogo.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({String(c.tarifa).replace('.', ',')}{c.unidad === 'x_mil' ? ' ‰' : ' %'})</option>)}
                <option value="__libre">Otra (escribirla)</option>
              </select>
              <Boton tamano="sm" variante="secundario" icono={<RotateCcw className="size-3.5" />} onClick={restablecer}>Valores por defecto</Boton>
            </div>
          </div>
          {fiscal?.autorretenedor && rentaAplicada && <Aviso tipo="alerta" className="mb-2">El proveedor es <b>autorretenedor</b> según su RUT: normalmente no se le practica retención en la fuente.</Aviso>}
          {fiscal?.regimen_simple && rentaAplicada && <Aviso tipo="alerta" className="mb-2">El proveedor está en el <b>Régimen Simple</b>: normalmente no se le practica retención en la fuente.</Aviso>}
          {!rets.length ? <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">Sin retenciones en esta orden.</p> : (
            <div className="space-y-2">
              <div className="hidden gap-2 px-3 text-[11px] font-medium uppercase tracking-wide text-slate-500 sm:grid sm:grid-cols-[1fr_11rem_6rem_7rem_8rem_2.25rem]">
                <span>Concepto</span><span>Tipo</span><span>Tarifa</span><span>Unidad</span><span>Base mínima $</span><span />
              </div>
              {rets.map((r, i) => {
                const v = calc.valores[i]
                return (
                  <div key={i} className="rounded-xl border border-slate-200 p-3">
                    <div className="grid gap-2 sm:grid-cols-[1fr_11rem_6rem_7rem_8rem_2.25rem]">
                      <input className="entrada" value={r.nombre} aria-label="Nombre" onChange={(e) => setRet(i, { nombre: e.target.value })} />
                      <select className="entrada" value={r.tipo} aria-label="Tipo" onChange={(e) => setRet(i, { tipo: e.target.value as TipoRetencion })}>
                        {Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                      </select>
                      <input type="number" step="any" min={0} className="entrada" value={r.tarifa} aria-label="Tarifa" onChange={(e) => setRet(i, { tarifa: Number(e.target.value) })} />
                      <select className="entrada" value={r.unidad} aria-label="Unidad" onChange={(e) => setRet(i, { unidad: e.target.value as RetEdit['unidad'] })}><option value="pct">%</option><option value="x_mil">‰ x mil</option></select>
                      <input type="number" min={0} className="entrada" value={r.base_minima} aria-label="Base mínima" title="Base mínima ($): por debajo no se retiene" onChange={(e) => setRet(i, { base_minima: Number(e.target.value) })} />
                      <button className="justify-self-end rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Quitar retención" onClick={() => setRets(rets.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className="text-slate-500">Aplica a:</span>
                      {lineas.map((l, j) => (
                        <label key={l.id} className="inline-flex items-center gap-1" title={l.descripcion}>
                          <input type="checkbox" className="size-3.5 accent-[#8dc63f]" checked={r.lineas.includes(l.posicion)} onChange={() => alternarLinea(i, l.posicion)} />
                          L{j + 1}{l.tipo === 'servicio' ? ' (serv.)' : ''}
                        </label>
                      ))}
                      <span className="ml-auto text-slate-600">Base {pesos(v?.base ?? 0)} → <b className="text-slate-900">{pesos(v?.valor ?? 0)}</b></span>
                    </div>
                    {v?.bajoMinimo && <p className="mt-1 text-xs text-amber-700">No alcanza la base mínima: no se retiene.</p>}
                    {r.nota && !r.lineas.length && <p className="mt-1 text-xs text-violet-700">{r.nota}</p>}
                  </div>
                )
              })}
            </div>
          )}
          <p className="mt-1.5 text-xs text-slate-500">Base mínima en pesos (0 = siempre). La retefuente, la reteICA y «otra» se calculan sobre la base sin IVA; la reteIVA, sobre el IVA. La lista de conceptos se edita en Configuración.</p>
        </section>

        <section className="grid gap-3 sm:grid-cols-[1fr_16rem]">
          <Campo etiqueta="Observaciones"><textarea className="entrada" rows={3} value={f.observaciones} onChange={(e) => setF({ ...f, observaciones: e.target.value })} /></Campo>
          <table className="self-end text-sm">
            <tbody>
              <tr><th className="py-0.5 pr-3 text-left font-normal text-slate-500">Subtotal (sin IVA)</th><td className="text-right">{pesos(calc.subtotal, 2)}</td></tr>
              <tr><th className="py-0.5 pr-3 text-left font-normal text-slate-500">IVA</th><td className="text-right">{pesos(calc.iva, 2)}</td></tr>
              <tr><th className="py-0.5 pr-3 text-left font-normal text-slate-500">Retenciones</th><td className="text-right">−{pesos(calc.retenido, 2)}</td></tr>
              <tr className="border-t border-slate-200"><th className="pt-1 pr-3 text-left">Total a pagar</th><td className="pt-1 text-right font-semibold">{pesos(calc.total, 2)}</td></tr>
            </tbody>
          </table>
        </section>
      </div>
    </Modal>
  )
}

