import { Loader2, X } from 'lucide-react'
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { COLOR_ESTADO } from '../util'

type Variante = 'primario' | 'secundario' | 'peligro' | 'fantasma' | 'exito'

const VARIANTES: Record<Variante, string> = {
  primario: 'bg-gradient-to-br from-[#b5e07a] via-[#8dc63f] to-[#3fbf9f] text-[#07110a] font-semibold shadow-[0_8px_24px_-10px_rgb(141_198_63/70%)] hover:brightness-110',
  secundario: 'bg-slate-100 text-slate-800 border border-slate-200 hover:bg-slate-200',
  peligro: 'bg-red-100 text-red-800 border border-red-200 hover:bg-red-200',
  fantasma: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  exito: 'bg-gradient-to-br from-[#6ee7b7] to-[#34d399] text-[#04140d] font-semibold shadow-[0_8px_24px_-10px_rgb(52_211_153/70%)] hover:brightness-110',
}

export function Boton({
  variante = 'primario', cargando, icono, children, className = '', tamano = 'md', ...resto
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: Variante; cargando?: boolean; icono?: ReactNode; tamano?: 'sm' | 'md' | 'lg'
}) {
  const t = { sm: 'px-2.5 py-1.5 text-xs rounded-lg', md: 'px-3.5 py-2 text-sm rounded-xl', lg: 'px-5 py-3 text-[15px] rounded-xl' }[tamano]
  return (
    <button
      {...resto}
      disabled={resto.disabled || cargando}
      className={`inline-flex items-center justify-center gap-1.5 font-medium transition active:scale-[.98]
        disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100 ${t} ${VARIANTES[variante]} ${className}`}
    >
      {cargando ? <Loader2 className="size-4 animate-spin" /> : icono}
      {children}
    </button>
  )
}

export function Tarjeta({ titulo, acciones, children, className = '', sinPadding, icono }: {
  titulo?: ReactNode; acciones?: ReactNode; children: ReactNode; className?: string; sinPadding?: boolean; icono?: ReactNode
}) {
  return (
    <section className={`vidrio animate-aparecer ${className}`}>
      {(titulo || acciones) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
            {icono && <span className="text-marca-500">{icono}</span>}{titulo}
          </h2>
          <div className="flex flex-wrap items-center gap-2">{acciones}</div>
        </header>
      )}
      <div className={sinPadding ? '' : 'p-5'}>{children}</div>
    </section>
  )
}

export function Insignia({ estado, texto }: { estado: string; texto?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset
      ${COLOR_ESTADO[estado] ?? 'bg-slate-100 text-slate-700 ring-slate-200'}`}>
      <span className="size-1.5 rounded-full bg-current opacity-80" />
      {texto ?? estado}
    </span>
  )
}

export function Etiqueta({ children, color = 'slate' }: { children: ReactNode; color?: 'slate' | 'verde' | 'ambar' | 'rojo' | 'azul' | 'violeta' }) {
  const c = {
    slate: 'bg-slate-100 text-slate-700', verde: 'bg-marca-100 text-marca-800', ambar: 'bg-amber-100 text-amber-800',
    rojo: 'bg-red-100 text-red-800', azul: 'bg-sky-100 text-sky-800', violeta: 'bg-violet-100 text-violet-800',
  }[color]
  return <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${c}`}>{children}</span>
}

export function Campo({ etiqueta, children, ayuda, className = '' }: {
  etiqueta: string; children: ReactNode; ayuda?: string; className?: string
}) {
  return (
    <label className={`block ${className}`}>
      <span className="etiqueta">{etiqueta}</span>
      {children}
      {ayuda && <span className="mt-1 block text-xs text-slate-500">{ayuda}</span>}
    </label>
  )
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
      <Loader2 className="size-5 animate-spin text-marca-500" /> {texto}
    </div>
  )
}

export function Vacio({ titulo, children, icono }: { titulo: string; children?: ReactNode; icono?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      {icono && <div className="mb-1 grid size-14 place-items-center rounded-2xl bg-marca-50 text-marca-500 ring-1 ring-marca-100">{icono}</div>}
      <p className="font-medium text-slate-800">{titulo}</p>
      {children && <div className="max-w-md text-sm text-slate-500">{children}</div>}
    </div>
  )
}

