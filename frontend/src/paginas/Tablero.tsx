import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight, BookOpenCheck, Brain, CircleDollarSign, ClipboardCheck, ClipboardList, Loader2, PiggyBank, Plus,
  ShoppingCart, Sparkles,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useSesion } from '../auth'
import { BarraProgreso, Boton, Cargando, Cifra, EncabezadoPagina, Insignia, Tarjeta, Vacio } from '../componentes/ui'
import type { Curso, OrdenResumen, RequerimientoResumen } from '../tipos'
import { TEXTO_ACCION, hace, pesos } from '../util'

interface Tarea { clave: string; titulo: string; tipo: 'req' | 'oc' | 'curso'; elementos: (RequerimientoResumen | OrdenResumen | Curso)[]; total: number }
interface DatosTablero {
  kpis: {
    por_aprobar: number; por_aprobar_valor: number; comprometido_mes: number; ordenes_mes: number
    validando: number; validados: number
    cotizando: number; ahorro_estimado: number; items_cotizados: number; por_memoria: number
    duracion_media_estudio_s: number | null; memoria: number; clases: number
  }
  periodo: string
  tareas: Tarea[]
  en_estudio: RequerimientoResumen[]
  actividad: { accion: string; detalle: string; fecha: string; usuario: string; entidad: string; entidad_id: number }[]
}

function saludo() {
  const h = new Date().getHours()
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
}

const ICONO_TAREA: Record<string, ReactNode> = {
  aprobar: <CircleDollarSign className="size-4" />, ayuda: <Sparkles className="size-4" />, pagar: <ShoppingCart className="size-4" />,
  recibir: <ShoppingCart className="size-4" />, validados: <ClipboardCheck className="size-4" />, validando: <ClipboardCheck className="size-4" />,
  borradores: <ClipboardList className="size-4" />,
}

export function Tablero() {
  const { usuario, tiene } = useSesion()
  const { data } = useQuery({ queryKey: ['tablero'], queryFn: () => api<DatosTablero>('/tablero'), refetchInterval: 8000 })
  if (!data) return <Cargando />
  const k = data.kpis
  const financiera = tiene('financiera')
  const clases = tiene('financiera', 'revisor')

  return (
    <>
      <EncabezadoPagina
        antetitulo={`Periodo ${data.periodo}`}
        titulo={<>{saludo()}, <span className="degradado">{usuario?.nombre.split(' ')[0]}</span></>}
        subtitulo={financiera
          ? 'El agente lee las guías, conversa con los profesores, cotiza y arma las órdenes. A usted le toca aprobar.'
          : 'Pídale al agente lo que necesite comprar, o revise lo que propone para sus clases.'}
        acciones={<>
          {clases && <Link to="/clases?nueva=1"><Boton variante="secundario" icono={<BookOpenCheck className="size-4" />}>Clase desde guía</Boton></Link>}
          <Link to="/requerimientos/nuevo"><Boton icono={<Plus className="size-4" />}>Nuevo requerimiento</Boton></Link>
        </>}
      />

      <AgenteTrabajando lista={data.en_estudio} />

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {financiera ? (
          <Cifra acento etiqueta="Por aprobar" icono={<CircleDollarSign className="size-4" />}
                 valor={pesos(k.por_aprobar_valor)} detalle={`${k.por_aprobar} orden(es) esperando su visto bueno`} />
        ) : (
          <Cifra acento etiqueta="Cotizando ahora" icono={<Loader2 className="size-4" />} valor={k.cotizando} detalle="requerimientos" />
        )}
        <Cifra etiqueta="Validadas por el docente" icono={<ClipboardCheck className="size-4" />} valor={k.validados}
               detalle={`${k.validando} en validación`} />
        <Cifra etiqueta="Ahorro estimado" icono={<PiggyBank className="size-4" />} valor={pesos(k.ahorro_estimado)}
               detalle="frente a la mediana del mercado" />
        <Cifra etiqueta="Memoria del agente" icono={<Brain className="size-4" />} valor={k.memoria.toLocaleString('es-CO')}
               detalle={`compras recordadas · ${k.por_memoria} ítems resueltos con ella`} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          {data.tareas.length === 0 && (
            <Tarjeta><Vacio icono={<Sparkles className="size-6" />} titulo="Todo al día">No hay nada esperando por usted.</Vacio></Tarjeta>
          )}
          {data.tareas.map((t) => (
            <Tarjeta key={t.clave} icono={ICONO_TAREA[t.clave]} titulo={<>{t.titulo} <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t.total}</span></>} sinPadding>
              <ul className="divide-y divide-slate-100">
                {t.elementos.map((e) => <FilaTarea key={`${t.tipo}${e.id}`} tipo={t.tipo} e={e} />)}
              </ul>
            </Tarjeta>
          ))}
        </div>
        <Tarjeta titulo="Lo que ha hecho el agente" icono={<Sparkles className="size-4" />}>
          {data.actividad.length === 0 ? <p className="text-sm text-slate-500">Aún no hay actividad.</p> : (
            <ol className="relative space-y-4 border-l border-slate-200 pl-5">
              {data.actividad.map((a, i) => (
                <li key={i} className="relative">
                  <span className={`absolute -left-[25px] top-1 size-2.5 rounded-full ring-4 ring-fondo ${a.usuario === 'Agente' || a.usuario === 'Agente de compras' ? 'bg-marca-500 shadow-[0_0_8px_#8dc63f]' : 'bg-slate-400'}`} />
                  <p className="text-sm text-slate-800">{TEXTO_ACCION[a.accion] ?? a.accion.replace(/_/g, ' ')}</p>
                  {a.detalle && <p className="line-clamp-2 text-xs text-slate-500">{a.detalle}</p>}
                  <p className="mt-0.5 text-[11px] text-slate-400">{a.usuario} · {hace(a.fecha)}</p>
                </li>
              ))}
            </ol>
          )}
        </Tarjeta>
      </div>
    </>
  )
}

