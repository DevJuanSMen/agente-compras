import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Boxes, Package, Plus, Search, Trash2, Warehouse } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../api'
import {
  Boton, Campo, Cargando, EncabezadoPagina, Etiqueta, Pestanas, Tarjeta, Vacio, ZonaArchivo,
} from '../componentes/ui'
import type { Presentacion, Producto, ProductoMaterial } from '../tipos'
import { pesos, unidad } from '../util'

const ORIGEN: Record<string, { texto: string; color: 'slate' | 'verde' | 'azul' | 'violeta' }> = {
  manual: { texto: 'Manual', color: 'slate' },
  archivo: { texto: 'Archivo', color: 'azul' },
  web: { texto: 'Web (IA)', color: 'violeta' },
}

export function Catalogo() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<'catalogo' | 'inventario'>('catalogo')
  const [nombre, setNombre] = useState('')
  const { data } = useQuery({
    queryKey: ['catalogo'],
    queryFn: () => api<{ productos: Producto[] }>('/catalogo'),
    refetchInterval: (q) => (q.state.data?.productos.some((p) => p.busqueda_estado === 'buscando') ? 4000 : false),
  })

  const crear = useMutation({
    mutationFn: () => api<Producto>('/catalogo', { cuerpo: { nombre } }),
    onSuccess: () => { setNombre(''); qc.invalidateQueries({ queryKey: ['catalogo'] }); toast.success('Producto agregado') },
    onError: (e: Error) => toast.error(e.message),
  })
  const importar = useMutation({
    mutationFn: (archivo: File) => {
      const f = new FormData(); f.append('archivo', archivo)
      return api<{ informe: { productos_nuevos: number; presentaciones: number } }>('/catalogo/importar', { formulario: f })
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['catalogo'] })
      toast.success('Lista leída', { description: `${r.informe.presentaciones} presentaciones, ${r.informe.productos_nuevos} productos nuevos` })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!data) return <Cargando />

  return (
    <>
      <EncabezadoPagina
        antetitulo="Administración"
        titulo="Catálogo de presentaciones"
        subtitulo="Los empaques en que se venden los productos y lo que queda en inventario. Alimentan la calculadora de platos."
      />
      <div className="mb-5"><Pestanas valor={tab} alCambiar={setTab} opciones={[
        { valor: 'catalogo', texto: <span className="flex items-center gap-1.5"><Boxes className="size-4" /> Presentaciones</span> },
        { valor: 'inventario', texto: <span className="flex items-center gap-1.5"><Warehouse className="size-4" /> Inventario</span> },
      ]} /></div>

      {tab === 'catalogo' ? (
        <div className="space-y-5">
          <Tarjeta titulo="Agregar productos" icono={<Plus className="size-4" />}>
            <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (nombre.trim()) crear.mutate() }}>
              <Campo etiqueta="Nombre del producto" className="min-w-56 flex-1">
                <input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Aceite de oliva" />
              </Campo>
              <Boton type="submit" icono={<Plus className="size-4" />} cargando={crear.isPending} disabled={!nombre.trim()}>Agregar</Boton>
            </form>
            <div className="mt-3 border-t border-slate-100 pt-3">
              <ZonaArchivo aceptar=".pdf,.xlsx,.xlsm,.csv,.txt,.docx" cargando={importar.isPending} alElegir={(f) => importar.mutate(f[0])}
                texto="Subir lista de precios o catálogo" ayuda="El agente saca los productos, presentaciones y precios del PDF/Excel" />
            </div>
          </Tarjeta>

          {data.productos.length === 0 ? (
            <Tarjeta><Vacio icono={<Package className="size-6" />} titulo="Catálogo vacío">
              Agregue productos a mano, suba una lista de precios o use la búsqueda web para traer las presentaciones.
            </Vacio></Tarjeta>
          ) : data.productos.map((p) => <ProductoCard key={p.id} producto={p} />)}
        </div>
      ) : (
        <Inventario />
      )}
    </>
  )
}