export function Modal({ abierto, alCerrar, titulo, children, pie, ancho = 'max-w-lg' }: {
  abierto: boolean; alCerrar: () => void; titulo: string; children: ReactNode; pie?: ReactNode; ancho?: string
}) {
  useEffect(() => {
    if (!abierto) return
    const f = (e: KeyboardEvent) => e.key === 'Escape' && alCerrar()
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [abierto, alCerrar])
  if (!abierto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm sm:items-center"
         onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      <div className={`w-full min-w-0 ${ancho} animate-aparecer rounded-2xl border border-slate-200 bg-panel-solido shadow-2xl`}>
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h3 className="font-semibold text-slate-900">{titulo}</h3>
          <button onClick={alCerrar} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar">
            <X className="size-5" />
          </button>
        </header>
        <div className="px-5 py-4">{children}</div>
        {pie && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-3">{pie}</footer>}
      </div>
    </div>
  )
}

export function Pestanas<T extends string>({ valor, opciones, alCambiar }: {
  valor: T; opciones: { valor: T; texto: ReactNode }[]; alCambiar: (v: T) => void
}) {
  return (
    <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full border border-slate-200 bg-slate-50 p-1">
      {opciones.map((o) => (
        <button key={o.valor} onClick={() => alCambiar(o.valor)}
          className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition
            ${valor === o.valor ? 'pildora-activa' : 'text-slate-500 hover:text-slate-900'}`}>
          {o.texto}
        </button>
      ))}
    </div>
  )
}

export function Aviso({ tipo = 'info', children, className = '' }: {
  tipo?: 'info' | 'alerta' | 'error' | 'exito'; children: ReactNode; className?: string
}) {
  const c = {
    info: 'bg-sky-50 border-sky-200 text-sky-900', alerta: 'bg-amber-100 border-amber-300 text-amber-900 font-medium shadow-[inset_3px_0_0_var(--color-amber-500)]',
    error: 'bg-red-50 border-red-200 text-red-900', exito: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  }[tipo]
  return <div className={`rounded-xl border px-3.5 py-2.5 text-sm ${c} ${className}`}>{children}</div>
}

export function BarraProgreso({ valor }: { valor: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div className="h-full rounded-full bg-gradient-to-r from-[#8dc63f] to-[#2dd4bf] shadow-[0_0_12px_rgb(141_198_63/60%)] transition-all duration-700"
           style={{ width: `${Math.max(3, Math.min(100, valor))}%` }} />
    </div>
  )
}

export function EncabezadoPagina({ titulo, subtitulo, acciones, antetitulo }: {
  titulo: ReactNode; subtitulo?: ReactNode; acciones?: ReactNode; antetitulo?: ReactNode
}) {
  return (
    <div className="mb-6 flex animate-aparecer flex-wrap items-end justify-between gap-3">
      <div>
        {antetitulo && <p className="mb-1 text-xs font-semibold uppercase tracking-[.14em] text-marca-600">{antetitulo}</p>}
        <h1 className="text-[26px] font-semibold leading-tight text-slate-950 sm:text-3xl">{titulo}</h1>
        {subtitulo && <p className="mt-1 max-w-2xl text-sm text-slate-500">{subtitulo}</p>}
      </div>
      {acciones && <div className="flex flex-wrap gap-2">{acciones}</div>}
    </div>
  )
}

/** Cifra grande con etiqueta, para los tableros. */
export function Cifra({ etiqueta, valor, detalle, icono, acento = false }: {
  etiqueta: string; valor: ReactNode; detalle?: ReactNode; icono?: ReactNode; acento?: boolean
}) {
  return (
    <div className={`vidrio animate-aparecer p-4 ${acento ? 'borde-degradado' : ''}`}>
      <div className="flex items-center justify-between text-xs font-medium text-slate-500">
        {etiqueta}
        {icono && <span className="grid size-8 place-items-center rounded-xl bg-marca-50 text-marca-500 ring-1 ring-marca-100">{icono}</span>}
      </div>
      <div className={`titulo mt-2 text-2xl font-semibold ${acento ? 'degradado' : 'text-slate-950'}`}>{valor}</div>
      {detalle && <div className="mt-0.5 text-xs text-slate-500">{detalle}</div>}
    </div>
  )
}

/** Zona para soltar archivos. */
export function ZonaArchivo({ alElegir, aceptar, texto, ayuda, cargando, multiple }: {
  alElegir: (f: File[]) => void; aceptar: string; texto: ReactNode; ayuda?: ReactNode; cargando?: boolean; multiple?: boolean
}) {
  return (
    <label
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); if (!cargando && e.dataTransfer.files.length) alElegir(Array.from(e.dataTransfer.files)) }}
      className={`group relative flex cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed
        border-marca-200 bg-marca-50 px-6 py-8 text-center transition hover:border-marca-500 hover:bg-marca-100
        ${cargando ? 'pointer-events-none' : ''}`}>
      {cargando && <div className="brillo-carga absolute inset-0" />}
      <input type="file" className="hidden" accept={aceptar} multiple={multiple}
             onChange={(e) => { if (e.target.files?.length) alElegir(Array.from(e.target.files)); e.target.value = '' }} />
      <div className="text-sm font-medium text-slate-900">{cargando ? <span className="inline-flex items-center gap-2"><Loader2 className="size-4 animate-spin text-marca-500" /> El agente está leyendo el documento…</span> : texto}</div>
      {ayuda && !cargando && <div className="text-xs text-slate-500">{ayuda}</div>}
    </label>
  )
}
