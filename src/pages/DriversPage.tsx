// Módulo Choferes (solo dueño): catálogo de operadores con teléfono
// de llamada directa y semáforos de licencia y tarjetón. Chips de
// ruta: tocar una ruta muestra sus choferes (con su unidad en la
// ruta) y las unidades de esa ruta; "Sin asignar" deja los choferes
// sin unidad. Tocar una tarjeta de chofer abre la edición en bottom
// sheet; tocar una unidad va a su detalle.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Driver, Route, Unit } from '../lib/checador'
import { fetchDrivers, fetchRoutes, fetchUnits } from '../lib/data'
import {
  UNIT_STATUS_LABELS,
  alertSummary,
  driverContextsLabel,
  driversOfRoute,
  formatPhone,
  matchesSearch,
  substituteLabel,
  unassignedDrivers,
  unitDocAlerts,
  unitsOfRoute,
  type DriverUnitContext,
} from '../lib/fleet'
import { orderRouteTabs } from '../lib/routeTabs'
import {
  AlertIcon,
  CallButton,
  DocBadge,
  DriverFormSheet,
  SearchIcon,
  TarjetonBadge,
} from '../components/FleetSheets'

/** Chip elegido: todas las rutas, sin asignar, o el id de una ruta. */
type RouteSel = 'todas' | 'sin-asignar' | string

function DriverCard({
  driver,
  contexts,
  onTap,
}: {
  driver: Driver
  /** Unidades del chofer en la ruta elegida; sin esto, tarjeta normal. */
  contexts?: DriverUnitContext[]
  onTap: () => void
}) {
  return (
    <article className="fleet-card fleet-card--tap" onClick={onTap}>
      <div className="fleet-card-main">
        <div className="fleet-card-text">
          <h3 className="fleet-name">{driver.name}</h3>
          <p className="fleet-sub">
            {driver.phone ? formatPhone(driver.phone) : 'Sin teléfono'}
            {driver.license_type ? ` · ${driver.license_type}` : ''}
          </p>
          {contexts && contexts.length > 0 && (
            <p className="driver-context">{driverContextsLabel(contexts)}</p>
          )}
        </div>
        <CallButton phone={driver.phone} name={driver.name} />
      </div>
      <div className="fleet-badges">
        <DocBadge name="Licencia" expiredWord="vencida" expiry={driver.license_expiry} />
        <TarjetonBadge driver={driver} />
      </div>
    </article>
  )
}

function UnitMiniCard({
  unit,
  planta,
  suplente,
  onTap,
}: {
  unit: Unit
  planta: Driver | null
  suplente: Driver | null
  onTap: () => void
}) {
  const alerts = unitDocAlerts(unit, planta, suplente)
  const summary = alertSummary(alerts)
  const suplenteTag = substituteLabel(unit, suplente?.name)
  return (
    <article className="fleet-card fleet-card--tap" onClick={onTap}>
      <div className="fleet-card-main">
        <span className="eco-badge">{unit.unit_number}</span>
        <div className="fleet-card-text">
          <p className="fleet-sub fleet-sub--strong">{unit.plates || 'Sin placas'}</p>
          <p className="fleet-sub">
            {planta ? `Chofer: ${planta.name}` : 'Sin chofer asignado'}
          </p>
        </div>
        <span className={`unit-status unit-status--${unit.status}`}>
          {UNIT_STATUS_LABELS[unit.status]}
        </span>
      </div>
      {suplenteTag && <p className="suplente-tag">{suplenteTag}</p>}
      {summary && (
        <p className={`alert-line${alerts[0].status === 'vencido' ? ' alert-line--bad' : ''}`}>
          <AlertIcon />
          {summary}
        </p>
      )}
    </article>
  )
}

