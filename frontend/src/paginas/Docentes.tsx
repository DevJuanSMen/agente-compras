import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Contact, Mail, Pencil, Phone, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api } from '../api'
import { Boton, Campo, Cargando, EncabezadoPagina, Etiqueta, Modal, Tarjeta, Vacio } from '../componentes/ui'
import type { Catalogos, Docente } from '../tipos'

export function Docentes() {
  const { data } = useQuery({ queryKey: ['docentes-contacto', 'todos'], queryFn: () => api<Docente[]>('/academico/docentes?incluir_inactivos=true') })
  const [edita, setEdita] = useState<Docente | null>(null)
  const [nuevo, setNuevo] = useState(false)
  if (!data) return <Cargando />
  return (
    <>
      <EncabezadoPagina antetitulo="Académico" titulo="Docentes"
        subtitulo="Contactos de los profesores de cada clase. Reciben el enlace para validar los materiales (no tienen acceso al sistema)."
        acciones={<Boton icono={<Plus className="size-4" />} onClick={() => setNuevo(true)}>Nuevo docente</Boton>} />
      {!data.length ? <Tarjeta><Vacio icono={<Contact className="size-6" />} titulo="Sin docentes">Registre los docentes para poder enviarles las validaciones.</Vacio></Tarjeta> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.map((d) => (
            <div key={d.id} className={`vidrio p-4 ${d.activo ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-950">{d.nombre}</p>
                  {d.programa && <p className="text-xs text-slate-500">{d.programa}</p>}
                </div>
                <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => setEdita(d)} aria-label="Editar"><Pencil className="size-4" /></button>
              </div>
              <div className="mt-2 space-y-1 text-xs text-slate-500">
                {d.email && <p className="flex items-center gap-1.5"><Mail className="size-3.5" />{d.email}</p>}
                {(d.whatsapp || d.telefono) && <p className="flex items-center gap-1.5"><Phone className="size-3.5" />{d.whatsapp || d.telefono}</p>}
              </div>
              {!d.activo && <div className="mt-2"><Etiqueta color="slate">Inactivo</Etiqueta></div>}
            </div>
          ))}
        </div>
      )}
      <ModalDocente abierto={nuevo || !!edita} docente={edita} alCerrar={() => { setNuevo(false); setEdita(null) }} />
    </>
  )
}

function ModalDocente({ abierto, docente, alCerrar }: { abierto: boolean; docente: Docente | null; alCerrar: () => void }) {
  const qc = useQueryClient()
  const { data: cat } = useQuery({ queryKey: ['catalogos'], queryFn: () => api<Catalogos>('/catalogos'), staleTime: 300_000 })
  const vacio = { nombre: '', email: '', telefono: '', whatsapp: '', programa_id: '' as string | number, notas: '', activo: true }
  const [d, setD] = useState(vacio)
  useEffect(() => {
    if (abierto) setD(docente ? { nombre: docente.nombre, email: docente.email, telefono: docente.telefono, whatsapp: docente.whatsapp, programa_id: docente.programa_id ?? '', notas: docente.notas, activo: docente.activo } : vacio)
  }, [abierto, docente]) // eslint-disable-line react-hooks/exhaustive-deps
  const guardar = useMutation({
    mutationFn: () => api<Docente>(docente ? `/academico/docentes/${docente.id}` : '/academico/docentes', {
      metodo: docente ? 'PUT' : 'POST', cuerpo: { ...d, programa_id: d.programa_id ? Number(d.programa_id) : null },
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['docentes-contacto'] }); toast.success('Docente guardado'); alCerrar() },
    onError: (e: Error) => toast.error(e.message),
  })
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo={docente ? 'Editar docente' : 'Nuevo docente'}
      pie={<><Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton><Boton cargando={guardar.isPending} disabled={d.nombre.length < 2} onClick={() => guardar.mutate()}>Guardar</Boton></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Nombre" className="sm:col-span-2"><input className="entrada" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        <Campo etiqueta="Correo"><input className="entrada" type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></Campo>
        <Campo etiqueta="WhatsApp"><input className="entrada" value={d.whatsapp} onChange={(e) => setD({ ...d, whatsapp: e.target.value })} placeholder="573001234567" /></Campo>
        <Campo etiqueta="Teléfono"><input className="entrada" value={d.telefono} onChange={(e) => setD({ ...d, telefono: e.target.value })} /></Campo>
        <Campo etiqueta="Programa">
          <select className="entrada" value={d.programa_id} onChange={(e) => setD({ ...d, programa_id: e.target.value })}>
            <option value="">— Sin programa —</option>
            {cat?.programas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Notas" className="sm:col-span-2"><textarea className="entrada" rows={2} value={d.notas} onChange={(e) => setD({ ...d, notas: e.target.value })} /></Campo>
        {docente && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#8dc63f]" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} /> Activo</label>}
      </div>
    </Modal>
  )
}
