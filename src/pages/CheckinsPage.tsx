import { useEffect, useState } from 'react'
import { Button, Field } from '../ui/ui'
import {
  fetchAllCheckpointTimes,
  fetchBases,
  fetchCheckins,
  fetchCheckpoints,
  fetchDeparturesByItems,
  fetchItemsWithRounds,
  fetchRolesByDate,
  fetchRoutes,
  fetchUnits,
  registerCheckin,
  registerDeparture,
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
  Base,
  BaseSide,
  Checkin,
  CheckinStatus,
  CheckpointDirection,
  ExpectedCheckin,
  Role,
  RoleItem,
  RoleRound,
  RoundDeparture,
  Unit,
  UserLevel,
} from '../lib/checador'
import { pendingRoundForItem, toRoundDepartures } from '../lib/departures'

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

export default function CheckinsPage({ userId, level }: { userId: string; level: UserLevel }) {
  const canEdit = level !== 'jefe'
  const [date, setDate] = useState(todayLocal())
  const [units, setUnits] = useState<Unit[]>([])
  const [data, setData] = useState<RoleData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [special, setSpecial] = useState<Record<string, CheckinStatus | ''>>({})
  const [note, setNote] = useState<Record<string, string>>({})
  // Bases por ruta (para saber desde qué base sale cada tramo) y
  // salidas reales del día por renglón (para contar los tiempos desde
  // la salida real).
  const [basesByRoute, setBasesByRoute] = useState<Map<string, Base[]>>(new Map())
  const [departuresByItem, setDeparturesByItem] = useState<
    Map<string, Map<number, RoundDeparture>>
  >(new Map())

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
      const basesAcc = new Map<string, Base[]>()
      const depsAcc = new Map<string, Map<number, RoundDeparture>>()
      for (const role of roles) {
        const [items, checkpoints, bases] = await Promise.all([
          fetchItemsWithRounds(role.id),
          fetchCheckpoints(role.route_id),
          fetchBases(role.route_id),
        ])
        const [times, checkins, deps] = await Promise.all([
          fetchAllCheckpointTimes(checkpoints.map((c) => c.id)),
          fetchCheckins([role.id]),
          fetchDeparturesByItems(items.map((i) => i.id)),
        ])
        basesAcc.set(role.route_id, bases)
        const basesById = new Map(bases.map((b) => [b.id, b]))
        for (const i of items) {
          const rows = deps.filter((d) => d.item_id === i.id)
          if (rows.length > 0) depsAcc.set(i.id, toRoundDepartures(rows, basesById))
        }
        out.push({
          role,
          routeName: routeName.get(role.route_id) ?? '',
          items: items.map((i) => ({
            item: i,
            rounds: i.rounds,
            expected: expectedCheckinsForItem(
              role,
              i.rounds,
              checkpoints,
              times,
              depsAcc.get(i.id),
            ),
          })),
          checkins,
        })
      }
      setBasesByRoute(basesAcc)
      setDeparturesByItem(depsAcc)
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
        // La clasificación usa la tolerancia del punto (migración 0007).
        toleranceMin: e.checkpoint.tolerance_min,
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

  /** Salida real a mano: la unidad salió de su base para la vuelta
   *  pendiente; se anota con la hora actual. La hora esperada de la
   *  checada de ese tramo se cuenta desde ahí (salida + minutos de la
   *  banda), no desde el TURNO. Una salida por vuelta: si ya existe,
   *  el servidor devuelve la existente. */
  async function handleDeparture(
    role: Role,
    routeName: string,
    item: RoleItem,
    pending: { roundIndex: number; direction: CheckpointDirection; baseSide: BaseSide },
  ) {
    const bases = basesByRoute.get(role.route_id) ?? []
    const base = bases.find((b) => b.side === pending.baseSide) ?? null
    const baseName =
      base?.name ?? (pending.baseSide === 'central' ? 'CENTRAL' : routeName)
    const key = `dep-${role.id}-${item.id}-${pending.roundIndex}`
    setBusy(key)
    setError(null)
    try {
      await registerDeparture({
        userId,
        routeId: role.route_id,
        itemId: item.id,
        roundIndex: pending.roundIndex,
        baseId: base?.id ?? null,
        baseName,
        unitId: item.unit_id,
        departedAt: new Date(),
        source: 'manual',
      })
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
          (TALACHA, TALLER, NO LLEGO…). Cuando una unidad sale de su base, toca «Salió de BASE
          X» para que la hora esperada se cuente desde la salida real, no desde el TURNO.{' '}
          {level === 'jefe' ? 'Como jefe, solo las ves.' : ''}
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
            {items.map(({ item, rounds, expected }) => {
              const unit = unitById.get(item.unit_id ?? '')
              const itemDeps = departuresByItem.get(item.id) ?? new Map<number, RoundDeparture>()
              // Vuelta pendiente de salida: la primera con una checada
              // sin registrar y sin salida anotada.
              const pending = pendingRoundForItem({
                itemId: item.id,
                rounds,
                expected,
                doneKeys: new Set(done.keys()),
                departures: itemDeps,
              })
              const pendingBaseName = pending
                ? (basesByRoute.get(role.route_id) ?? []).find(
                    (b) => b.side === pending.baseSide,
                  )?.name ??
                  (pending.baseSide === 'central' ? 'CENTRAL' : routeName)
                : null
              return (
                <div key={item.id} style={{ marginTop: '0.6rem' }}>
                  <div className="row-between">
                    <b>
                      Unidad {unit?.unit_number ?? '—'} · TURNO {item.departure_time}
                    </b>
                    {item.mark && <span className="chip chip-muted">{item.mark}</span>}
                  </div>
                  {pending && canEdit && (
                    <div className="row" style={{ marginTop: '0.4rem' }}>
                      <Button
                        onClick={() => handleDeparture(role, routeName, item, pending)}
                        busy={busy === `dep-${role.id}-${item.id}-${pending.roundIndex}`}
                      >
                        Salió de {pendingBaseName}
                      </Button>
                      <span className="muted">
                        {pending.roundIndex}ª vuelta · registra la salida real para contar los
                        minutos desde ahí.
                      </span>
                    </div>
                  )}
                  {expected.length === 0 && (
                    <p className="muted">Sin vueltas ni checadas para esta unidad.</p>
                  )}
                  <div className="list" style={{ marginTop: '0.4rem' }}>
                    {expected.map((e) => {
                      const key = keyFor(role.id, item.id, e)
                      const c = done.get(`${item.id}:${e.checkpoint.id}:${e.roundIndex}`)
                      const origin =
                        e.departure?.baseName ??
                        (e.checkpoint.direction === 'salida' ? 'CENTRAL' : 'destino')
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
                            {e.departure && (
                              <span>
                                Salió de {e.departure.baseName}{' '}
                                <b>{timeLabel(e.departure.at.toISOString())}</b>
                              </span>
                            )}
                            {c && c.actual_at && (
                              <span>
                                Real: <b>{timeLabel(c.actual_at)}</b>
                              </span>
                            )}
                            {c && c.actual_at && e.departure && (
                              <span>
                                De la base a la checada:{' '}
                                <b>
                                  {Math.max(
                                    0,
                                    Math.round(
                                      (new Date(c.actual_at).getTime() - e.departure.at.getTime()) /
                                        60000,
                                    ),
                                  )}{' '}
                                  min
                                </b>
                              </span>
                            )}
                            {c && c.delta_minutes !== null && (
                              <span>
                                Diferencia:{' '}
                                <b>{deltaLabel(c.delta_minutes, e.checkpoint.tolerance_min)}</b>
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
