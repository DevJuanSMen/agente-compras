import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, BookOpenCheck, Boxes, CheckCircle2, ClipboardCheck, Copy, FileText, GraduationCap, History, Link2, Pencil,
  Plus, Save, Send, Sparkles, Trash2, Trash, Users, Wallet,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api, urlDescarga } from '../api'
import { useSesion } from '../auth'
import { Aviso, Boton, Campo, Cargando, EncabezadoPagina, Etiqueta, Insignia, Tarjeta, Vacio, ZonaArchivo } from '../componentes/ui'
import type { Clase, Curso, Docente, InformeGuia, LineaPropuesta, Material, PresentacionMaterial } from '../tipos'
import { fecha, pesos, unidad } from '../util'
import { ModalClase } from './Clases'

export function DetalleClase() {
  const { id } = useParams()
  const [parametros] = useSearchParams()
  const { tiene } = useSesion()
  const gestion = tiene('financiera', 'revisor')
  const [editar, setEditar] = useState(false)
  const { data: clase } = useQuery({ queryKey: ['clase', Number(id)], queryFn: () => api<Clase>(`/clases/${id}`) })

  const cursoId = Number(parametros.get('curso')) || clase?.curso_actual?.id || clase?.cursos[0]?.id
  const { data: curso } = useQuery({
    queryKey: ['curso', cursoId], queryFn: () => api<Curso>(`/cursos/${cursoId}`), enabled: !!cursoId,
    refetchInterval: (q) => (['en_validacion', 'preparando'].includes(q.state.data?.estado ?? '') ? 6000 : false),
  })

  if (!clase) return <Cargando />
  const abrirSemestre = gestion && (!clase.curso_actual || ['cancelado', 'en_compra'].includes(clase.curso_actual.estado))

  return (
    <>
      <Link to="/clases" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> Clases</Link>
      <EncabezadoPagina
        antetitulo={clase.programa_nombre || clase.programa || 'Clase'}
        titulo={clase.nombre}
        subtitulo={<span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5"><GraduationCap className="size-4" />{clase.asignatura ?? 'Sin asignatura'}</span>
          <span className="inline-flex items-center gap-1.5"><Users className="size-4" />{clase.docente ?? 'Sin docente'}</span>
          <span>{clase.semestres} semestre(s) con el agente</span>
        </span>}
        acciones={gestion && <Boton variante="secundario" icono={<Pencil className="size-4" />} onClick={() => setEditar(true)}>Editar</Boton>}
      />
      {parametros.get('leida') && <AvisoGuiaLeida clase={clase} />}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          {abrirSemestre && <AbrirSemestre clase={clase} />}
          {curso ? (
            <PanelCurso curso={curso} clase={clase} gestion={gestion} />
          ) : !abrirSemestre && (
            <Tarjeta><Vacio icono={<ClipboardCheck className="size-6" />} titulo="Sin semestre abierto">
              El revisor abre el semestre con el número de estudiantes; el agente calcula los materiales y se genera el enlace para que el docente los valide.
            </Vacio></Tarjeta>
          )}
        </div>
        <div className="min-w-0 space-y-5">
          <GastoCard clase={clase} />
          <Materiales clase={clase} editable={gestion} />
          <Guias clase={clase} editable={gestion} />
          <Historial clase={clase} actual={cursoId} />
        </div>
      </div>
      <ModalClase abierto={editar} alCerrar={() => setEditar(false)} clase={clase} />
    </>
  )
}

function GastoCard({ clase }: { clase: Clase }) {
  const g = clase.gasto
  if (!g || !g.total) return null
  return (
    <div className="vidrio p-5">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900"><Wallet className="size-4 text-marca-600" /> Gasto de la clase</div>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div><p className="titulo text-lg font-semibold text-slate-950">{pesos(g.total)}</p><p className="text-[11px] text-slate-500">Total comprado</p></div>
        <div><p className="titulo text-lg font-semibold text-slate-950">{g.por_estudiante != null ? pesos(g.por_estudiante) : '—'}</p><p className="text-[11px] text-slate-500">≈ por estudiante</p></div>
        <div><p className="titulo text-lg font-semibold text-slate-950">{g.semestres_con_compra}</p><p className="text-[11px] text-slate-500">Semestres con compra</p></div>
      </div>
    </div>
  )
}

