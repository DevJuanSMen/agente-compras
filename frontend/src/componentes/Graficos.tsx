// Graficos simples en SVG/CSS, sin dependencias externas (coherente con la
// filosofia del repo de no sumar paquetes).
import { pesos } from '../util'

/** Lista de barras horizontales para rankings (gasto por programa, proveedor…). */
export function BarrasHorizontales({ datos, vacio = 'Sin datos todavía' }: {
  datos: { nombre: string; total: number; ordenes?: number }[]
  vacio?: string
}) {
  if (!datos.length) return <p className="py-6 text-center text-sm text-slate-500">{vacio}</p>
  const max = Math.max(...datos.map((d) => d.total), 1)
  return (
    <ul className="space-y-2.5">
      {datos.map((d, i) => (
        <li key={i}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="truncate text-slate-700">{d.nombre}</span>
            <span className="titulo shrink-0 font-semibold text-slate-950">{pesos(d.total)}{d.ordenes != null && <span className="ml-1 text-[11px] font-normal text-slate-400">· {d.ordenes} OC</span>}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-gradient-to-r from-marca-400 to-marca-600" style={{ width: `${Math.max(2, (d.total / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Barras verticales por mes (gasto en el tiempo). */
export function BarrasMensuales({ datos }: { datos: { mes: string; total: number }[] }) {
  if (!datos.length) return <p className="py-6 text-center text-sm text-slate-500">Aún no hay compras registradas</p>
  const max = Math.max(...datos.map((d) => d.total), 1)
  const etiquetaMes = (m: string) => {
    const [a, mm] = m.split('-')
    return `${['', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(mm)]} ${a.slice(2)}`
  }
  return (
    <div className="flex items-end gap-2" style={{ height: 160 }}>
      {datos.map((d, i) => (
        <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${etiquetaMes(d.mes)}: ${pesos(d.total)}`}>
          <span className="text-[9px] text-slate-400">{d.total ? pesos(d.total) : ''}</span>
          <div className="w-full rounded-t-md bg-gradient-to-t from-marca-500 to-marca-300" style={{ height: `${Math.max(2, (d.total / max) * 120)}px` }} />
          <span className="text-[10px] text-slate-500">{etiquetaMes(d.mes)}</span>
        </div>
      ))}
    </div>
  )
}