export default function DriversPage({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [routes, setRoutes] = useState<Route[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [routeSel, setRouteSel] = useState<RouteSel>('todas')
  /** Sheet abierto: 'nuevo' o el chofer a editar; null = ninguno. */
  const [sheet, setSheet] = useState<'nuevo' | Driver | null>(null)

  const load = useCallback(async () => {
    try {
      const [d, u, r] = await Promise.all([fetchDrivers(), fetchUnits(), fetchRoutes()])
      setDrivers(d)
      setUnits(u)
      setRoutes(r)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, userId])

  const orderedRoutes = useMemo(() => orderRouteTabs(routes), [routes])
  const driversById = useMemo(() => new Map(drivers.map((d) => [d.id, d])), [drivers])
  const unassigned = useMemo(() => unassignedDrivers(drivers, units), [drivers, units])

  // Si el chip elegido ya no existe (p. ej. ya no hay sin asignar),
  // se vuelve a "Todas" sin perder la pantalla.
  const sel: RouteSel =
    routeSel === 'sin-asignar' && unassigned.length === 0
      ? 'todas'
      : routeSel !== 'todas' &&
          routeSel !== 'sin-asignar' &&
          !routes.some((r) => r.id === routeSel)
        ? 'todas'
        : routeSel
  const selRoute =
    sel !== 'todas' && sel !== 'sin-asignar'
      ? (routes.find((r) => r.id === sel) ?? null)
      : null

  const routeDrivers = useMemo(
    () => (selRoute ? driversOfRoute(drivers, units, selRoute.id) : []),
    [drivers, units, selRoute],
  )
  const routeUnits = useMemo(
    () => (selRoute ? unitsOfRoute(units, selRoute.id) : []),
    [units, selRoute],
  )
  const visibleRouteDrivers = routeDrivers.filter((r) =>
    matchesSearch(query, [r.driver.name, r.driver.phone]),
  )
  const visibleRouteUnits = routeUnits.filter((u) =>
    matchesSearch(query, [u.unit_number, u.plates]),
  )
  const visibleAll = drivers.filter((d) => matchesSearch(query, [d.name, d.phone]))
  const visibleUnassigned = unassigned.filter((d) =>
    matchesSearch(query, [d.name, d.phone]),
  )

  return (
    <div className="fleet-page">
      <div className="fleet-head">
        <div className="fleet-search">
          <SearchIcon />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar chofer o teléfono…"
            aria-label="Buscar chofer"
            type="search"
          />
        </div>
        <button
          type="button"
          className="btn btn-primary fleet-add"
          onClick={() => setSheet('nuevo')}
        >
          + Nuevo Chofer
        </button>
      </div>

      <div className="filter-chips" role="tablist" aria-label="Filtrar choferes por ruta">
        <button
          type="button"
          role="tab"
          aria-selected={sel === 'todas'}
          className={`filter-chip${sel === 'todas' ? ' filter-chip--on' : ''}`}
          onClick={() => setRouteSel('todas')}
        >
          Todas
        </button>
        {orderedRoutes.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={sel === r.id}
            className={`filter-chip${sel === r.id ? ' filter-chip--on' : ''}`}
            onClick={() => setRouteSel(r.id)}
          >
            {r.name}
          </button>
        ))}
        {unassigned.length > 0 && (
          <button
            type="button"
            role="tab"
            aria-selected={sel === 'sin-asignar'}
            className={`filter-chip${sel === 'sin-asignar' ? ' filter-chip--on' : ''}`}
            onClick={() => setRouteSel('sin-asignar')}
          >
            Sin asignar
          </button>
        )}
      </div>

      {error && <p className="bad">{error}</p>}
      {loading ? (
        <p className="muted">Cargando choferes…</p>
      ) : selRoute ? (
        <>
          <section className="fleet-section">
            <h2 className="fleet-section-title">
              Choferes de {selRoute.name} ({visibleRouteDrivers.length})
            </h2>
            {routeDrivers.length === 0 ? (
              <p className="fleet-empty">Sin choferes en esta ruta todavía</p>
            ) : visibleRouteDrivers.length === 0 ? (
              <p className="fleet-empty">Ningún chofer coincide con “{query}”.</p>
            ) : (
              <div className="fleet-list">
                {visibleRouteDrivers.map(({ driver, contexts }) => (
                  <DriverCard
                    key={driver.id}
                    driver={driver}
                    contexts={contexts}
                    onTap={() => setSheet(driver)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="fleet-section">
            <h2 className="fleet-section-title">
              Unidades de {selRoute.name} ({visibleRouteUnits.length})
            </h2>
            {routeUnits.length === 0 ? (
              <p className="fleet-empty">Sin unidades en esta ruta todavía</p>
            ) : visibleRouteUnits.length === 0 ? (
              <p className="fleet-empty">Ninguna unidad coincide con “{query}”.</p>
            ) : (
              <div className="fleet-list">
                {visibleRouteUnits.map((unit) => (
                  <UnitMiniCard
                    key={unit.id}
                    unit={unit}
                    planta={
                      unit.driver_id ? (driversById.get(unit.driver_id) ?? null) : null
                    }
                    suplente={
                      unit.substitute_driver_id
                        ? (driversById.get(unit.substitute_driver_id) ?? null)
                        : null
                    }
                    onTap={() => navigate(`/unidades/${unit.id}`)}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      ) : drivers.length === 0 ? (
        <p className="fleet-empty">
          Aún no hay choferes. Toca + Nuevo Chofer para registrar el primero.
        </p>
      ) : (sel === 'sin-asignar' ? visibleUnassigned : visibleAll).length === 0 ? (
        <p className="fleet-empty">Ningún chofer coincide con “{query}”.</p>
      ) : (
        <div className="fleet-list">
          {(sel === 'sin-asignar' ? visibleUnassigned : visibleAll).map((d) => (
            <DriverCard key={d.id} driver={d} onTap={() => setSheet(d)} />
          ))}
        </div>
      )}

      {sheet !== null && (
        <DriverFormSheet
          driver={sheet === 'nuevo' ? null : sheet}
          userId={userId}
          units={units}
          onClose={() => setSheet(null)}
          onSaved={() => {
            setSheet(null)
            void load()
          }}
          onDeleted={() => {
            setSheet(null)
            void load()
          }}
        />
      )}
    </div>
  )
}