function AvisoGuiaLeida({ clase }: { clase: Clase }) {
  const apagados = clase.materiales.filter((m) => !m.activo)
  return (
    <Aviso tipo="exito" className="mb-5 flex items-start gap-2">
      <Sparkles className="mt-0.5 size-4 shrink-0" />
      <span>El agente leyó la guía y encontró <b>{clase.materiales.length} materiales</b>, ya calculados por estudiante.
        {apagados.length > 0 && <> Dejó sin comprar {apagados.length} herramienta(s) o equipo(s) que se reutilizan ({apagados.map((m) => m.descripcion).join(', ')}).</>}
        {' '}Revise las cantidades y abra el semestre.</span>
    </Aviso>
  )
}

function AbrirSemestre({ clase }: { clase: Clase }) {
  const qc = useQueryClient()
  const [estudiantes, setEstudiantes] = useState('')
  const abrir = useMutation({
    mutationFn: () => api<Curso>(`/clases/${clase.id}/cursos`, { cuerpo: { estudiantes: Number(estudiantes) } }),
    onSuccess: (c) => {
      qc.setQueryData(['curso', c.id], c)
      qc.invalidateQueries({ queryKey: ['clase', clase.id] })
      qc.invalidateQueries({ queryKey: ['clases'] })
      toast.success('Semestre abierto: revise la propuesta y envíela al docente')
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const activos = clase.materiales.filter((m) => m.activo).length
  return (
    <div className="vidrio borde-degradado p-6">
      <div className="flex items-start gap-4">
        <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#a3d65a] to-[#2dd4bf] text-[#07110a]"><Users className="size-6" /></div>
        <div className="flex-1">
          <h2 className="text-lg font-semibold text-slate-950">Abrir el semestre</h2>
          <p className="mt-1 text-sm text-slate-500">
            Con el número de estudiantes, el agente calcula los {activos} materiales. Luego usted ajusta y genera el enlace para que el docente valide.
            {clase.materiales.some((m) => m.ultima_cantidad != null) && ' Usará lo aprobado el semestre pasado.'}
          </p>
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); abrir.mutate() }}>
            <Campo etiqueta="Estudiantes matriculados" className="w-48">
              <input className="entrada text-lg" type="number" min={1} max={500} required value={estudiantes}
                     onChange={(e) => setEstudiantes(e.target.value)} placeholder="Ej: 28" />
            </Campo>
            <Boton tamano="lg" type="submit" cargando={abrir.isPending} disabled={!activos} icono={<Plus className="size-4" />}>
              Calcular propuesta
            </Boton>
          </form>
          {!activos && <p className="mt-2 text-xs text-amber-700">Primero suba la guía o agregue materiales.</p>}
        </div>
      </div>
    </div>
  )
}

