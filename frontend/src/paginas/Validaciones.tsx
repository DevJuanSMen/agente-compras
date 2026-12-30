import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, ClipboardCheck, Clock, PencilRuler } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { usePreferencias } from '../preferencias'
import { Cargando, EncabezadoPagina, Insignia, Tarjeta, Vacio } from '../componentes/ui'
import type { Curso } from '../tipos'
import { hace } from '../util'

const GRUPOS: { estado: string; titulo: string; icono: typeof ClipboardCheck; nota: string }[] = [
  { estado: 'validado', titulo: 'Validadas por el docente — por aprobar', icono: CheckCircle2, nota: 'El docente dio el visto bueno. Apruebe para que el agente cotice.' },
  { estado: 'en_validacion', titulo: 'En validación del docente', icono: Clock, nota: 'Esperando que el docente revise y apruebe por el enlace.' },
  { estado: 'preparando', titulo: 'En preparación', icono: PencilRuler, nota: 'Propuesta calculada; ajuste y envíe al docente.' },
]

export function Validaciones() {
  const { empresa } = usePreferencias()
  const { data } = useQuery({
    queryKey: ['validaciones', empresa],
    queryFn: () => api<Curso[]>('/cursos?estado=preparando,en_validacion,validado,conversando'),
  })
  if (!data) return <Cargando />

  return (
    <>
      <EncabezadoPagina antetitulo="Académico" titulo="Validaciones de clase"
        subtitulo="Propuestas de materiales por semestre. El docente valida por un enlace; usted revisa y aprueba lo que esté con visto bueno." />
      {!data.length && <Tarjeta><Vacio icono={<ClipboardCheck className="size-6" />} titulo="Nada por validar">Abra un semestre desde una clase para empezar.</Vacio></Tarjeta>}
      <div className="space-y-6">
        {GRUPOS.map((g) => {
          const items = data.filter((c) => c.estado === g.estado || (g.estado === 'en_validacion' && c.estado === 'conversando'))
          if (!items.length) return null
          const Icono = g.icono
          return (
            <section key={g.estado}>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800"><Icono className="size-4 text-marca-600" /> {g.titulo} <span className="text-xs font-normal text-slate-400">({items.length})</span></h2>
              <p className="mb-3 text-xs text-slate-500">{g.nota}</p>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {items.map((c) => (
                  <Link key={c.id} to={`/clases/${c.clase_id}?curso=${c.id}`} className="vidrio block p-4 transition hover:shadow-md">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-950">{c.clase}</span>
                      <Insignia estado={c.estado} texto={c.estado_texto} />
                    </div>
                    <p className="text-xs text-slate-500">{c.periodo} · {c.estudiantes} estudiantes · {c.propuesta.length} materiales</p>
                    <p className="mt-1 text-xs text-slate-500">{c.docente ? `Docente: ${c.docente}` : 'Sin docente'}{c.validacion?.comentarios.length ? ` · ${c.validacion.comentarios.length} comentario(s)` : ''}</p>
                    <p className="mt-2 text-[11px] text-slate-400">Actualizado {hace(c.actualizado_en)}</p>
                  </Link>
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
}
