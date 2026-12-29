import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Plus, Save, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api } from '../api'
import { Aviso, Boton, Campo, Cargando, EncabezadoPagina, Tarjeta } from '../componentes/ui'
import type { Catalogos, ConceptoRetencion } from '../tipos'

type Config = {
  empresa: Record<string, string>
  flujo: { verificacion_area: boolean; horas_validez_precio: number; tolerancia_precio_pct: number; autonomo: boolean; elegir_solo: boolean; margen_preferido_pct: number; umbral_habitual_pct: number }
  academico: { periodo_actual: string; saludo: string }
  impuestos: { iva_pct: number; retefuente_pct: number; reteica_x_mil: number; base_minima_retencion: number; iva_defecto_pct: number }
  retenciones: ConceptoRetencion[]
  consecutivos: Record<string, string | number>
  empresas: { uparsistemas: Record<string, string> }
  consecutivos_uparsistemas: Record<string, string | number>
  estudio: { fuentes_por_defecto: string[]; auto_fuentes: boolean; peso_precio: number; verificar_top: number; usar_navegador: boolean }
  firmas: Record<string, string>
  areas: string[]
  laboratorios: string[]
  tipos: string[]
  unidades: string[]
}

interface Salud { version: string; trabajador_activo: boolean; en_cola: number; ia: string[]; navegador: boolean; correo: boolean }