function PanelCurso({ curso, clase, gestion }: { curso: Curso; clase: Clase; gestion: boolean }) {
  const qc = useQueryClient()
  const { data: docentes } = useQuery({ queryKey: ['docentes-contacto'], queryFn: () => api<Docente[]>('/academico/docentes'), enabled: gestion })
  const [edicion, setEdicion] = useState<LineaPropuesta[] | null>(null)
  const [docenteId, setDocenteId] = useState<string>(curso.validacion?.docente_id ? String(curso.validacion.docente_id) : (clase.docente_id ? String(clase.docente_id) : ''))
  useEffect(() => { setEdicion(null) }, [curso.id, curso.estado])

  const refrescar = (c: Curso) => { qc.setQueryData(['curso', c.id], c); qc.invalidateQueries({ queryKey: ['clase', clase.id] }) }

  const guardar = useMutation({
    mutationFn: (lineas: LineaPropuesta[]) => api<Curso>(`/cursos/${curso.id}/propuesta`, { metodo: 'PUT', cuerpo: { lineas } }),
    onSuccess: (c) => { refrescar(c); setEdicion(null); toast.success('Propuesta guardada') },
    onError: (e: Error) => toast.error(e.message),
  })
  const enviar = useMutation({
    mutationFn: () => api<{ curso: Curso; enlace: string }>(`/cursos/${curso.id}/validacion`, { cuerpo: { docente_id: docenteId ? Number(docenteId) : null } }),
    onSuccess: (r) => { refrescar(r.curso); copiar(r.enlace); toast.success('Enlace generado y copiado') },
    onError: (e: Error) => toast.error(e.message),
  })
  const aprobar = useMutation({
    mutationFn: () => api<{ curso: Curso; requerimiento_id: number | null }>(`/cursos/${curso.id}/aprobar`, { metodo: 'POST' }),
    onSuccess: (r) => { refrescar(r.curso); toast.success('Aprobado: el agente ya está cotizando') },
    onError: (e: Error) => toast.error(e.message),
  })
  const cambiarEst = useMutation({
    mutationFn: (estudiantes: number) => api<Curso>(`/cursos/${curso.id}/estudiantes`, { metodo: 'PUT', cuerpo: { estudiantes } }),
    onSuccess: (c) => { refrescar(c); toast.success(`Recalculado para ${c.estudiantes} estudiantes`) },
    onError: (e: Error) => toast.error(e.message),
  })

  const lineas = edicion ?? curso.propuesta
  const editable = gestion && ['preparando', 'en_validacion', 'validado'].includes(curso.estado)
  const val = curso.validacion
  const enlace = val ? `${window.location.origin}/validar/${val.token}` : ''

  const cambiar = (i: number, cambio: Partial<LineaPropuesta>) => setEdicion(lineas.map((l, j) => (j === i ? { ...l, ...cambio } : l)))

  return (
    <Tarjeta titulo={<span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>Propuesta de {curso.periodo}</span>
        <EstudiantesChip curso={curso} editable={editable && !edicion} cargando={cambiarEst.isPending} onCambiar={(n) => cambiarEst.mutate(n)} />
        <Insignia estado={curso.estado} texto={curso.estado_texto} /></span>}
      icono={<ClipboardCheck className="size-4" />}
      acciones={editable && (edicion ? <>
        <Boton tamano="sm" variante="fantasma" onClick={() => setEdicion(null)}>Descartar</Boton>
        <Boton tamano="sm" icono={<Save className="size-3.5" />} cargando={guardar.isPending} onClick={() => guardar.mutate(lineas)}>Guardar</Boton>
      </> : <Boton tamano="sm" variante="secundario" icono={<Pencil className="size-3.5" />} onClick={() => setEdicion(curso.propuesta)}>Ajustar</Boton>)}>

      {lineas.length === 0 ? <p className="text-sm text-slate-500">La propuesta quedó sin materiales.</p> : (
        <ul className="max-h-[22rem] divide-y divide-slate-100 overflow-y-auto">
          {lineas.map((l, i) => (
            <li key={l.material_id ?? `n${i}`} className={`flex gap-2 py-2 ${edicion ? 'items-center' : 'items-start'}`}>
              {edicion ? <>
                <input className="entrada flex-1" value={l.descripcion} onChange={(e) => cambiar(i, { descripcion: e.target.value })} />
                {l.mezcla?.length ? (
                  <span className="text-right text-xs text-slate-500">{l.mezcla.map((it) => `${it.packs}×${it.nombre}`).join(' + ')} <span className="block text-[10px] text-slate-400">combinación automática</span></span>
                ) : <>
                  <input className="entrada w-24" type="number" min={0} step="any" value={l.cantidad} onChange={(e) => cambiar(i, { cantidad: Number(e.target.value), ajustado: true, mezcla: null })} />
                  <input className="entrada w-20 uppercase" value={l.unidad} onChange={(e) => cambiar(i, { unidad: e.target.value })} />
                </>}
                <button className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700" onClick={() => setEdicion(lineas.filter((_, j) => j !== i))} aria-label="Quitar"><Trash2 className="size-4" /></button>
              </> : <>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-900">{l.descripcion}{l.ajustado && <span className="ml-1 text-[11px] text-marca-600">· ajustado</span>}</p>
                  {razonLinea(l) && <p className="text-[11px] text-slate-500">{razonLinea(l)}</p>}
                </div>
                {l.mezcla?.length ? (
                  <div className="shrink-0 text-right">
                    {l.mezcla.map((it, k) => (
                      <p key={k} className="titulo text-sm font-semibold text-slate-950">{it.packs}× <span className="text-xs font-normal text-slate-500">{it.nombre}</span></p>
                    ))}
                  </div>
                ) : (
                  <span className="titulo shrink-0 text-sm font-semibold text-slate-950">{l.cantidad.toLocaleString('es-CO')} <span className="text-xs font-normal text-slate-500">{unidad(l.unidad, l.cantidad)}</span></span>
                )}
              </>}
            </li>
          ))}
        </ul>
      )}
      {edicion && (
        <div className="mt-2">
          <Boton tamano="sm" variante="fantasma" icono={<Plus className="size-3.5" />}
            onClick={() => setEdicion([...lineas, { material_id: null, descripcion: '', unidad: 'UND', por_estudiante: 0, cantidad: 1, ajustado: true, nuevo: true }])}>
            Agregar material
          </Boton>
        </div>
      )}

      {/* --- Validación del docente --- */}
      {gestion && curso.estado !== 'en_compra' && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-800"><Link2 className="size-4" /> Validación del docente</p>
          {!val || val.estado === 'cerrada' ? (
            <div className="flex flex-wrap items-end gap-2">
              <Campo etiqueta="Docente que valida" className="flex-1 min-w-48">
                <select className="entrada" value={docenteId} onChange={(e) => setDocenteId(e.target.value)}>
                  <option value="">Sin docente (solo enlace)</option>
                  {docentes?.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
                </select>
              </Campo>
              <Boton icono={<Send className="size-4" />} cargando={enviar.isPending} disabled={!curso.propuesta.length} onClick={() => enviar.mutate()}>Generar enlace</Boton>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Etiqueta color={val.estado === 'ok' ? 'verde' : 'azul'}>{val.estado === 'ok' ? 'Visto bueno del docente' : val.estado === 'comentada' ? 'El docente comentó' : 'Enviado — esperando al docente'}</Etiqueta>
                {val.docente && <span className="text-xs text-slate-500">{val.docente}</span>}
              </div>
              <div className="flex items-center gap-1.5">
                <input readOnly className="entrada flex-1 text-xs" value={enlace} onFocus={(e) => e.target.select()} />
                <Boton tamano="sm" variante="secundario" icono={<Copy className="size-3.5" />} onClick={() => copiar(enlace)}>Copiar</Boton>
              </div>
              {!!val.comentarios.length && (
                <ul className="space-y-1.5 rounded-lg bg-white p-2.5">
                  {val.comentarios.map((c, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs">
                      {c.tipo === 'agregar' ? <Plus className="mt-0.5 size-3.5 text-marca-600" /> : c.tipo === 'quitar' ? <Trash className="mt-0.5 size-3.5 text-red-500" /> : <FileText className="mt-0.5 size-3.5 text-slate-400" />}
                      <span className="text-slate-700"><b className="text-slate-500">{c.de === 'docente' ? 'Docente' : 'Revisor'}:</b> {c.texto}</span>
                    </li>
                  ))}
                </ul>
              )}
              {curso.estado === 'validado' && (
                <Boton className="w-full" icono={<CheckCircle2 className="size-4" />} cargando={aprobar.isPending} onClick={() => aprobar.mutate()}>
                  Aprobar y mandar a cotizar
                </Boton>
              )}
            </div>
          )}
        </div>
      )}
      {curso.estado === 'en_compra' && curso.requerimiento_id && (
        <Aviso tipo="exito" className="mt-3">Aprobado. <Link className="underline" to={`/requerimientos/${curso.requerimiento_id}`}>Ver el requerimiento →</Link></Aviso>
      )}
    </Tarjeta>
  )
}

