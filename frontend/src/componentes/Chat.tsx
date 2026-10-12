import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot, CheckCheck, ExternalLink, Pencil, Send, Sparkles } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../api'
import { useSesion } from '../auth'
import type { Curso, Mensaje } from '../tipos'
import { unidad } from '../util'
import { Boton, Insignia } from './ui'

/** *negrita* y _cursiva_ como en WhatsApp. */
function formato(texto: string): ReactNode[] {
  return texto.split('\n').map((linea, i, todas) => {
    const partes = linea.split(/(\*[^*\n]+\*|_[^_\n]+_)/g).map((p, j) => {
      if (/^\*[^*]+\*$/.test(p)) return <b key={j}>{p.slice(1, -1)}</b>
      if (/^_[^_]+_$/.test(p)) return <i key={j} className="opacity-80">{p.slice(1, -1)}</i>
      return <Fragment key={j}>{p}</Fragment>
    })
    return <Fragment key={i}>{partes}{i < todas.length - 1 && '\n'}</Fragment>
  })
}

function hora(iso: string) {
  return new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
}

const RAPIDAS = ['Está bien así ✅', 'Este semestre son 30 estudiantes', '¿Por qué esas cantidades?']

export function Chat({ curso }: { curso: Curso }) {
  const { usuario } = useSesion()
  const qc = useQueryClient()
  const [texto, setTexto] = useState('')
  const fin = useRef<HTMLDivElement>(null)
  const abierto = curso.estado === 'conversando'
  const esProfesor = !!usuario && curso.profesor === usuario.nombre

  const enviar = useMutation({
    mutationFn: (t: string) => api<Curso>(`/cursos/${curso.id}/mensajes`, { cuerpo: { texto: t } }),
    onMutate: () => setTexto(''),
    onSuccess: (c) => {
      qc.setQueryData(['curso', curso.id], c)
      qc.invalidateQueries({ queryKey: ['clase', curso.clase_id] })
      if (c.requerimiento_id && !curso.requerimiento_id) toast.success('Propuesta confirmada: el agente ya está cotizando')
    },
    onError: (e: Error, t) => { setTexto(t); toast.error(e.message) },
  })

  const mensajes = curso.mensajes ?? []
  useEffect(() => { fin.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [mensajes.length, enviar.isPending])

  return (
    <div className="vidrio flex h-[min(78vh,760px)] flex-col overflow-hidden">
      {/* cabecera estilo WhatsApp */}
      <header className="flex items-center gap-3 border-b border-slate-100 bg-[#111b17] px-4 py-3">
        <div className="relative grid size-10 place-items-center rounded-full bg-gradient-to-br from-[#a3d65a] to-[#2dd4bf] text-[#07110a]">
          <Bot className="size-5" />
          <span className="absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-[#111b17] bg-marca-500" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-950">Agente de compras ↔ {curso.profesor ?? 'Profesor'}</p>
          <p className="truncate text-xs text-slate-500">
            {enviar.isPending ? <span className="text-marca-600">escribiendo…</span> : `${curso.clase} · ${curso.periodo}`}
          </p>
        </div>
        <span className="hidden sm:inline-flex"><Insignia estado={curso.estado} texto={curso.estado_texto} /></span>
      </header>

      <div className="chat-fondo flex-1 space-y-2 overflow-y-auto px-3 py-4 sm:px-5">
        <p className="mx-auto mb-3 w-fit rounded-lg bg-black/40 px-3 py-1 text-center text-[11px] text-slate-500">
          {curso.canal === 'whatsapp' ? 'Conversación por WhatsApp' : 'Chat dentro de la aplicación · por WhatsApp cuando se active Kapso'}
        </p>
        {mensajes.map((m) => <Burbuja key={m.id} m={m} />)}
        {enviar.isPending && (
          <>
            <div className="burbuja burbuja-profe opacity-70">{enviar.variables}</div>
            <div className="burbuja burbuja-agente inline-flex gap-1 py-3">
              {[0, 1, 2].map((i) => <span key={i} className="punto-escribiendo size-1.5 rounded-full bg-slate-500" style={{ animationDelay: `${i * 0.15}s` }} />)}
            </div>
          </>
        )}
        <div ref={fin} />
      </div>

      {curso.requerimiento_id && (
        <Link to={`/requerimientos/${curso.requerimiento_id}`} className="flex items-center justify-center gap-2 border-t border-slate-100 bg-marca-50 px-4 py-2.5 text-sm font-medium text-marca-800 hover:bg-marca-100">
          <Sparkles className="size-4" /> Ver la cotización del agente <ExternalLink className="size-3.5" />
        </Link>
      )}

      {abierto && (
        <div className="border-t border-slate-100 bg-[#0d1512] p-3">
          {!esProfesor && (
            <p className="mb-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
              Está respondiendo <b>como el profesor</b> (simulación mientras no hay WhatsApp).
            </p>
          )}
          <div className="mb-2 flex gap-1.5 overflow-x-auto">
            {RAPIDAS.map((r) => (
              <button key={r} disabled={enviar.isPending} onClick={() => enviar.mutate(r)}
                className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 transition hover:border-marca-300 hover:text-slate-950">{r}</button>
            ))}
          </div>
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) enviar.mutate(texto.trim()) }}>
            <textarea rows={1} value={texto} placeholder="Escriba como el profesor: «pon 2 galones más de refrigerante»"
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (texto.trim()) enviar.mutate(texto.trim()) } }}
              className="entrada max-h-32 min-h-[42px] flex-1 resize-none rounded-2xl" />
            <button type="submit" disabled={!texto.trim() || enviar.isPending} aria-label="Enviar"
              className="grid size-[42px] shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#a3d65a] to-[#2dd4bf] text-[#07110a] transition hover:brightness-110 disabled:opacity-40">
              <Send className="size-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

