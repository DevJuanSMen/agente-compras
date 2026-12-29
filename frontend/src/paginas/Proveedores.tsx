import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, MessageCircle, Plus, Search, Star } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../api'
import { useSesion } from '../auth'
import { Boton, Campo, Cargando, EncabezadoPagina, Etiqueta, Modal, Tarjeta, Vacio } from '../componentes/ui'
import type { Catalogos, Proveedor } from '../tipos'

const VACIO: Omit<Proveedor, 'id' | 'nit'> = {
  nombre: '', tipo_identificacion: 'NIT', identificacion: '', dv: '', direccion: '', ciudad: 'Valledupar', telefono: '',
  email: '', sitio_web: '', rubros: [], recurrente: true, activo: true, notas: '',
  preferido: false, convenio: '', tienda: '', whatsapp: '',
}

export function Proveedores() {
  const { tiene } = useSesion()
  const qc = useQueryClient()
  const navegar = useNavigate()
  const [q, setQ] = useState('')
  const [buscar, setBuscar] = useState('')
  const [inactivos, setInactivos] = useState(false)
  const [preferidos, setPreferidos] = useState(false)
  const [editando, setEditando] = useState<Partial<Proveedor> | null>(null)
  const { data: cat } = useQuery({ queryKey: ['catalogos'], queryFn: () => api<Catalogos>('/catalogos'), staleTime: 300_000 })
  const { data, isLoading } = useQuery({
    queryKey: ['proveedores', buscar, inactivos, preferidos],
    queryFn: () => api<Proveedor[]>(`/proveedores?q=${encodeURIComponent(buscar)}&solo_activos=${!inactivos}&solo_preferidos=${preferidos}&limite=1000`),
  })

  return (
    <>
      <EncabezadoPagina titulo="Proveedores" subtitulo="Listado de UPARSISTEM. Los preferidos (con convenio) el agente los recomienda aunque cuesten un poco más."
        acciones={tiene('financiera') && <Boton icono={<Plus className="size-4" />} onClick={() => setEditando({ ...VACIO })}>Nuevo proveedor</Boton>} />
      <Tarjeta sinPadding>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <form className="relative min-w-56 flex-1" onSubmit={(e) => { e.preventDefault(); setBuscar(q) }}>
            <Search className="absolute left-2.5 top-2.5 size-4 text-slate-400" />
            <input className="entrada pl-8" placeholder="Buscar por nombre, NIT o producto que vende (ej. cebolla, cable)…" value={q} onChange={(e) => setQ(e.target.value)} />
          </form>
          <label className="flex items-center gap-1.5 text-sm text-slate-600">
            <input type="checkbox" className="size-4 accent-marca-600" checked={preferidos} onChange={(e) => setPreferidos(e.target.checked)} /> Solo preferidos
          </label>
          <label className="flex items-center gap-1.5 text-sm text-slate-600">
            <input type="checkbox" className="size-4 accent-marca-600" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} /> Incluir inactivos
          </label>
          <span className="text-xs text-slate-500">{data?.length ?? 0} proveedores</span>
        </div>
        {isLoading ? <Cargando /> : !data?.length ? <Vacio titulo="Sin proveedores" icono={<Building2 className="size-10" />} /> : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="tabla">
              <thead className="sticky top-0"><tr><th>Nombre</th><th>Identificación</th><th>Ciudad</th><th>Contacto</th><th>Recurrente</th><th>Documentos</th></tr></thead>
              <tbody>
                {data.map((p) => (
                  <tr key={p.id} className={`${tiene('financiera') ? 'cursor-pointer' : ''} ${p.activo ? '' : 'opacity-50'}`} onClick={() => tiene('financiera') && navegar(`/proveedores/${p.id}`)}>
                    <td className="min-w-56 font-medium">
                      <span className="inline-flex items-center gap-1.5">{p.preferido && <Star className="size-4 shrink-0 fill-amber-400 text-amber-400" aria-label="Preferido" />}{p.nombre}</span>
                      {p.notas && <div className="text-xs font-normal text-slate-500">{p.notas}</div>}
                      {(p.preferido || !!p.rubros?.length) && <div className="mt-1 flex flex-wrap gap-1">
                        {p.preferido && <Etiqueta color="ambar">Convenio{p.convenio && `: ${p.convenio}`}</Etiqueta>}
                        {p.rubros.map((r) => <Etiqueta key={r} color="azul">{cat?.rubros?.[r] ?? r}</Etiqueta>)}
                      </div>}
                      {!!p.productos_comprados && <div className="mt-1 text-xs font-normal text-slate-600">{p.productos_comprados} producto(s) comprado(s) según el histórico</div>}
                    </td>
                    <td className="w-40 whitespace-nowrap">{p.tipo_identificacion === 'NIT' ? 'NIT' : 'CC'} {p.nit}</td>
                    <td>{p.ciudad}</td>
                    <td className="min-w-56 max-w-72 break-words text-xs">{p.whatsapp && <div className="inline-flex items-center gap-1 text-emerald-600"><MessageCircle className="size-3.5" />{p.whatsapp}</div>}{p.telefono && <div>{p.telefono}</div>}{p.email && <div className="text-slate-500">{p.email}</div>}{p.sitio_web && <div className="text-marca-700">{p.sitio_web}</div>}</td>
                    <td>{p.recurrente ? 'Sí' : 'No'}</td>
                    <td className="whitespace-nowrap">
                      <Etiqueta color={p.tiene_rut ? 'verde' : 'slate'}>{p.tiene_rut ? '✓' : '—'} RUT</Etiqueta>{' '}
                      <Etiqueta color={p.tiene_certificado ? 'verde' : 'slate'}>{p.tiene_certificado ? '✓' : '—'} Cert.</Etiqueta>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
      {editando && <ModalProveedor p={editando} alCerrar={() => setEditando(null)} alHecho={(nuevo) => {
        qc.invalidateQueries({ queryKey: ['proveedores'] })
        navegar(`/proveedores/${nuevo.id}`) // ahi se le cargan el RUT y el certificado
      }} />}
    </>
  )
}

export function ModalProveedor({ p, alCerrar, alHecho }: { p: Partial<Proveedor>; alCerrar: () => void; alHecho: (guardado: Proveedor) => void }) {
  const [f, setF] = useState({ ...VACIO, ...p })
  const [cargando, setCargando] = useState(false)
  const { data: cat } = useQuery({ queryKey: ['catalogos'], queryFn: () => api<Catalogos>('/catalogos'), staleTime: 300_000 })
  const alternarRubro = (r: string) => setF({ ...f, rubros: f.rubros.includes(r) ? f.rubros.filter((x) => x !== r) : [...f.rubros, r] })
  const campo = (k: keyof typeof VACIO, etiqueta: string, clase = '') => (
    <Campo etiqueta={etiqueta} className={clase}>
      <input className="entrada" value={String(f[k] ?? '')} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Campo>
  )
  const guardar = async () => {
    setCargando(true)
    try {
      const { id: _id, nit: _nit, ...cuerpo } = f as Proveedor
      const guardado = await api<Proveedor>(p.id ? `/proveedores/${p.id}` : '/proveedores', { metodo: p.id ? 'PUT' : 'POST', cuerpo })
      toast.success('Proveedor guardado')
      alHecho(guardado); alCerrar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  return (
    <Modal abierto alCerrar={alCerrar} titulo={p.id ? 'Editar proveedor' : 'Nuevo proveedor'} ancho="max-w-2xl" pie={<>
      <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton><Boton cargando={cargando} onClick={guardar}>Guardar</Boton>
    </>}>
      <div className="grid gap-3 sm:grid-cols-6">
        {campo('nombre', 'Nombre o razón social *', 'sm:col-span-6')}
        <Campo etiqueta="Tipo de identificación" className="sm:col-span-2">
          <select className="entrada" value={f.tipo_identificacion} onChange={(e) => setF({ ...f, tipo_identificacion: e.target.value })}>
            <option>NIT</option><option>Cédula de ciudadanía</option><option>Cédula de extranjería</option>
          </select>
        </Campo>
        {campo('identificacion', 'Número', 'sm:col-span-3')}
        {campo('dv', 'DV', 'sm:col-span-1')}
        {campo('direccion', 'Dirección', 'sm:col-span-4')}
        {campo('ciudad', 'Ciudad', 'sm:col-span-2')}
        {campo('telefono', 'Teléfono', 'sm:col-span-2')}
        {campo('email', 'Correo', 'sm:col-span-2')}
        {campo('sitio_web', 'Sitio web', 'sm:col-span-2')}
        {campo('whatsapp', 'WhatsApp (para pedirle cotizaciones)', 'sm:col-span-3')}
        <Campo etiqueta="Tienda en línea asociada" className="sm:col-span-3" ayuda="Para reconocer sus precios en el estudio de mercado">
          <select className="entrada" value={f.tienda} onChange={(e) => setF({ ...f, tienda: e.target.value })}>
            <option value="">Ninguna (proveedor local)</option>
            {cat?.fuentes.filter((x) => !['web', 'mercadolibre'].includes(x.clave)).map((x) => <option key={x.clave} value={x.clave}>{x.nombre}</option>)}
          </select>
        </Campo>
        {campo('notas', 'Notas (qué vende, condiciones)', 'sm:col-span-6')}
        <Campo etiqueta="Qué vende" className="sm:col-span-6">
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(cat?.rubros ?? {}).filter(([k]) => k !== 'general').map(([k, nombre]) => (
              <button key={k} type="button" onClick={() => alternarRubro(k)} title={nombre}
                className={`rounded-full border px-2.5 py-1 text-xs transition ${f.rubros.includes(k) ? 'border-marca-500 bg-marca-500/20 text-slate-950' : 'border-slate-200 text-slate-500 hover:text-slate-900'}`}>
                {nombre.split(':')[0]}
              </button>
            ))}
          </div>
        </Campo>
        <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 sm:col-span-6">
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="size-4 accent-amber-500" checked={f.preferido} onChange={(e) => setF({ ...f, preferido: e.target.checked })} /> <Star className="size-4 text-amber-400" /> Proveedor preferido (tiene convenio con UPARSISTEM)</label>
          {f.preferido && <input className="entrada mt-2" placeholder="Condiciones del convenio, p. ej. «pago a 3 cuotas sin interés»" value={f.convenio} onChange={(e) => setF({ ...f, convenio: e.target.value })} />}
          <p className="mt-1.5 text-xs text-slate-500">El agente lo recomienda aunque cueste algo más, dentro del margen de Configuración. Financiera siempre elige.</p>
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" className="size-4 accent-marca-600" checked={f.recurrente} onChange={(e) => setF({ ...f, recurrente: e.target.checked })} /> Proveedor recurrente</label>
        <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" className="size-4 accent-marca-600" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} /> Activo</label>
      </div>
    </Modal>
  )
}
