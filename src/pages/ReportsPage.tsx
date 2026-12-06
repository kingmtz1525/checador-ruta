import { useEffect, useState, type FormEvent } from 'react'
import { Button, Field } from '../ui/ui'
import { addReportEntry, fetchReportEntries, fetchRoutes } from '../lib/data'
import { REPORT_ENTRY_TYPES, reportEntryLabel, timeLabel, todayLocal } from '../lib/checador'
import type { ReportEntry, ReportEntryType, Route, UserLevel } from '../lib/checador'

function typeChipClass(type: ReportEntryType): string {
  if (type === 'taller') return 'chip-special'
  if (type === 'permiso') return 'chip-early'
  if (type === 'se_salio' || type === 'sancion') return 'chip-late'
  return 'chip-muted'
}

/** Reporte del día: REGISTROS A MANO de lo que pasa durante el día,
 *  organizados por día y ruta. NO es un resumen automático de checadas:
 *  el checador anota lo que sucede (ej. "la unidad 20 se sale al taller",
 *  "la unidad 31 se sale con permiso"). En esta v1 solo se agrega y se
 *  ve; sin editar ni borrar registros. */
export default function ReportsPage({ userId, level }: { userId: string; level: UserLevel }) {
  const canEdit = level !== 'jefe'
  const [date, setDate] = useState(todayLocal())
  const [routeId, setRouteId] = useState('')
  const [routes, setRoutes] = useState<Route[]>([])
  const [entries, setEntries] = useState<ReportEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [unitNumber, setUnitNumber] = useState('')
  const [entryType, setEntryType] = useState<ReportEntryType>('taller')
  const [note, setNote] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const r = await fetchRoutes()
        if (!alive) return
        setRoutes(r)
        if (r.length > 0) setRouteId((prev) => prev || r[0].id)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!routeId) {
      setLoading(false)
      return
    }
    let alive = true
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const list = await fetchReportEntries(routeId, date)
        if (alive) setEntries(list)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [routeId, date])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!routeId) return
    setBusy(true)
    setError(null)
    try {
      await addReportEntry({
        userId,
        routeId,
        workDate: date,
        unitNumber,
        entryType,
        note,
      })
      setUnitNumber('')
      setEntryType('taller')
      setNote('')
      setEntries(await fetchReportEntries(routeId, date))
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
      <div className="page-head">
        <h1>Reportes</h1>
        <p className="muted">
          Registro manual de lo que pasa durante el día, por ruta. Anota aquí si una unidad se
          sale al taller, con permiso, una sanción o cualquier suceso del día.
          {level === 'jefe' ? ' Como jefe, solo los ves.' : ''}
        </p>
      </div>
      {error && <p className="bad">{error}</p>}
      <div className="row">
        <Field label="Fecha">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Ruta">
          <select value={routeId} onChange={(e) => setRouteId(e.target.value)}>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {canEdit && (
        <form className="card stack" onSubmit={submit}>
          <h2 className="section-title">Nuevo registro</h2>
          <Field label="Número de unidad" hint="Opcional: el suceso puede no ser de una unidad.">
            <input
              value={unitNumber}
              onChange={(e) => setUnitNumber(e.target.value)}
              placeholder="Ej. 20, 31, JOSÉ…"
              maxLength={20}
            />
          </Field>
          <Field label="Tipo">
            <select
              value={entryType}
              onChange={(e) => setEntryType(e.target.value as ReportEntryType)}
            >
              {REPORT_ENTRY_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Nota">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej. Se salió al taller por la llanta."
              maxLength={500}
              rows={2}
            />
          </Field>
          <Button type="submit" busy={busy}>
            Guardar registro
          </Button>
        </form>
      )}

      {routes.length === 0 ? (
        <p className="muted">Aún no hay rutas. Créalas en «Rutas».</p>
      ) : entries.length === 0 ? (
        <p className="muted">Sin registros este día para esta ruta.</p>
      ) : (
        <div className="list">
          {entries.map((en) => (
            <div key={en.id} className="list-row">
              <div>
                <b>
                  {timeLabel(en.created_at)}
                  {en.unit_number ? ` · Unidad ${en.unit_number}` : ''}
                </b>
                <div className="muted">{en.note || 'Sin nota'}</div>
              </div>
              <span className={`chip ${typeChipClass(en.entry_type)}`}>
                {reportEntryLabel(en.entry_type)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