function Burbuja({ m }: { m: Mensaje }) {
  const agente = m.autor === 'agente'
  return (
    <div className={`flex animate-aparecer ${agente ? 'justify-start' : 'justify-end'}`}>
      <div className={`burbuja ${agente ? 'burbuja-agente' : 'burbuja-profe'}`}>
        {formato(m.texto)}
        <span className="float-right ml-3 mt-1.5 inline-flex items-center gap-0.5 text-[10px] opacity-60">
          {hora(m.creado_en)}{!agente && <CheckCheck className="size-3 text-sky-400" />}
        </span>
      </div>
    </div>
  )
}

/** Tabla de la propuesta vigente, al lado del chat. */
export function Propuesta({ curso, alConfirmar, confirmando, etiqueta = 'Aprobar en nombre del profesor' }: {
  curso: Curso; alConfirmar?: () => void; confirmando?: boolean; etiqueta?: string
}) {
  const lineas = curso.propuesta.filter((l) => l.cantidad > 0)
  const quitadas = curso.propuesta.filter((l) => l.cantidad <= 0)
  return (
    <div className="vidrio p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-slate-950">Propuesta para {curso.estudiantes} estudiantes</h3>
        <span className="text-xs text-slate-500">{lineas.length} materiales</span>
      </div>
      <ul className="mt-3 divide-y divide-slate-100">
        {lineas.map((l, i) => (
          <li key={i} className="flex items-center gap-3 py-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-slate-100 text-[11px] font-semibold text-slate-600">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-slate-900">{l.descripcion}</p>
              <p className="text-[11px] text-slate-500">
                {l.por_estudiante.toLocaleString('es-CO', { maximumFractionDigits: 3 })} {unidad(l.unidad, l.por_estudiante === 1 ? 1 : 2)} por estudiante
                {l.aprendido && !l.ajustado && <span className="ml-1.5 text-marca-600">· según el semestre pasado</span>}
              </p>
            </div>
            {l.ajustado && <span title="Ajustado por el profesor" className="text-amber-600"><Pencil className="size-3.5" /></span>}
            <span className="titulo whitespace-nowrap text-sm font-semibold text-slate-950">
              {l.cantidad.toLocaleString('es-CO')} <span className="text-xs font-normal text-slate-500">{unidad(l.unidad, l.cantidad)}</span>
            </span>
          </li>
        ))}
      </ul>
      {quitadas.length > 0 && <p className="mt-2 text-xs text-slate-500">No se compra: {quitadas.map((l) => l.descripcion).join(', ')}</p>}
      {alConfirmar && curso.estado === 'conversando' && (
        <Boton variante="exito" className="mt-4 w-full" cargando={confirmando} onClick={alConfirmar} icono={<CheckCheck className="size-4" />}>
          {etiqueta}
        </Boton>
      )}
    </div>
  )
}