function copiar(texto: string) {
  navigator.clipboard?.writeText(texto).catch(() => {})
}

const num = (n: number) => n.toLocaleString('es-CO', { maximumFractionDigits: 2 })

/** Razón de compra de una línea: necesidad, reserva y sobrante (empaque o mezcla). */
function razonLinea(l: LineaPropuesta): string {
  if ((l.mezcla?.length || l.empaque) && l.necesario != null) {
    const ur = unidad(l.unidad_receta || '', l.necesario)
    let s = `Necesitas ${num(l.necesario)} ${ur}`
    if (l.reserva) s += ` · ${num(l.reserva)} en reserva`
    if (l.costo) s += ` · $${num(l.costo)}`
    if (l.sobrante != null && l.sobrante > 0) s += ` · quedan ${num(l.sobrante)} ${ur}`
    return s
  }
  return l.por_estudiante ? `${num(l.por_estudiante)} por estudiante` : ''
}

function EstudiantesChip({ curso, editable, cargando, onCambiar }: {
  curso: Curso; editable: boolean; cargando: boolean; onCambiar: (n: number) => void
}) {
  const [val, setVal] = useState(String(curso.estudiantes))
  useEffect(() => { setVal(String(curso.estudiantes)) }, [curso.estudiantes])
  if (!editable) return <span className="text-sm font-normal text-slate-500">· {curso.estudiantes} estudiantes</span>
  const commit = () => {
    const n = Number(val)
    if (n > 0 && n <= 500 && n !== curso.estudiantes) onCambiar(n)
    else setVal(String(curso.estudiantes))
  }
  return (
    <span className="inline-flex items-center gap-1 text-sm font-normal text-slate-500">·
      <input className="entrada w-16 py-1 text-center text-sm" type="number" min={1} max={500} value={val} disabled={cargando}
        onChange={(e) => setVal(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() } }} />
      estudiantes
    </span>
  )
}

