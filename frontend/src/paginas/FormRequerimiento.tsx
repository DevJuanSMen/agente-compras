import { useQuery } from '@tanstack/react-query'
import { ChevronDown, FileSpreadsheet, ImagePlus, Plus, Send, Save, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useState, type KeyboardEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../api'
import { useSesion } from '../auth'
import { nombreEmpresa, usePreferencias } from '../preferencias'
import { Aviso, Boton, Campo, Cargando, EncabezadoPagina, Tarjeta, ZonaArchivo } from '../componentes/ui'
import type { Catalogos, Requerimiento } from '../tipos'

interface ItemForm {
  cantidad: number | ''
  unidad: string
  programa: string
  descripcion: string
  especificaciones: string
  marca_preferida: string
  acepta_equivalentes: boolean
  observaciones: string
  no_cotizar: boolean
  precio_acordado: number | '' | null
  proveedor_acordado_nombre: string
  archivo?: File | null
  imagen?: string
}

const itemVacio = (): ItemForm => ({
  cantidad: 1, unidad: 'UND', programa: '', descripcion: '', especificaciones: '', marca_preferida: '',
  acepta_equivalentes: true, observaciones: '', no_cotizar: false, precio_acordado: '', proveedor_acordado_nombre: '',
  archivo: null,
})

export function FormRequerimiento() {
  const { id } = useParams()
  const editando = !!id
  const { usuario } = useSesion()
  const { empresa } = usePreferencias()
  const navegar = useNavigate()
  const { data: cat } = useQuery({ queryKey: ['catalogos'], queryFn: () => api<Catalogos>('/catalogos'), staleTime: 300_000 })
  const { data: existente, isLoading } = useQuery({
    queryKey: ['requerimiento', id], queryFn: () => api<Requerimiento>(`/requerimientos/${id}`), enabled: editando,
  })

  const [cab, setCab] = useState({
    nombre_cargo: usuario ? `${usuario.nombre}${usuario.cargo ? ' - ' + usuario.cargo : ''}` : '',
    area: usuario?.area ?? '', destino: '', tipo: '', fecha_requerida: '', prioridad: 'normal', justificacion: '',
    programa_id: '' as number | '', asignatura_id: '' as number | '',
  })
  const [items, setItems] = useState<ItemForm[]>([itemVacio()])
  const [fuentes, setFuentes] = useState<string[]>([])
  const [sitios, setSitios] = useState<string[]>([])
  const [sitioNuevo, setSitioNuevo] = useState('')
  const [guardando, setGuardando] = useState<'' | 'borrador' | 'enviar'>('')
  const [error, setError] = useState('')
  const [documento, setDocumento] = useState<{ ruta: string; nombre: string } | null>(null)
  const [leyendo, setLeyendo] = useState(false)
  const [verFuentes, setVerFuentes] = useState(false)

  const leerDocumento = async (archivo: File) => {
    setLeyendo(true)
    setError('')
    try {
      const f = new FormData()
      f.append('archivo', archivo)
      const r = await api<{
        documento: string; nombre: string; nombre_cargo: string; destino: string; area: string; justificacion: string
        fecha_requerida: string; items: Omit<ItemForm, 'acepta_equivalentes'>[]
      }>('/requerimientos/extraer', { formulario: f })
      setDocumento({ ruta: r.documento, nombre: r.nombre })
      setCab((c) => ({
        ...c, nombre_cargo: r.nombre_cargo || c.nombre_cargo, destino: r.destino || c.destino, area: r.area || c.area,
        justificacion: r.justificacion || c.justificacion, fecha_requerida: /^\d{4}-\d{2}-\d{2}$/.test(r.fecha_requerida) ? r.fecha_requerida : c.fecha_requerida,
      }))
      setItems(r.items.map((i) => ({ ...itemVacio(), ...i })))
      toast.success(`El agente leyó ${r.items.length} elemento(s) del documento`, { description: 'Revíselos antes de enviar' })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLeyendo(false)
    }
  }

  useEffect(() => {
    if (!existente) return
    setCab({
      nombre_cargo: existente.nombre_cargo, area: existente.area, destino: existente.destino, tipo: existente.tipo,
      fecha_requerida: existente.fecha_requerida ?? '', prioridad: existente.prioridad, justificacion: existente.justificacion,
      programa_id: existente.programa_id ?? '', asignatura_id: existente.asignatura_id ?? '',
    })
    setItems(existente.items.map((i) => ({
      ...i, archivo: null, precio_acordado: i.precio_acordado ?? '',
      proveedor_acordado_nombre: i.proveedor_acordado_nombre ?? '',
    })))
    setFuentes(existente.fuentes)
    setSitios(existente.sitios_extra)
  }, [existente])

  if (editando && (isLoading || !existente)) return <Cargando />

  const cambiarItem = (n: number, campo: keyof ItemForm, valor: unknown) =>
    setItems((prev) => prev.map((it, i) => (i === n ? { ...it, [campo]: valor } : it)))

  const agregarSitio = () => {
    const s = sitioNuevo.trim()
    if (s && !sitios.includes(s) && sitios.length < 8) setSitios([...sitios, s])
    setSitioNuevo('')
  }
  const teclaSitio = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); agregarSitio() }
  }

  const guardar = async (enviar: boolean) => {
    setError('')
    const validos = items.filter((i) => i.descripcion.trim())
    if (!cab.destino.trim()) return setError('Indique el destino de la compra')
    if (!validos.length) return setError('Agregue al menos un elemento con descripción')
    if (validos.some((i) => !i.cantidad || Number(i.cantidad) <= 0)) return setError('Todas las cantidades deben ser mayores que cero')
    if (validos.some((i) => i.no_cotizar && (!i.precio_acordado || Number(i.precio_acordado) <= 0)))
      return setError('Los ítems sin cotización necesitan el precio acordado')
    if (validos.some((i) => i.no_cotizar && !i.proveedor_acordado_nombre.trim()))
      return setError('Los ítems sin cotización necesitan el proveedor acordado')
    setGuardando(enviar ? 'enviar' : 'borrador')
    try {
      const cuerpo = {
        ...cab, programa_id: cab.programa_id || null, asignatura_id: cab.asignatura_id || null,
        fecha_requerida: cab.fecha_requerida || null, fuentes, sitios_extra: sitioNuevo.trim() ? [...sitios, sitioNuevo.trim()] : sitios,
        proveedores_sugeridos: [], enviar: false, documento: documento?.ruta ?? '',
        items: validos.map(({ archivo: _a, imagen: _i, ...resto }) => ({
          ...resto, cantidad: Number(resto.cantidad),
          precio_acordado: resto.no_cotizar && resto.precio_acordado !== '' ? Number(resto.precio_acordado) : null,
        })),
      }
      const req = await api<Requerimiento>(editando ? `/requerimientos/${id}` : '/requerimientos', {
        metodo: editando ? 'PUT' : 'POST', cuerpo,
      })
      // Las imagenes se suben una vez existe el item (necesitan su id).
      for (const [n, it] of validos.entries()) {
        if (it.archivo && req.items[n]) {
          const fd = new FormData()
          fd.append('archivo', it.archivo)
          await api(`/requerimientos/${req.id}/items/${req.items[n].id}/imagen`, { formulario: fd })
        }
      }
      if (enviar) await api(`/requerimientos/${req.id}/enviar`, { metodo: 'POST' })
      toast.success(enviar
        ? 'Enviado: el agente ya está cotizando'
        : 'Borrador guardado')
      navegar(`/requerimientos/${req.id}`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setGuardando('')
    }
  }

  const verificables = cat?.fuentes.filter((f) => f.tipo !== 'web') ?? []

  return (
    <>
      <EncabezadoPagina antetitulo="Fuera de clases" titulo={editando ? `Editar ${existente?.consecutivo}` : 'Nuevo requerimiento'}
        subtitulo="Para compras de la institución que no salen de una clase (equipos, papelería, mantenimiento…). El agente cotiza y arma las órdenes; financiera aprueba." />

      <div className="space-y-5">
        <Aviso tipo={empresa === 'uparsistemas' ? 'info' : 'exito'}>
          Razón social: <b>{nombreEmpresa(editando ? existente?.empresa : empresa)}</b>.
          {!editando && ' Si la compra es de la otra, cámbiela en el menú lateral antes de crearlo.'}
        </Aviso>
        {!editando && (
          <div className="vidrio borde-degradado p-5">
            <div className="mb-3 flex items-center gap-2">
              <Sparkles className="size-4 text-marca-500" />
              <h2 className="text-[15px] font-semibold text-slate-950">¿Ya lo tiene en un documento?</h2>
            </div>
            {documento ? (
              <Aviso tipo="exito" className="flex items-center gap-2">
                <FileSpreadsheet className="size-4 shrink-0" />
                <span className="flex-1">Datos tomados de <b>{documento.nombre}</b>. Revise y corrija lo que haga falta.</span>
                <button className="text-xs underline" onClick={() => setDocumento(null)}>Subir otro</button>
              </Aviso>
            ) : (
              <ZonaArchivo aceptar=".pdf,.xlsx,.xlsm,.docx,.csv,.txt" cargando={leyendo} alElegir={(f) => leerDocumento(f[0])}
                texto={<>Suba el formato de requerimiento, una lista o una cotización — <span className="text-marca-600 underline">PDF, Excel o Word</span></>}
                ayuda="El agente llena el formulario por usted. También puede escribirlo a mano abajo." />
            )}
          </div>
        )}
        <Tarjeta titulo="1. Datos de la solicitud">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Campo etiqueta="Nombre y cargo del solicitante *">
              <input className="entrada" value={cab.nombre_cargo} onChange={(e) => setCab({ ...cab, nombre_cargo: e.target.value })} />
            </Campo>
            <Campo etiqueta="Área / sede">
              <input className="entrada" list="areas" value={cab.area} onChange={(e) => setCab({ ...cab, area: e.target.value })} />
              <datalist id="areas">{cat?.areas.map((a) => <option key={a} value={a} />)}</datalist>
            </Campo>
            <Campo etiqueta="Tipo de necesidad">
              <select className="entrada" value={cab.tipo} onChange={(e) => setCab({ ...cab, tipo: e.target.value })}>
                <option value="">Seleccione…</option>
                {cat?.tipos.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Campo>
            <Campo etiqueta="Programa / carrera" ayuda="Para el registro de gasto por programa">
              <select className="entrada" value={cab.programa_id}
                onChange={(e) => setCab({ ...cab, programa_id: e.target.value ? Number(e.target.value) : '', asignatura_id: '' })}>
                <option value="">Sin programa</option>
                {cat?.programas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </Campo>
            <Campo etiqueta="Asignatura">
              <select className="entrada" value={cab.asignatura_id} disabled={!cab.programa_id}
                onChange={(e) => setCab({ ...cab, asignatura_id: e.target.value ? Number(e.target.value) : '' })}>
                <option value="">Sin asignatura</option>
                {cat?.programas.find((p) => p.id === cab.programa_id)?.asignaturas.map((a) => (
                  <option key={a.id} value={a.id}>{a.nombre}</option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Destino de la compra *" className="md:col-span-2">
              <input className="entrada" placeholder="Ej: Elementos para laboratorio de electrónica" value={cab.destino} onChange={(e) => setCab({ ...cab, destino: e.target.value })} />
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Fecha en que lo requiere">
                <input type="date" className="entrada" value={cab.fecha_requerida} onChange={(e) => setCab({ ...cab, fecha_requerida: e.target.value })} />
              </Campo>
              <Campo etiqueta="Prioridad">
                <select className="entrada" value={cab.prioridad} onChange={(e) => setCab({ ...cab, prioridad: e.target.value })}>
                  <option value="normal">Normal</option><option value="alta">Alta</option><option value="urgente">Urgente</option>
                </select>
              </Campo>
            </div>
            <Campo etiqueta="Justificación (opcional)" className="md:col-span-2 lg:col-span-3">
              <textarea className="entrada" rows={2} value={cab.justificacion} onChange={(e) => setCab({ ...cab, justificacion: e.target.value })} />
            </Campo>
          </div>
        </Tarjeta>

        <Tarjeta titulo="2. Elementos requeridos" acciones={
          <Boton variante="secundario" tamano="sm" icono={<Plus className="size-4" />} onClick={() => setItems([...items, itemVacio()])}>Agregar elemento</Boton>
        }>
          <p className="mb-3 text-xs text-slate-500">
            Describa cada elemento con el mayor detalle posible (medidas, capacidad, voltaje, gramaje, color). Entre más precisa la
            descripción, más preciso el estudio de mercado. La marca es opcional.
          </p>
          <datalist id="labs">{cat?.laboratorios.map((l) => <option key={l} value={l} />)}</datalist>
          <div className="space-y-3">
            {items.map((it, n) => (
              <div key={n} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">ÍTEM {n + 1}</span>
                  {items.length > 1 && (
                    <button onClick={() => setItems(items.filter((_, i) => i !== n))} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Quitar">
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
                <div className="grid gap-3 md:grid-cols-12">
                  <Campo etiqueta="Cantidad *" className="md:col-span-2">
                    <input type="number" min={0} step="any" className="entrada" value={it.cantidad}
                      onChange={(e) => cambiarItem(n, 'cantidad', e.target.value === '' ? '' : Number(e.target.value))} />
                  </Campo>
                  <Campo etiqueta="Unidad" className="md:col-span-2">
                    <input className="entrada" list="unidades" value={it.unidad} onChange={(e) => cambiarItem(n, 'unidad', e.target.value.toUpperCase())} />
                  </Campo>
                  <Campo etiqueta="Programa / proceso / laboratorio" className="md:col-span-8">
                    <input className="entrada" list="labs" value={it.programa} onChange={(e) => cambiarItem(n, 'programa', e.target.value)} />
                  </Campo>
                  <Campo etiqueta="Descripción del insumo / elemento *" className="md:col-span-6">
                    <input className="entrada" placeholder="Ej: Cautín tipo lápiz 40W" value={it.descripcion} onChange={(e) => cambiarItem(n, 'descripcion', e.target.value)} />
                  </Campo>
                  <Campo etiqueta="Especificaciones" className="md:col-span-6">
                    <input className="entrada" placeholder="Ej: 110V, punta fina, con base" value={it.especificaciones} onChange={(e) => cambiarItem(n, 'especificaciones', e.target.value)} />
                  </Campo>
                  <Campo etiqueta="Marca preferida (opcional)" className="md:col-span-3">
                    <input className="entrada" value={it.marca_preferida} onChange={(e) => cambiarItem(n, 'marca_preferida', e.target.value)} />
                  </Campo>
                  <label className="flex items-end gap-2 pb-2 text-sm text-slate-600 md:col-span-3">
                    <input type="checkbox" className="size-4 accent-marca-600" checked={it.acepta_equivalentes} onChange={(e) => cambiarItem(n, 'acepta_equivalentes', e.target.checked)} />
                    Acepta marcas equivalentes
                  </label>
                  <Campo etiqueta="Observaciones" className="md:col-span-4">
                    <input className="entrada" value={it.observaciones} onChange={(e) => cambiarItem(n, 'observaciones', e.target.value)} />
                  </Campo>
                  <div className="md:col-span-2">
                    <span className="etiqueta">Imagen de referencia</span>
                    <label className="flex cursor-pointer items-center gap-1.5 truncate rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 py-2 text-xs text-slate-600 hover:border-marca-400">
                      <ImagePlus className="size-4 shrink-0" />
                      <span className="truncate">{it.archivo?.name ?? (it.imagen ? 'Cambiar imagen' : 'Adjuntar')}</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => cambiarItem(n, 'archivo', e.target.files?.[0] ?? null)} />
                    </label>
                  </div>
                  <div className="md:col-span-12 rounded-lg border border-slate-200 bg-white/70 p-2.5">
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                      <input type="checkbox" className="size-4 accent-marca-600" checked={it.no_cotizar}
                        onChange={(e) => cambiarItem(n, 'no_cotizar', e.target.checked)} />
                      No cotizar — precio acordado en persona
                      <span className="text-xs font-normal text-slate-500">(el agente no lo busca en la web; ej. transporte, mano de obra)</span>
                    </label>
                    {it.no_cotizar && (
                      <div className="mt-2 grid gap-3 md:grid-cols-12">
                        <Campo etiqueta="Precio acordado (unitario) *" className="md:col-span-4">
                          <input type="number" min={0} step="any" className="entrada" value={it.precio_acordado ?? ''}
                            onChange={(e) => cambiarItem(n, 'precio_acordado', e.target.value === '' ? '' : Number(e.target.value))} />
                        </Campo>
                        <Campo etiqueta="Proveedor acordado *" className="md:col-span-8">
                          <input className="entrada" placeholder="Ej: Volquetas El Valle" value={it.proveedor_acordado_nombre}
                            onChange={(e) => cambiarItem(n, 'proveedor_acordado_nombre', e.target.value)} />
                        </Campo>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <datalist id="unidades">{cat?.unidades.map((u) => <option key={u} value={u} />)}</datalist>
        </Tarjeta>

        <Tarjeta titulo={<button type="button" onClick={() => setVerFuentes(!verFuentes)} className="flex items-center gap-2">
          3. Sugerir dónde cotizar <span className="text-xs font-normal text-slate-500">(opcional)</span>
          <ChevronDown className={`size-4 text-slate-500 transition ${verFuentes ? 'rotate-180' : ''}`} />
        </button>}>
          <p className={`text-sm text-slate-600 ${verFuentes ? 'mb-3' : ''}`}>
            No hace falta: el agente sabe dónde se ha comprado cada cosa antes y elige las tiendas que mejor cubren cada
            producto. Si quiere que además mire una tienda en particular, márquela.
          </p>
          {verFuentes && <>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {verificables.map((f) => (
              <label key={f.clave} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm transition
                ${fuentes.includes(f.clave) ? 'border-marca-400 bg-marca-50' : 'border-slate-200 hover:border-slate-300'}`}>
                <input type="checkbox" className="mt-0.5 size-4 accent-marca-600" checked={fuentes.includes(f.clave)}
                  onChange={(e) => setFuentes(e.target.checked ? [...fuentes, f.clave] : fuentes.filter((x) => x !== f.clave))} />
                <span>
                  <span className="flex items-center gap-1 font-medium">{f.nombre}{f.verificable && <ShieldCheck className="size-3.5 text-marca-600" aria-label="Precio verificable" />}</span>
                  <span className="block text-[11px] text-slate-500">{f.rubros.slice(0, 3).map((r) => cat?.rubros[r] ?? r).join(' · ')}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="mt-4">
            <span className="etiqueta">Otros almacenes o sitios web (escriba y presione Enter)</span>
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 p-1.5">
              {sitios.map((s) => (
                <span key={s} className="flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-xs">
                  {s}<button onClick={() => setSitios(sitios.filter((x) => x !== s))}><X className="size-3" /></button>
                </span>
              ))}
              <input className="min-w-48 flex-1 px-1.5 py-1 text-sm outline-none" value={sitioNuevo} placeholder="ej: ferreteriaelpunto.com, Papelería Tauro"
                onChange={(e) => setSitioNuevo(e.target.value)} onKeyDown={teclaSitio} onBlur={agregarSitio} />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Con dominio (ej. tienda.com) el agente detecta su plataforma y lee el precio de la propia tienda. Con solo el nombre, lo
              busca en internet. Los proveedores locales sin tienda en línea se cotizan desde compras con cotización formal.
            </p>
          </div>
          </>}
        </Tarjeta>

        {error && <Aviso tipo="error">{error}</Aviso>}
        <div className="flex flex-wrap justify-end gap-2">
          <Boton variante="secundario" onClick={() => navegar(-1)}>Cancelar</Boton>
          <Boton variante="secundario" icono={<Save className="size-4" />} cargando={guardando === 'borrador'} disabled={!!guardando} onClick={() => guardar(false)}>
            Guardar borrador
          </Boton>
          <Boton icono={<Send className="size-4" />} cargando={guardando === 'enviar'} disabled={!!guardando} onClick={() => guardar(true)}>
            Enviar al agente
          </Boton>
        </div>
      </div>
    </>
  )
}
