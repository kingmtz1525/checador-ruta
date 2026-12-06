import { useEffect, useState, type FormEvent } from 'react'
import { addWorkshop, fetchAllWorkshops, fetchUnits } from '../lib/data'
import { money, parseMoney } from '../lib/money'
import type { Unit, Workshop, WorkshopStatus } from '../lib/checador'
import { Button, Field, Modal } from '../ui/ui'

type WorkshopRow = Workshop & { unit_number: string }

function statusLabel(status: WorkshopStatus): string {
  if (status === 'en_taller') return 'En taller'
  if (status === 'terminado') return 'Terminado'
  return 'Programado'
}

/** Todos los registros de taller de todas las unidades en una sola vista
 *  (solo el dueño). En esta v1 solo se agrega; editar o borrar un taller
 *  se sigue haciendo desde el detalle de la unidad, en «Unidades». */
export default function WorkshopsPage() {
  const [units, setUnits] = useState<Unit[]>([])
  const [workshops, setWorkshops] = useState<WorkshopRow[]>([])
  const [showAdd, setShowAdd] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [unitId, setUnitId] = useState('')
  const [workDate, setWorkDate] = useState('')
  const [description, setDescription] = useState('')
  const [cost, setCost] = useState('')
  const [status, setStatus] = useState<WorkshopStatus>('programado')

  async function load() {
    try {
      const [u, w] = await Promise.all([fetchUnits(), fetchAllWorkshops()])
      setUnits(u)
      setWorkshops(w)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      await load()
      if (alive) setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!unitId || !workDate || !description.trim()) return
    const parsed = parseMoney(cost || '0')
    if (parsed === null) {
      setError('Costo no válido.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await addWorkshop({ unitId, workDate, description, cost: parsed, status })
      setUnitId('')
      setWorkDate('')
      setDescription('')
      setCost('')
      setStatus('programado')
      setShowAdd(false)
      await load()
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Error de conexión')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="page">
        <p className="muted">Cargando…</p>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head row-between">
        <div>
          <h1>Taller</h1>
          <p className="muted">Todos los registros de taller de todas las unidades, del más reciente al más viejo.</p>
        </div>
        <Button onClick={() => setShowAdd(true)}>+ Taller</Button>
      </div>
      {error && <p className="bad">{error}</p>}
      <p className="muted">
        Para editar o borrar un taller, hazlo desde el detalle de la unidad en «Unidades».
      </p>
      {workshops.length === 0 ? (
        <p className="muted">Sin talleres registrados.</p>
      ) : (
        <div className="list">
          {workshops.map((w) => (
            <div key={w.id} className="list-row">
              <div>
                <b>
                  Unidad {w.unit_number} · {w.description}
                </b>
                <div className="muted">{w.work_date}</div>
              </div>
              <span className="chip chip-muted">
                {money(w.cost)} · {statusLabel(w.status)}
              </span>
            </div>
          ))}
        </div>
      )}

      {showAdd && (
        <Modal title="Registrar taller" onClose={() => setShowAdd(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Unidad">
              <select value={unitId} onChange={(e) => setUnitId(e.target.value)} required>
                <option value="">Elige una unidad…</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    Unidad {u.unit_number}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fecha">
              <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} required />
            </Field>
            <Field label="Trabajo">
              <input value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={300} />
            </Field>
            <Field label="Costo $">
              <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0" />
            </Field>
            <Field label="Estatus">
              <select value={status} onChange={(e) => setStatus(e.target.value as WorkshopStatus)}>
                <option value="programado">Programado</option>
                <option value="en_taller">En taller</option>
                <option value="terminado">Terminado</option>
              </select>
            </Field>
            <Button type="submit" busy={busy}>
              Guardar taller
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
