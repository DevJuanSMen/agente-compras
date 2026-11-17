import { useQueryClient } from '@tanstack/react-query'
import { Repeat, Search, ShoppingCart } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../api'
import type { Item, ProductoHistorico, Requerimiento } from '../tipos'
import { pesos } from '../util'
import { Aviso, Boton, Campo, Modal } from './ui'

type Modo = 'directo' | 'cotizar'

interface Fila {
  clave: string
  incluir: boolean
  cantidad: number
  descripcion: string
  detalle: string
  unidad: string
  // Solo productos ya comprados (para estimar la recompra directa)
  producto?: ProductoHistorico
  item?: Item
}

/**
 * Recomprar productos de órdenes anteriores (todos o algunos), o pasar los ítems
 * pendientes de un requerimiento a uno nuevo. Arma el requerimiento para no
 * digitarlo otra vez: aquí solo se ajustan cantidades.
 */
export function ModalRecompra({ abierto, alCerrar, productos = [], pendientes = [], origen }: {
  abierto: boolean
  alCerrar: () => void
  productos?: ProductoHistorico[]
  pendientes?: Item[]
  origen?: { destino: string; area: string; consecutivo?: string }
}) {
  const navegar = useNavigate()
  const qc = useQueryClient()
  const [filas, setFilas] = useState<Fila[]>([])
  const soloPendientes = productos.length === 0
  const [modo, setModo] = useState<Modo>('directo')
  const [destino, setDestino] = useState('')
  const [area, setArea] = useState('')
  const [justificacion, setJustificacion] = useState('')
  const [cargando, setCargando] = useState(false)

  useEffect(() => {
    if (!abierto) return
    setFilas([
      ...productos.map((p) => ({
        clave: `l${p.linea_id}`, incluir: true, cantidad: p.cantidad_pedida, descripcion: p.descripcion, unidad: p.unidad,
        detalle: `${p.orden} · ${p.proveedor_nombre} · ${pesos(p.vr_unitario)}${p.presentacion ? ` (${p.presentacion})` : ''}`, producto: p,
      })),
      ...pendientes.map((i) => ({
        clave: `i${i.id}`, incluir: true, cantidad: i.cantidad, descripcion: i.descripcion, unidad: i.unidad,
        detalle: i.especificaciones || 'Quedó sin opción comprable', item: i,
      })),
    ])
    setModo(productos.length && productos.every((p) => p.recomprable_directo) ? 'directo' : 'cotizar')
    setDestino(origen?.destino ?? productos[0]?.destino ?? '')
    setArea(origen?.area ?? productos[0]?.area ?? '')
    setJustificacion('')
  }, [abierto]) // eslint-disable-line react-hooks/exhaustive-deps

  const elegidas = filas.filter((f) => f.incluir && f.cantidad > 0)
  const estimado = useMemo(() => elegidas.reduce((s, f) => {
    const p = f.producto
    if (!p) return s
    const paquetes = Math.max(1, Math.ceil(p.cantidad * (f.cantidad / (p.cantidad_pedida || 1)) - 1e-9))
    return s + paquetes * p.vr_unitario
  }, 0), [elegidas])
  const sinReferencia = elegidas.filter((f) => f.producto && !f.producto.recomprable_directo).length

  const crear = async () => {
    setCargando(true)
    try {
      const r = await api<Requerimiento>('/recompras', {
        cuerpo: {
          lineas: elegidas.filter((f) => f.producto).map((f) => ({ linea_id: f.producto!.linea_id, cantidad: f.cantidad })),
          items: elegidas.filter((f) => f.item).map((f) => ({ item_id: f.item!.id, cantidad: f.cantidad })),
          modo: soloPendientes ? 'cotizar' : modo, destino, area, justificacion,
        },
      })
      toast.success(`${r.consecutivo} creado ${modo === 'directo' && !soloPendientes ? ': revise y genere la orden' : ': el agente está cotizando'}`)
      qc.invalidateQueries({ queryKey: ['requerimientos'] })
      qc.invalidateQueries({ queryKey: ['tablero'] })
      alCerrar()
      navegar(`/requerimientos/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setCargando(false)
    }
  }

  const cambiar = (clave: string, cambio: Partial<Fila>) => setFilas(filas.map((f) => (f.clave === clave ? { ...f, ...cambio } : f)))

  return (
    <Modal abierto={abierto} alCerrar={alCerrar} ancho="max-w-3xl"
      titulo={soloPendientes ? `Cotizar pendientes${origen?.consecutivo ? ` de ${origen.consecutivo}` : ''}` : 'Recomprar'}
      pie={<>
        <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
        <Boton icono={modo === 'directo' && !soloPendientes ? <ShoppingCart className="size-4" /> : <Search className="size-4" />}
          cargando={cargando} disabled={!elegidas.length || destino.trim().length < 2} onClick={crear}>
          {soloPendientes || modo === 'cotizar' ? 'Crear y cotizar' : 'Crear recompra'} ({elegidas.length})
        </Boton>
      </>}>
      <div className="space-y-4">
        <div className="max-h-[42vh] overflow-y-auto rounded-xl border border-slate-200">
          <table className="tabla">
            <thead><tr><th className="w-8"><input type="checkbox" className="size-4 accent-[#8dc63f]" aria-label="Todos"
              checked={filas.length > 0 && filas.every((f) => f.incluir)}
              onChange={(e) => setFilas(filas.map((f) => ({ ...f, incluir: e.target.checked })))} /></th>
              <th>Producto</th><th className="w-40">Cantidad</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.clave} className={f.incluir ? '' : 'opacity-50'}>
                  <td><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={f.incluir} aria-label={f.descripcion}
                    onChange={(e) => cambiar(f.clave, { incluir: e.target.checked })} /></td>
                  <td>
                    <div className="font-medium">{f.descripcion}</div>
                    <div className="text-xs text-slate-500">{f.detalle}</div>
                    {f.producto && !f.producto.recomprable_directo && <div className="text-xs text-amber-700">Sin precio reutilizable: el agente lo cotiza.</div>}
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <input type="number" min={0} step="any" className="entrada w-24" value={f.cantidad} disabled={!f.incluir}
                        onChange={(e) => cambiar(f.clave, { cantidad: Number(e.target.value) })} />
                      <span className="text-xs text-slate-500">{f.unidad}</span>
                    </div>
                    {f.producto && f.cantidad !== f.producto.cantidad_pedida && <div className="mt-0.5 text-[11px] text-slate-500">antes {f.producto.cantidad_pedida}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!soloPendientes && (
          <div className="grid gap-2 sm:grid-cols-2">
            <button onClick={() => setModo('directo')} className={`rounded-xl border p-3 text-left text-sm transition ${modo === 'directo' ? 'border-marca-400 bg-marca-50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <b className="flex items-center gap-1.5"><Repeat className="size-4" /> Mismo proveedor y referencia</b>
              <span className="mt-0.5 block text-xs text-slate-500">Queda lista para generar la orden. Al generarla, el agente vuelve a confirmar el precio en la tienda. Si quiere buscar uno más bajo, use Re-cotizar.</span>
            </button>
            <button onClick={() => setModo('cotizar')} className={`rounded-xl border p-3 text-left text-sm transition ${modo === 'cotizar' ? 'border-marca-400 bg-marca-50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <b className="flex items-center gap-1.5"><Search className="size-4" /> Cotizar de nuevo</b>
              <span className="mt-0.5 block text-xs text-slate-500">El agente busca otra vez en las tiendas y con los proveedores; recuerda dónde se compró la última vez.</span>
            </button>
          </div>
        )}
        {!soloPendientes && modo === 'directo' && estimado > 0 && (
          <p className="text-sm text-slate-600">Estimado con los precios de la última compra: <b>{pesos(estimado)}</b>{sinReferencia > 0 && <> · {sinReferencia} producto(s) sin precio reutilizable quedan para cotizar</>}</p>
        )}
        {soloPendientes && <Aviso tipo="info">Se crea un requerimiento nuevo con estos ítems y el agente los vuelve a cotizar. Si ya sabe dónde conseguirlos, cargue la cotización del proveedor en el nuevo requerimiento.</Aviso>}

        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Destino / para qué *"><input className="entrada" value={destino} onChange={(e) => setDestino(e.target.value)} /></Campo>
          <Campo etiqueta="Área"><input className="entrada" value={area} onChange={(e) => setArea(e.target.value)} /></Campo>
          <Campo etiqueta="Justificación (opcional)" className="sm:col-span-2">
            <input className="entrada" value={justificacion} placeholder="Ej. reposición para el semestre 2027-1" onChange={(e) => setJustificacion(e.target.value)} />
          </Campo>
        </div>
      </div>
    </Modal>
  )
}