function mejorValor(pres: Presentacion[]): number | null {
  const con = pres.filter((p) => p.precio_unitario != null)
  return con.length ? Math.min(...con.map((p) => p.precio_unitario as number)) : null
}

function ProductoCard({ producto }: { producto: Producto }) {
  const qc = useQueryClient()
  const refrescar = () => qc.invalidateQueries({ queryKey: ['catalogo'] })
  const borrar = useMutation({
    mutationFn: () => api(`/catalogo/${producto.id}`, { metodo: 'DELETE' }),
    onSuccess: () => { refrescar(); toast.success('Producto eliminado') },
  })
  const borrarPres = useMutation({
    mutationFn: (sid: number) => api(`/catalogo/${producto.id}/presentaciones/${sid}`, { metodo: 'DELETE' }),
    onSuccess: refrescar,
  })
  const buscar = useMutation({
    mutationFn: () => api(`/catalogo/${producto.id}/buscar`, { metodo: 'POST' }),
    onSuccess: () => { refrescar(); toast.info('Buscando presentaciones en las tiendas…') },
    onError: (e: Error) => toast.error(e.message),
  })

  const buscando = producto.busqueda_estado === 'buscando'
  const barato = mejorValor(producto.presentaciones)

  return (
    <Tarjeta titulo={producto.nombre} icono={<Package className="size-4" />}
      acciones={<>
        <Boton tamano="sm" variante="secundario" icono={<Search className="size-3.5" />} cargando={buscando} onClick={() => buscar.mutate()}>
          {buscando ? 'Buscando…' : 'Buscar con IA'}
        </Boton>
        <button className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700" onClick={() => borrar.mutate()} aria-label="Eliminar producto"><Trash2 className="size-4" /></button>
      </>}>
      {producto.presentaciones.length === 0 ? (
        <p className="text-sm text-slate-500">Sin presentaciones todavía. Agregue una abajo, suba una lista o use «Buscar con IA».</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {producto.presentaciones.map((pr) => {
            const esMejor = barato != null && pr.precio_unitario === barato && producto.presentaciones.length > 1
            return (
              <li key={pr.id} className="flex items-center gap-3 py-2">
                <span className="titulo text-sm font-semibold text-slate-950">{pr.nombre}</span>
                <Etiqueta color={ORIGEN[pr.origen]?.color ?? 'slate'}>{ORIGEN[pr.origen]?.texto ?? pr.origen}</Etiqueta>
                {esMejor && <Etiqueta color="verde">Mejor valor</Etiqueta>}
                <span className="ml-auto text-right text-xs text-slate-500">
                  {pr.precio != null && <span className="text-sm font-medium text-slate-800">{pesos(pr.precio)}</span>}
                  {pr.precio_unitario != null && <span className="ml-2">{pesos(pr.precio_unitario)}/{unidad(pr.unidad, 2)}</span>}
                  {pr.fuente && <span className="block text-[10px] text-slate-400">{pr.fuente}</span>}
                </span>
                <button className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700" onClick={() => borrarPres.mutate(pr.id)} aria-label="Quitar"><Trash2 className="size-3.5" /></button>
              </li>
            )
          })}
        </ul>
      )}
      <FormPresentacion productoId={producto.id} alGuardar={refrescar} />
      {producto.materiales.length > 0 && <InventarioProducto materiales={producto.materiales} />}
    </Tarjeta>
  )
}

