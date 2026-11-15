import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Ban, Copy, ExternalLink, FileDown, Globe, Handshake, MapPin, MessageSquarePlus, Phone, Route as IconoRuta,
  ShoppingBag, StickyNote, Undo2, X,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api, urlDescarga } from '../api'
import { useSesion } from '../auth'
import { Aviso, Boton, Cargando, EncabezadoPagina, Insignia, Modal, Vacio } from '../componentes/ui'
import type { LineaRuta, NotaRuta, Ruta } from '../tipos'
import { pesos } from '../util'

// Qué se está comentando: toda la ruta, una parada o una línea (y si es para quitarla).
type Destino = { orden_id?: number; linea_id?: number; quitar?: boolean; titulo: string }

export function RutaCompra() {
  const { id } = useParams()
  const { tiene } = useSesion()
  const qc = useQueryClient()
  const puede = tiene('financiera')
  const [destino, setDestino] = useState<Destino | null>(null)
  const { data } = useQuery({ queryKey: ['ruta', id], queryFn: () => api<Ruta>(`/requerimientos/${id}/ruta`) })
  if (!data) return <Cargando />

  const actualizar = (r: Ruta) => qc.setQueryData(['ruta', id], r)
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(data.texto)
      toast.success('Copiado: péguelo en WhatsApp a quien va a comprar')
    } catch {
      toast.error('No se pudo copiar')
    }
  }
  const borrar = async (n: NotaRuta) => {
    try {
      actualizar(await api<Ruta>(`/requerimientos/${id}/ruta/notas/${n.id}`, { metodo: 'DELETE' }))
      toast.success(n.quitar ? 'La línea volvió a la ruta' : 'Comentario borrado')
    } catch (e) { toast.error((e as Error).message) }
  }

  return (
    <>
      <Link to={`/requerimientos/${id}`} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> {data.requerimiento}</Link>
      <EncabezadoPagina antetitulo="Para quien va a comprar" titulo="Ruta de compra"
        subtitulo={<>{data.destino} · {data.paradas.length} parada(s) · total <b className="text-slate-900">{pesos(data.total)}</b></>}
        acciones={data.paradas.length > 0 && <>
          {puede && <Boton variante="secundario" icono={<MessageSquarePlus className="size-4" />} onClick={() => setDestino({ titulo: 'Comentario para toda la ruta' })}>Comentario</Boton>}
          <Boton variante="secundario" icono={<Copy className="size-4" />} onClick={copiar}>Copiar para WhatsApp</Boton>
          <a href={urlDescarga(`/requerimientos/${id}/documentos/ruta.pdf`)} target="_blank" rel="noreferrer"><Boton icono={<FileDown className="size-4" />}>PDF</Boton></a>
        </>} />

      {!data.paradas.length ? (
        <div className="vidrio"><Vacio icono={<IconoRuta className="size-6" />} titulo="Todavía no hay ruta">Cuando se generen las órdenes de compra aparecerá aquí a dónde ir y qué comprar.</Vacio></div>
      ) : (<>
        {!data.listo && <Aviso tipo="alerta" className="mb-5">Hay órdenes pendientes de aprobación de financiera: no salga a comprar esas paradas todavía.</Aviso>}
        {data.notas.length > 0 && (
          <div className="mb-5 space-y-2">{data.notas.map((n) => <Nota key={n.id} n={n} puede={puede} alBorrar={() => borrar(n)} />)}</div>
        )}
        {puede && <p className="mb-4 text-xs text-slate-500">¿Algo ya se consiguió por aparte? Márquelo con «Ya no va»: sale tachado en la ruta, en el PDF y en el texto de WhatsApp, y no cuenta en el total.</p>}
        <ol className="relative space-y-5 border-l-2 border-dashed border-slate-200 pl-8 sm:ml-4">
          {data.paradas.map((p, n) => (
            <li key={p.orden_id} className="relative animate-aparecer" style={{ animationDelay: `${n * 80}ms` }}>
              <span className={`titulo absolute -left-[49px] top-4 grid size-9 place-items-center rounded-full text-sm font-bold shadow-[0_0_20px_rgb(141_198_63/45%)] ${p.toda_quitada ? 'bg-slate-300 text-slate-600' : 'bg-gradient-to-br from-[#a3d65a] to-[#2dd4bf] text-[#07110a]'}`}>{n + 1}</span>
              <div className={`vidrio overflow-hidden ${p.toda_quitada ? 'opacity-60' : ''}`}>
                <header className="flex flex-wrap items-start gap-3 border-b border-slate-100 p-5">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-semibold text-slate-950">{p.proveedor}</h2>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        {p.tipo === 'en_linea' ? <><Globe className="size-3.5 text-sky-600" /> Compra en línea</> : <><MapPin className="size-3.5 text-amber-600" /> Compra presencial</>}
                      </span>
                      {(p.direccion || p.ciudad) && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{[p.direccion, p.ciudad].filter(Boolean).join(', ')}</span>}
                      {p.telefono && <a href={`tel:${p.telefono.split('/')[0].trim()}`} className="inline-flex items-center gap-1 hover:text-slate-900"><Phone className="size-3.5" />{p.telefono}</a>}
                      {p.nit && <span>NIT {p.nit}</span>}
                      {p.convenio && <span className="inline-flex items-center gap-1 text-amber-500"><Handshake className="size-3.5" />{p.convenio}</span>}
                    </div>
                    {p.toda_quitada && <p className="mt-2 text-sm font-semibold text-red-500">Ya no se va a esta parada: todo se consiguió por aparte.</p>}
                  </div>
                  <div className="text-right">
                    <Insignia estado={p.estado} texto={p.aprobada ? 'Aprobada' : 'Por aprobar'} />
                    <Link to={`/ordenes/${p.orden_id}`} className="mt-1 block text-xs text-slate-500 hover:text-slate-900">{p.orden}</Link>
                    {puede && <button className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900" onClick={() => setDestino({ orden_id: p.orden_id, titulo: `Comentario para ${p.proveedor}` })}><MessageSquarePlus className="size-3.5" />Comentar</button>}
                  </div>
                </header>
                {p.notas.length > 0 && <div className="space-y-2 border-b border-slate-100 px-5 py-3">{p.notas.map((c) => <Nota key={c.id} n={c} puede={puede} alBorrar={() => borrar(c)} />)}</div>}
                <ul className="divide-y divide-slate-100">
                  {p.lineas.map((l) => <Linea key={l.id} l={l} puede={puede} alComentar={setDestino} alBorrar={borrar} />)}
                </ul>
                <footer className="flex items-center justify-between bg-slate-50 px-5 py-3 text-sm">
                  <span className="text-slate-500">Total en esta parada{p.total_bruto !== p.total_orden && <> <span className="text-xs">(orden: {pesos(p.total_orden)})</span></>}</span>
                  <span className="titulo text-base font-semibold text-slate-950">{pesos(p.total_bruto)}</span>
                </footer>
              </div>
            </li>
          ))}
        </ol>
      </>)}
      {destino && <ModalNota rid={id!} destino={destino} alCerrar={() => setDestino(null)} alHecho={actualizar} />}
    </>
  )
}

