import { useEffect, useState } from 'react'
import { Button, Field } from '../ui/ui'
import {
  fetchAllCheckpointTimes,
  fetchCheckins,
  fetchCheckpoints,
  fetchItemsWithRounds,
  fetchRolesByDate,
  fetchRoutes,
  fetchUnits,
  registerCheckin,
} from '../lib/data'
import {
  SPECIAL_STATUSES,
  deltaLabel,
  expectedCheckinsForItem,
  specialLabel,
  timeLabel,
  todayLocal,
} from '../lib/checador'
import type {
  Checkin,
  CheckinStatus,
  ExpectedCheckin,
  Role,
  RoleItem,
  RoleRound,
  Unit,
  UserLevel,
} from '../lib/checador'

interface ItemData {
  item: RoleItem
  rounds: RoleRound[]
  expected: ExpectedCheckin[]
}

interface RoleData {
  role: Role
  routeName: string
  items: ItemData[]
  checkins: Checkin[]
}

function statusChip(c: Checkin) {
  if (c.status === 'tarde') return <span className="chip chip-late">Tarde</span>
  if (c.status === 'temprano') return <span className="chip chip-early">Temprano</span>
  if (c.status === 'a_tiempo') return <span className="chip chip-ok">A tiempo</span>
  if (c.status) return <span className="chip chip-special">{specialLabel(c.status)}</span>
  return <span className="chip chip-muted">Registrado</span>
}