function AgenteTrabajando({ lista }: { lista: RequerimientoResumen[] }) {
  if (!lista.length) return null
  return (
    <div className="vidrio borde-degradado relative overflow-hidden p-5">
      <div className="brillo-carga absolute inset-0 opacity-60" />
      <div className="relative">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <span className="relative grid size-7 place-items-center rounded-full bg-marca-100"><Loader2 className="size-4 animate-spin text-marca-500" /></span>
          El agente está cotizando en las tiendas
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {lista.map((r) => (
            <Link key={r.id} to={`/requerimientos/${r.id}`} className="block rounded-xl border border-slate-100 bg-black/20 p-3 transition hover:border-marca-200">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate font-medium text-slate-900">{r.consecutivo} · {r.destino}</span>
                <span className="titulo text-marca-600">{Math.round(r.estudio?.progreso ?? 0)}%</span>
              </div>
              <div className="mt-2"><BarraProgreso valor={r.estudio?.progreso ?? 0} /></div>
              <p className="mt-1.5 truncate text-xs text-slate-500">{r.estudio?.paso}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}

function FilaTarea({ tipo, e }: { tipo: Tarea['tipo']; e: RequerimientoResumen | OrdenResumen | Curso }) {
  if (tipo === 'oc') {
    const o = e as OrdenResumen
    return (
      <li><Link to={`/ordenes/${o.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{o.numero} · {o.proveedor_nombre}</p>
          <p className="text-xs text-slate-500">{o.requerimiento} · {o.n_lineas} línea(s) · {hace(o.creada_en)}</p>
        </div>
        <span className="titulo text-sm font-semibold text-slate-950">{pesos(o.total_pagar)}</span>
        <ArrowRight className="size-4 text-slate-400" />
      </Link></li>
    )
  }
  if (tipo === 'curso') {
    const c = e as Curso
    return (
      <li><Link to={`/clases/${c.clase_id}?curso=${c.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#1f5c3a] text-white"><ClipboardCheck className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{c.clase} · {c.estudiantes} estudiantes</p>
          <p className="truncate text-xs text-slate-500">{c.periodo} · {c.propuesta.length} materiales{c.docente ? ` · ${c.docente}` : ''}</p>
        </div>
        <Insignia estado={c.estado} texto={c.estado_texto} />
      </Link></li>
    )
  }
  const r = e as RequerimientoResumen
  return (
    <li><Link to={`/requerimientos/${r.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-slate-900">{r.consecutivo} · {r.destino}</p>
        <p className="text-xs text-slate-500">{r.n_items} ítem(s) · {r.solicitante}</p>
      </div>
      <Insignia estado={r.estado} texto={r.estado_texto} />
    </Link></li>
  )
}