export function Configuracion() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({ queryKey: ['configuracion'], queryFn: () => api<Config>('/configuracion') })
  const { data: salud } = useQuery({ queryKey: ['salud'], queryFn: () => api<Salud>('/salud'), refetchInterval: 15_000 })
  const { data: cat } = useQuery({ queryKey: ['catalogos'], queryFn: () => api<Catalogos>('/catalogos'), staleTime: 300_000 })
  const [c, setC] = useState<Config | null>(null)
  useEffect(() => { if (data) setC(structuredClone(data)) }, [data])
  if (isLoading || !c) return <Cargando />

  const guardar = async (clave: keyof Config) => {
    try {
      await api(`/configuracion/${clave}`, { metodo: 'PUT', cuerpo: c[clave] })
      toast.success('Configuración guardada')
      qc.invalidateQueries({ queryKey: ['configuracion'] })
      qc.invalidateQueries({ queryKey: ['catalogos'] })
    } catch (e) { toast.error((e as Error).message) }
  }
  const set = <K extends keyof Config>(clave: K, valor: Config[K]) => setC({ ...c, [clave]: valor })
  const pie = (clave: keyof Config) => <div className="mt-4 flex justify-end"><Boton tamano="sm" icono={<Save className="size-3.5" />} onClick={() => guardar(clave)}>Guardar</Boton></div>

  return (
    <>
      <EncabezadoPagina titulo="Configuración" subtitulo="Parámetros del proceso de compras" />
      {salud && (
        <Tarjeta className="mb-5" titulo={<span className="flex items-center gap-2"><Activity className="size-4" /> Estado del sistema · v{salud.version}</span>}>
          <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
            <Estado ok={salud.trabajador_activo}>Agente en segundo plano {salud.en_cola ? `(${salud.en_cola} en cola)` : ''}</Estado>
            <Estado ok={salud.ia.length > 0}>IA: {salud.ia.join(', ') || 'sin clave configurada'}</Estado>
            <Estado ok={salud.navegador}>Navegador para verificar precios</Estado>
            <Estado ok={salud.correo}>Correo {salud.correo ? 'configurado' : 'no configurado (solo avisos en la app)'}</Estado>
          </div>
        </Tarjeta>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Tarjeta titulo="Autonomía del agente">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-[#8dc63f]" checked={c.flujo.elegir_solo}
              onChange={(e) => set('flujo', { ...c.flujo, elegir_solo: e.target.checked })} />
            <span><b>Elegir y generar las órdenes solo</b> al terminar de cotizar, con la opción recomendada de cada ítem.
              Apagado (recomendado): el agente deja su recomendación y financiera elige, por ejemplo un proveedor con convenio.</span>
          </label>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Recomendar un proveedor preferido (convenio) si no cuesta más de (%)"
              ayuda="Ej. 20: un proveedor con pago a cuotas que cueste hasta 20 % más se recomienda por encima del más barato">
              <input type="number" className="entrada" value={c.flujo.margen_preferido_pct} onChange={(e) => set('flujo', { ...c.flujo, margen_preferido_pct: Number(e.target.value) })} />
            </Campo>
            <Campo etiqueta="Preferir al proveedor habitual salvo que otro sea más barato por más de (%)"
              ayuda="Ej. 15: si el habitual cuesta 15 % más que la mejor opción verificada, el agente cambia de proveedor">
              <input type="number" className="entrada" value={c.flujo.umbral_habitual_pct} onChange={(e) => set('flujo', { ...c.flujo, umbral_habitual_pct: Number(e.target.value) })} />
            </Campo>
            <Campo etiqueta="Validez de un precio verificado (horas)" ayuda="Al aprobar el pago, si el precio es más viejo se re-verifica en la tienda">
              <input type="number" className="entrada" value={c.flujo.horas_validez_precio} onChange={(e) => set('flujo', { ...c.flujo, horas_validez_precio: Number(e.target.value) })} />
            </Campo>
            <Campo etiqueta="Tolerancia de cambio de precio (%)">
              <input type="number" step="0.1" className="entrada" value={c.flujo.tolerancia_precio_pct} onChange={(e) => set('flujo', { ...c.flujo, tolerancia_precio_pct: Number(e.target.value) })} />
            </Campo>
          </div>
          {pie('flujo')}
        </Tarjeta>

        <Tarjeta titulo="Periodo académico y conversación">
          <div className="grid gap-3">
            <Campo etiqueta="Periodo actual" ayuda="Con este periodo se abren los semestres de cada clase">
              <input className="entrada" value={c.academico.periodo_actual} onChange={(e) => set('academico', { ...c.academico, periodo_actual: e.target.value })} />
            </Campo>
            <Campo etiqueta="Saludo del agente al profesor" ayuda="{profesor} se reemplaza por el nombre">
              <input className="entrada" value={c.academico.saludo} onChange={(e) => set('academico', { ...c.academico, saludo: e.target.value })} />
            </Campo>
          </div>
          {pie('academico')}
        </Tarjeta>

        <Tarjeta titulo="IVA de las órdenes">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="IVA con que se discrimina cada línea (%)" ayuda="Los precios de tienda ya lo traen: se separa la base. Financiera ajusta la tarifa por línea (0, 5 o 19 %).">
              <input type="number" step="0.1" className="entrada" value={c.impuestos.iva_defecto_pct ?? 19} onChange={(e) => set('impuestos', { ...c.impuestos, iva_defecto_pct: Number(e.target.value) })} />
            </Campo>
          </div>
          <Aviso tipo="info" className="mt-3">Si el RUT del proveedor dice «no responsable de IVA», sus líneas van sin IVA.</Aviso>
          {pie('impuestos')}
        </Tarjeta>

        <TarjetaRetenciones lista={c.retenciones} alCambiar={(v) => set('retenciones', v)} alGuardar={() => guardar('retenciones')} />

        <Tarjeta titulo="Agente de estudio de mercado">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta={`Peso del precio vs. calidad: ${Math.round(c.estudio.peso_precio * 100)}% / ${Math.round((1 - c.estudio.peso_precio) * 100)}%`}
              ayuda="Cuánto pesa el precio por unidad frente a la calidad (relevancia, calificaciones, confiabilidad)">
              <input type="range" min={0.3} max={0.9} step={0.05} className="w-full accent-marca-600" value={c.estudio.peso_precio} onChange={(e) => set('estudio', { ...c.estudio, peso_precio: Number(e.target.value) })} />
            </Campo>
            <Campo etiqueta="Precios a verificar por ítem" ayuda="Se confirman en la tienda las mejor puntuadas y las más baratas">
              <input type="number" min={2} max={15} className="entrada" value={c.estudio.verificar_top} onChange={(e) => set('estudio', { ...c.estudio, verificar_top: Number(e.target.value) })} />
            </Campo>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-marca-600" checked={c.estudio.auto_fuentes} onChange={(e) => set('estudio', { ...c.estudio, auto_fuentes: e.target.checked })} /> Agregar automáticamente las tiendas que mejor cubren cada rubro</label>
          <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-marca-600" checked={c.estudio.usar_navegador} onChange={(e) => set('estudio', { ...c.estudio, usar_navegador: e.target.checked })} /> Usar navegador real para páginas que arman el precio con JavaScript</label>
          <div className="mt-3">
            <span className="etiqueta">Tiendas que siempre se consultan</span>
            <div className="flex flex-wrap gap-1.5">
              {cat?.fuentes.filter((f) => f.tipo !== 'web').map((f) => {
                const on = c.estudio.fuentes_por_defecto.includes(f.clave)
                return <button key={f.clave} onClick={() => set('estudio', { ...c.estudio, fuentes_por_defecto: on ? c.estudio.fuentes_por_defecto.filter((x) => x !== f.clave) : [...c.estudio.fuentes_por_defecto, f.clave] })}
                  className={`rounded-full px-2.5 py-1 text-xs ${on ? 'pildora-activa' : 'bg-slate-100 text-slate-700'}`}>{f.nombre}</button>
              })}
            </div>
          </div>
          {pie('estudio')}
        </Tarjeta>

        <Tarjeta titulo="Datos de la empresa (encabezado de documentos)">
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(c.empresa).map(([k, v]) => (
              <Campo key={k} etiqueta={k.replace('_', ' ')}><input className="entrada" value={v} onChange={(e) => set('empresa', { ...c.empresa, [k]: e.target.value })} /></Campo>
            ))}
          </div>
          {pie('empresa')}
        </Tarjeta>

        <Tarjeta titulo="Consecutivos · UPARSISTEM SAS">
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(c.consecutivos).map(([k, v]) => (
              <Campo key={k} etiqueta={k.replace(/_/g, ' ')}>
                <input className="entrada" value={v} onChange={(e) => set('consecutivos', { ...c.consecutivos, [k]: k.endsWith('siguiente') ? Number(e.target.value) : e.target.value })} />
              </Campo>
            ))}
          </div>
          {pie('consecutivos')}
        </Tarjeta>

        <Tarjeta titulo="Segunda razón social · UPARSISTEMAS SAS">
          <p className="mb-3 text-sm text-slate-600">
            Comparte usuarios, clases, proveedores, dirección y teléfono con UPARSISTEM; solo cambian el nombre y el NIT
            del encabezado. Mientras el NIT esté vacío, los documentos dicen «por definir».
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(c.empresas?.uparsistemas ?? { nombre: 'UPARSISTEMAS SAS', nit: '' }).map(([k, v]) => (
              <Campo key={k} etiqueta={k.replace('_', ' ')}>
                <input className="entrada" value={v} placeholder={k === 'nit' ? 'p. ej. 901.xxx.xxx-x' : ''}
                  onChange={(e) => set('empresas', { ...c.empresas, uparsistemas: { ...(c.empresas?.uparsistemas ?? {}), [k]: e.target.value } })} />
              </Campo>
            ))}
          </div>
          {pie('empresas')}
          <h3 className="mb-2 mt-5 text-sm font-semibold text-slate-800">Consecutivos de UPARSISTEMAS</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(c.consecutivos_uparsistemas ?? {}).map(([k, v]) => (
              <Campo key={k} etiqueta={k.replace(/_/g, ' ')}>
                <input className="entrada" value={v} onChange={(e) => set('consecutivos_uparsistemas', { ...c.consecutivos_uparsistemas, [k]: k.endsWith('siguiente') ? Number(e.target.value) : e.target.value })} />
              </Campo>
            ))}
          </div>
          {pie('consecutivos_uparsistemas')}
        </Tarjeta>

        <Tarjeta titulo="Firmas del cuadro comparativo">
          <div className="grid gap-3">
            {Object.entries(c.firmas).map(([k, v]) => (
              <Campo key={k} etiqueta={k.replace('_', ' ')}><input className="entrada" value={v} onChange={(e) => set('firmas', { ...c.firmas, [k]: e.target.value })} /></Campo>
            ))}
          </div>
          {pie('firmas')}
        </Tarjeta>

        {(['areas', 'laboratorios', 'tipos', 'unidades'] as const).map((k) => (
          <Tarjeta key={k} titulo={{ areas: 'Áreas / sedes', laboratorios: 'Programas y laboratorios', tipos: 'Tipos de necesidad', unidades: 'Unidades' }[k]}>
            <textarea className="entrada font-mono text-xs" rows={8} value={c[k].join('\n')} onChange={(e) => set(k, e.target.value.split('\n'))} />
            <p className="mt-1 text-xs text-slate-500">Uno por línea.</p>
            <div className="mt-4 flex justify-end"><Boton tamano="sm" icono={<Save className="size-3.5" />} onClick={async () => {
              const limpio = c[k].map((x) => x.trim()).filter(Boolean)
              setC({ ...c, [k]: limpio })
              try { await api(`/configuracion/${k}`, { metodo: 'PUT', cuerpo: limpio }); toast.success('Guardado'); qc.invalidateQueries({ queryKey: ['catalogos'] }) }
              catch (e) { toast.error((e as Error).message) }
            }}>Guardar</Boton></div>
          </Tarjeta>
        ))}
      </div>
    </>
  )
}

