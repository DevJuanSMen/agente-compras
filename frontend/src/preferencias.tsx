// Preferencias del navegador: razon social activa y modo claro/oscuro.
import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

export type EmpresaId = 'uparsistem' | 'uparsistemas'
export type Tema = 'oscuro' | 'claro'

export const EMPRESAS: { id: EmpresaId; nombre: string; corto: string }[] = [
  { id: 'uparsistem', nombre: 'UPARSISTEM SAS', corto: 'UPARSISTEM' },
  { id: 'uparsistemas', nombre: 'UPARSISTEMAS SAS', corto: 'UPARSISTEMAS' },
]

const CLAVE_EMPRESA = 'compras_empresa'
const CLAVE_TEMA = 'compras_tema'

function leer(clave: string): string | null {
  try {
    return localStorage.getItem(clave)
  } catch {
    return null
  }
}

function escribir(clave: string, valor: string) {
  try {
    localStorage.setItem(clave, valor)
  } catch {
    /* modo privado */
  }
}

/** La lee api.ts en cada peticion (cabecera X-Empresa). */
export function empresaGuardada(): EmpresaId {
  return leer(CLAVE_EMPRESA) === 'uparsistemas' ? 'uparsistemas' : 'uparsistem'
}

export function temaGuardado(): Tema {
  return leer(CLAVE_TEMA) === 'claro' ? 'claro' : 'oscuro'
}

/** Se llama antes de pintar para que no parpadee el tema. */
export function aplicarTema(tema: Tema) {
  document.documentElement.classList.toggle('claro', tema === 'claro')
}

export function nombreEmpresa(id?: string | null): string {
  return EMPRESAS.find((e) => e.id === id)?.nombre ?? EMPRESAS[0].nombre
}

interface Preferencias {
  empresa: EmpresaId
  cambiarEmpresa: (e: EmpresaId) => void
  tema: Tema
  cambiarTema: (t: Tema) => void
}

const Contexto = createContext<Preferencias | null>(null)

export function ProveedorPreferencias({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [empresa, setEmpresa] = useState<EmpresaId>(empresaGuardada)
  const [tema, setTema] = useState<Tema>(temaGuardado)

  const cambiarEmpresa = useCallback((e: EmpresaId) => {
    escribir(CLAVE_EMPRESA, e)
    setEmpresa(e)
    // Todo lo cargado era de la otra razon social.
    qc.removeQueries()
  }, [qc])

  const cambiarTema = useCallback((t: Tema) => {
    escribir(CLAVE_TEMA, t)
    aplicarTema(t)
    setTema(t)
  }, [])

  return <Contexto.Provider value={{ empresa, cambiarEmpresa, tema, cambiarTema }}>{children}</Contexto.Provider>
}

export function usePreferencias(): Preferencias {
  const c = useContext(Contexto)
  if (!c) throw new Error('usePreferencias fuera de ProveedorPreferencias')
  return c
}
