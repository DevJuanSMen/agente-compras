import { ArrowRight, BookOpenCheck, Brain, MessageCircle, Route } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import logo from '../assets/logo-transparente.png'
import { useSesion } from '../auth'
import { FondoVivo } from '../componentes/Layout'
import { Aviso, Boton, Campo } from '../componentes/ui'

const PASOS = [
  { icono: <BookOpenCheck className="size-4" />, titulo: 'Lee las guías de clase', texto: 'Saca los materiales y los calcula por estudiante.' },
  { icono: <MessageCircle className="size-4" />, titulo: 'Conversa con el profesor', texto: '"¿28 alumnos? Entonces son 9 galones." Ajusta y confirma.' },
  { icono: <Brain className="size-4" />, titulo: 'Recuerda dónde se compra', texto: 'Aprende de cada compra y cotiza en la web con esa referencia.' },
  { icono: <Route className="size-4" />, titulo: 'Arma la ruta de compra', texto: '"Ve a este sitio por esto, y a este otro por aquello."' },
]

export function Entrar() {
  const { usuario, entrar } = useSesion()
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const navegar = useNavigate()
  const desde = (useLocation().state as { desde?: string } | null)?.desde ?? '/'

  if (usuario) return <Navigate to={desde} replace />

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setCargando(true)
    try {
      await entrar(email, clave)
      navegar(desde, { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="relative grid min-h-screen lg:grid-cols-[1.15fr_1fr]">
      <FondoVivo />
      <section className="hidden flex-col justify-between p-12 lg:flex">
        <img src={logo} alt="UPARSISTEM" className="h-14 w-auto self-start" />
        <div className="max-w-xl animate-aparecer">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-marca-200 bg-marca-50 px-3 py-1 text-xs font-medium text-marca-700">
            <span className="size-1.5 rounded-full bg-marca-500 shadow-[0_0_8px_#8dc63f]" /> Agente autónomo de compras
          </p>
          <h1 className="titulo text-5xl font-semibold leading-[1.05] text-slate-950">
            Las compras de cada clase, <span className="degradado">resueltas antes</span> de que alguien salga a cotizar.
          </h1>
          <div className="mt-10 grid grid-cols-2 gap-3">
            {PASOS.map((p, i) => (
              <div key={p.titulo} className="vidrio p-4" style={{ animationDelay: `${120 + i * 90}ms` }}>
                <div className="mb-2 grid size-8 place-items-center rounded-xl bg-marca-100 text-marca-500">{p.icono}</div>
                <p className="text-sm font-semibold text-slate-900">{p.titulo}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{p.texto}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-slate-400">UPARSISTEM SAS · Valledupar</p>
      </section>

      <section className="flex items-center justify-center p-5">
        <div className="w-full max-w-sm animate-aparecer">
          <div className="mb-8 flex flex-col items-center text-center lg:hidden">
            <img src={logo} alt="UPARSISTEM" className="h-16 w-auto" />
          </div>
          <form onSubmit={enviar} className="vidrio borde-degradado space-y-4 p-7">
            <div>
              <h2 className="titulo text-2xl font-semibold text-slate-950">Ingresar</h2>
              <p className="mt-1 text-sm text-slate-500">Con su correo institucional</p>
            </div>
            <Campo etiqueta="Correo">
              <input className="entrada" type="email" autoComplete="username" required value={email}
                     onChange={(e) => setEmail(e.target.value)} placeholder="usuario@uparsistem.edu.co" autoFocus />
            </Campo>
            <Campo etiqueta="Clave">
              <input className="entrada" type="password" autoComplete="current-password" required value={clave}
                     onChange={(e) => setClave(e.target.value)} />
            </Campo>
            {error && <Aviso tipo="error">{error}</Aviso>}
            <Boton type="submit" tamano="lg" className="w-full" cargando={cargando}>
              Entrar <ArrowRight className="size-4" />
            </Boton>
          </form>
          <p className="mt-5 text-center text-xs text-slate-400">¿Olvidó su clave? Pídale al administrador que la restablezca.</p>
        </div>
      </section>
    </div>
  )
}
