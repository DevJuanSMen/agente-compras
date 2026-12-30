import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Toaster } from 'sonner'
import { ProveedorSesion, useSesion } from './auth'
import { aplicarTema, ProveedorPreferencias, temaGuardado, usePreferencias } from './preferencias'
import { Layout } from './componentes/Layout'
import { Cargando } from './componentes/ui'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import './index.css'
import { Academico } from './paginas/Academico'
import { Catalogo } from './paginas/Catalogo'
import { Clases } from './paginas/Clases'
import { CotizarProveedor } from './paginas/CotizarProveedor'
import { Docentes } from './paginas/Docentes'
import { Configuracion } from './paginas/Configuracion'
import { Cuenta } from './paginas/Cuenta'
import { DetalleClase } from './paginas/DetalleClase'
import { DetalleOrden } from './paginas/DetalleOrden'
import { DetalleRequerimiento } from './paginas/DetalleRequerimiento'
import { Entrar } from './paginas/Entrar'
import { Facturas } from './paginas/Facturas'
import { FichaProveedor } from './paginas/FichaProveedor'
import { FormRequerimiento } from './paginas/FormRequerimiento'
import { Historico } from './paginas/Historico'
import { Memoria } from './paginas/Memoria'
import { Ordenes } from './paginas/Ordenes'
import { Proveedores } from './paginas/Proveedores'
import { Reportes } from './paginas/Reportes'
import { Requerimientos } from './paginas/Requerimientos'
import { RutaCompra } from './paginas/RutaCompra'
import { Tablero } from './paginas/Tablero'
import { Usuarios } from './paginas/Usuarios'
import { ValidarCurso } from './paginas/ValidarCurso'
import { Validaciones } from './paginas/Validaciones'

aplicarTema(temaGuardado())

function Avisos() {
  const { tema } = usePreferencias()
  return <Toaster position="top-right" theme={tema === 'claro' ? 'light' : 'dark'} richColors closeButton />
}

const clienteConsultas = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 5_000 } },
})

function Protegida({ children }: { children: ReactNode }) {
  const { usuario, cargando } = useSesion()
  const ubicacion = useLocation()
  if (cargando) return <Cargando />
  if (!usuario) return <Navigate to="/entrar" replace state={{ desde: ubicacion.pathname + ubicacion.search }} />
  if (usuario.debe_cambiar_clave) return <Cuenta obligatoria />
  return <>{children}</>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={clienteConsultas}>
      <ProveedorPreferencias>
      <BrowserRouter>
        <ProveedorSesion>
          <Routes>
            <Route path="/entrar" element={<Entrar />} />
            <Route path="/cotizar/:token" element={<CotizarProveedor />} />
            <Route path="/validar/:token" element={<ValidarCurso />} />
            <Route element={<Protegida><Layout /></Protegida>}>
              <Route index element={<Tablero />} />
              <Route path="requerimientos" element={<Requerimientos />} />
              <Route path="requerimientos/nuevo" element={<FormRequerimiento />} />
              <Route path="requerimientos/:id" element={<DetalleRequerimiento />} />
              <Route path="requerimientos/:id/editar" element={<FormRequerimiento />} />
              <Route path="requerimientos/:id/ruta" element={<RutaCompra />} />
              <Route path="clases" element={<Clases />} />
              <Route path="clases/:id" element={<DetalleClase />} />
              <Route path="validaciones" element={<Validaciones />} />
              <Route path="academico" element={<Academico />} />
              <Route path="docentes" element={<Docentes />} />
              <Route path="catalogo" element={<Catalogo />} />
              <Route path="reportes" element={<Reportes />} />
              <Route path="memoria" element={<Memoria />} />
              <Route path="ordenes" element={<Ordenes />} />
              <Route path="ordenes/:id" element={<DetalleOrden />} />
              <Route path="historico" element={<Historico />} />
              <Route path="facturas" element={<Facturas />} />
              <Route path="proveedores" element={<Proveedores />} />
              <Route path="proveedores/:id" element={<FichaProveedor />} />
              <Route path="usuarios" element={<Usuarios />} />
              <Route path="configuracion" element={<Configuracion />} />
              <Route path="cuenta" element={<Cuenta />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
          <Avisos />
        </ProveedorSesion>
      </BrowserRouter>
      </ProveedorPreferencias>
    </QueryClientProvider>
  </StrictMode>,
)
