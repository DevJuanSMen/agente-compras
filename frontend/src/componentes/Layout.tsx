import { useQuery } from '@tanstack/react-query'
import {
  BarChart3, BookOpenCheck, Boxes, Brain, Building2, ClipboardCheck, ClipboardList, Contact, GraduationCap, History,
  LayoutDashboard, LogOut, Menu, Moon, Receipt, Settings, ShoppingCart, Sun, UserRound, Users, X,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api'
import simbolo from '../assets/simbolo.png'
import { useSesion } from '../auth'
import { EMPRESAS, usePreferencias, type EmpresaId } from '../preferencias'
import type { Rol } from '../tipos'
import { NOMBRE_ROL } from '../util'
import { Notificaciones } from './Notificaciones'

interface Enlace { a: string; texto: string; icono: ReactNode; roles?: Rol[] }
interface Grupo { titulo: string; enlaces: Enlace[] }

const GRUPOS: Grupo[] = [
  {
    titulo: 'Agente', enlaces: [
      { a: '/', texto: 'Inicio', icono: <LayoutDashboard className="size-[18px]" /> },
      { a: '/requerimientos', texto: 'Requerimientos', icono: <ClipboardList className="size-[18px]" /> },
      { a: '/reportes', texto: 'Reportes', icono: <BarChart3 className="size-[18px]" />, roles: ['financiera', 'revisor'] },
      { a: '/memoria', texto: 'Memoria del agente', icono: <Brain className="size-[18px]" />, roles: ['financiera'] },
    ],
  },
  {
    titulo: 'Académico', enlaces: [
      { a: '/clases', texto: 'Clases', icono: <BookOpenCheck className="size-[18px]" />, roles: ['financiera', 'revisor'] },
      { a: '/validaciones', texto: 'Validaciones', icono: <ClipboardCheck className="size-[18px]" />, roles: ['financiera', 'revisor'] },
      { a: '/academico', texto: 'Programas y asignaturas', icono: <GraduationCap className="size-[18px]" />, roles: ['financiera', 'revisor'] },
      { a: '/docentes', texto: 'Docentes', icono: <Contact className="size-[18px]" />, roles: ['financiera', 'revisor'] },
      { a: '/catalogo', texto: 'Catálogo e inventario', icono: <Boxes className="size-[18px]" />, roles: ['financiera', 'revisor'] },
    ],
  },
  {
    titulo: 'Financiera', enlaces: [
      { a: '/ordenes', texto: 'Órdenes de compra', icono: <ShoppingCart className="size-[18px]" />, roles: ['financiera'] },
      { a: '/historico', texto: 'Histórico de productos', icono: <History className="size-[18px]" />, roles: ['financiera'] },
      { a: '/facturas', texto: 'Facturas', icono: <Receipt className="size-[18px]" />, roles: ['financiera'] },
      { a: '/proveedores', texto: 'Proveedores', icono: <Building2 className="size-[18px]" />, roles: ['financiera'] },
    ],
  },
  {
    titulo: 'Sistema', enlaces: [
      { a: '/usuarios', texto: 'Usuarios', icono: <Users className="size-[18px]" />, roles: ['admin'] },
      { a: '/configuracion', texto: 'Configuración', icono: <Settings className="size-[18px]" />, roles: ['admin'] },
    ],
  },
]

interface Salud { trabajador_activo: boolean; estudio_en_proceso: number | null; en_cola: number; ia: string[]; navegador: boolean }

export function Layout() {
  const { usuario, salir, tiene } = useSesion()
  const { empresa } = usePreferencias()
  const [menu, setMenu] = useState(false)
  const navegar = useNavigate()

  const nav = (
    <nav className="flex flex-col gap-5 px-3 py-2">
      {GRUPOS.map((g) => {
        const visibles = g.enlaces.filter((e) => !e.roles || tiene(...e.roles))
        if (!visibles.length) return null
        return (
          <div key={g.titulo}>
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-600">{g.titulo}</p>
            <div className="flex flex-col gap-0.5">
              {visibles.map((e) => (
                <NavLink key={e.a} to={e.a} end={e.a === '/'} onClick={() => setMenu(false)}
                  className={({ isActive }) => `group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition
                    ${isActive ? 'bg-marca-100 font-semibold text-slate-950 shadow-[inset_0_0_0_1px_rgb(141_198_63/25%)]' : 'text-slate-900 hover:bg-slate-100 hover:text-slate-950'}`}>
                  {({ isActive }) => (<>
                    {isActive && <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-marca-500 shadow-[0_0_12px_#8dc63f]" />}
                    <span className={isActive ? 'text-marca-500' : 'text-slate-700 group-hover:text-slate-900'}>{e.icono}</span>
                    {e.texto}
                  </>)}
                </NavLink>
              ))}
            </div>
          </div>
        )
      })}
    </nav>
  )

  const lateral = (
    <>
      <Marca />
      <SelectorEmpresa alCambiar={() => setMenu(false)} />
      {nav}
      <div className="mt-auto space-y-3 p-3">
        <EstadoAgente />
        <PieUsuario />
      </div>
    </>
  )

  return (
    <div className="flex min-h-screen">
      <FondoVivo />
      <aside className="sticky top-0 lateral hidden h-screen w-64 shrink-0 flex-col overflow-y-auto border-r border-slate-200 backdrop-blur-xl lg:flex">
        {lateral}
      </aside>

      {menu && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setMenu(false)}>
          <aside className="lateral-movil flex h-full w-72 animate-aparecer flex-col overflow-y-auto border-r border-slate-200 bg-panel-solido" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setMenu(false)} className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Cerrar menú"><X className="size-5" /></button>
            {lateral}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-100 bg-fondo/60 px-4 backdrop-blur-xl sm:px-6">
          <button className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMenu(true)} aria-label="Menú"><Menu className="size-5" /></button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900">Hola, {usuario?.nombre.split(' ')[0]} 👋</p>
            <p className="truncate text-xs text-slate-600">{usuario?.roles.map((r) => NOMBRE_ROL[r]).join(' · ')}</p>
          </div>
          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset sm:px-3 sm:text-xs
            ${empresa === 'uparsistemas' ? 'bg-sky-100 text-sky-800 ring-sky-200' : 'bg-marca-100 text-marca-800 ring-marca-200'}`}
            title="Razón social con la que está trabajando">
            <Building2 className="size-3.5" />
            <span className="hidden sm:inline">{EMPRESAS.find((e) => e.id === empresa)?.nombre}</span>
            <span className="sm:hidden">{EMPRESAS.find((e) => e.id === empresa)?.corto}</span>
          </span>
          <BotonTema />
          <Notificaciones />
          <button onClick={() => { salir(); navegar('/entrar') }} title="Cerrar sesión"
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><LogOut className="size-5" /></button>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-6 lg:px-8">
          {/* Al cambiar de razon social se vuelve a montar la pagina con los datos de la otra. */}
          <div key={empresa}><Outlet /></div>
        </main>
      </div>
    </div>
  )
}

export function FondoVivo() {
  return (
    <div className="fondo-vivo" aria-hidden>
      <div className="aurora a1" /><div className="aurora a2" /><div className="aurora a3" />
      <div className="rejilla" />
    </div>
  )
}

function Marca() {
  return (
    <div className="flex items-center gap-3 px-5 pb-4 pt-5">
      <div className="relative grid size-11 place-items-center rounded-2xl border border-slate-200 bg-gradient-to-br from-marca-100 to-transparent">
        <img src={simbolo} alt="" className="size-8 object-contain" />
        <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-marca-500 shadow-[0_0_10px_#8dc63f]" />
      </div>
      <div className="leading-tight">
        <div className="titulo text-[17px] font-semibold"><span className="degradado">Agente</span> <span className="text-slate-950">Compras</span></div>
        <div className="text-[11px] text-slate-600">UPARSISTEM · v2</div>
      </div>
    </div>
  )
}

function SelectorEmpresa({ alCambiar }: { alCambiar: () => void }) {
  const { empresa, cambiarEmpresa } = usePreferencias()
  const navegar = useNavigate()
  const { pathname } = useLocation()
  const elegir = (e: EmpresaId) => {
    if (e === empresa) return
    cambiarEmpresa(e)
    alCambiar()
    // Un detalle (requerimiento, orden) es de la otra razon social: se vuelve a la lista.
    const partes = pathname.split('/').filter(Boolean)
    if (partes.length > 1 && !['clases', 'proveedores'].includes(partes[0])) navegar(`/${partes[0]}`)
  }
  return (
    <div className="mx-3 mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-2">
      <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-600">
        <Building2 className="size-3" /> Razón social
      </p>
      <div className="grid gap-1" role="radiogroup" aria-label="Razón social">
        {EMPRESAS.map((e) => {
          const activa = e.id === empresa
          const color = e.id === 'uparsistemas'
            ? 'bg-sky-100 text-slate-950 ring-sky-300 shadow-[inset_3px_0_0_var(--color-sky-500)]'
            : 'bg-marca-100 text-slate-950 ring-marca-300 shadow-[inset_3px_0_0_var(--color-marca-500)]'
          return (
            <button key={e.id} role="radio" aria-checked={activa} onClick={() => elegir(e.id)}
              className={`flex items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition
                ${activa ? `${color} ring-1 ring-inset` : 'text-slate-800 hover:bg-slate-100'}`}>
              {e.nombre}
              <span className={`size-2 rounded-full ${activa ? (e.id === 'uparsistemas' ? 'bg-sky-500' : 'bg-marca-500') : 'bg-slate-300'}`} />
            </button>
          )
        })}
      </div>
    </div>
  )
}

function BotonTema() {
  const { tema, cambiarTema } = usePreferencias()
  const claro = tema === 'claro'
  return (
    <button onClick={() => cambiarTema(claro ? 'oscuro' : 'claro')} title={claro ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
      aria-label={claro ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
      className="rounded-xl p-2 text-slate-700 hover:bg-slate-100 hover:text-slate-950">
      {claro ? <Moon className="size-5" /> : <Sun className="size-5" />}
    </button>
  )
}

function EstadoAgente() {
  const { data } = useQuery({ queryKey: ['salud'], queryFn: () => api<Salud>('/salud'), refetchInterval: 8000 })
  const trabajando = !!data?.estudio_en_proceso
  const ok = data?.trabajador_activo && (data?.ia?.length ?? 0) > 0
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex items-center gap-2 text-xs font-medium text-slate-800">
        <span className={`size-2 rounded-full ${!data ? 'bg-slate-400' : trabajando ? 'latido bg-amber-500 shadow-[0_0_10px_#f5b634]' : ok ? 'bg-marca-500 shadow-[0_0_10px_#8dc63f]' : 'bg-red-500'}`} />
        {!data ? 'Conectando…' : trabajando ? 'El agente está cotizando' : ok ? 'Agente en línea' : 'Agente sin IA'}
      </div>
      {data && (
        <p className="mt-1 text-[11px] leading-snug text-slate-500">
          {data.en_cola ? `${data.en_cola} en cola · ` : ''}IA: {data.ia.join(', ') || 'ninguna'}{data.navegador ? ' · navegador listo' : ''}
        </p>
      )}
    </div>
  )
}

function PieUsuario() {
  const { usuario } = useSesion()
  return (
    <NavLink to="/cuenta" className="flex items-center gap-2.5 rounded-xl p-2 text-xs text-slate-500 transition hover:bg-slate-100">
      <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-marca-200 to-sky-200 text-slate-900"><UserRound className="size-4" /></span>
      <span className="min-w-0">
        <span className="block truncate font-medium text-slate-800">{usuario?.nombre}</span>
        <span className="block truncate">{usuario?.email}</span>
      </span>
    </NavLink>
  )
}