function Estado({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
      <span className={`size-2.5 shrink-0 rounded-full ${ok ? 'bg-emerald-500' : 'bg-amber-500'}`} />{children}
    </div>
  )
}

const TIPOS_RET = { renta: 'Retefuente (renta)', iva: 'ReteIVA (sobre el IVA)', ica: 'ReteICA', otra: 'Otra' }

function TarjetaRetenciones({ lista, alCambiar, alGuardar }: { lista: ConceptoRetencion[]; alCambiar: (v: ConceptoRetencion[]) => void; alGuardar: () => void }) {
  const set = (i: number, c: Partial<ConceptoRetencion>) => alCambiar(lista.map((r, j) => (j === i ? { ...r, ...c } : r)))
  return (
    <Tarjeta titulo="Retenciones (lista libre)" className="lg:col-span-2">
      <p className="mb-3 text-sm text-slate-600">Los conceptos que se pueden aplicar en compras o servicios. En cada orden financiera elige cuáles aplican, con qué tarifa y a qué líneas.
        Los marcados «por defecto» se agregan solos a las órdenes nuevas, en las líneas de su tipo. A un proveedor autorretenedor o del régimen simple (según su RUT) no se le aplica la retefuente.</p>
      <div className="overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Nombre</th><th>Tipo</th><th>Tarifa</th><th>Unidad</th><th>Base mínima $</th><th>Aplica a</th><th>Por defecto</th><th /></tr></thead>
          <tbody>
            {lista.map((r, i) => (
              <tr key={i}>
                <td><input className="entrada min-w-56" value={r.nombre} onChange={(e) => set(i, { nombre: e.target.value })} /></td>
                <td><select className="entrada" value={r.tipo} onChange={(e) => set(i, { tipo: e.target.value as ConceptoRetencion['tipo'] })}>
                  {Object.entries(TIPOS_RET).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></td>
                <td><input type="number" step="any" min={0} className="entrada w-20" value={r.tarifa} onChange={(e) => set(i, { tarifa: Number(e.target.value) })} /></td>
                <td><select className="entrada w-24" value={r.unidad} onChange={(e) => set(i, { unidad: e.target.value as ConceptoRetencion['unidad'] })}><option value="pct">%</option><option value="x_mil">‰ x mil</option></select></td>
                <td><input type="number" min={0} className="entrada w-28" value={r.base_minima} onChange={(e) => set(i, { base_minima: Number(e.target.value) })} /></td>
                <td><select className="entrada w-28" value={r.aplica_a} onChange={(e) => set(i, { aplica_a: e.target.value as ConceptoRetencion['aplica_a'] })}>
                  <option value="bienes">Bienes</option><option value="servicios">Servicios</option><option value="todos">Todo</option></select></td>
                <td className="text-center"><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={r.por_defecto} aria-label="Por defecto" onChange={(e) => set(i, { por_defecto: e.target.checked })} /></td>
                <td><button className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Quitar ${r.nombre}`} onClick={() => alCambiar(lista.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Boton tamano="sm" variante="secundario" icono={<Plus className="size-3.5" />}
          onClick={() => alCambiar([...lista, { id: '', nombre: 'Nueva retención', tipo: 'renta', tarifa: 0, unidad: 'pct', base_minima: 0, aplica_a: 'todos', por_defecto: false }])}>Agregar concepto</Boton>
        <Boton tamano="sm" icono={<Save className="size-3.5" />} onClick={alGuardar}>Guardar</Boton>
      </div>
      <Aviso tipo="alerta" className="mt-3">Confirme las tarifas y bases mínimas con contabilidad (cambian con la UVT de cada año).</Aviso>
    </Tarjeta>
  )
}
