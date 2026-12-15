// Módulo Unidades (solo dueño): flotilla con ruta asignada, chofer de
// planta, suplente temporal y alertas de documentos por vencer.
// Filtros por ruta y por estado (se combinan), buscador y sheets de
// alta/edición y de cambio de chofer. "Ver detalle" lleva a
// /unidades/:id.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Driver, Route, Unit } from '../lib/checador'
import { fetchDrivers, fetchRoutes, fetchUnits } from '../lib/data'
import {
  UNIT_FILTERS,
  UNIT_STATUS_LABELS,
  alertSummary,
  filterUnits,
  substituteLabel,
  unitDocAlerts,
  type UnitFilter,
} from '../lib/fleet'
import {
  AlertIcon,
  ChangeDriverSheet,
  SearchIcon,
  UnitFormSheet,
} from '../components/FleetSheets'
import { orderRouteTabs } from '../lib/routeTabs'

type Sheet = { kind: 'nueva' } | { kind: 'cambiar'; unit: Unit } | null

export default function UnitsPage({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const [units, setUnits] = useState<Unit[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [routes, setRoutes] = useState<Route[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<UnitFilter>('todas')
  /** Ruta elegida en los chips: 'todas' o el id de una ruta. */
  const [routeSel, setRouteSel] = useState<string>('todas')
  const [query, setQuery] = useState('')
  const [sheet, setSheet] = useState<Sheet>(null)

  const load = useCallback(async () => {
    try {
      const [u, d, r] = await Promise.all([fetchUnits(), fetchDrivers(), fetchRoutes()])
      setUnits(u)
      setDrivers(d)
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

  const driversById = useMemo(() => new Map(drivers.map((d) => [d.id, d])), [drivers])
  const routesById = useMemo(() => new Map(routes.map((r) => [r.id, r])), [routes])
  const orderedRoutes = useMemo(() => orderRouteTabs(routes), [routes])
  // Si la ruta elegida ya no existe, se vuelve a "Todas".
  const selRouteId =
    routeSel !== 'todas' && routes.some((r) => r.id === routeSel) ? routeSel : null
  const visible = useMemo(
    () => filterUnits(units, driversById, filter, query, selRouteId),
    [units, driversById, filter, query, selRouteId],
  )

  function closeAndReload() {
    setSheet(null)
    void load()
  }

  return (
    <div className="fleet-page">
      <div className="fleet-head">
        <div className="fleet-search">
          <SearchIcon />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por número económico o placas..."
            aria-label="Buscar unidad"
            type="search"
          />
        </div>
        <button
          type="button"
          className="btn btn-primary fleet-add"
          onClick={() => setSheet({ kind: 'nueva' })}
        >
          + Nueva Unidad
        </button>
      </div>

      <div className="filter-chips" role="tablist" aria-label="Filtrar unidades">
        {UNIT_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            role="tab"
            aria-selected={filter === f.value}
            className={`filter-chip${filter === f.value ? ' filter-chip--on' : ''}`}
            onClick={() => setFilter(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="filter-chips" role="tablist" aria-label="Filtrar unidades por ruta">
        <button
          type="button"
          role="tab"
          aria-selected={selRouteId === null}
          className={`filter-chip${selRouteId === null ? ' filter-chip--on' : ''}`}
          onClick={() => setRouteSel('todas')}
        >
          Todas
        </button>
        {orderedRoutes.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={selRouteId === r.id}
            className={`filter-chip${selRouteId === r.id ? ' filter-chip--on' : ''}`}
            onClick={() => setRouteSel(r.id)}
          >
            {r.name}
          </button>
        ))}
      </div>

      {error && <p className="bad">{error}</p>}
      {loading ? (
        <p className="muted">Cargando unidades…</p>
      ) : units.length === 0 ? (
        <p className="fleet-empty">
          Aún no hay unidades. Toca + Nueva Unidad para registrar la primera.
        </p>
      ) : visible.length === 0 ? (
        <p className="fleet-empty">
          {filter === 'documentos'
            ? 'Ninguna unidad tiene documentos por vencer.'
            : 'Ninguna unidad coincide con el filtro o la búsqueda.'}
        </p>
      ) : (
        <div className="fleet-list">
          {visible.map((unit) => {
            const planta = unit.driver_id ? (driversById.get(unit.driver_id) ?? null) : null
            const suplente = unit.substitute_driver_id
              ? (driversById.get(unit.substitute_driver_id) ?? null)
              : null
            const alerts = unitDocAlerts(unit, planta, suplente)
            const summary = alertSummary(alerts)
            const suplenteTag = substituteLabel(unit, suplente?.name)
            const routeName = unit.route_id
              ? (routesById.get(unit.route_id)?.name ?? 'Sin ruta')
              : 'Sin ruta'
            return (
              <article key={unit.id} className="fleet-card">
                <div className="fleet-card-main">
                  <span className="eco-badge">{unit.unit_number}</span>
                  <div className="fleet-card-text">
                    <p className="fleet-sub fleet-sub--strong">
                      {unit.plates || 'Sin placas'} · {routeName}
                    </p>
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
                  <p
                    className={`alert-line${
                      alerts[0].status === 'vencido' ? ' alert-line--bad' : ''
                    }`}
                  >
                    <AlertIcon />
                    {summary}
                  </p>
                )}
                <div className="fleet-card-actions">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setSheet({ kind: 'cambiar', unit })}
                  >
                    Cambiar chofer
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => navigate(`/unidades/${unit.id}`)}
                  >
                    Ver detalle
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {sheet?.kind === 'nueva' && (
        <UnitFormSheet
          unit={null}
          userId={userId}
          routes={routes}
          drivers={drivers}
          onClose={() => setSheet(null)}
          onSaved={closeAndReload}
        />
      )}
      {sheet?.kind === 'cambiar' && (
        <ChangeDriverSheet
          unit={sheet.unit}
          drivers={drivers}
          userId={userId}
          onClose={() => setSheet(null)}
          onSaved={closeAndReload}
        />
      )}
    </div>
  )
}