function Linea({ l, puede, alComentar, alBorrar }: { l: LineaRuta; puede: boolean; alComentar: (d: Destino) => void; alBorrar: (n: NotaRuta) => void }) {
  return (
    <li className={`px-5 py-3 ${l.quitada ? 'bg-red-500/5' : ''}`}>
      {/* En móvil el precio y los botones bajan a una segunda fila para no aplastar el nombre. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {l.imagen ? <img src={l.imagen} alt="" className={`size-11 shrink-0 rounded-lg bg-white object-contain p-0.5 ${l.quitada ? 'grayscale' : ''}`} />
          : <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400"><ShoppingBag className="size-5" /></span>}
        <div className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] sm:basis-0">
          <p className={`text-sm ${l.quitada ? 'text-slate-400 line-through' : 'text-slate-900'}`}><b className="titulo text-marca-600">{l.cantidad.toLocaleString('es-CO')} ×</b> {l.producto}</p>
          {l.quitada
            ? <p className="text-xs font-semibold text-red-500">YA NO VA{l.motivo_quitada && `: ${l.motivo_quitada}`}</p>
            : <p className="text-xs text-slate-500">{pesos(l.precio)} c/u{l.metodo === 'historico' ? ' · precio de la última compra, confirmarlo' : ''}</p>}
        </div>
        <div className="ml-auto flex items-center gap-1 pl-14 sm:pl-0">
        <span className={`titulo mr-2 whitespace-nowrap text-sm font-semibold ${l.quitada ? 'text-slate-400 line-through' : 'text-slate-950'}`}>{pesos(l.total)}</span>
        {l.url && !l.quitada && <a href={l.url} target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900" aria-label="Abrir producto"><ExternalLink className="size-4" /></a>}
        {puede && <>
          <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900" title="Comentar esta línea" aria-label="Comentar esta línea"
            onClick={() => alComentar({ linea_id: l.id, titulo: `Comentario: ${l.producto.slice(0, 60)}` })}><StickyNote className="size-4" /></button>
          {l.quitada
            ? <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900" title="Volver a incluir" aria-label="Volver a incluir"
                onClick={() => l.nota_quitada_id && alBorrar({ id: l.nota_quitada_id, quitar: true } as NotaRuta)}><Undo2 className="size-4" /></button>
            : <button className="rounded-lg p-1.5 text-slate-400 hover:bg-red-500/10 hover:text-red-500" title="Ya no va (se consiguió por aparte)" aria-label="Ya no va"
                onClick={() => alComentar({ linea_id: l.id, quitar: true, titulo: `Ya no va: ${l.producto.slice(0, 60)}` })}><Ban className="size-4" /></button>}
        </>}
        </div>
      </div>
      {l.notas.length > 0 && <div className="mt-2 space-y-1.5 pl-14">{l.notas.map((n) => <Nota key={n.id} n={n} puede={puede} alBorrar={() => alBorrar(n)} />)}</div>}
    </li>
  )
}

function Nota({ n, puede, alBorrar }: { n: NotaRuta; puede: boolean; alBorrar: () => void }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm">
      <StickyNote className="mt-0.5 size-4 shrink-0 text-amber-500" />
      <p className="flex-1 text-slate-800">{n.texto}{n.autor && <span className="ml-1 text-xs text-slate-500">— {n.autor}</span>}</p>
      {puede && <button onClick={alBorrar} className="text-slate-400 hover:text-slate-900" aria-label="Borrar comentario"><X className="size-4" /></button>}
    </div>
  )
}

function ModalNota({ rid, destino, alCerrar, alHecho }: { rid: string; destino: Destino; alCerrar: () => void; alHecho: (r: Ruta) => void }) {
  const [texto, setTexto] = useState(destino.quitar ? 'Ya se consiguió por aparte' : '')
  const [cargando, setCargando] = useState(false)
  const guardar = async () => {
    setCargando(true)
    try {
      const { titulo: _t, ...cuerpo } = destino
      alHecho(await api<Ruta>(`/requerimientos/${rid}/ruta/notas`, { cuerpo: { ...cuerpo, texto } }))
      toast.success(destino.quitar ? 'Marcado: ya no va' : 'Comentario agregado a la ruta y al PDF')
      alCerrar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  return (
    <Modal abierto alCerrar={alCerrar} titulo={destino.titulo} pie={<>
      <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      <Boton variante={destino.quitar ? 'peligro' : 'primario'} cargando={cargando} disabled={!destino.quitar && !texto.trim()} onClick={guardar}>
        {destino.quitar ? 'Marcar «ya no va»' : 'Guardar comentario'}
      </Boton>
    </>}>
      <textarea className="entrada min-h-24" autoFocus value={texto} maxLength={500} onChange={(e) => setTexto(e.target.value)}
        placeholder={destino.quitar ? 'Motivo (opcional)' : 'Ej.: pedir factura a nombre de UPARSISTEM; si no hay, traer la marca equivalente'} />
      <p className="mt-2 text-xs text-slate-500">Sale en la ruta, en el PDF y en el texto para WhatsApp de quien va a comprar.</p>
    </Modal>
  )
}
