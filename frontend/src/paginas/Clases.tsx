import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpenCheck, GraduationCap, MessageCircle, Plus, Search, Sparkles, UserRound } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../api'
import { useSesion } from '../auth'
import { Aviso, Boton, Campo, Cargando, EncabezadoPagina, Insignia, Modal, Vacio, ZonaArchivo } from '../componentes/ui'
import type { Catalogos, Clase, ClaseResumen, Docente as DocenteContacto, InformeGuia } from '../tipos'
import { hace } from '../util'

export interface Docente { id: number; nombre: string; email: string; whatsapp: string }

export function Clases() {
  const { tiene } = useSesion()
  const [parametros, setParametros] = useSearchParams()
  const [q, setQ] = useState('')
  const [desdeGuia, setDesdeGuia] = useState(parametros.get('nueva') === '1')
  const [manual, setManual] = useState(false)
  const { data } = useQuery({ queryKey: ['clases'], queryFn: () => api<{ periodo: string; clases: ClaseResumen[] }>('/clases') })
  const gestion = tiene('financiera')

  useEffect(() => {
    if (parametros.get('nueva')) setParametros({}, { replace: true })
  }, [parametros, setParametros])

  const grupos = useMemo(() => {
    const filtradas = (data?.clases ?? []).filter((c) => `${c.nombre} ${c.programa_nombre ?? c.programa} ${c.docente ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    const g = new Map<string, ClaseResumen[]>()
    for (const c of filtradas) { const k = c.programa_nombre || c.programa || 'Sin programa'; g.set(k, [...(g.get(k) ?? []), c]) }
    return [...g.entries()]
  }, [data, q])

  if (!data) return <Cargando />
  return (
    <>
      <EncabezadoPagina
        antetitulo={`Periodo ${data.periodo}`}
        titulo={gestion ? 'Clases' : 'Mis clases'}
        subtitulo="Cada clase tiene su receta de materiales por estudiante. Cada semestre el agente la recalcula con el número de estudiantes y se la confirma al profesor."
        acciones={gestion && <>
          <Boton variante="secundario" icono={<Plus className="size-4" />} onClick={() => setManual(true)}>Clase vacía</Boton>
          <Boton icono={<BookOpenCheck className="size-4" />} onClick={() => setDesdeGuia(true)}>Crear desde guía</Boton>
        </>}
      />

      <Aviso tipo="info" className="mb-5 flex items-start gap-2">
        <Sparkles className="mt-0.5 size-4 shrink-0" />
        <span>Mientras se conecta <b>Q10</b>, las clases se crean subiendo la guía (PDF, Word o Excel): el agente saca los materiales solo.
          Con Q10, las guías y el número de estudiantes llegarán automáticamente.</span>
      </Aviso>

      {data.clases.length > 0 && (
        <div className="relative mb-5 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input className="entrada pl-9" placeholder="Buscar clase, programa o profesor" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}

      {data.clases.length === 0 ? (
        <div className="vidrio">
          <Vacio icono={<GraduationCap className="size-6" />} titulo="Aún no hay clases">
            {gestion ? 'Suba la guía de una clase y el agente arma la lista de materiales.' : 'Cuando financiera le asigne clases, aparecerán aquí.'}
            {gestion && <div className="mt-4"><Boton icono={<BookOpenCheck className="size-4" />} onClick={() => setDesdeGuia(true)}>Crear desde guía</Boton></div>}
          </Vacio>
        </div>
      ) : grupos.map(([programa, clases]) => (
        <section key={programa} className="mb-7">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[.14em] text-slate-500">{programa}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {clases.map((c, i) => <TarjetaClase key={c.id} c={c} retraso={i * 50} />)}
          </div>
        </section>
      ))}

      <ModalDesdeGuia abierto={desdeGuia} alCerrar={() => setDesdeGuia(false)} />
      <ModalClase abierto={manual} alCerrar={() => setManual(false)} />
    </>
  )
}

function TarjetaClase({ c, retraso }: { c: ClaseResumen; retraso: number }) {
  const curso = c.curso_actual
  return (
    <Link to={`/clases/${c.id}`} style={{ animationDelay: `${retraso}ms` }}
          className="vidrio group flex animate-aparecer flex-col p-5 transition hover:-translate-y-0.5 hover:border-marca-200">
      <div className="flex items-start justify-between gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-marca-100 to-sky-100 text-marca-500 ring-1 ring-marca-100">
          <GraduationCap className="size-5" />
        </div>
        {curso ? <Insignia estado={curso.estado} texto={curso.estado_texto} /> : <span className="text-xs text-slate-400">Sin abrir este semestre</span>}
      </div>
      <h3 className="mt-4 line-clamp-2 text-[17px] font-semibold leading-snug text-slate-950 group-hover:text-marca-800">{c.nombre}</h3>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><UserRound className="size-3.5" />{c.docente ?? c.profesor ?? 'Sin docente asignado'}</p>
      <div className="mt-4 flex gap-4 text-xs text-slate-500">
        <span><b className="titulo text-base text-slate-900">{c.n_materiales}</b> materiales</span>
        <span><b className="titulo text-base text-slate-900">{c.semestres}</b> semestre(s)</span>
        {curso && <span><b className="titulo text-base text-slate-900">{curso.estudiantes}</b> estudiantes</span>}
      </div>
      {curso?.validacion && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-black/25 p-2.5 text-xs text-slate-600">
          <MessageCircle className="mt-0.5 size-3.5 shrink-0 text-marca-500" />
          <span className="line-clamp-2">
            {curso.validacion.estado === 'ok' ? 'El docente dio el visto bueno.'
              : curso.validacion.estado === 'comentada' ? `El docente dejó ${curso.validacion.comentarios.length} comentario(s).`
              : 'Enviado al docente para validar.'}
          </span>
          {curso.validacion.ok_en && <span className="ml-auto shrink-0 text-[10px] text-slate-400">{hace(curso.validacion.ok_en)}</span>}
        </div>
      )}
    </Link>
  )
}

export function useDocentes(activo = true) {
  return useQuery({ queryKey: ['docentes'], queryFn: () => api<Docente[]>('/docentes'), enabled: activo })
}

function ModalDesdeGuia({ abierto, alCerrar }: { abierto: boolean; alCerrar: () => void }) {
  const qc = useQueryClient()
  const navegar = useNavigate()
  const { data: docentes } = useDocentes(abierto)
  const [programa, setPrograma] = useState('')
  const [profesor, setProfesor] = useState('')
  const subir = useMutation({
    mutationFn: (archivo: File) => {
      const f = new FormData()
      f.append('archivo', archivo)
      f.append('programa', programa)
      if (profesor) f.append('profesor_id', profesor)
      return api<{ informe: InformeGuia; clase: Clase }>('/clases/desde-guia', { formulario: f })
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['clases'] })
      toast.success(`Clase creada: ${r.clase.nombre}`, { description: `${r.informe.nuevos} materiales encontrados en la guía` })
      alCerrar()
      navegar(`/clases/${r.clase.id}?leida=1`)
    },
    onError: (e: Error) => toast.error(e.message),
  })
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo="Crear clase desde su guía" ancho="max-w-xl">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Programa (opcional)" ayuda="Si lo deja vacío, el agente lo toma de la guía">
            <input className="entrada" value={programa} onChange={(e) => setPrograma(e.target.value)} placeholder="Mecánica automotriz" />
          </Campo>
          <Campo etiqueta="Profesor">
            <select className="entrada" value={profesor} onChange={(e) => setProfesor(e.target.value)}>
              <option value="">— Asignar después —</option>
              {docentes?.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
            </select>
          </Campo>
        </div>
        <ZonaArchivo aceptar=".pdf,.docx,.xlsx,.xlsm,.csv,.txt" cargando={subir.isPending} alElegir={(f) => subir.mutate(f[0])}
          texto={<>Arrastre la guía aquí o <span className="text-marca-600 underline">elíjala</span></>}
          ayuda="PDF (también escaneado), Word o Excel. El agente saca los materiales y los calcula por estudiante." />
      </div>
    </Modal>
  )
}

export function ModalClase({ abierto, alCerrar, clase }: { abierto: boolean; alCerrar: () => void; clase?: Clase }) {
  const qc = useQueryClient()
  const navegar = useNavigate()
  const { data: cat } = useQuery({ queryKey: ['catalogos'], queryFn: () => api<Catalogos>('/catalogos'), staleTime: 300_000 })
  const { data: docentes } = useQuery({ queryKey: ['docentes-contacto'], queryFn: () => api<DocenteContacto[]>('/academico/docentes'), enabled: abierto })
  const vacio = { nombre: '', programa_id: '' as string | number, asignatura_id: '' as string | number, codigo_q10: '', docente_id: '' as string | number, notas: '', activa: true }
  const [d, setD] = useState(vacio)
  useEffect(() => {
    if (abierto) setD(clase ? { nombre: clase.nombre, programa_id: clase.programa_id ?? '', asignatura_id: clase.asignatura_id ?? '', codigo_q10: clase.codigo_q10, docente_id: clase.docente_id ?? '', notas: clase.notas, activa: clase.activa } : vacio)
  }, [abierto, clase]) // eslint-disable-line react-hooks/exhaustive-deps
  const guardar = useMutation({
    mutationFn: () => api<Clase>(clase ? `/clases/${clase.id}` : '/clases', {
      metodo: clase ? 'PUT' : 'POST', cuerpo: {
        nombre: d.nombre, codigo_q10: d.codigo_q10, notas: d.notas, activa: d.activa, programa: '',
        asignatura_id: d.asignatura_id ? Number(d.asignatura_id) : null,
        docente_id: d.docente_id ? Number(d.docente_id) : null,
      },
    }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ['clases'] })
      qc.setQueryData(['clase', c.id], c)
      alCerrar()
      if (!clase) navegar(`/clases/${c.id}`)
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const asignaturas = cat?.programas.find((p) => p.id === Number(d.programa_id))?.asignaturas ?? []
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo={clase ? 'Editar clase' : 'Nueva clase'}
      pie={<><Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton><Boton cargando={guardar.isPending} disabled={d.nombre.length < 3} onClick={() => guardar.mutate()}>Guardar</Boton></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Nombre de la clase" className="sm:col-span-2"><input className="entrada" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        <Campo etiqueta="Programa / carrera">
          <select className="entrada" value={d.programa_id} onChange={(e) => setD({ ...d, programa_id: e.target.value, asignatura_id: '' })}>
            <option value="">— Sin programa —</option>
            {cat?.programas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Asignatura">
          <select className="entrada" value={d.asignatura_id} disabled={!d.programa_id} onChange={(e) => setD({ ...d, asignatura_id: e.target.value })}>
            <option value="">— Sin asignatura —</option>
            {asignaturas.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Docente (contacto)">
          <select className="entrada" value={d.docente_id} onChange={(e) => setD({ ...d, docente_id: e.target.value })}>
            <option value="">— Sin asignar —</option>
            {docentes?.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Código Q10"><input className="entrada" value={d.codigo_q10} onChange={(e) => setD({ ...d, codigo_q10: e.target.value })} placeholder="Cuando haya acceso" /></Campo>
        <Campo etiqueta="Notas" className="sm:col-span-2"><textarea className="entrada" rows={2} value={d.notas} onChange={(e) => setD({ ...d, notas: e.target.value })} /></Campo>
        {clase && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={d.activa} onChange={(e) => setD({ ...d, activa: e.target.checked })} /> Clase activa</label>}
      </div>
    </Modal>
  )
}
