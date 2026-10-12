import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Copy, ExternalLink, FileDown, Globe, MapPin, Phone, Route as IconoRuta, ShoppingBag } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api, urlDescarga } from '../api'
import { Aviso, Boton, Cargando, EncabezadoPagina, Insignia, Vacio } from '../componentes/ui'
import type { Ruta } from '../tipos'
import { pesos } from '../util'

export function RutaCompra() {
  const { id } = useParams()
  const { data } = useQuery({ queryKey: ['ruta', id], queryFn: () => api<Ruta>(`/requerimientos/${id}/ruta`) })
  if (!data) return <Cargando />

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(data.texto)
      toast.success('Copiado: péguelo en WhatsApp a quien va a comprar')
    } catch {
      toast.error('No se pudo copiar')
    }
  }

  return (
    <>
      <Link to={`/requerimientos/${id}`} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> {data.requerimiento}</Link>
      <EncabezadoPagina antetitulo="Para quien va a comprar" titulo="Ruta de compra"
        subtitulo={<>{data.destino} · {data.paradas.length} parada(s) · total <b className="text-slate-900">{pesos(data.total)}</b></>}
        acciones={data.paradas.length > 0 && <>
          <Boton variante="secundario" icono={<Copy className="size-4" />} onClick={copiar}>Copiar para WhatsApp</Boton>
          <a href={urlDescarga(`/requerimientos/${id}/documentos/ruta.pdf`)} target="_blank" rel="noreferrer"><Boton icono={<FileDown className="size-4" />}>PDF</Boton></a>
        </>} />

      {!data.paradas.length ? (
        <div className="vidrio"><Vacio icono={<IconoRuta className="size-6" />} titulo="Todavía no hay ruta">Cuando el agente genere las órdenes de compra aparecerá aquí a dónde ir y qué comprar.</Vacio></div>
      ) : (<>
        {!data.listo && <Aviso tipo="alerta" className="mb-5">Hay órdenes pendientes de aprobación de financiera: no salga a comprar esas paradas todavía.</Aviso>}
        <ol className="relative space-y-5 border-l-2 border-dashed border-slate-200 pl-8 sm:ml-4">
          {data.paradas.map((p, n) => (
            <li key={p.orden_id} className="relative animate-aparecer" style={{ animationDelay: `${n * 80}ms` }}>
              <span className="titulo absolute -left-[49px] top-4 grid size-9 place-items-center rounded-full bg-gradient-to-br from-[#a3d65a] to-[#2dd4bf] text-sm font-bold text-[#07110a] shadow-[0_0_20px_rgb(141_198_63/45%)]">{n + 1}</span>
              <div className="vidrio overflow-hidden">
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
                    </div>
                  </div>
                  <div className="text-right">
                    <Insignia estado={p.estado} texto={p.aprobada ? 'Aprobada' : 'Por aprobar'} />
                    <Link to={`/ordenes/${p.orden_id}`} className="mt-1 block text-xs text-slate-500 hover:text-slate-900">{p.orden}</Link>
                  </div>
                </header>
                <ul className="divide-y divide-slate-100">
                  {p.lineas.map((l, i) => (
                    <li key={i} className="flex items-center gap-3 px-5 py-3">
                      {l.imagen ? <img src={l.imagen} alt="" className="size-11 shrink-0 rounded-lg bg-white object-contain p-0.5" />
                        : <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400"><ShoppingBag className="size-5" /></span>}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-900"><b className="titulo text-marca-600">{l.cantidad.toLocaleString('es-CO')} ×</b> {l.producto}</p>
                        <p className="text-xs text-slate-500">{pesos(l.precio)} c/u{l.metodo === 'historico' ? ' · precio de la última compra, confirmarlo' : ''}</p>
                      </div>
                      <span className="titulo whitespace-nowrap text-sm font-semibold text-slate-950">{pesos(l.total)}</span>
                      {l.url && <a href={l.url} target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900" aria-label="Abrir producto"><ExternalLink className="size-4" /></a>}
                    </li>
                  ))}
                </ul>
                <footer className="flex items-center justify-between bg-slate-50 px-5 py-3 text-sm">
                  <span className="text-slate-500">Total en esta parada</span>
                  <span className="titulo text-base font-semibold text-slate-950">{pesos(p.total_bruto)}</span>
                </footer>
              </div>
            </li>
          ))}
        </ol>
      </>)}
    </>
  )
}
