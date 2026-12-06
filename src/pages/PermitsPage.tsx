import { useEffect, useState, type FormEvent } from 'react'
import { addPermit, fetchAllPermits, fetchUnits } from '../lib/data'
import { daysUntil, permitStatus } from '../lib/checador'
import type { Permit, Unit } from '../lib/checador'
import { Button, Field, Modal } from '../ui/ui'

type PermitRow = Permit & { unit_number: string }

/** Todos los permisos de todas las unidades en una sola vista (solo el
 *  dueño). En esta v1 solo se agrega; editar o borrar un permiso se sigue
 *  haciendo desde el detalle de la unidad, en «Unidades». */
export default function PermitsPage() {
  const [units, setUnits] = useState<Unit[]>([])
  const [permits, setPermits] = useState<PermitRow[]>([])
  const [showAdd, setShowAdd] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [unitId, setUnitId] = useState('')
  const [name, setName] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [notes, setNotes] = useState('')

  async function load() {
    try {
      const [u, p] = await Promise.all([fetchUnits(), fetchAllPermits()])
      setUnits(u)
      setPermits(p)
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
    if (!unitId || !name.trim() || !expiresAt) return
    setBusy(true)
    setError(null)
    try {
      await addPermit({ unitId, name, expiresAt, notes })
      setUnitId('')
      setName('')
      setExpiresAt('')
      setNotes('')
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
          <h1>Permisos</h1>
          <p className="muted">Todos los permisos de todas las unidades, ordenados por vencimiento.</p>
        </div>
        <Button onClick={() => setShowAdd(true)}>+ Permiso</Button>
      </div>
      {error && <p className="bad">{error}</p>}
      <p className="muted">
        Para editar o borrar un permiso, hazlo desde el detalle de la unidad en «Unidades».
      </p>
      {permits.length === 0 ? (
        <p className="muted">Sin permisos registrados.</p>
      ) : (
        <div className="list">
          {permits.map((p) => {
            const d = daysUntil(p.expires_at)
            const status = permitStatus(d)
            const chipClass =
              status === 'vencido' ? 'chip-late' : status === 'por_vencer' ? 'chip-special' : 'chip-ok'
            return (
              <div key={p.id} className="list-row">
                <div>
                  <b>
                    Unidad {p.unit_number} · {p.name}
                  </b>
                  <div className="muted">
                    Vence {p.expires_at}
                    {p.notes ? ` · ${p.notes}` : ''}
                  </div>
                </div>
                <span className={`chip ${chipClass}`}>
                  {status === 'vencido'
                    ? `vencido hace ${-d} días`
                    : d === 0
                      ? 'vence hoy'
                      : `en ${d} días`}
                </span>
              </div>
            )
          })}
        </div>
      )}

      {showAdd && (
        <Modal title="Nuevo permiso" onClose={() => setShowAdd(false)}>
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
            <Field label="Permiso" hint="Ej. Verificación, Seguro, Permiso de ruta.">
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
            </Field>
            <Field label="Vence">
              <input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} required />
            </Field>
            <Field label="Nota">
              <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
            </Field>
            <Button type="submit" busy={busy}>
              Guardar permiso
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