export default function CheckinsPage({ level }: { level: UserLevel }) {
  const canEdit = level !== 'jefe'
  const [date, setDate] = useState(todayLocal())
  const [units, setUnits] = useState<Unit[]>([])
  const [data, setData] = useState<RoleData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [special, setSpecial] = useState<Record<string, CheckinStatus | ''>>({})
  const [note, setNote] = useState<Record<string, string>>({})

  async function load() {
    try {
      const [roles, routes, us] = await Promise.all([
        fetchRolesByDate(date),
        fetchRoutes(),
        fetchUnits(),
      ])
      setUnits(us)
      const routeName = new Map(routes.map((r) => [r.id, r.name]))
      const out: RoleData[] = []
      for (const role of roles) {
        const [items, checkpoints] = await Promise.all([
          fetchItemsWithRounds(role.id),
          fetchCheckpoints(role.route_id),
        ])
        const [times, checkins] = await Promise.all([
          fetchAllCheckpointTimes(checkpoints.map((c) => c.id)),
          fetchCheckins([role.id]),
        ])
        out.push({
          role,
          routeName: routeName.get(role.route_id) ?? '',
          items: items.map((i) => ({
            item: i,
            rounds: i.rounds,
            expected: expectedCheckinsForItem(role, i.rounds, checkpoints, times),
          })),
          checkins,
        })
      }
      setData(out)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date])

  const unitById = new Map(units.map((u) => [u.id, u]))

  function keyFor(roleId: string, itemId: string, e: ExpectedCheckin) {
    return `${roleId}:${itemId}:${e.checkpoint.id}:${e.roundIndex}`
  }

  async function handleRegister(role: Role, item: RoleItem, e: ExpectedCheckin) {
    if (!e.expectedAt) return
    const key = keyFor(role.id, item.id, e)
    const specialStatus = (special[key] || '') as CheckinStatus | ''
    setBusy(key)
    setError(null)
    try {
      await registerCheckin({
        roleId: role.id,
        itemId: item.id,
        checkpointId: e.checkpoint.id,
        roundIndex: e.roundIndex,
        expected: e.expectedAt,
        actual: specialStatus ? null : new Date(),
        source: 'manual',
        specialStatus: specialStatus || null,
        note: note[key] ?? '',
      })
      setSpecial((prev) => ({ ...prev, [key]: '' }))
      setNote((prev) => ({ ...prev, [key]: '' }))
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de conexión')
    } finally {
      setBusy(null)
    }
  }

  function whatsappLink(unitNumber: string, checkpointName: string, delta: number) {
    const text = `Unidad ${unitNumber} pasó la checada ${checkpointName} con ${delta} minutos de retraso.`
    return `https://wa.me/?text=${encodeURIComponent(text)}`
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
        <h1>Checadas de hoy</h1>
        <p className="muted">
          Por cada unidad, sus checadas intermedias con la hora esperada según la banda horaria
          de su salida. Toca «Registrar paso» cuando pase la unidad, o marca un estado especial
          (TALACHA, TALLER, NO LLEGO…). {level === 'jefe' ? 'Como jefe, solo las ves.' : ''}
        </p>
      </div>
      {error && <p className="bad">{error}</p>}
      <div className="row">
        <Field label="Fecha">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>

      {data.length === 0 && <p className="muted">No hay roles este día. Ármalos en «Roles».</p>}

      {data.map(({ role, routeName, items, checkins }) => {
        const done = new Map(
          checkins.map((c) => [`${c.item_id}:${c.checkpoint_id}:${c.round_index}`, c]),
        )
        return (
          <div key={role.id} className="card">
            <h2 className="section-title">
              {routeName} · {role.work_date}
            </h2>
            {items.length === 0 && <p className="muted">Este rol no tiene renglones todavía.</p>}
            {items.map(({ item, expected }) => {
              const unit = unitById.get(item.unit_id ?? '')
              return (
                <div key={item.id} style={{ marginTop: '0.6rem' }}>
                  <div className="row-between">
                    <b>
                      Unidad {unit?.unit_number ?? '—'} · TURNO {item.departure_time}
                    </b>
                    {item.mark && <span className="chip chip-muted">{item.mark}</span>}
                  </div>
                  {expected.length === 0 && (
                    <p className="muted">Sin vueltas ni checadas para esta unidad.</p>
                  )}
                  <div className="list" style={{ marginTop: '0.4rem' }}>
                    {expected.map((e) => {
                      const key = keyFor(role.id, item.id, e)
                      const c = done.get(`${item.id}:${e.checkpoint.id}:${e.roundIndex}`)
                      const origin = e.checkpoint.direction === 'salida' ? 'CENTRAL' : 'destino'
                      return (
                        <div key={key} className={`checkin-row ${c?.status === 'tarde' ? 'late' : ''}`}>
                          <div className="row-between">
                            <b>
                              {e.roundIndex}ª vuelta · {origin} → {e.checkpoint.name}
                            </b>
                            {c ? (
                              statusChip(c)
                            ) : e.expectedAt ? (
                              <span className="chip chip-muted">Pendiente</span>
                            ) : (
                              <span className="chip chip-special">Sin tiempo configurado</span>
                            )}
                          </div>
                          <div className="checkin-times">
                            <span>
                              Esperada: <b>{e.expectedAt ? timeLabel(e.expectedAt.toISOString()) : '—'}</b>
                            </span>
                            {c && c.actual_at && (
                              <span>
                                Real: <b>{timeLabel(c.actual_at)}</b>
                              </span>
                            )}
                            {c && c.delta_minutes !== null && (
                              <span>
                                Diferencia: <b>{deltaLabel(c.delta_minutes)}</b>
                              </span>
                            )}
                            {c && (
                              <span className="muted">
                                Fuente: {c.source === 'gps' ? 'GPS del chofer' : 'Manual'}
                              </span>
                            )}
                          </div>
                          {c && c.note && <span className="muted">Nota: {c.note}</span>}
                          {c && c.status === 'tarde' && c.delta_minutes !== null && unit && (
                            <div>
                              <a
                                className="btn btn-ghost"
                                href={whatsappLink(unit.unit_number, e.checkpoint.name, c.delta_minutes)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Avisar por WhatsApp
                              </a>
                            </div>
                          )}
                          {!c && e.expectedAt && canEdit && (
                            <div className="row">
                              <Button onClick={() => handleRegister(role, item, e)} busy={busy === key}>
                                Registrar paso
                              </Button>
                              <select
                                value={special[key] ?? ''}
                                onChange={(ev) =>
                                  setSpecial((prev) => ({ ...prev, [key]: ev.target.value as CheckinStatus | '' }))
                                }
                                aria-label="Estado especial"
                              >
                                <option value="">Estado especial…</option>
                                {SPECIAL_STATUSES.map((s) => (
                                  <option key={s.value} value={s.value}>
                                    {s.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                value={note[key] ?? ''}
                                onChange={(ev) => setNote((prev) => ({ ...prev, [key]: ev.target.value }))}
                                placeholder="Nota (opcional)"
                                aria-label="Nota"
                              />
                            </div>
                          )}
                          {!c && !e.expectedAt && (
                            <p className="muted">
                              Captura los minutos de este tramo por banda horaria en «Tiempos de
                              checada» para poder comparar la hora real.
                            </p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
