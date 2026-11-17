import { CheckCircle2, FileText, Pencil, RefreshCw, ScrollText, Upload, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { api, urlDescarga } from '../api'
import type { DatosRut, Proveedor, ResponsabilidadRut } from '../tipos'
import { fecha } from '../util'
import { Aviso, Boton, Campo, Etiqueta, Modal, Tarjeta, Vacio } from './ui'

const CAMPOS: { k: keyof DatosRut; t: string }[] = [
  { k: 'razon_social', t: 'Razón social / nombre' }, { k: 'nombre_comercial', t: 'Nombre comercial' },
  { k: 'tipo_contribuyente', t: 'Tipo de contribuyente' }, { k: 'sigla', t: 'Sigla' },
  { k: 'direccion', t: 'Dirección principal' }, { k: 'ciudad', t: 'Ciudad / municipio' },
  { k: 'departamento', t: 'Departamento' }, { k: 'pais', t: 'País' },
  { k: 'email', t: 'Correo electrónico' }, { k: 'telefono', t: 'Teléfono' },
  { k: 'actividad_principal', t: 'Actividad principal (CIIU)' }, { k: 'fecha_documento', t: 'Fecha del documento' },
  { k: 'numero_formulario', t: 'Número de formulario' },
]

function Bandera({ si, texto, no }: { si: boolean | null; texto: string; no?: string }) {
  if (si === null) return <Etiqueta>{texto}: no indica</Etiqueta>
  return si ? <Etiqueta color="violeta">{texto}</Etiqueta> : <Etiqueta>{no ?? `No ${texto.toLowerCase()}`}</Etiqueta>
}

/** Sección con lo que el agente leyó del RUT del proveedor. */
export function InfoRut({ proveedor, rut, tieneRut, alCambiar }: {
  proveedor: Proveedor; rut: DatosRut | null; tieneRut: boolean; alCambiar: () => void
}) {
  const [ocupado, setOcupado] = useState('')
  const [modal, setModal] = useState<'' | 'corregir' | 'aplicar'>('')
  const releer = async () => {
    setOcupado('leer')
    try {
      await api(`/proveedores/${proveedor.id}/rut/leer`, { metodo: 'POST' })
      toast.success('RUT leído de nuevo')
      alCambiar()
    } catch (e) { toast.error((e as Error).message) } finally { setOcupado('') }
  }

  return (
    <Tarjeta titulo="Información del RUT" icono={<ScrollText className="size-4" />} acciones={rut && !rut.error ? <>
      <a href={urlDescarga(`/proveedores/${proveedor.id}/documentos/rut`)} target="_blank" rel="noreferrer"><Boton tamano="sm" variante="fantasma" icono={<FileText className="size-3.5" />}>Ver PDF</Boton></a>
      <Boton tamano="sm" variante="secundario" icono={<Pencil className="size-3.5" />} onClick={() => setModal('corregir')}>Corregir</Boton>
      <Boton tamano="sm" variante="secundario" icono={<Upload className="size-3.5" />} onClick={() => setModal('aplicar')}>Pasar a la ficha</Boton>
    </> : undefined}>
      {!tieneRut ? (
        <Vacio titulo="Sin RUT">Cargue el RUT en PDF en <b>Documentos</b>. El agente saca el NIT, la dirección, la actividad económica y las responsabilidades fiscales (si es autorretenedor, responsable de IVA, régimen simple…). El PDF queda guardado para validar en cualquier momento.</Vacio>
      ) : !rut ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">El RUT está cargado pero aún no se ha leído.
          <Boton tamano="sm" icono={<RefreshCw className="size-3.5" />} cargando={ocupado === 'leer'} onClick={releer}>Leer RUT</Boton></div>
      ) : rut.error ? (
        <Aviso tipo="error" className="flex flex-wrap items-center gap-2"><span className="flex-1">{rut.error}</span>
          <Boton tamano="sm" variante="secundario" icono={<RefreshCw className="size-3.5" />} cargando={ocupado === 'leer'} onClick={releer}>Reintentar</Boton></Aviso>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <Bandera si={rut.autorretenedor} texto="Autorretenedor" />
            <Bandera si={rut.responsable_iva} texto="Responsable de IVA" no="No responsable de IVA" />
            {rut.regimen_simple && <Etiqueta color="violeta">Régimen Simple (SIMPLE)</Etiqueta>}
            {rut.gran_contribuyente && <Etiqueta color="azul">Gran contribuyente</Etiqueta>}
            {rut.agente_retencion_iva && <Etiqueta color="azul">Agente de retención en IVA</Etiqueta>}
            {rut.facturador_electronico && <Etiqueta color="verde">Facturador electrónico</Etiqueta>}
            {rut.obligado_contabilidad && <Etiqueta>Obligado a llevar contabilidad</Etiqueta>}
          </div>
          <p className="text-xs text-slate-500">
            {rut.revisado
              ? <span className="inline-flex items-center gap-1 text-marca-700"><CheckCircle2 className="size-3.5" /> Revisado por {rut.revisado_por} el {fecha(rut.revisado_en, true)}</span>
              : <>Leído por el agente el {fecha(rut.extraido_en, true)} ({rut.metodo === 'texto' ? 'del texto del PDF' : 'con IA'}). Revíselo contra el PDF y corrija lo que haga falta.</>}
            {' '}<button className="text-marca-700 hover:underline disabled:opacity-50" disabled={ocupado === 'leer'} onClick={releer}>{ocupado === 'leer' ? 'Leyendo…' : 'Volver a leer'}</button>
          </p>
          {rut.diferencias.map((d) => <Aviso key={d} tipo="alerta">{d}</Aviso>)}
          {rut.avisos.map((d) => <Aviso key={d} tipo="info">{d}</Aviso>)}

          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-slate-500">NIT</dt><dd className="font-medium">{rut.nit ? `${rut.nit}${rut.dv ? `-${rut.dv}` : ''}` : '—'}</dd></div>
            {CAMPOS.filter((c) => rut[c.k]).map((c) => (
              <div key={c.k} className="min-w-0"><dt className="text-xs text-slate-500">{c.t}</dt><dd className="break-words">{String(rut[c.k])}</dd></div>
            ))}
            {rut.actividades_secundarias.length > 0 && <div><dt className="text-xs text-slate-500">Otras actividades (CIIU)</dt><dd>{rut.actividades_secundarias.join(', ')}</dd></div>}
          </dl>

          <div>
            <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Responsabilidades, calidades y atributos (casilla 53)</h4>
            {rut.responsabilidades.length ? (
              <ul className="grid gap-1 text-sm sm:grid-cols-2">
                {rut.responsabilidades.map((r) => (
                  <li key={r.codigo} className="flex gap-2"><span className="w-7 shrink-0 font-mono text-xs leading-5 text-marca-700">{r.codigo}</span><span>{r.nombre || r.descripcion}</span></li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">No se encontraron. Agréguelas con Corregir.</p>}
          </div>
        </div>
      )}
      {rut && !rut.error && modal === 'corregir' && <ModalCorregir proveedorId={proveedor.id} rut={rut} alCerrar={() => setModal('')} alHecho={alCambiar} />}
      {rut && !rut.error && modal === 'aplicar' && <ModalAplicar proveedor={proveedor} rut={rut} alCerrar={() => setModal('')} alHecho={alCambiar} />}
    </Tarjeta>
  )
}

function ModalCorregir({ proveedorId, rut, alCerrar, alHecho }: { proveedorId: number; rut: DatosRut; alCerrar: () => void; alHecho: () => void }) {
  const [d, setD] = useState({ ...rut })
  const [resp, setResp] = useState<ResponsabilidadRut[]>(rut.responsabilidades)
  const [nuevo, setNuevo] = useState('')
  const [cargando, setCargando] = useState(false)
  const guardar = async () => {
    setCargando(true)
    try {
      const cuerpo: Record<string, unknown> = { nit: d.nit, dv: d.dv, actividades_secundarias: d.actividades_secundarias, responsabilidades: resp }
      for (const c of CAMPOS) cuerpo[c.k] = d[c.k] ?? ''
      await api(`/proveedores/${proveedorId}/rut`, { metodo: 'PUT', cuerpo })
      toast.success('Datos del RUT guardados')
      alHecho(); alCerrar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  const disponibles = Object.entries(rut.codigos).filter(([c]) => !resp.some((r) => r.codigo === c))
  return (
    <Modal abierto alCerrar={alCerrar} titulo="Corregir datos del RUT" ancho="max-w-3xl" pie={<>
      <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      <Boton cargando={cargando} onClick={guardar}>Guardar como revisado</Boton>
    </>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo etiqueta="NIT (sin DV)"><input className="entrada" value={d.nit} onChange={(e) => setD({ ...d, nit: e.target.value })} /></Campo>
          <Campo etiqueta="DV"><input className="entrada" value={d.dv} maxLength={1} onChange={(e) => setD({ ...d, dv: e.target.value })} /></Campo>
          {CAMPOS.map((c) => (
            <Campo key={c.k} etiqueta={c.t}><input className="entrada" value={String(d[c.k] ?? '')} onChange={(e) => setD({ ...d, [c.k]: e.target.value })} /></Campo>
          ))}
          <Campo etiqueta="Otras actividades (CIIU, separadas por coma)" className="sm:col-span-3">
            <input className="entrada" value={d.actividades_secundarias.join(', ')} onChange={(e) => setD({ ...d, actividades_secundarias: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
          </Campo>
        </div>
        <div>
          <span className="etiqueta">Responsabilidades (casilla 53)</span>
          <ul className="mb-2 grid gap-1 text-sm sm:grid-cols-2">
            {resp.map((r) => (
              <li key={r.codigo} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1">
                <span className="font-mono text-xs text-marca-700">{r.codigo}</span><span className="flex-1">{rut.codigos[r.codigo] || r.descripcion}</span>
                <button aria-label={`Quitar ${r.codigo}`} onClick={() => setResp(resp.filter((x) => x.codigo !== r.codigo))} className="text-slate-400 hover:text-red-500"><X className="size-3.5" /></button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <select className="entrada" value={nuevo} onChange={(e) => setNuevo(e.target.value)} aria-label="Responsabilidad para agregar">
              <option value="">Agregar responsabilidad…</option>
              {disponibles.map(([c, t]) => <option key={c} value={c}>{c} - {t}</option>)}
            </select>
            <Boton variante="secundario" disabled={!nuevo} onClick={() => { setResp([...resp, { codigo: nuevo, descripcion: rut.codigos[nuevo] }].sort((a, b) => a.codigo.localeCompare(b.codigo))); setNuevo('') }}>Agregar</Boton>
          </div>
          <p className="mt-1 text-xs text-slate-500">15 = autorretenedor · 47 = régimen simple · 48 = responsable de IVA · 49 = no responsable de IVA. Con estos códigos el agente decide las retenciones y el IVA por defecto de las órdenes.</p>
        </div>
      </div>
    </Modal>
  )
}

function ModalAplicar({ proveedor, rut, alCerrar, alHecho }: { proveedor: Proveedor; rut: DatosRut; alCerrar: () => void; alHecho: () => void }) {
  const filas = [
    { k: 'nit', t: 'NIT', ficha: proveedor.nit, rut: rut.nit ? `${rut.nit}${rut.dv ? `-${rut.dv}` : ''}` : '' },
    { k: 'nombre', t: 'Nombre', ficha: proveedor.nombre, rut: rut.razon_social },
    { k: 'direccion', t: 'Dirección', ficha: proveedor.direccion, rut: rut.direccion },
    { k: 'ciudad', t: 'Ciudad', ficha: proveedor.ciudad, rut: rut.ciudad },
    { k: 'telefono', t: 'Teléfono', ficha: proveedor.telefono, rut: rut.telefono },
    { k: 'email', t: 'Correo', ficha: proveedor.email, rut: rut.email },
  ].filter((f) => f.rut)
  const [campos, setCampos] = useState<string[]>(filas.filter((f) => !f.ficha).map((f) => f.k))
  const [cargando, setCargando] = useState(false)
  const aplicar = async () => {
    setCargando(true)
    try {
      const r = await api<{ cambios: string[] }>(`/proveedores/${proveedor.id}/rut/aplicar`, { cuerpo: { campos } })
      toast.success(r.cambios.length ? `Ficha actualizada (${r.cambios.length} dato(s))` : 'No había nada que cambiar')
      alHecho(); alCerrar()
    } catch (e) { toast.error((e as Error).message) } finally { setCargando(false) }
  }
  return (
    <Modal abierto alCerrar={alCerrar} titulo="Pasar datos del RUT a la ficha" ancho="max-w-2xl" pie={<>
      <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      <Boton cargando={cargando} disabled={!campos.length} onClick={aplicar}>Actualizar ficha</Boton>
    </>}>
      <p className="mb-3 text-sm text-slate-600">Elija qué datos de la ficha se reemplazan por los del RUT. El NIT cambia también el de las órdenes nuevas.</p>
      <table className="tabla">
        <thead><tr><th className="w-8" /><th>Dato</th><th>En la ficha</th><th>En el RUT</th></tr></thead>
        <tbody>{filas.map((f) => (
          <tr key={f.k}>
            <td><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={campos.includes(f.k)} aria-label={f.t}
              onChange={(e) => setCampos(e.target.checked ? [...campos, f.k] : campos.filter((x) => x !== f.k))} /></td>
            <td className="font-medium">{f.t}</td>
            <td className="text-slate-500">{f.ficha || '—'}</td>
            <td className={f.ficha && f.ficha.replace(/\W/g, '').toLowerCase() !== f.rut.replace(/\W/g, '').toLowerCase() ? 'font-medium text-amber-700' : ''}>{f.rut}</td>
          </tr>
        ))}</tbody>
      </table>
    </Modal>
  )
}
