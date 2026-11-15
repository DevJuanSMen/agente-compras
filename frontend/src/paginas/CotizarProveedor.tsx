// Lo que ve el proveedor al abrir el enlace: un chat estilo WhatsApp con el
// agente de compras. No requiere cuenta; el enlace solo da acceso a esta conversación.
import { useQuery } from '@tanstack/react-query'
import { CheckCheck, Send } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import simbolo from '../assets/simbolo.png'
import type { MensajeWA } from '../tipos'

type Vista = { empresa: string; proveedor: string; estado: string; mensajes: MensajeWA[]; items: { descripcion: string; cantidad: number; unidad: string }[] }

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })

export function CotizarProveedor() {
  const { token } = useParams()
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const fin = useRef<HTMLDivElement>(null)
  const { data, refetch, isError } = useQuery({
    queryKey: ['cotizar', token], queryFn: () => api<Vista>(`/publico/cotizar/${token}`), retry: false,
  })
  useEffect(() => { fin.current?.scrollIntoView({ behavior: 'smooth' }) }, [data?.mensajes.length, enviando])

  const enviar = async () => {
    const t = texto.trim()
    if (!t) return
    setEnviando(true); setError('')
    try {
      await api(`/publico/cotizar/${token}`, { cuerpo: { texto: t } })
      setTexto(''); await refetch()
    } catch (e) { setError((e as Error).message) } finally { setEnviando(false) }
  }

  if (isError) return <div className="grid min-h-dvh place-items-center bg-[#0b141a] p-6 text-center text-[#e9edef]">Este enlace no es válido o ya venció.</div>
  if (!data) return <div className="grid min-h-dvh place-items-center bg-[#0b141a] text-[#8696a0]">Cargando…</div>
  const cerrada = data.estado === 'cerrada'

  return (
    <div className="mx-auto flex h-dvh max-w-2xl flex-col bg-[#0b141a] text-[#e9edef]">
      <header className="flex items-center gap-3 bg-[#202c33] px-4 py-2.5">
        <img src={simbolo} alt="" className="size-10 rounded-full bg-white object-contain p-1" />
        <div className="min-w-0">
          <p className="truncate font-medium">{data.empresa} · Compras</p>
          <p className="text-xs text-[#8696a0]">Agente de compras · responde al instante</p>
        </div>
      </header>
      <main className="flex-1 space-y-2 overflow-y-auto px-3 py-4"
        style={{ backgroundImage: 'radial-gradient(rgb(255 255 255 / 3%) 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
        <p className="mx-auto mb-3 w-fit rounded-lg bg-[#182229] px-3 py-1 text-center text-[11px] text-[#8696a0]">
          Hola, {data.proveedor}. Escriba sus precios como lo haría en WhatsApp; el agente los registra.
        </p>
        {data.mensajes.map((m, i) => {
          const mio = m.de === 'proveedor'
          return (
            <div key={i} className={`flex ${mio ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] whitespace-pre-line rounded-lg px-2.5 py-1.5 text-[15px] leading-snug shadow ${mio ? 'rounded-tr-none bg-[#005c4b]' : 'rounded-tl-none bg-[#202c33]'}`}>
                {m.texto}
                <span className="ml-2 inline-flex translate-y-1 items-center gap-0.5 float-right text-[11px] text-[#8696a0]">
                  {hora(m.en)}{mio && <CheckCheck className="size-3.5 text-[#53bdeb]" />}
                </span>
              </div>
            </div>
          )
        })}
        {enviando && <div className="flex justify-start"><div className="rounded-lg rounded-tl-none bg-[#202c33] px-3 py-2 text-sm text-[#8696a0]">escribiendo…</div></div>}
        <div ref={fin} />
      </main>
      {error && <p className="bg-red-900/60 px-4 py-1.5 text-sm">{error}</p>}
      <footer className="flex items-end gap-2 bg-[#202c33] px-3 py-2">
        <textarea rows={1} value={texto} disabled={cerrada || enviando} onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar() } }}
          placeholder={cerrada ? 'Esta cotización ya se cerró' : 'Mensaje'}
          className="max-h-32 min-h-11 flex-1 resize-none rounded-lg bg-[#2a3942] px-3 py-2.5 text-[15px] outline-none placeholder:text-[#8696a0]" />
        <button onClick={enviar} disabled={cerrada || enviando || !texto.trim()} aria-label="Enviar"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-[#00a884] text-[#0b141a] disabled:opacity-40">
          <Send className="size-5" />
        </button>
      </footer>
    </div>
  )
}
