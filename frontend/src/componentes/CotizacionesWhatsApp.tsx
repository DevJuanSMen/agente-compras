// Cotizaciones por WhatsApp con proveedores locales (plaza, fruver, carnicería…).
// Mientras no hay Kapso: el proveedor responde en un enlace con apariencia de chat
// (que se le puede mandar desde el WhatsApp de financiera) o se pega su respuesta.
import { useQuery } from '@tanstack/react-query'
import { CheckCheck, ClipboardPaste, Copy, ExternalLink, MessageCircle, Plus, Send, Star, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { api } from '../api'
import type { Proveedor, Requerimiento, SolicitudWA } from '../tipos'
import { fecha } from '../util'
import { Aviso, Boton, Campo, Etiqueta, Modal, Tarjeta, Vacio } from './ui'

const ESTADO: Record<SolicitudWA['estado'], { texto: string; color: 'ambar' | 'verde' | 'slate' }> = {
  enviada: { texto: 'Esperando respuesta', color: 'ambar' },
  respondida: { texto: 'Respondió', color: 'verde' },
  cerrada: { texto: 'Cerrada', color: 'slate' },
}

export function CotizacionesWhatsApp({ req, puede, alHecho }: { req: Requerimiento; puede: boolean; alHecho: () => void }) {
  const [nueva, setNueva] = useState(false)
  const { data, refetch } = useQuery({
    queryKey: ['whatsapp', req.id],
    queryFn: () => api<SolicitudWA[]>(`/requerimientos/${req.id}/whatsapp`),
    refetchInterval: (q) => (q.state.data?.some((s) => s.estado === 'enviada') ? 5_000 : false),
  })
  const listo = () => { refetch(); alHecho() }

  return (
    <div className="space-y-4">
      <Tarjeta titulo="Cotizar por WhatsApp" icono={<MessageCircle className="size-4 text-emerald-500" />}
        acciones={puede && <Boton tamano="sm" icono={<Plus className="size-4" />} onClick={() => setNueva(true)}>Pedir cotización</Boton>}>
        <p className="text-sm text-slate-600">
          Para lo que no está en tiendas en línea (verduras, especias, carnes, repuestos locales), el agente le escribe al proveedor,
          lee su respuesta y registra los precios como cotización del proveedor en cada ítem.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          WhatsApp automático (Kapso) está pendiente del número. Por ahora: envíe el mensaje desde su WhatsApp con el botón verde
          (lleva un enlace para que el proveedor responda), o pegue aquí lo que el proveedor le contestó.
        </p>
        {!puede && <Aviso tipo="info" className="mt-3">Solo se piden cotizaciones mientras el requerimiento está en estudio.</Aviso>}
      </Tarjeta>
      {!data?.length ? (
        <Tarjeta><Vacio titulo="Sin cotizaciones por WhatsApp" icono={<MessageCircle className="size-8" />} /></Tarjeta>
      ) : data.map((s) => <Conversacion key={s.id} s={s} rid={req.id} puede={puede} alHecho={listo} />)}
      {nueva && <ModalNueva req={req} alCerrar={() => setNueva(false)} alHecho={listo} />}
    </div>
  )
}

function Conversacion({ s, rid, puede, alHecho }: { s: SolicitudWA; rid: number; puede: boolean; alHecho: () => void }) {
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const pegar = async () => {
    setEnviando(true)
    try {
      const r = await api<{ registrados: number }>(`/requerimientos/${rid}/whatsapp/${s.id}/respuesta`, { cuerpo: { texto } })
      toast.success(r.registrados ? `El agente registró ${r.registrados} precio(s)` : 'Respuesta guardada; el agente pidió aclarar los precios')
      setTexto(''); alHecho()
    } catch (e) { toast.error((e as Error).message) } finally { setEnviando(false) }
  }
  const copiar = async () => {
    try { await navigator.clipboard.writeText(s.enlace); toast.success('Enlace copiado') } catch { toast.error('No se pudo copiar') }
  }
  const cerrar = async () => {
    try { await api(`/requerimientos/${rid}/whatsapp/${s.id}/cerrar`, { metodo: 'POST' }); alHecho() } catch (e) { toast.error((e as Error).message) }
  }
  const e = ESTADO[s.estado]
  return (
    <div className="vidrio overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <span className="grid size-9 place-items-center rounded-full bg-emerald-500/20 text-emerald-400"><MessageCircle className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-medium text-slate-950">{s.preferido && <Star className="size-3.5 fill-amber-400 text-amber-400" />}{s.proveedor}</p>
          <p className="text-xs text-slate-500">{s.items.length} ítem(s) · {fecha(s.creado_en, true)}{s.convenio && ` · Convenio: ${s.convenio}`}</p>
        </div>
        <Etiqueta color={e.color}>{e.texto}</Etiqueta>
        {s.registradas.length > 0 && <Etiqueta color="verde"><CheckCheck className="size-3" />{s.registradas.length} precio(s) registrados</Etiqueta>}
      </header>
      <div className="chat-wa max-h-96 space-y-2 overflow-y-auto px-4 py-4">
        {s.mensajes.map((m, i) => (
          <div key={i} className={`flex ${m.de === 'agente' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3 py-2 text-sm shadow ${m.de === 'agente' ? 'rounded-br-sm bg-[#005c4b] text-[#e9edef]' : 'rounded-bl-sm bg-[#202c33] text-[#e9edef]'}`}>
              <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-70">{m.de === 'agente' ? 'Agente de compras' : 'Proveedor'}</p>
              {m.texto}
              <p className="mt-1 text-right text-[10px] opacity-60">{fecha(m.en, true)}</p>
            </div>
          </div>
        ))}
      </div>
      {puede && s.estado !== 'cerrada' && (
        <footer className="space-y-3 border-t border-slate-100 p-4">
          <div className="flex flex-wrap gap-2">
            {s.enlace_whatsapp
              ? <a href={s.enlace_whatsapp} target="_blank" rel="noreferrer"><Boton tamano="sm" variante="exito" icono={<Send className="size-3.5" />}>Enviar desde mi WhatsApp</Boton></a>
              : <span className="self-center text-xs text-amber-500">El proveedor no tiene WhatsApp registrado: agréguelo en Proveedores.</span>}
            <Boton tamano="sm" variante="secundario" icono={<Copy className="size-3.5" />} onClick={copiar}>Copiar enlace de respuesta</Boton>
            <a href={s.enlace} target="_blank" rel="noreferrer"><Boton tamano="sm" variante="secundario" icono={<ExternalLink className="size-3.5" />}>Ver como proveedor</Boton></a>
            <Boton tamano="sm" variante="fantasma" icono={<X className="size-3.5" />} onClick={cerrar}>Cerrar</Boton>
          </div>
          <Campo etiqueta="¿El proveedor le contestó por WhatsApp? Pegue su respuesta">
            <textarea className="entrada min-h-20" value={texto} onChange={(ev) => setTexto(ev.target.value)}
              placeholder="Ej.: el tomate a 3.500 el kilo, la cebolla a 2.800 y el cilantro a 1.000 el atado. Se lo llevo mañana." />
          </Campo>
          <Boton tamano="sm" icono={<ClipboardPaste className="size-3.5" />} cargando={enviando} disabled={!texto.trim()} onClick={pegar}>Registrar respuesta</Boton>
        </footer>
      )}
    </div>
  )
}

function ModalNueva({ req, alCerrar, alHecho }: { req: Requerimiento; alCerrar: () => void; alHecho: () => void }) {
  const [proveedor, setProveedor] = useState<number | null>(null)
  const [items, setItems] = useState<number[]>(req.items.filter((i) => !i.excluido).map((i) => i.id))
  const [q, setQ] = useState('')
  const [cargando, setCargando] = useState(false)
  const { data: provs } = useQuery({
    queryKey: ['proveedores', 'whatsapp', q],
    queryFn: () => api<Proveedor[]>(`/proveedores?q=${encodeURIComponent(q)}&limite=1000`),
  })
  // Primero los que tienen WhatsApp y los de cocina: son a los que se les cotiza así.
  const lista = (provs ?? []).slice().sort((a, b) =>
    Number(!!b.whatsapp) - Number(!!a.whatsapp) || Number(b.preferido) - Number(a.preferido)
    || Number(b.rubros.includes('cocina')) - Number(a.rubros.includes('cocina'))).slice(0, 60)
  const crear = async () => {
    if (!proveedor) return
    setCargando(true)
    try {
      await api(`/requerimientos/${req.id}/whatsapp`, { cuerpo: { proveedor_id: proveedor, item_ids: items } })
      toast.success('Solicitud creada: envíela desde su WhatsApp o comparta el enlace')
      alHecho(); alCerrar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  return (
    <Modal abierto alCerrar={alCerrar} titulo="Pedir cotización por WhatsApp" ancho="max-w-2xl" pie={<>
      <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      <Boton cargando={cargando} disabled={!proveedor || !items.length} onClick={crear}>Crear solicitud</Boton>
    </>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo etiqueta="Proveedor">
          <input className="entrada mb-2" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
            {lista.map((p) => (
              <button key={p.id} type="button" onClick={() => setProveedor(p.id)}
                className={`w-full rounded-lg border px-2.5 py-1.5 text-left text-sm transition ${proveedor === p.id ? 'border-emerald-500 bg-emerald-500/15' : 'border-slate-200 hover:border-slate-400'}`}>
                <span className="flex items-center gap-1.5">{p.preferido && <Star className="size-3 fill-amber-400 text-amber-400" />}<b className="truncate font-medium">{p.nombre}</b></span>
                <span className="text-xs text-slate-500">{p.whatsapp ? `WhatsApp ${p.whatsapp}` : 'Sin WhatsApp'}{p.rubros.length ? ` · ${p.rubros.join(', ')}` : ''}</span>
              </button>
            ))}
          </div>
        </Campo>
        <Campo etiqueta="Ítems a cotizar">
          <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {req.items.filter((i) => !i.excluido).map((i) => (
              <label key={i.id} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-emerald-500" checked={items.includes(i.id)}
                  onChange={(e) => setItems(e.target.checked ? [...items, i.id] : items.filter((x) => x !== i.id))} />
                <span>{i.descripcion} <span className="text-xs text-slate-500">({i.cantidad.toLocaleString('es-CO')} {i.unidad})</span></span>
              </label>
            ))}
          </div>
        </Campo>
      </div>
    </Modal>
  )
}
