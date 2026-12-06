import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchCheckins,
  fetchItemsWithRounds,
  fetchPermitsExpiring,
  fetchRolesByDate,
  fetchRoutes,
  fetchUnits,
} from '../lib/data'
import { daysUntil, deltaLabel, specialLabel, timeLabel, todayLocal } from '../lib/checador'
import type { Checkin, Permit, Role, Unit } from '../lib/checador'

export default function Home({ userId }: { userId: string }) {
  const [roles, setRoles] = useState<Role[]>([])
  const [routeNames, setRouteNames] = useState<Map<string, string>>(new Map())
  const [units, setUnits] = useState<Unit[]>([])
  const [workingCount, setWorkingCount] = useState(0)
  const [itemUnit, setItemUnit] = useState<Map<string, string>>(new Map())
  const [late, setLate] = useState<Checkin[]>([])
  const [permits, setPermits] = useState<(Permit & { unit_number: string })[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const today = todayLocal()
        const [r, routes, u] = await Promise.all([
          fetchRolesByDate(today),
          fetchRoutes(),
          fetchUnits(),
        ])
        if (!alive) return
        setRoles(r)
        setRouteNames(new Map(routes.map((x) => [x.id, x.name])))
        setUnits(u)
        const unitById = new Map(u.map((x) => [x.id, x.unit_number]))
        let working = 0
        const itemToUnit = new Map<string, string>()
        for (const role of r) {
          const items = await fetchItemsWithRounds(role.id)
          working += items.length
          for (const it of items) {
            if (it.unit_id) itemToUnit.set(it.id, unitById.get(it.unit_id) ?? '—')
          }
        }
        if (!alive) return
        setWorkingCount(working)
        setItemUnit(itemToUnit)
        const [checkins, exp] = await Promise.all([
          fetchCheckins(r.map((x) => x.id)),
          fetchPermitsExpiring(
            u.map((x) => x.id),
            15,
          ),
        ])
        if (!alive) return
        setLate(
          checkins
            .filter((c) => c.status === 'tarde')
            .sort((a, b) => (b.delta_minutes ?? 0) - (a.delta_minutes ?? 0)),
        )
        setPermits(exp)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Error de conexión')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [userId])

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
        <h1>Tablero de hoy</h1>
        <p className="muted">
          {new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}
        </p>
      </div>
      {error && <p className="bad">{error}</p>}

      <div className="stats">
        <div className="stat">
          <div className="stat-num">{workingCount}</div>
          <div className="stat-label">Unidades trabajando hoy</div>
        </div>
        <div className="stat">
          <div className="stat-num">{late.length}</div>
          <div className="stat-label">Checadas con retraso</div>
        </div>
        <div className="stat">
          <div className="stat-num">{units.filter((u) => u.status === 'taller').length}</div>
          <div className="stat-label">Unidades en taller</div>
        </div>
        <div className="stat">
          <div className="stat-num">{permits.length}</div>
          <div className="stat-label">Permisos por vencer (15 días)</div>
        </div>
      </div>

      <section className="stack">
        <h2 className="section-title">Retrasos de hoy</h2>
        {late.length === 0 ? (
          <p className="muted">Sin retrasos registrados hoy.</p>
        ) : (
          <div className="list">
            {late.map((c) => (
              <div key={c.id} className="list-row">
                <div>
                  <b>Unidad {itemUnit.get(c.item_id) ?? '—'}</b>
                  <div className="muted">
                    Esperada {timeLabel(c.expected_at)} · Real{' '}
                    {c.actual_at ? timeLabel(c.actual_at) : '—'}
                  </div>
                </div>
                <span className="chip chip-late">
                  {c.delta_minutes !== null ? deltaLabel(c.delta_minutes) : 'tarde'}
                </span>
              </div>
            ))}
          </div>
        )}
        <Link className="btn btn-ghost" to="/checadas">
          Ver checadas de hoy
        </Link>
      </section>

      <section className="stack">
        <h2 className="section-title">Permisos por vencer</h2>
        {permits.length === 0 ? (
          <p className="muted">Ningún permiso vence en los próximos 15 días.</p>
        ) : (
          <div className="list">
            {permits.map((p) => {
              const d = daysUntil(p.expires_at)
              return (
                <div key={p.id} className="list-row">
                  <div>
                    <b>
                      Unidad {p.unit_number} · {p.name}
                    </b>
                    <div className="muted">Vence {p.expires_at}</div>
                  </div>
                  <span className={`chip ${d < 0 ? 'chip-late' : d <= 7 ? 'chip-special' : 'chip-muted'}`}>
                    {d < 0 ? `vencido hace ${-d} días` : d === 0 ? 'vence hoy' : `en ${d} días`}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="stack">
        <h2 className="section-title">Roles de hoy</h2>
        {roles.length === 0 ? (
          <p className="muted">
            No hay roles para hoy. <Link to="/roles">Arma el rol del día</Link>.
          </p>
        ) : (
          <div className="list">
            {roles.map((r) => (
              <div key={r.id} className="list-row">
                <div>
                  <b>{routeNames.get(r.route_id) ?? 'Ruta'}</b>
                  <div className="muted">
                    {r.status === 'terminado' ? 'Terminado' : r.status === 'en_curso' ? 'En curso' : 'Programado'}
                    {r.notes ? ` · ${r.notes.split('\n')[0]}` : ''}
                  </div>
                </div>
                <Link className="btn btn-ghost" to="/roles">
                  Ver rol
                </Link>
              </div>
            ))}
          </div>
        )}
        <p className="muted">
          Estados especiales de la hoja ({specialLabel('talacha')},{' '}
          {specialLabel('se_salio')}, {specialLabel('pago')}, {specialLabel('sancion')},{' '}
          {specialLabel('no_subio')}, {specialLabel('no_llego')}, {specialLabel('taller')},{' '}
          {specialLabel('permiso')}) se registran en <Link to="/checadas">Checadas de hoy</Link>.
        </p>
      </section>
    </div>
  )
}