function FormPresentacion({ productoId, alGuardar }: { productoId: number; alGuardar: () => void }) {
  const [etiqueta, setEtiqueta] = useState('')
  const [contenido, setContenido] = useState('')
  const [uni, setUni] = useState('')
  const [precio, setPrecio] = useState('')
  const guardar = useMutation({
    mutationFn: () => api(`/catalogo/${productoId}/presentaciones`, {
      cuerpo: { etiqueta, contenido: Number(contenido), unidad: uni, precio: precio ? Number(precio) : null },
    }),
    onSuccess: () => { setEtiqueta(''); setContenido(''); setUni(''); setPrecio(''); alGuardar(); toast.success('Presentación agregada') },
    onError: (e: Error) => toast.error(e.message),
  })
  const valido = Number(contenido) > 0 && uni.trim()
  return (
    <form className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3" onSubmit={(e) => { e.preventDefault(); if (valido) guardar.mutate() }}>
      <Campo etiqueta="Empaque" className="w-28"><input className="entrada" value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} placeholder="Frasco" /></Campo>
      <Campo etiqueta="Contenido" className="w-24"><input className="entrada" type="number" step="any" min={0} value={contenido} onChange={(e) => setContenido(e.target.value)} placeholder="100" /></Campo>
      <Campo etiqueta="Unidad" className="w-20"><input className="entrada" value={uni} onChange={(e) => setUni(e.target.value)} placeholder="ml" /></Campo>
      <Campo etiqueta="Precio (opc.)" className="w-28"><input className="entrada" type="number" step="any" min={0} value={precio} onChange={(e) => setPrecio(e.target.value)} placeholder="8000" /></Campo>
      <Boton tamano="sm" type="submit" variante="fantasma" icono={<Plus className="size-3.5" />} cargando={guardar.isPending} disabled={!valido}>Agregar presentación</Boton>
    </form>
  )
}

function InventarioProducto({ materiales }: { materiales: ProductoMaterial[] }) {
  const conReserva = materiales.filter((m) => m.reserva > 0)
  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700"><Warehouse className="size-3.5" /> En inventario</p>
      {conReserva.length === 0 ? <p className="text-xs text-slate-500">Sin reservas registradas en las clases que usan este producto.</p> : (
        <ul className="space-y-1 text-xs text-slate-600">
          {conReserva.map((m) => (
            <li key={m.id} className="flex items-center gap-2">
              <Link to={`/clases/${m.clase_id}`} className="font-medium text-slate-800 hover:text-marca-700">{m.clase}</Link>
              <span className="text-slate-400">·</span> {m.descripcion}
              <span className="ml-auto titulo font-semibold text-marca-700">{m.reserva.toLocaleString('es-CO')} {unidad(m.unidad, m.reserva)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Inventario() {
  const { data } = useQuery({ queryKey: ['catalogo-inventario'], queryFn: () => api<{ materiales: ProductoMaterial[] }>('/catalogo/inventario') })
  if (!data) return <Cargando />
  if (!data.materiales.length) return (
    <Tarjeta><Vacio icono={<Warehouse className="size-6" />} titulo="Sin inventario">
      Cuando las clases tengan empaques y reservas, aquí verá qué queda disponible.
    </Vacio></Tarjeta>
  )
  return (
    <Tarjeta titulo="Inventario de materiales" icono={<Warehouse className="size-4" />} sinPadding>
      <ul className="divide-y divide-slate-100">
        {data.materiales.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-5 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="text-slate-900">{m.descripcion}</p>
              <p className="text-[11px] text-slate-500">
                <Link to={`/clases/${m.clase_id}`} className="hover:text-marca-700">{m.clase}</Link>
                {!!m.empaque && <> · empaque {m.empaque.toLocaleString('es-CO')} {unidad(m.unidad, m.empaque)}{m.empaque_nombre ? ` (${m.empaque_nombre.toLowerCase()})` : ''}</>}
              </p>
            </div>
            <span className={`titulo shrink-0 text-right text-sm font-semibold ${m.reserva > 0 ? 'text-marca-700' : 'text-slate-400'}`}>
              {m.reserva.toLocaleString('es-CO')} <span className="text-xs font-normal text-slate-500">{unidad(m.unidad, m.reserva)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Tarjeta>
  )
}
