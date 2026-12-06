import { useEffect, useState } from 'react'
import { Button, Field } from '../ui/ui'
import {
  addItemRound,
  addItemWithDerivedRounds,
  addRoleItem,
  copyRoleFromPrevious,
  copyRoleFromTemplate,
  createRole,
  deleteItemRound,
  deleteRoleItem,
  fetchDrivers,
  fetchItemsWithRounds,
  fetchLatestRoleBefore,
  fetchRole,
  fetchRoutes,
  fetchTemplate,
  fetchUnits,
  saveTemplateFromRole,
  setRoleStatus,
  updateItemRound,
  updateRoleItem,
  updateRoleNotes,
} from '../lib/data'
import {
  SPECIAL_STATUSES,
  addMinutesToTime,
  deriveRounds,
  roundLabel,
  todayLocal,
} from '../lib/checador'
import type {
  CheckinStatus,
  Driver,
  Role,
  RoleItem,
  RoleRound,
  Route,
  Unit,
  UserLevel,
} from '../lib/checador'

type ItemWithRounds = RoleItem & { rounds: RoleRound[] }

/** Forma de las vueltas de un renglón, deducida de sus vueltas actuales
 *  (para generar horas nuevas sin inventar el formato de la ruta). */
function shapeOf(rounds: RoleRound[]): {
  lastCentralOnly: boolean
  singleTimeAfterFirst: boolean
} {
  const last = rounds[rounds.length - 1]
  return {
    lastCentralOnly: rounds.length > 0 && last?.destination_at === null,
    singleTimeAfterFirst:
      rounds.length > 1 && rounds.slice(1).every((r) => r.destination_at === null),
  }
}

function defaultShape(): { lastCentralOnly: boolean; singleTimeAfterFirst: boolean } {
  return { lastCentralOnly: true, singleTimeAfterFirst: false }
}

