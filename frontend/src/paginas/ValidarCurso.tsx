// Lo que ve el docente al abrir el enlace: la propuesta de materiales de su
// clase. Puede comentar (pedir agregar/quitar/aclarar) y dar el visto bueno.
// No requiere cuenta; no edita cantidades (eso lo hace el revisor).
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Plus, Send, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import simbolo from '../assets/simbolo.png'
import type { VistaValidacion } from '../tipos'

const TIPOS = [
  { v: 'nota', t: 'Comentario', icono: Sparkles },
  { v: 'agregar', t: 'Falta algo', icono: Plus },
  { v: 'quitar', t: 'Sobra algo', icono: Trash2 },
] as const

export function ValidarCurso() {
  const { token } = useParams()
  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState<'nota' | 'agregar' | 'quitar'>('nota')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const { data, refetch, isError } = useQuery({ queryKey: ['validar', token], queryFn: () => api<VistaValidacion>(`/publico/validar/${token}`), retry: false })

  const comentar = async () => {
    const t = texto.trim()
    if (!t) return
    setEnviando(true); setError('')
    try { await api(`/publico/validar/${token}/comentario`, { cuerpo: { texto: t, tipo } }); setTexto(''); setTipo('nota'); await refetch() }
    catch (e) { setError((e as Error).message) } finally { setEnviando(false) }
  }
  const aprobar = async () => {
    setEnviando(true); setError('')
    try { await api(`/publico/validar/${token}/ok`, { metodo: 'POST' }); await refetch() }
    catch (e) { setError((e as Error).message) } finally { setEnviando(false) }
  }

  if (isError) return <div className="grid min-h-dvh place-items-center bg-gray-50 p-6 text-center text-gray-600">Este enlace no es válido o ya venció.</div>
  if (!data) return <div className="grid min-h-dvh place-items-center bg-gray-50 text-gray-400">Cargando…</div>
  const aprobado = data.estado === 'ok'

  return (
    <div className="min-h-dvh bg-gray-50 py-8 [color-scheme:light]">
      <div className="mx-auto max-w-2xl px-4">
        <div className="mb-5 flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-2xl bg-white shadow-sm"><img src={simbolo} alt="" className="size-7" /></div>
          <div>
            <p className="text-sm text-gray-500">{data.empresa}</p>
            <h1 className="text-lg font-semibold text-gray-900">Validación de materiales</h1>
          </div>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-sm text-gray-500">{data.programa ? `${data.programa} · ` : ''}{data.asignatura ?? ''}</p>
          <h2 className="text-xl font-semibold text-gray-900">{data.clase}</h2>
          <p className="mt-0.5 text-sm text-gray-500">{data.periodo} · {data.estudiantes} estudiantes{data.docente ? ` · ${data.docente}` : ''}</p>

          {aprobado && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
              <CheckCircle2 className="size-5 shrink-0" /> ¡Gracias! Ya diste el visto bueno. Compras continúa con la cotización.
            </div>
          )}

          <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-700">Materiales propuestos</h3>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100">
            {data.materiales.map((m, i) => (
              <li key={i} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm text-gray-900">{m.descripcion}</p>
                  {m.especificaciones && <p className="truncate text-xs text-gray-400">{m.especificaciones}</p>}
                </div>
                <span className="shrink-0 text-sm font-semibold text-gray-900">{m.cantidad.toLocaleString('es-CO')} {m.unidad.toLowerCase()}</span>
              </li>
            ))}
          </ul>

          {!!data.comentarios.length && (
            <div className="mt-4">
              <h3 className="mb-2 text-sm font-semibold text-gray-700">Comentarios</h3>
              <ul className="space-y-1.5">
                {data.comentarios.map((c, i) => (
                  <li key={i} className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
                    <b className="text-xs uppercase text-gray-400">{c.de === 'docente' ? 'Tú' : 'Compras'}</b> · {c.texto}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!aprobado && (
            <div className="mt-5 border-t border-gray-100 pt-4">
              <div className="mb-2 flex gap-1.5">
                {TIPOS.map((x) => {
                  const I = x.icono
                  return <button key={x.v} onClick={() => setTipo(x.v)} className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition ${tipo === x.v ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}><I className="size-3.5" />{x.t}</button>
                })}
              </div>
              <textarea className="w-full rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-900 placeholder:text-gray-400 outline-none focus:border-marca-500" rows={2}
                placeholder="¿Las cantidades y materiales están bien? Escribe aquí si falta o sobra algo…" value={texto} onChange={(e) => setTexto(e.target.value)} />
              {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={comentar} disabled={enviando || !texto.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"><Send className="size-4" /> Enviar comentario</button>
                <button onClick={aprobar} disabled={enviando} className="inline-flex items-center gap-1.5 rounded-xl bg-marca-600 px-4 py-2 text-sm font-semibold text-white hover:bg-marca-700 disabled:opacity-50"><CheckCircle2 className="size-4" /> Todo está bien — dar visto bueno</button>
              </div>
            </div>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-gray-400">UPARSISTEM · Agente de Compras</p>
      </div>
    </div>
  )
}
