import { useEffect, useState, type FormEvent } from 'react'
import { addDriver, fetchDrivers, setDriverStatus } from '../lib/data'
import type { Driver, DriverStatus } from '../lib/checador'
import { Button, Field, Modal } from '../ui/ui'

export default function DriversPage({ userId }: { userId: string }) {
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [showAdd, setShowAdd] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [license, setLicense] = useState('')

  async function load() {
    try {
      setDrivers(await fetchDrivers())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  useEffect(() => {
    void load()
  }, [userId])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    try {
      await addDriver({ userId, name, phone, license })
      setName('')
      setPhone('')
      setLicense('')
      setShowAdd(false)
      await load()
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Error de conexión')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head row-between">
        <div>
          <h1>Choferes</h1>
          <p className="muted">Quién maneja cada unidad.</p>
        </div>
        <Button onClick={() => setShowAdd(true)}>+ Chofer</Button>
      </div>
      {error && <p className="bad">{error}</p>}
      {drivers.length === 0 ? (
        <p className="muted">Aún no hay choferes. Agrega el primero con el botón de arriba.</p>
      ) : (
        <div className="list">
          {drivers.map((d) => (
            <div key={d.id} className="list-row">
              <div>
                <b>{d.name}</b>
                <div className="muted">
                  {d.phone || 'Sin teléfono'}
                  {d.license ? ` · Lic. ${d.license}` : ''}
                </div>
              </div>
              <select
                aria-label={`Estatus de ${d.name}`}
                value={d.status}
                onChange={(e) => {
                  const v = e.target.value as DriverStatus
                  void setDriverStatus(d.id, v).then(() => void load())
                }}
              >
                <option value="activo">Activo</option>
                <option value="inactivo">Inactivo</option>
              </select>
            </div>
          ))}
        </div>
      )}

      {showAdd && (
        <Modal title="Nuevo chofer" onClose={() => setShowAdd(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Nombre">
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
            </Field>
            <Field label="Teléfono">
              <input
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^0-9+ ]/g, ''))}
                maxLength={20}
              />
            </Field>
            <Field label="Licencia">
              <input value={license} onChange={(e) => setLicense(e.target.value)} maxLength={40} />
            </Field>
            <Button type="submit" busy={busy}>
              Guardar chofer
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
