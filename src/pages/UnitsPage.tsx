import { useEffect, useState, type FormEvent } from 'react'
import {
  addPermit,
  addUnit,
  addWorkshop,
  fetchDrivers,
  fetchPermits,
  fetchUnits,
  fetchWorkshops,
  setUnitDriver,
  setUnitStatus,
} from '../lib/data'
import { money, parseMoney } from '../lib/money'
import { daysUntil } from '../lib/checador'
import type { Driver, Permit, Unit, UnitStatus, Workshop, WorkshopStatus } from '../lib/checador'
import { Button, Field, Modal } from '../ui/ui'

export default function UnitsPage({ userId }: { userId: string }) {
  const [units, setUnits] = useState<Unit[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [selected, setSelected] = useState<Unit | null>(null)
  const [workshops, setWorkshops] = useState<Workshop[]>([])
  const [permits, setPermits] = useState<Permit[]>([])
  const [showAdd, setShowAdd] = useState(false)
  const [showWorkshop, setShowWorkshop] = useState(false)
  const [showPermit, setShowPermit] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [unitNumber, setUnitNumber] = useState('')
  const [plates, setPlates] = useState('')
  const [brand, setBrand] = useState('')
  const [modelYear, setModelYear] = useState('')
  const [driverId, setDriverId] = useState('')

  const [wsDate, setWsDate] = useState('')
  const [wsDesc, setWsDesc] = useState('')
  const [wsCost, setWsCost] = useState('')
  const [wsStatus, setWsStatus] = useState<WorkshopStatus>('programado')

  const [permitName, setPermitName] = useState('')
  const [permitExpires, setPermitExpires] = useState('')
  const [permitNotes, setPermitNotes] = useState('')

  async function load() {
    try {
      const [u, d] = await Promise.all([fetchUnits(), fetchDrivers()])
      setUnits(u)
      setDrivers(d)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  useEffect(() => {
    void load()
  }, [userId])

  async function openUnit(u: Unit) {
    setSelected(u)
    try {
      const [w, p] = await Promise.all([fetchWorkshops(u.id), fetchPermits(u.id)])
      setWorkshops(w)
      setPermits(p)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function submitUnit(e: FormEvent) {
    e.preventDefault()
    if (!unitNumber.trim()) return
    setBusy(true)
    setError(null)
    try {
      await addUnit({
        userId,
        unitNumber,
        plates,
        brand,
        modelYear,
        driverId: driverId || null,
      })
      setUnitNumber('')
      setPlates('')
      setBrand('')
      setModelYear('')
      setDriverId('')
      setShowAdd(false)
      await load()
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Error de conexión')
    } finally {
      setBusy(false)
    }
  }

  async function submitWorkshop(e: FormEvent) {
    e.preventDefault()
    if (!selected || !wsDate || !wsDesc.trim()) return
    const cost = parseMoney(wsCost || '0')
    if (cost === null) {
      setError('Costo no válido.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await addWorkshop({
        unitId: selected.id,
        workDate: wsDate,
        description: wsDesc,
        cost,
        status: wsStatus,
      })
      setWsDate('')
      setWsDesc('')
      setWsCost('')
      setShowWorkshop(false)
      await openUnit(selected)
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Error de conexión')
    } finally {
      setBusy(false)
    }
  }

  async function submitPermit(e: FormEvent) {
    e.preventDefault()
    if (!selected || !permitName.trim() || !permitExpires) return
    setBusy(true)
    setError(null)
    try {
      await addPermit({
        unitId: selected.id,
        name: permitName,
        expiresAt: permitExpires,
        notes: permitNotes,
      })
      setPermitName('')
      setPermitExpires('')
      setPermitNotes('')
      setShowPermit(false)
      await openUnit(selected)
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Error de conexión')
    } finally {
      setBusy(false)
    }
  }

  const driverById = new Map(drivers.map((d) => [d.id, d]))
  const selectedDriver = selected?.driver_id ? driverById.get(selected.driver_id) : undefined

  return (
    <div className="page">
      <div className="page-head row-between">
        <div>
          <h1>Unidades</h1>
          <p className="muted">Número o nombre (JOSÉ, JUNIOR…), chofer actual y estatus.</p>
        </div>
        <Button onClick={() => setShowAdd(true)}>+ Unidad</Button>
      </div>
      {error && <p className="bad">{error}</p>}
      {units.length === 0 ? (
        <p className="muted">Aún no hay unidades. Agrega la primera con el botón de arriba.</p>
      ) : (
        <div className="list">
          {units.map((u) => {
            const d = u.driver_id ? driverById.get(u.driver_id) : undefined
            return (
              <button key={u.id} type="button" className="list-row" onClick={() => void openUnit(u)} style={{ textAlign: 'left', width: '100%', cursor: 'pointer' }}>
                <div>
                  <b>Unidad {u.unit_number}</b>
                  <div className="muted">
                    {d ? `Chofer: ${d.name}` : 'Sin chofer'} · {u.plates || 'Sin placas'}
                  </div>
                </div>
                <span className={`chip ${u.status === 'activa' ? 'chip-ok' : u.status === 'taller' ? 'chip-special' : 'chip-muted'}`}>
                  {u.status === 'activa' ? 'Activa' : u.status === 'taller' ? 'En taller' : 'Fuera'}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {selected && (
        <Modal title={`Unidad ${selected.unit_number}`} onClose={() => setSelected(null)}>
          <div className="stack">
            <p className="muted">
              {selected.brand || 'Sin marca'} · {selected.model_year ?? 'Sin año'} ·{' '}
              {selected.plates || 'Sin placas'} · Chofer:{' '}
              {selectedDriver ? selectedDriver.name : 'Sin chofer'}
            </p>
            <div className="row">
              <Field label="Chofer actual">
                <select
                  value={selected.driver_id ?? ''}
                  onChange={(e) => {
                    const v = e.target.value || null
                    void setUnitDriver(selected.id, v).then(() => {
                      setSelected({ ...selected, driver_id: v })
                      void load()
                    })
                  }}
                >
                  <option value="">Sin chofer</option>
                  {drivers
                    .filter((d) => d.status === 'activo')
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Estatus">
                <select
                  value={selected.status}
                  onChange={(e) => {
                    const v = e.target.value as UnitStatus
                    void setUnitStatus(selected.id, v).then(() => {
                      setSelected({ ...selected, status: v })
                      void load()
                    })
                  }}
                >
                  <option value="activa">Activa</option>
                  <option value="taller">En taller</option>
                  <option value="fuera">Fuera</option>
                </select>
              </Field>
            </div>

            <h3>Talleres</h3>
            {workshops.length === 0 ? (
              <p className="muted">Sin talleres registrados.</p>
            ) : (
              <div className="list">
                {workshops.map((w) => (
                  <div key={w.id} className="list-row">
                    <div>
                      <b>{w.description}</b>
                      <div className="muted">{w.work_date}</div>
                    </div>
                    <span className="chip chip-muted">
                      {money(w.cost)} · {w.status === 'programado' ? 'Programado' : w.status === 'en_taller' ? 'En taller' : 'Terminado'}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <Button variant="ghost" onClick={() => setShowWorkshop(true)}>
              + Registrar taller
            </Button>

            <h3>Permisos</h3>
            {permits.length === 0 ? (
              <p className="muted">Sin permisos registrados.</p>
            ) : (
              <div className="list">
                {permits.map((p) => {
                  const d = daysUntil(p.expires_at)
                  return (
                    <div key={p.id} className="list-row">
                      <div>
                        <b>{p.name}</b>
                        <div className="muted">Vence {p.expires_at}</div>
                      </div>
                      <span className={`chip ${d < 0 ? 'chip-late' : d <= 15 ? 'chip-special' : 'chip-ok'}`}>
                        {d < 0 ? `vencido hace ${-d} días` : d === 0 ? 'vence hoy' : `en ${d} días`}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
            <Button variant="ghost" onClick={() => setShowPermit(true)}>
              + Registrar permiso
            </Button>
          </div>
        </Modal>
      )}

      {showAdd && (
        <Modal title="Nueva unidad" onClose={() => setShowAdd(false)}>
          <form className="stack" onSubmit={submitUnit}>
            <Field label="Número o nombre de la unidad" hint="Ej. 69, JOSÉ, JUNIOR, MARIBEL.">
              <input value={unitNumber} onChange={(e) => setUnitNumber(e.target.value)} required maxLength={20} />
            </Field>
            <Field label="Placas">
              <input value={plates} onChange={(e) => setPlates(e.target.value)} maxLength={20} />
            </Field>
            <Field label="Marca / modelo">
              <input value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={60} />
            </Field>
            <Field label="Año">
              <input inputMode="numeric" value={modelYear} onChange={(e) => setModelYear(e.target.value.replace(/[^0-9]/g, ''))} maxLength={4} />
            </Field>
            <Field label="Chofer actual">
              <select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                <option value="">Sin chofer</option>
                {drivers
                  .filter((d) => d.status === 'activo')
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Button type="submit" busy={busy}>
              Guardar unidad
            </Button>
          </form>
        </Modal>
      )}

      {showWorkshop && selected && (
        <Modal title="Registrar taller" onClose={() => setShowWorkshop(false)}>
          <form className="stack" onSubmit={submitWorkshop}>
            <Field label="Fecha">
              <input type="date" value={wsDate} onChange={(e) => setWsDate(e.target.value)} required />
            </Field>
            <Field label="Trabajo">
              <input value={wsDesc} onChange={(e) => setWsDesc(e.target.value)} required maxLength={300} />
            </Field>
            <Field label="Costo $">
              <input inputMode="decimal" value={wsCost} onChange={(e) => setWsCost(e.target.value)} placeholder="0" />
            </Field>
            <Field label="Estatus">
              <select value={wsStatus} onChange={(e) => setWsStatus(e.target.value as WorkshopStatus)}>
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

      {showPermit && selected && (
        <Modal title="Registrar permiso" onClose={() => setShowPermit(false)}>
          <form className="stack" onSubmit={submitPermit}>
            <Field label="Permiso" hint="Ej. Verificación, Seguro, Permiso de ruta.">
              <input value={permitName} onChange={(e) => setPermitName(e.target.value)} required maxLength={80} />
            </Field>
            <Field label="Vence">
              <input type="date" value={permitExpires} onChange={(e) => setPermitExpires(e.target.value)} required />
            </Field>
            <Field label="Nota">
              <input value={permitNotes} onChange={(e) => setPermitNotes(e.target.value)} maxLength={300} />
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
