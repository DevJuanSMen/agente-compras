import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, BookOpenCheck, FileText, GraduationCap, History, MessageCircle, Pencil, Plus, Save, Sparkles, Trash2, UserRound, Users,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api, urlDescarga } from '../api'
import { useSesion } from '../auth'
import { Chat, Propuesta } from '../componentes/Chat'
import { Aviso, Boton, Campo, Cargando, EncabezadoPagina, Insignia, Tarjeta, Vacio, ZonaArchivo } from '../componentes/ui'
import type { Clase, Curso, InformeGuia, Material } from '../tipos'
import { fecha, unidad } from '../util'
import { ModalClase } from './Clases'

export function DetalleClase() {
  const { id } = useParams()
  const [parametros] = useSearchParams()
  const { tiene, usuario } = useSesion()
  const qc = useQueryClient()
  const gestion = tiene('financiera')
  const [editar, setEditar] = useState(false)
  const { data: clase } = useQuery({ queryKey: ['clase', Number(id)], queryFn: () => api<Clase>(`/clases/${id}`) })

  const cursoId = Number(parametros.get('curso')) || clase?.curso_actual?.id || clase?.cursos[0]?.id
  const { data: curso } = useQuery({
    queryKey: ['curso', cursoId], queryFn: () => api<Curso>(`/cursos/${cursoId}`), enabled: !!cursoId,
    refetchInterval: (q) => (q.state.data?.estado === 'conversando' ? 6000 : false),
  })

  const confirmar = useMutation({
    mutationFn: () => api<Curso>(`/cursos/${cursoId}/confirmar`, { metodo: 'POST' }),
    onSuccess: (c) => { qc.setQueryData(['curso', c.id], c); qc.invalidateQueries({ queryKey: ['clase', Number(id)] }); toast.success('Enviado a cotizar') },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!clase) return <Cargando />
  const abrirSemestre = gestion && (!clase.curso_actual || ['cancelado'].includes(clase.curso_actual.estado))

  return (
    <>
      <Link to="/clases" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> Clases</Link>
      <EncabezadoPagina
        antetitulo={clase.programa || 'Clase'}
        titulo={clase.nombre}
        subtitulo={<span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5"><UserRound className="size-4" />{clase.profesor ?? 'Sin profesor asignado'}</span>
          {clase.codigo_q10 && <span>Q10: {clase.codigo_q10}</span>}
          <span>{clase.semestres} semestre(s) con el agente</span>
        </span>}
        acciones={gestion && <Boton variante="secundario" icono={<Pencil className="size-4" />} onClick={() => setEditar(true)}>Editar</Boton>}
      />
      {parametros.get('leida') && <AvisoGuiaLeida clase={clase} />}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          {abrirSemestre && <AbrirSemestre clase={clase} />}
          {curso ? (
            <>
              <Chat curso={curso} />
            </>
          ) : !abrirSemestre && (
            <Tarjeta><Vacio icono={<MessageCircle className="size-6" />} titulo="Sin conversación este semestre">
              Financiera abre el semestre con el número de estudiantes y el agente le escribe al profesor.
            </Vacio></Tarjeta>
          )}
        </div>
        <div className="min-w-0 space-y-5">
          {curso && <Propuesta curso={curso} confirmando={confirmar.isPending}
            etiqueta={usuario?.id === clase.profesor_id ? 'Aprobar la propuesta' : 'Aprobar en nombre del profesor'}
            alConfirmar={gestion || usuario?.id === clase.profesor_id ? () => confirmar.mutate() : undefined} />}
          <Materiales clase={clase} editable={gestion || clase.profesor_id !== null} />
          <Guias clase={clase} editable={gestion} />
          <Historial clase={clase} actual={cursoId} />
        </div>
      </div>
      <ModalClase abierto={editar} alCerrar={() => setEditar(false)} clase={clase} />
    </>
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
      toast.success('El agente ya le escribió al profesor')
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
            Con el número de estudiantes, el agente calcula los {activos} materiales y le escribe al profesor para confirmarlos.
            {clase.materiales.some((m) => m.ultima_cantidad !== null && m.ultima_cantidad !== undefined) && ' Usará lo que el profesor aprobó el semestre pasado.'}
          </p>
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); abrir.mutate() }}>
            <Campo etiqueta="Estudiantes matriculados" className="w-48">
              <input className="entrada text-lg" type="number" min={1} max={500} required value={estudiantes}
                     onChange={(e) => setEstudiantes(e.target.value)} placeholder="Ej: 28" />
            </Campo>
            <Boton tamano="lg" type="submit" cargando={abrir.isPending} disabled={!activos} icono={<MessageCircle className="size-4" />}>
              Iniciar conversación con el profesor
            </Boton>
          </form>
          {!activos && <p className="mt-2 text-xs text-amber-700">Primero suba la guía o agregue materiales.</p>}
          {!clase.profesor_id && <p className="mt-2 text-xs text-slate-500">La clase no tiene profesor asignado: usted podrá responder por él en el chat.</p>}
        </div>
      </div>
    </div>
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
        <ul className="divide-y divide-slate-100">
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
                </div>
              ) : (
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-900">{m.descripcion}</p>
                    <p className="text-[11px] text-slate-500">
                      {m.especificaciones && <>{m.especificaciones} · </>}
                      {m.actividad}
                      {!m.activo && ' · Herramienta o equipo: no se compra cada semestre'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="titulo whitespace-nowrap text-sm font-semibold text-slate-950">
                      {(m.proporcion ?? m.por_estudiante).toLocaleString('es-CO', { maximumFractionDigits: 3 })} <span className="text-xs font-normal text-slate-500">{unidad(m.unidad, m.por_estudiante)}</span>
                    </p>
                    <p className="text-[10px] text-slate-500">{m.ultima_cantidad != null ? <span className="text-marca-600">aprendido del profe</span> : 'por estudiante'}</p>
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
            onClick={() => setEdicion([...lista, { id: null, descripcion: '', especificaciones: '', unidad: 'UND', por_estudiante: 1, actividad: '', activo: true }])}>
            Agregar material
          </Boton>
        </div>
      )}
    </Tarjeta>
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
