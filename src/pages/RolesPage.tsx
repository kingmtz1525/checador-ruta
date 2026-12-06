import { useEffect, useState } from 'react'
import { Button, Field } from '../ui/ui'
import {
  copyRoleFromPrevious,
  copyRoleFromTemplate,
  createRole,
  fetchDrivers,
  fetchItemsWithRounds,
  fetchLatestRoleBefore,
  fetchRole,
  fetchRoutes,
  fetchTemplate,
  fetchUnits,
  saveTemplateFromRole,
  setRoleStatus,
  updateRoleNotes,
} from '../lib/data'
import { todayLocal } from '../lib/checador'
import type { Driver, Role, Route, Unit, UserLevel } from '../lib/checador'
import RoleGrid from './RoleGrid'
import type { ItemWithRounds } from './RoleGrid'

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
  // Cambia cada vez que el rol se recarga de la base: la tabla editable
  // se sincroniza entonces (sus guardados de celda no recargan nada).
  const [roleVersion, setRoleVersion] = useState(0)
  // Estado del rol del día por ruta, para la lista de rutas.
  const [routeStatus, setRouteStatus] = useState<Map<string, { ready: boolean; count: number }>>(new Map())
  const [statusLoading, setStatusLoading] = useState(false)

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
        // Sin selección inicial: la lista de rutas es la pantalla de entrada
        // y la ruta se elige tocando su tarjeta.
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
    // Limpia el rol anterior para no mostrar datos de otra ruta mientras carga.
    setRole(null)
    setItems([])
    setNotes('')
    setHasTemplate(false)
    setHasPrevious(false)
    try {
      const r = await fetchRole(routeId, date)
      setRole(r)
      setNotes(r?.notes ?? '')
      if (r) {
        setItems(await fetchItemsWithRounds(r.id))
        setRoleVersion((v) => v + 1)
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

  // Estado del rol del día por ruta, para la lista de rutas: si ya existe
  // el rol, cuántas unidades lleva; si no, "Sin rol todavía".
  useEffect(() => {
    if (routeId || routes.length === 0) return
    let alive = true
    setStatusLoading(true)
    ;(async () => {
      try {
        const entries = await Promise.all(
          routes.map(async (r) => {
            const found = await fetchRole(r.id, date)
            const count = found ? (await fetchItemsWithRounds(found.id)).length : 0
            return [r.id, { ready: !!found, count }] as const
          }),
        )
        if (alive) setRouteStatus(new Map(entries))
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      } finally {
        if (alive) setStatusLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [routes, date, routeId])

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

      {!route && (
        <>
          <div className="row">
            <Field label="Fecha">
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
          <div className="stack-lg">
            {routes.map((r) => {
              const st = routeStatus.get(r.id)
              return (
                <button
                  key={r.id}
                  type="button"
                  className="route-card"
                  onClick={() => {
                    setNotice(null)
                    setError(null)
                    setRouteId(r.id)
                  }}
                >
                  <span className="route-card-name">{r.name}</span>
                  <span className="muted">
                    {statusLoading || !st
                      ? 'Revisando…'
                      : st.ready
                        ? `Rol listo: ${st.count} ${st.count === 1 ? 'unidad' : 'unidades'}`
                        : 'Sin rol todavía'}
                  </span>
                </button>
              )
            })}
            {routes.length === 0 && (
              <p className="muted">Sin rutas visibles. El dueño las crea en «Rutas».</p>
            )}
          </div>
        </>
      )}

      {route && (
        <div className="row">
          <Button
            variant="ghost"
            onClick={() => {
              setNotice(null)
              setError(null)
              setRouteId('')
            }}
          >
            ← Rutas
          </Button>
          <Field label="Fecha">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
      )}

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

          <RoleGrid
            key={role.id}
            role={role}
            route={route}
            items={items}
            units={units}
            drivers={drivers}
            canEdit={canEdit}
            version={roleVersion}
          />
        </>
      )}
    </div>
  )
}