export default function RolesPage({ userId, level }: { userId: string; level: UserLevel }) {
  const canEdit = level !== 'jefe'
  const [date, setDate] = useState(todayLocal())
  const [routes, setRoutes] = useState<Route[]>([])
  const [routeId, setRouteId] = useState('')
  const [role, setRole] = useState<Role | null>(null)
  const [items, setItems] = useState<ItemWithRounds[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [hasTemplate, setHasTemplate] = useState(false)
  const [hasPrevious, setHasPrevious] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [newUnitId, setNewUnitId] = useState('')
  const [newShift, setNewShift] = useState('05:10')

  const route = routes.find((r) => r.id === routeId) ?? null

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [r, u, d] = await Promise.all([fetchRoutes(), fetchUnits(), fetchDrivers()])
        if (!alive) return
        setRoutes(r)
        setUnits(u)
        setDrivers(d)
        if (r.length > 0) setRouteId(r[0].id)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  async function loadRole() {
    if (!routeId) return
    try {
      const r = await fetchRole(routeId, date)
      setRole(r)
      setNotes(r?.notes ?? '')
      if (r) {
        setItems(await fetchItemsWithRounds(r.id))
      } else {
        setItems([])
        const [t, prev] = await Promise.all([
          fetchTemplate(routeId),
          fetchLatestRoleBefore(routeId, date),
        ])
        setHasTemplate(!!t && t.items.length > 0)
        setHasPrevious(!!prev)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  useEffect(() => {
    loadRole()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId, date])

  const unitById = new Map(units.map((u) => [u.id, u]))
  const driverById = new Map(drivers.map((d) => [d.id, d]))
  const activeDrivers = drivers.filter((d) => d.status === 'activo')

  async function handlePreload(kind: 'previous' | 'template' | 'empty') {
    if (!routeId) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      let created: Role | null = null
      if (kind === 'previous') {
        created = await copyRoleFromPrevious(userId, routeId, date)
        if (!created) setNotice('No hay ningún rol anterior de esta ruta para copiar.')
      } else if (kind === 'template') {
        created = await copyRoleFromTemplate(userId, routeId, date)
        if (!created) setNotice('No hay base guardada para esta ruta todavía.')
      } else {
        created = await createRole(userId, routeId, date)
      }
      if (created) {
        setNotice(
          kind === 'empty'
            ? 'Rol vacío creado. Agrega las unidades con sus turnos y vueltas.'
            : 'Rol precargado. Revísalo y ajústalo: unidades, turnos, horas, estados y notas.',
        )
        await loadRole()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveTemplate() {
    if (!role || !route) return
    setBusy(true)
    setError(null)
    try {
      await saveTemplateFromRole(userId, route.id, role.id, `Base ${route.name}`)
      setHasTemplate(true)
      setNotice(`Base guardada: el rol de hoy queda como base de ${route.name} para otros días.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveNotes() {
    if (!role) return
    try {
      await updateRoleNotes(role.id, notes)
      setNotice('Notas del día guardadas.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleFinish() {
    if (!role) return
    try {
      await setRoleStatus(role.id, 'terminado')
      await loadRole()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleAddItem() {
    if (!role || !newUnitId || !newShift) return
    setError(null)
    try {
      const shape =
        items.length > 0 ? shapeOf(items[0].rounds) : defaultShape()
      const unit = unitById.get(newUnitId)
      await addItemWithDerivedRounds({
        roleId: role.id,
        unitId: newUnitId,
        orderIndex: items.length,
        departureTime: newShift,
        driverId: unit?.driver_id ?? null,
        roundCount: items.length > 0 ? items[0].rounds.length : 7,
        lastCentralOnly: shape.lastCentralOnly,
        singleTimeAfterFirst: shape.singleTimeAfterFirst,
      })
      setNewUnitId('')
      await loadRole()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleDeleteItem(item: ItemWithRounds) {
    if (!window.confirm(`¿Quitar el renglón de ${unitById.get(item.unit_id ?? '')?.unit_number ?? 'esta unidad'}?`)) return
    try {
      await deleteRoleItem(item.id)
      await loadRole()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleAddRound(item: ItemWithRounds) {
    const last = item.rounds[item.rounds.length - 1]
    const base = last?.destination_at ?? last?.central_at ?? item.departure_time
    const central = addMinutesToTime(base, 70)
    try {
      await addItemRound({
        itemId: item.id,
        roundIndex: item.rounds.length + 1,
        centralAt: central,
        destinationAt: addMinutesToTime(central, 70),
      })
      await loadRole()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleRecalc(item: ItemWithRounds) {
    const shape = shapeOf(item.rounds)
    const derived = deriveRounds(item.departure_time, item.rounds.length, shape)
    try {
      for (const [i, r] of item.rounds.entries()) {
        await updateItemRound(r.id, {
          centralAt: derived[i].centralAt,
          destinationAt: derived[i].destinationAt,
        })
      }
      setNotice('Horas recalculadas desde el TURNO (patrón 65/70 min). Revísalas y ajústalas.')
      await loadRole()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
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
        <h1>Roles</h1>
        <p className="muted">
          El rol del día por ruta, precargado del día anterior o de la base guardada, y editable:
          unidades, turnos, horas, estados y notas. {level === 'jefe' ? 'Como jefe, solo lo ves: no puedes editarlo.' : ''}
        </p>
      </div>
      {error && <p className="bad">{error}</p>}
      {notice && <p className="good">{notice}</p>}

      <div className="row">
        <Field label="Fecha">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Ruta">
          <div className="row">
            {routes.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`chip ${r.id === routeId ? 'chip-ok' : 'chip-muted'}`}
                onClick={() => setRouteId(r.id)}
              >
                {r.name}
              </button>
            ))}
            {routes.length === 0 && (
              <span className="muted">
                Sin rutas visibles. El dueño las carga en «Tiempos de checada».
              </span>
            )}
          </div>
        </Field>
      </div>

      {route && !role && (
        <div className="card">
          <h2 className="section-title">
            Sin rol para {route.name} el {date}
          </h2>
          <p className="muted">
            El rol cambia cada día (rotan unidades y turnos). Precárgalo copiando el día anterior
            o la base guardada de la ruta, y ajústalo. O empieza vacío.
          </p>
          {canEdit ? (
            <div className="row">
              <Button onClick={() => handlePreload('previous')} busy={busy} disabled={!hasPrevious}>
                Copiar del día anterior
              </Button>
              <Button onClick={() => handlePreload('template')} busy={busy} disabled={!hasTemplate}>
                Cargar base guardada
              </Button>
              <Button variant="ghost" onClick={() => handlePreload('empty')} busy={busy}>
                Empezar vacío
              </Button>
            </div>
          ) : (
            <p className="muted">Aún no hay rol para este día y ruta.</p>
          )}
          {!hasPrevious && !hasTemplate && (
            <p className="muted">
              No hay rol anterior ni base guardada para esta ruta: empieza vacío o pídele al
              dueño que guarde una base.
            </p>
          )}
        </div>
      )}

      {route && role && (
        <>
          <div className="card">
            <div className="row-between">
              <h2 className="section-title">
                {route.name} · {date}
              </h2>
              <span className="chip chip-muted">
                {role.status === 'terminado' ? 'Terminado' : role.status === 'en_curso' ? 'En curso' : 'Programado'}
              </span>
            </div>
            {canEdit && (
              <div className="row">
                <Button variant="ghost" onClick={handleSaveTemplate} busy={busy}>
                  Guardar como base de la ruta
                </Button>
                {role.status !== 'terminado' && (
                  <Button variant="ghost" onClick={handleFinish}>
                    Marcar terminado
                  </Button>
                )}
              </div>
            )}
            <Field label="Notas del día (sustituciones, aviso de errores, reglas de frecuencia, dinero)">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder={'Ej. 27 TRABAJA POR 63 TURNO DE 5:30 RINCONES\nSI NOTAN ALGÚN ERROR, FAVOR DE AVISAR'}
                disabled={!canEdit}
              />
            </Field>
            {canEdit && (
              <Button variant="ghost" onClick={handleSaveNotes}>
                Guardar notas
              </Button>
            )}
          </div>

          {route.format === 'salidas' ? (
            <div className="card">
              <h2 className="section-title">Salidas de Jaltepec</h2>
              <p className="muted">
                Lista de salidas HORARIO/UNIDAD (sin turnos ni vueltas). Marca «SD» cuando la
                hora la lleva.
              </p>
              <div className="list">
                {[...items]
                  .sort((a, b) => a.departure_time.localeCompare(b.departure_time))
                  .map((item) => (
                    <div key={item.id} className="list-row">
                      <Field label="Hora">
                        <input
                          type="time"
                          value={item.departure_time}
                          disabled={!canEdit}
                          onChange={(e) => {
                            const v = e.target.value
                            void updateRoleItem(item.id, { departureTime: v }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                          }}
                        />
                      </Field>
                      <Field label="Unidad">
                        <select
                          value={item.unit_id ?? ''}
                          disabled={!canEdit}
                          onChange={(e) => {
                            const v = e.target.value || null
                            const unit = v ? unitById.get(v) : undefined
                            void updateRoleItem(item.id, {
                              unitId: v,
                              driverId: unit?.driver_id ?? item.driver_id,
                            }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                          }}
                        >
                          <option value="">Elige…</option>
                          {units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.unit_number}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <label className="field">
                        <span className="field-label">SD</span>
                        <input
                          type="checkbox"
                          checked={item.mark === 'SD'}
                          disabled={!canEdit}
                          onChange={(e) => {
                            void updateRoleItem(item.id, { mark: e.target.checked ? 'SD' : '' }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                          }}
                        />
                      </label>
                      <Field label="Nota">
                        <input
                          defaultValue={item.note}
                          disabled={!canEdit}
                          placeholder=""
                          onBlur={(e) => {
                            if (e.target.value !== item.note) {
                              void updateRoleItem(item.id, { note: e.target.value }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                            }
                          }}
                        />
                      </Field>
                      {canEdit && (
                        <button type="button" className="link bad" onClick={() => handleDeleteItem(item)}>
                          Quitar
                        </button>
                      )}
                    </div>
                  ))}
                {items.length === 0 && <p className="muted">Sin salidas todavía.</p>}
              </div>
              {canEdit && (
                <div className="row" style={{ marginTop: '0.6rem' }}>
                  <Field label="Unidad">
                    <select value={newUnitId} onChange={(e) => setNewUnitId(e.target.value)}>
                      <option value="">Elige la unidad…</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.unit_number}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Hora de salida">
                    <input type="time" value={newShift} onChange={(e) => setNewShift(e.target.value)} />
                  </Field>
                  <Button
                    onClick={async () => {
                      if (!newUnitId || !newShift) return
                      try {
                        await addRoleItem({
                          roleId: role.id,
                          unitId: newUnitId,
                          orderIndex: items.length,
                          departureTime: newShift,
                          driverId: unitById.get(newUnitId)?.driver_id ?? null,
                        })
                        setNewUnitId('')
                        await loadRole()
                      } catch (e) {
                        setError(e instanceof Error ? e.message : 'Error de conexión')
                      }
                    }}
                    disabled={!newUnitId || !newShift}
                  >
                    ＋ Agregar salida
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <>
              {items.map((item, idx) => (
                <div key={item.id} className="card">
                  <div className="row-between">
                    <h2 className="section-title">
                      {idx + 1}. Unidad {unitById.get(item.unit_id ?? '')?.unit_number ?? '—'}
                    </h2>
                    {canEdit && (
                      <button type="button" className="link bad" onClick={() => handleDeleteItem(item)}>
                        Quitar renglón
                      </button>
                    )}
                  </div>
                  <div className="row">
                    <Field label="Unidad">
                      <select
                        value={item.unit_id ?? ''}
                        disabled={!canEdit}
                        onChange={(e) => {
                          const v = e.target.value || null
                          const unit = v ? unitById.get(v) : undefined
                          void updateRoleItem(item.id, {
                            unitId: v,
                            driverId: unit?.driver_id ?? item.driver_id,
                          }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                        }}
                      >
                        <option value="">Elige…</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.unit_number}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="TURNO (hora de inicio)">
                      <input
                        type="time"
                        value={item.departure_time}
                        disabled={!canEdit}
                        onChange={(e) => {
                          const v = e.target.value
                          void updateRoleItem(item.id, { departureTime: v }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                        }}
                      />
                    </Field>
                    <Field label="Chofer">
                      <select
                        value={item.driver_id ?? ''}
                        disabled={!canEdit}
                        onChange={(e) => {
                          const v = e.target.value || null
                          void updateRoleItem(item.id, { driverId: v }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                        }}
                      >
                        <option value="">Sin chofer</option>
                        {activeDrivers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <Field label="Nota del renglón">
                    <input
                      defaultValue={item.note}
                      disabled={!canEdit}
                      placeholder="Ej. NO BAJO FUE POR LA 31"
                      onBlur={(e) => {
                        if (e.target.value !== item.note) {
                          void updateRoleItem(item.id, { note: e.target.value }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                        }
                      }}
                    />
                  </Field>
                  <h3 className="section-title">Vueltas (llegadas a los extremos)</h3>
                  <div className="list">
                    {item.rounds.map((r) => (
                      <div key={r.id} className="list-row">
                        <b>{roundLabel(r.round_index)}</b>
                        <Field label="Central">
                          <input
                            type="time"
                            value={r.central_at ?? ''}
                            disabled={!canEdit || r.status !== null}
                            onChange={(e) => {
                              const v = e.target.value || null
                              void updateItemRound(r.id, { centralAt: v }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                            }}
                          />
                        </Field>
                        <Field label="Destino">
                          <input
                            type="time"
                            value={r.destination_at ?? ''}
                            disabled={!canEdit || r.status !== null}
                            onChange={(e) => {
                              const v = e.target.value || null
                              void updateItemRound(r.id, { destinationAt: v }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                            }}
                          />
                        </Field>
                        <Field label="Estado">
                          <select
                            value={r.status ?? ''}
                            disabled={!canEdit}
                            onChange={(e) => {
                              const v = (e.target.value || null) as CheckinStatus | null
                              void updateItemRound(r.id, { status: v }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                            }}
                          >
                            <option value="">Hora normal</option>
                            {SPECIAL_STATUSES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Nota">
                          <input
                            defaultValue={r.note}
                            disabled={!canEdit}
                            placeholder="Ej. PEDREGAL, 6:02 - 7:11"
                            onBlur={(e) => {
                              if (e.target.value !== r.note) {
                                void updateItemRound(r.id, { note: e.target.value }).then(loadRole).catch((er) => setError(er instanceof Error ? er.message : 'Error'))
                              }
                            }}
                          />
                        </Field>
                        {canEdit && item.rounds.length > 1 && (
                          <button
                            type="button"
                            className="link bad"
                            onClick={async () => {
                              try {
                                await deleteItemRound(r.id)
                                await loadRole()
                              } catch (e) {
                                setError(e instanceof Error ? e.message : 'Error de conexión')
                              }
                            }}
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {canEdit && (
                    <div className="row" style={{ marginTop: '0.6rem' }}>
                      <Button variant="ghost" onClick={() => handleAddRound(item)}>
                        ＋ Agregar vuelta
                      </Button>
                      <Button variant="ghost" onClick={() => handleRecalc(item)}>
                        Recalcular horas desde el TURNO
                      </Button>
                      <span className="muted">
                        Chofer: {driverById.get(item.driver_id ?? '')?.name ?? '—'}
                      </span>
                    </div>
                  )}
                </div>
              ))}
              {items.length === 0 && (
                <p className="muted">El rol no tiene renglones todavía. Agrega la primera unidad.</p>
              )}
              {canEdit && (
                <div className="card">
                  <h2 className="section-title">Agregar unidad al rol</h2>
                  <div className="row">
                    <Field label="Unidad">
                      <select value={newUnitId} onChange={(e) => setNewUnitId(e.target.value)}>
                        <option value="">Elige la unidad…</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.unit_number}
                            {u.status !== 'activa' ? ` (${u.status})` : ''}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="TURNO">
                      <input type="time" value={newShift} onChange={(e) => setNewShift(e.target.value)} />
                    </Field>
                    <Button onClick={handleAddItem} disabled={!newUnitId || !newShift}>
                      ＋ Agregar con vueltas generadas
                    </Button>
                  </div>
                  <p className="muted">
                    Las vueltas se generan desde el TURNO (primera Central a los 65 min, luego
                    cada tramo 70 min) y quedan editables. Si la unidad no está en la lista,
                    el dueño la registra en «Unidades y datos».
                  </p>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
