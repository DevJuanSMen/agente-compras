import { useQuery } from '@tanstack/react-query'
import { ExternalLink, History, Layers, List, Repeat, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { ModalRecompra } from '../componentes/Recompra'
import { Boton, Cargando, EncabezadoPagina, Etiqueta, Insignia, Pestanas, Tarjeta, Vacio } from '../componentes/ui'
import type { ProductoHistorico } from '../tipos'
import { fecha, numero, pesos } from '../util'

type Vista = 'compras' | 'productos'

const clave = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Histórico de productos: cada línea de orden aprobada, con dónde y a cuánto se compró. */
export function Historico() {
  const [q, setQ] = useState('')
  const [buscar, setBuscar] = useState('')
  const [vista, setVista] = useState<Vista>('compras')
  const [elegidas, setElegidas] = useState<Set<number>>(new Set())
  const [recomprar, setRecomprar] = useState<ProductoHistorico[] | null>(null)
  const { data, isLoading } = useQuery({
    queryKey: ['historico', buscar],
    queryFn: () => api<ProductoHistorico[]>(`/historico/productos?q=${encodeURIComponent(buscar)}`),
  })

  // Vista por producto: la última compra de cada uno, con el rango de precios y los proveedores.
  const productos = useMemo(() => {
    const g = new Map<string, ProductoHistorico[]>()
    for (const f of data ?? []) {
      const k = clave(f.descripcion)
      g.set(k, [...(g.get(k) ?? []), f])
    }
    return [...g.values()].map((compras) => {
      const unit = compras.map((c) => c.vr_unitario)
      return {
        ultima: compras[0], compras, veces: compras.length,
        min: Math.min(...unit), max: Math.max(...unit),
        proveedores: [...new Set(compras.map((c) => c.proveedor_nombre))],
      }
    })
  }, [data])

  const alternar = (id: number) => {
    const s = new Set(elegidas)
    if (s.has(id)) s.delete(id)
    else s.add(id)
    setElegidas(s)
  }
  const seleccion = (data ?? []).filter((f) => elegidas.has(f.linea_id))

  return (
    <>
      <EncabezadoPagina
        antetitulo="Financiera"
        titulo="Histórico de productos"
        subtitulo="Todo lo que se ha comprado, dónde y a qué precio. Elija productos y recómprelos sin volver a digitar el requerimiento."
        acciones={<Boton icono={<Repeat className="size-4" />} disabled={!seleccion.length} onClick={() => setRecomprar(seleccion)}>
          Recomprar seleccionados{seleccion.length ? ` (${seleccion.length})` : ''}</Boton>}
      />
      <Tarjeta sinPadding>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); setBuscar(q.trim()) }}>
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input className="entrada pl-9" placeholder="Producto, proveedor, orden o requerimiento…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Boton variante="secundario" type="submit">Buscar</Boton>
          </form>
          <Pestanas<Vista> valor={vista} alCambiar={setVista} opciones={[
            { valor: 'compras', texto: <span className="inline-flex items-center gap-1.5"><List className="size-3.5" /> Compras</span> },
            { valor: 'productos', texto: <span className="inline-flex items-center gap-1.5"><Layers className="size-3.5" /> Por producto</span> },
          ]} />
        </div>
        {isLoading ? <Cargando /> : !data?.length ? (
          <Vacio titulo={buscar ? 'Nada coincide con la búsqueda' : 'Aún no hay compras aprobadas'} icono={<History className="size-10" />}>
            Aquí aparece cada producto de las órdenes de compra aprobadas, con su proveedor y su precio.
          </Vacio>
        ) : vista === 'compras' ? (
          <div className="overflow-x-auto">
            <table className="tabla">
              <thead><tr><th className="w-8" /><th>Producto</th><th>Proveedor</th><th className="text-right">Cantidad</th><th className="text-right">Vr. unitario</th><th>Orden</th></tr></thead>
              <tbody>
                {data.map((f) => (
                  <tr key={f.linea_id} className={elegidas.has(f.linea_id) ? 'bg-marca-50' : ''}>
                    <td><input type="checkbox" className="size-4 accent-[#8dc63f]" aria-label={`Elegir ${f.descripcion}`}
                      checked={elegidas.has(f.linea_id)} onChange={() => alternar(f.linea_id)} /></td>
                    <td className="min-w-56">
                      <div className="font-medium">{f.descripcion}</div>
                      <div className="text-xs text-slate-500">
                        {f.url ? <a className="inline-flex items-center gap-1 hover:underline" href={f.url} target="_blank" rel="noreferrer">{f.producto || f.descripcion_orden} <ExternalLink className="size-3" /></a> : (f.producto || f.descripcion_orden)}
                      </div>
                      {f.programa && <div className="text-xs text-slate-400">{f.programa}</div>}
                    </td>
                    <td className="min-w-40">
                      {f.proveedor_id ? <Link className="hover:underline" to={`/proveedores/${f.proveedor_id}`}>{f.proveedor_nombre}</Link> : f.proveedor_nombre}
                      <div className="text-xs text-slate-500">{f.canal === 'tienda_en_linea' ? `En línea · ${f.tienda}` : 'Proveedor directo'}</div>
                    </td>
                    <td className="whitespace-nowrap text-right">{numero(f.cantidad_pedida)} {f.unidad}
                      {f.presentacion && <div className="text-xs text-slate-500">{numero(f.cantidad)} × {f.presentacion}</div>}</td>
                    <td className="whitespace-nowrap text-right font-medium">{pesos(f.vr_unitario)}</td>
                    <td className="whitespace-nowrap">
                      <Link className="font-medium text-marca-700 hover:underline" to={`/ordenes/${f.orden_id}`}>{f.orden}</Link>
                      <div className="text-xs text-slate-500">{fecha(f.fecha)} · <Link className="hover:underline" to={`/requerimientos/${f.requerimiento_id}`}>{f.requerimiento}</Link></div>
                      <div className="mt-0.5"><Insignia estado={f.estado} texto={f.estado_texto} /></div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="tabla">
              <thead><tr><th>Producto</th><th>Última compra</th><th className="text-right">Precio</th><th>Proveedores</th><th /></tr></thead>
              <tbody>
                {productos.map((p) => (
                  <tr key={p.ultima.linea_id}>
                    <td className="min-w-56"><div className="font-medium">{p.ultima.descripcion}</div>
                      <div className="text-xs text-slate-500">Comprado {p.veces} {p.veces === 1 ? 'vez' : 'veces'}</div></td>
                    <td className="whitespace-nowrap">{fecha(p.ultima.fecha)}<div className="text-xs text-slate-500">{numero(p.ultima.cantidad_pedida)} {p.ultima.unidad} · {p.ultima.orden}</div></td>
                    <td className="whitespace-nowrap text-right"><b>{pesos(p.ultima.vr_unitario)}</b>
                      {p.min !== p.max && <div className="text-xs text-slate-500">entre {pesos(p.min)} y {pesos(p.max)}</div>}</td>
                    <td className="min-w-40"><div className="flex flex-wrap gap-1">{p.proveedores.map((x) => <Etiqueta key={x}>{x}</Etiqueta>)}</div></td>
                    <td><Boton tamano="sm" variante="secundario" icono={<Repeat className="size-3.5" />} onClick={() => setRecomprar([p.ultima])}>Recomprar</Boton></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
      <ModalRecompra abierto={!!recomprar} alCerrar={() => setRecomprar(null)} productos={recomprar ?? []} />
    </>
  )
}
