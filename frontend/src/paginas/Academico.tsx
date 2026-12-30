import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookText, GraduationCap, Pencil, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api } from '../api'
import { Boton, Campo, Cargando, EncabezadoPagina, Etiqueta, Modal, Tarjeta, Vacio } from '../componentes/ui'
import type { Asignatura, Programa } from '../tipos'

export function Academico() {
  const { data } = useQuery({ queryKey: ['programas', 'todos'], queryFn: () => api<Programa[]>('/academico/programas?incluir_inactivos=true') })
  const [editaP, setEditaP] = useState<Programa | null>(null)
  const [nuevoP, setNuevoP] = useState(false)
  const [asig, setAsig] = useState<{ programaId: number; asignatura: Asignatura | null } | null>(null)
  if (!data) return <Cargando />
  return (
    <>
      <EncabezadoPagina antetitulo="Académico" titulo="Programas y asignaturas"
        subtitulo="Carreras y materias del pensum. Se vinculan a las clases y a los requerimientos para medir el gasto por programa."
        acciones={<Boton icono={<Plus className="size-4" />} onClick={() => setNuevoP(true)}>Nuevo programa</Boton>} />
      {!data.length ? <Tarjeta><Vacio icono={<GraduationCap className="size-6" />} titulo="Sin programas">Cree un programa y luego sus asignaturas.</Vacio></Tarjeta> : (
        <div className="space-y-4">
          {data.map((p) => (
            <Tarjeta key={p.id} icono={<GraduationCap className="size-4" />}
              titulo={<span className="flex items-center gap-2">{p.nombre}{p.codigo && <span className="text-xs font-normal text-slate-400">{p.codigo}</span>}{!p.activo && <Etiqueta color="slate">Inactivo</Etiqueta>}</span>}
              acciones={<>
                <Boton tamano="sm" variante="fantasma" icono={<Pencil className="size-3.5" />} onClick={() => setEditaP(p)}>Editar</Boton>
                <Boton tamano="sm" variante="secundario" icono={<Plus className="size-3.5" />} onClick={() => setAsig({ programaId: p.id, asignatura: null })}>Asignatura</Boton>
              </>}>
              {p.asignaturas.length === 0 ? <p className="text-sm text-slate-500">Sin asignaturas todavía.</p> : (
                <ul className="divide-y divide-slate-100">
                  {p.asignaturas.map((a) => (
                    <li key={a.id} className={`flex items-center gap-2 py-2 ${a.activa ? '' : 'opacity-50'}`}>
                      <BookText className="size-4 text-slate-400" />
                      <span className="flex-1 text-sm text-slate-800">{a.nombre}{a.codigo && <span className="ml-1 text-xs text-slate-400">· {a.codigo}</span>}</span>
                      {a.n_clases ? <span className="text-xs text-slate-400">{a.n_clases} clase(s)</span> : null}
                      <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => setAsig({ programaId: p.id, asignatura: a })} aria-label="Editar"><Pencil className="size-4" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
          ))}
        </div>
      )}
      <ModalPrograma abierto={nuevoP || !!editaP} programa={editaP} alCerrar={() => { setNuevoP(false); setEditaP(null) }} />
      {asig && <ModalAsignatura abierto programaId={asig.programaId} asignatura={asig.asignatura} alCerrar={() => setAsig(null)} />}
    </>
  )
}

function ModalPrograma({ abierto, programa, alCerrar }: { abierto: boolean; programa: Programa | null; alCerrar: () => void }) {
  const qc = useQueryClient()
  const vacio = { nombre: '', codigo: '', notas: '', activo: true }
  const [d, setD] = useState(vacio)
  useEffect(() => { if (abierto) setD(programa ? { nombre: programa.nombre, codigo: programa.codigo, notas: programa.notas, activo: programa.activo } : vacio) }, [abierto, programa]) // eslint-disable-line react-hooks/exhaustive-deps
  const guardar = useMutation({
    mutationFn: () => api<Programa>(programa ? `/academico/programas/${programa.id}` : '/academico/programas', { metodo: programa ? 'PUT' : 'POST', cuerpo: d }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['programas'] }); qc.invalidateQueries({ queryKey: ['catalogos'] }); toast.success('Programa guardado'); alCerrar() },
    onError: (e: Error) => toast.error(e.message),
  })
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo={programa ? 'Editar programa' : 'Nuevo programa'}
      pie={<><Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton><Boton cargando={guardar.isPending} disabled={d.nombre.length < 2} onClick={() => guardar.mutate()}>Guardar</Boton></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Nombre" className="sm:col-span-2"><input className="entrada" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Técnico en Enfermería" /></Campo>
        <Campo etiqueta="Código"><input className="entrada" value={d.codigo} onChange={(e) => setD({ ...d, codigo: e.target.value })} /></Campo>
        <Campo etiqueta="Notas" className="sm:col-span-2"><textarea className="entrada" rows={2} value={d.notas} onChange={(e) => setD({ ...d, notas: e.target.value })} /></Campo>
        {programa && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} /> Activo</label>}
      </div>
    </Modal>
  )
}

function ModalAsignatura({ abierto, programaId, asignatura, alCerrar }: { abierto: boolean; programaId: number; asignatura: Asignatura | null; alCerrar: () => void }) {
  const qc = useQueryClient()
  const vacio = { nombre: '', codigo: '', activa: true }
  const [d, setD] = useState(vacio)
  useEffect(() => { if (abierto) setD(asignatura ? { nombre: asignatura.nombre, codigo: asignatura.codigo, activa: asignatura.activa } : vacio) }, [abierto, asignatura]) // eslint-disable-line react-hooks/exhaustive-deps
  const guardar = useMutation({
    mutationFn: () => api<Asignatura>(asignatura ? `/academico/asignaturas/${asignatura.id}` : '/academico/asignaturas', { metodo: asignatura ? 'PUT' : 'POST', cuerpo: { ...d, programa_id: programaId } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['programas'] }); qc.invalidateQueries({ queryKey: ['catalogos'] }); toast.success('Asignatura guardada'); alCerrar() },
    onError: (e: Error) => toast.error(e.message),
  })
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo={asignatura ? 'Editar asignatura' : 'Nueva asignatura'}
      pie={<><Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton><Boton cargando={guardar.isPending} disabled={d.nombre.length < 2} onClick={() => guardar.mutate()}>Guardar</Boton></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Nombre" className="sm:col-span-2"><input className="entrada" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Farmacología" /></Campo>
        <Campo etiqueta="Código"><input className="entrada" value={d.codigo} onChange={(e) => setD({ ...d, codigo: e.target.value })} /></Campo>
        {asignatura && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={d.activa} onChange={(e) => setD({ ...d, activa: e.target.checked })} /> Activa</label>}
      </div>
    </Modal>
  )
}