function Materiales({ clase, editable }: { clase: Clase; editable: boolean }) {
  const qc = useQueryClient()
  const [edicion, setEdicion] = useState<Material[] | null>(null)
  useEffect(() => { setEdicion(null) }, [clase])
  const guardar = useMutation({
    mutationFn: (lista: Material[]) => api<Clase>(`/clases/${clase.id}/materiales`, { metodo: 'PUT', cuerpo: lista }),
    onSuccess: (c) => { qc.setQueryData(['clase', clase.id], c); toast.success('Materiales guardados') },
    onError: (e: Error) => toast.error(e.message),
  })
  const lista = edicion ?? clase.materiales
  const cambiar = (i: number, cambio: Partial<Material>) => setEdicion(lista.map((m, j) => (j === i ? { ...m, ...cambio } : m)))

  return (
    <Tarjeta titulo="Receta de materiales" icono={<GraduationCap className="size-4" />} sinPadding
      acciones={editable && (edicion ? <>
        <Boton tamano="sm" variante="fantasma" onClick={() => setEdicion(null)}>Descartar</Boton>
        <Boton tamano="sm" icono={<Save className="size-3.5" />} cargando={guardar.isPending} onClick={() => guardar.mutate(lista)}>Guardar</Boton>
      </> : <Boton tamano="sm" variante="secundario" icono={<Pencil className="size-3.5" />} onClick={() => setEdicion(clase.materiales)}>Editar</Boton>)}>
      {lista.length === 0 ? <p className="p-5 text-sm text-slate-500">Sin materiales. Suba la guía de la clase.</p> : (
        <ul className="max-h-[26rem] divide-y divide-slate-100 overflow-y-auto">
          {lista.map((m, i) => (
            <li key={m.id ?? `n${i}`} className={`px-5 py-3 ${m.activo ? '' : 'opacity-50'}`}>
              {edicion ? (
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <input className="entrada" value={m.descripcion} onChange={(e) => cambiar(i, { descripcion: e.target.value })} />
                  <button className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-700" onClick={() => setEdicion(lista.filter((_, j) => j !== i))} aria-label="Quitar"><Trash2 className="size-4" /></button>
                  <div className="col-span-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <input className="entrada w-24" type="number" step="0.01" min={0} value={m.por_estudiante} onChange={(e) => cambiar(i, { por_estudiante: Number(e.target.value) })} />
                    <input className="entrada w-24 uppercase" value={m.unidad} onChange={(e) => cambiar(i, { unidad: e.target.value })} />
                    por estudiante
                    <label className="ml-auto flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={m.activo} onChange={(e) => cambiar(i, { activo: e.target.checked })} /> Se compra</label>
                  </div>
                  <div className="col-span-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="text-slate-400">Se compra por empaque de</span>
                    <input className="entrada w-20" type="number" step="any" min={0} placeholder="500" value={m.empaque || ''} onChange={(e) => cambiar(i, { empaque: Number(e.target.value) })} />
                    <span>{unidad(m.unidad, 2)} en</span>
                    <input className="entrada w-24" placeholder="Bolsa" value={m.empaque_nombre ?? ''} onChange={(e) => cambiar(i, { empaque_nombre: e.target.value })} />
                    <span className="ml-auto">en reserva</span>
                    <input className="entrada w-20" type="number" step="any" min={0} value={m.reserva || ''} onChange={(e) => cambiar(i, { reserva: Number(e.target.value) })} />
                    <span>{unidad(m.unidad, 2)}</span>
                  </div>
                  {m.id && <div className="col-span-2"><CatalogoMaterial claseId={clase.id} material={m} alAplicar={(cambio) => cambiar(i, cambio)} /></div>}
                </div>
              ) : (
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-900">{m.descripcion}</p>
                    <p className="text-[11px] text-slate-500">
                      {m.especificaciones && <>{m.especificaciones} · </>}
                      {m.actividad}
                      {!!m.empaque && <> · se compra por {(m.empaque_nombre || 'empaque').toLowerCase()} de {m.empaque.toLocaleString('es-CO')} {unidad(m.unidad, m.empaque)}</>}
                      {!!m.reserva && <> · <span className="text-marca-600">{m.reserva.toLocaleString('es-CO')} {unidad(m.unidad, m.reserva)} en reserva</span></>}
                      {!m.activo && ' · Herramienta o equipo: no se compra cada semestre'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="titulo whitespace-nowrap text-sm font-semibold text-slate-950">
                      {(m.proporcion ?? m.por_estudiante).toLocaleString('es-CO', { maximumFractionDigits: 3 })} <span className="text-xs font-normal text-slate-500">{unidad(m.unidad, m.por_estudiante)}</span>
                    </p>
                    <p className="text-[10px] text-slate-500">{m.ultima_cantidad != null ? <span className="text-marca-600">aprendido</span> : 'por estudiante'}</p>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {edicion && (
        <div className="border-t border-slate-100 p-3">
          <Boton tamano="sm" variante="fantasma" icono={<Plus className="size-3.5" />}
            onClick={() => setEdicion([...lista, { id: null, descripcion: '', especificaciones: '', unidad: 'UND', por_estudiante: 1, empaque: 0, empaque_nombre: '', reserva: 0, actividad: '', activo: true }])}>
            Agregar material
          </Boton>
        </div>
      )}
    </Tarjeta>
  )
}

function CatalogoMaterial({ claseId, material, alAplicar }: { claseId: number; material: Material; alAplicar: (c: Partial<Material>) => void }) {
  const [abierto, setAbierto] = useState(false)
  const { data } = useQuery({
    queryKey: ['mat-presentaciones', claseId, material.id],
    queryFn: () => api<PresentacionMaterial>(`/clases/${claseId}/materiales/${material.id}/presentaciones`),
    enabled: abierto,
  })
  const baratas = data?.presentaciones.filter((p) => p.precio_unitario != null) ?? []
  const mejor = baratas.length ? Math.min(...baratas.map((p) => p.precio_unitario as number)) : null
  return (
    <div className="mt-1">
      <button type="button" className="inline-flex items-center gap-1 text-[11px] font-medium text-marca-700 hover:text-marca-800" onClick={() => setAbierto((v) => !v)}>
        <Boxes className="size-3.5" /> {abierto ? 'Ocultar catálogo' : 'Elegir empaque del catálogo'}
      </button>
      {abierto && (
        <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2">
          {!data ? <p className="text-[11px] text-slate-400">Buscando…</p>
            : !data.presentaciones.length ? (
              <p className="text-[11px] text-slate-500">No hay presentaciones en el catálogo para este producto (unidad {unidad(material.unidad, 2)}). Agréguelas en Catálogo e inventario.</p>
            ) : (
              <ul className="space-y-1">
                {data.presentaciones.map((pr) => (
                  <li key={pr.id} className="flex items-center gap-2 text-[11px]">
                    <span className="font-medium text-slate-800">{pr.nombre}</span>
                    {pr.precio_unitario != null && pr.precio_unitario === mejor && <span className="rounded bg-marca-100 px-1 text-[10px] font-semibold text-marca-700">mejor valor</span>}
                    {pr.precio_unitario != null && <span className="text-slate-500">{pesos(pr.precio_unitario)}/{unidad(pr.unidad, 2)}</span>}
                    <button type="button" className="ml-auto rounded-md bg-marca-500 px-2 py-0.5 font-semibold text-[#07110a] hover:bg-marca-400"
                      onClick={() => alAplicar({ empaque: pr.contenido, empaque_nombre: (pr.nombre.split(' ')[0] || 'EMPAQUE').toUpperCase(), producto_id: data.producto?.id ?? null })}>
                      aplicar
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  )
}

function Guias({ clase, editable }: { clase: Clase; editable: boolean }) {
  const qc = useQueryClient()
  const subir = useMutation({
    mutationFn: (archivo: File) => {
      const f = new FormData()
      f.append('archivo', archivo)
      return api<{ informe: InformeGuia; clase: Clase }>(`/clases/${clase.id}/guias`, { formulario: f })
    },
    onSuccess: (r) => {
      qc.setQueryData(['clase', clase.id], r.clase)
      toast.success('Guía leída', { description: `${r.informe.nuevos} materiales nuevos, ${r.informe.actualizados} actualizados` })
    },
    onError: (e: Error) => toast.error(e.message),
  })
  return (
    <Tarjeta titulo="Guías de la clase" icono={<BookOpenCheck className="size-4" />}>
      <ul className="mb-3 space-y-2">
        {clase.guias.map((g) => (
          <li key={g.id} className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3">
            <FileText className="mt-0.5 size-4 shrink-0 text-marca-500" />
            <div className="min-w-0 flex-1">
              <a href={urlDescarga(`/archivos/${g.archivo}`)} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium text-slate-900 hover:text-marca-700">{g.nombre}</a>
              {g.resumen && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{g.resumen}</p>}
              <p className="mt-0.5 text-[11px] text-slate-400">{g.origen === 'q10' ? 'Desde Q10' : 'Subida'} · {fecha(g.creado_en)}</p>
            </div>
          </li>
        ))}
        {!clase.guias.length && <li className="text-sm text-slate-500">Todavía no hay guías.</li>}
      </ul>
      {editable && <ZonaArchivo aceptar=".pdf,.docx,.xlsx,.xlsm,.csv,.txt" cargando={subir.isPending} alElegir={(f) => subir.mutate(f[0])}
        texto="Subir otra guía" ayuda="Los materiales nuevos se suman a la receta" />}
    </Tarjeta>
  )
}

function Historial({ clase, actual }: { clase: Clase; actual?: number }) {
  if (clase.cursos.length < 2) return null
  return (
    <Tarjeta titulo="Semestres anteriores" icono={<History className="size-4" />} sinPadding>
      <ul className="divide-y divide-slate-100">
        {clase.cursos.map((c) => (
          <li key={c.id}>
            <Link to={`/clases/${clase.id}?curso=${c.id}`} className={`flex items-center gap-3 px-5 py-3 text-sm transition hover:bg-slate-50 ${c.id === actual ? 'bg-marca-50' : ''}`}>
              <span className="titulo font-semibold text-slate-950">{c.periodo}</span>
              <span className="text-slate-500">{c.estudiantes} estudiantes</span>
              <span className="ml-auto"><Insignia estado={c.estado} texto={c.estado_texto} /></span>
            </Link>
          </li>
        ))}
      </ul>
    </Tarjeta>
  )
}
