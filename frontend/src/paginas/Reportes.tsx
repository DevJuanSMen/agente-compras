import { useQuery } from '@tanstack/react-query'
import { BarChart3, Building2, ClipboardCheck, GraduationCap, Package, ShoppingCart, Wallet } from 'lucide-react'
import { api } from '../api'
import { usePreferencias } from '../preferencias'
import { BarrasHorizontales, BarrasMensuales } from '../componentes/Graficos'
import { Cargando, Cifra, EncabezadoPagina, Tarjeta } from '../componentes/ui'
import type { Reportes as DatosReportes } from '../tipos'
import { pesos } from '../util'

export function Reportes() {
  const { empresa } = usePreferencias()
  const { data } = useQuery({ queryKey: ['reportes', empresa], queryFn: () => api<DatosReportes>('/reportes') })
  if (!data) return <Cargando />
  const k = data.kpis
  return (
    <>
      <EncabezadoPagina antetitulo="Para decisiones" titulo="Reportes"
        subtitulo="Gasto por programa, asignatura, clase y proveedor; compras en el tiempo y estado de las validaciones." />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Cifra etiqueta="Gasto comprado" valor={pesos(k.gasto_total)} icono={<Wallet className="size-5" />} acento detalle={`${k.ordenes} órdenes`} />
        <Cifra etiqueta="Programas con gasto" valor={k.programas} icono={<GraduationCap className="size-5" />} />
        <Cifra etiqueta="Clases con gasto" valor={k.clases_con_gasto} icono={<BarChart3 className="size-5" />} />
        <Cifra etiqueta="Proveedores" valor={k.proveedores} icono={<Building2 className="size-5" />} detalle={`${k.memoria} en memoria`} />
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Cifra etiqueta="Propuestas en preparación" valor={data.validaciones.preparando} icono={<ClipboardCheck className="size-5" />} />
        <Cifra etiqueta="En validación del docente" valor={data.validaciones.en_validacion} icono={<ClipboardCheck className="size-5" />} />
        <Cifra etiqueta="Validadas (por aprobar)" valor={data.validaciones.validado} icono={<ClipboardCheck className="size-5" />} acento />
      </div>

      <Tarjeta titulo="Compras por mes" icono={<ShoppingCart className="size-4" />} className="mb-5">
        <BarrasMensuales datos={data.por_mes} />
      </Tarjeta>

      <div className="grid gap-5 lg:grid-cols-2">
        <Tarjeta titulo="Gasto por programa" icono={<GraduationCap className="size-4" />}>
          <BarrasHorizontales datos={data.por_programa} vacio="Vincule programas a los requerimientos para ver esto" />
        </Tarjeta>
        <Tarjeta titulo="Gasto por asignatura" icono={<GraduationCap className="size-4" />}>
          <BarrasHorizontales datos={data.por_asignatura} />
        </Tarjeta>
        <Tarjeta titulo="Gasto por clase" icono={<BarChart3 className="size-4" />}>
          <BarrasHorizontales datos={data.por_clase} />
        </Tarjeta>
        <Tarjeta titulo="Top proveedores" icono={<Building2 className="size-4" />}>
          <BarrasHorizontales datos={data.por_proveedor} />
        </Tarjeta>
        <Tarjeta titulo="Gasto por tipo de necesidad" icono={<Package className="size-4" />} className="lg:col-span-2">
          <BarrasHorizontales datos={data.por_tipo} />
        </Tarjeta>
      </div>
    </>
  )
}
