import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Brain, Download, ExternalLink, Search, Store, Trash2, Wand2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { api } from '../api'
import { Aviso, Boton, Cargando, Cifra, EncabezadoPagina, Etiqueta, Tarjeta, Vacio, ZonaArchivo } from '../componentes/ui'
import type { FilaMemoria, Sugerencia } from '../tipos'
import { fecha, pesos } from '../util'

interface DatosMemoria { total: number; filas: FilaMemoria[]; top_proveedores: { nombre: string; compras: number }[] }
interface Informe {
  archivo: string; leidas?: number; nuevas?: number; omitidas?: number; error?: string
  proveedores_creados?: string[]; rubros?: { proveedor: string; rubros: string[] }[]
}

const ORIGEN: Record<FilaMemoria['origen'], { texto: string; color: 'verde' | 'azul' | 'violeta' }> = {
  historico: { texto: 'Histórico', color: 'azul' },
  compra: { texto: 'Compra aprobada', color: 'verde' },
  manual: { texto: 'Manual', color: 'violeta' },
}

export function Memoria() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [buscado, setBuscado] = useState('')
  const { data } = useQuery({ queryKey: ['memoria', buscado], queryFn: () => api<DatosMemoria>(`/memoria?q=${encodeURIComponent(buscado)}`) })
  const [informes, setInformes] = useState<Informe[]>([])

  const importar = useMutation({
    mutationFn: (archivos: File[]) => {
      const f = new FormData()
      archivos.forEach((a) => f.append('archivos', a))
      return api<{ informes: Informe[] }>('/memoria/importar', { formulario: f })
    },
    onSuccess: (r) => {
      setInformes(r.informes)
      qc.invalidateQueries({ queryKey: ['memoria'] })
      const nuevas = r.informes.reduce((s, i) => s + (i.nuevas ?? 0), 0)
      toast.success(`El agente aprendió ${nuevas} compra(s)`)
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const borrar = useMutation({
    mutationFn: (id: number) => api(`/memoria/${id}`, { metodo: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['memoria'] }),
  })

  return (
    <>
      <EncabezadoPagina antetitulo="Lo que el agente sabe" titulo="Memoria del agente"
        subtitulo="Dónde se ha comprado cada cosa. El agente la consulta antes de cotizar: va primero al proveedor habitual y solo cambia si encuentra algo claramente más barato. Cada orden aprobada se suma sola." />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="min-w-0 space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <Cifra acento etiqueta="Compras recordadas" icono={<Brain className="size-4" />} valor={data?.total.toLocaleString('es-CO') ?? '—'} />
            <Cifra etiqueta="Proveedores distintos" icono={<Store className="size-4" />} valor={data?.top_proveedores.length ?? '—'}
                   detalle={data && data.top_proveedores.length >= 12 ? 'más de 12' : undefined} />
          </div>
          <Tarjeta titulo="Enseñarle compras viejas" icono={<Wand2 className="size-4" />}
            acciones={<a href="/api/memoria/plantilla.xlsx"><Boton tamano="sm" variante="secundario" icono={<Download className="size-3.5" />}>Plantilla</Boton></a>}>
            <ZonaArchivo multiple aceptar=".xlsx,.xlsm,.csv,.pdf,.docx" cargando={importar.isPending} alElegir={(f) => importar.mutate(f)}
              texto={<>Suelte aquí el paquete de compras viejas — <span className="text-marca-600 underline">varios archivos a la vez</span></>}
              ayuda="Informe de Siigo «Compras por producto por proveedor», Excel o CSV con columnas de descripción y proveedor, u órdenes y facturas en PDF (las lee la IA). Se guardan en la razón social activa, salvo que el informe diga otra." />
            {informes.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-sm">
                {informes.map((i) => (
                  <li key={i.archivo} className="rounded-lg bg-slate-50 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{i.archivo}</span>
                      {i.error ? <Etiqueta color="rojo">{i.error}</Etiqueta>
                        : <span className="text-xs text-slate-600"><b className="text-marca-600">{i.nuevas}</b> nuevas · {i.omitidas} repetidas</span>}
                    </div>
                    {!!i.proveedores_creados?.length && (
                      <p className="mt-1 text-xs text-slate-600"><b>Proveedores nuevos (con el NIT del archivo):</b> {i.proveedores_creados.join(', ')}</p>
                    )}
                    {!!i.rubros?.length && (
                      <details className="mt-1 text-xs text-slate-600">
                        <summary className="cursor-pointer select-none font-medium">Qué vende cada proveedor ({i.rubros.length} actualizados)</summary>
                        <ul className="mt-1 space-y-0.5">
                          {i.rubros.map((x) => <li key={x.proveedor}>{x.proveedor}: {x.rubros.join(', ')}</li>)}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Tarjeta>
          <Probar />
          {data && data.top_proveedores.length > 0 && (
            <Tarjeta titulo="Proveedores más usados" icono={<Store className="size-4" />}>
              <ul className="space-y-2.5">
                {data.top_proveedores.map((p) => (
                  <li key={p.nombre} className="text-sm">
                    <div className="flex justify-between"><span className="truncate text-slate-800">{p.nombre}</span><span className="text-slate-500">{p.compras}</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-gradient-to-r from-[#8dc63f] to-[#2dd4bf]" style={{ width: `${(p.compras / data.top_proveedores[0].compras) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </Tarjeta>
          )}
        </div>

        <Tarjeta titulo="Registro" sinPadding acciones={
          <form onSubmit={(e) => { e.preventDefault(); setBuscado(q) }} className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
            <input className="entrada h-8 w-56 py-1 pl-8 text-xs" placeholder="Buscar ítem, proveedor o programa" value={q} onChange={(e) => setQ(e.target.value)} />
          </form>}>
          {!data ? <Cargando /> : data.filas.length === 0 ? (
            <Vacio icono={<Brain className="size-6" />} titulo={buscado ? 'Sin resultados' : 'La memoria está vacía'}>
              {buscado ? 'Pruebe con otra palabra.' : 'Suba el histórico de compras para que el agente sepa dónde se compra cada cosa.'}
            </Vacio>
          ) : (
            <ul className="max-h-[78vh] divide-y divide-slate-100 overflow-y-auto">
              {data.filas.map((m) => (
                <li key={m.id} className="group flex items-start gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-900">{m.descripcion}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-medium text-marca-700">{m.proveedor_nombre}</span>
                      {m.programa && <span>· {m.programa}</span>}
                      {m.fecha && <span>· {fecha(m.fecha)}</span>}
                      {m.referencia && <span>· {m.referencia}</span>}
                      <Etiqueta color={ORIGEN[m.origen].color}>{ORIGEN[m.origen].texto}</Etiqueta>
                      {m.fuente && <Etiqueta color="verde">tienda en línea</Etiqueta>}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="titulo text-sm font-semibold text-slate-950">{pesos(m.precio_unitario)}</p>
                    <p className="text-[11px] text-slate-500">por {m.unidad.toLowerCase()}</p>
                  </div>
                  <div className="flex flex-col gap-1 opacity-0 transition group-hover:opacity-100">
                    {m.url && <a href={m.url} target="_blank" rel="noreferrer" className="rounded p-1 text-slate-400 hover:text-slate-900" aria-label="Abrir"><ExternalLink className="size-3.5" /></a>}
                    <button onClick={() => borrar.mutate(m.id)} className="rounded p-1 text-slate-400 hover:text-red-700" aria-label="Olvidar"><Trash2 className="size-3.5" /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>
    </>
  )
}

function Probar() {
  const [texto, setTexto] = useState('')
  const consultar = useMutation({
    mutationFn: (t: string) => api<{ sugerencia: Sugerencia | null }>(`/memoria/consultar?descripcion=${encodeURIComponent(t)}`),
  })
  const s = consultar.data?.sugerencia
  return (
    <Tarjeta titulo="Pregúntele al agente" icono={<Brain className="size-4" />}>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) consultar.mutate(texto.trim()) }}>
        <input className="entrada" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="¿Dónde compro… refrigerante verde 1 galón?" />
        <Boton type="submit" cargando={consultar.isPending}>Preguntar</Boton>
      </form>
      {consultar.isSuccess && (
        s ? (
          <div className="mt-3 rounded-xl border border-marca-200 bg-marca-50 p-4 animate-aparecer">
            <p className="text-sm text-slate-800">Lo compraría en <b className="text-marca-800">{s.proveedor_nombre}</b>.</p>
            <p className="mt-1 text-xs text-slate-500">
              {s.veces} compra(s) parecida(s) · la última {s.fecha ? fecha(s.fecha) : 'sin fecha'}{s.precio_unitario ? ` a ${pesos(s.precio_unitario)}` : ''} · coincidencia {Math.round(s.similitud * 100)}%
            </p>
            <p className="mt-1 text-xs text-slate-500">Recordado como: «{s.descripcion}»</p>
            {s.alternativas.length > 0 && <p className="mt-1 text-xs text-slate-500">También se ha comprado en: {s.alternativas.join(', ')}</p>}
          </div>
        ) : <Aviso className="mt-3">No lo recuerdo: lo buscaría en las tiendas que mejor cubren ese tipo de producto.</Aviso>
      )}
    </Tarjeta>
  )
}
