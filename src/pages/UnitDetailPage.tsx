// Detalle de una unidad (solo dueño): chofer en turno con sus
// documentos, papeles de la unidad con semáforos e historial
// reciente de cambios de chofer y checadas.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  specialLabel,
  timeLabel,
  type Checkin,
  type Driver,
  type DriverChange,
  type Route,
  type Unit,
} from '../lib/checador'
import {
  fetchDriverChanges,
  fetchDrivers,
  fetchRoutes,
  fetchUnit,
  fetchUnitCheckins,
} from '../lib/data'
import {
  UNIT_STATUS_LABELS,
  dayMonthLabel,
  driverChangeLabel,
  expiryLabel,
  formatPhone,
  substituteLabel,
} from '../lib/fleet'
import {
  CallButton,
  ChangeDriverSheet,
  DocBadge,
  TarjetonBadge,
  UnitFormSheet,
} from '../components/FleetSheets'

type Sheet = 'editar' | 'cambiar' | null

function BackIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 5l-7 7 7 7" />
    </svg>
  )
}

/** Tarjeta de un chofer dentro del bloque "Chofer en turno". */
function DriverBlock({
  driver,
  role,
  active,
}: {
  driver: Driver
  role: string
  active: boolean
}) {
  return (
    <div className={`driver-block${active ? ' driver-block--active' : ''}`}>
      <div className="fleet-card-main">
        <div className="fleet-card-text">
          <p className="driver-role">{role}</p>
          <h3 className="fleet-name">{driver.name}</h3>
          <p className="fleet-sub">
            {driver.phone ? formatPhone(driver.phone) : 'Sin teléfono'}
            {driver.license_type ? ` · Licencia ${driver.license_type}` : ''}
          </p>
        </div>
        <CallButton phone={driver.phone} name={driver.name} withLabel />
      </div>
      <div className="fleet-badges">
        <DocBadge name="Licencia" expiredWord="vencida" expiry={driver.license_expiry} />
        <TarjetonBadge driver={driver} />
        {driver.has_tarjeton && driver.tarjeton_folio && (
          <span className="doc-badge doc-badge--sin_fecha">
            Folio {driver.tarjeton_folio}
          </span>
        )}
      </div>
    </div>
  )
}

/** Tarjeta semáforo de un papel de la unidad. */
function DocCard({
  title,
  number,
  expiredWord,
  expiry,
}: {
  title: string
  number?: string
  expiredWord: 'vencido' | 'vencida'
  expiry: string | null | undefined
}) {
  return (
    <div className="doc-card">
      <div className="doc-card-head">
        <span className="doc-card-title">{title}</span>
        <DocBadge name={title} expiredWord={expiredWord} expiry={expiry} compact />
      </div>
      {number && <p className="fleet-sub">No. {number}</p>}
      <p className="fleet-sub">{expiryLabel(expiry)}</p>
    </div>
  )
}

function checkinStatusChip(c: Checkin) {
  if (c.status === 'a_tiempo') return <span className="chip chip-ok">A tiempo</span>
  if (c.status === 'tarde') return <span className="chip chip-late">Tarde</span>
  if (c.status === 'temprano') return <span className="chip chip-early">Temprano</span>
  if (c.status) return <span className="chip chip-special">{specialLabel(c.status)}</span>
  return <span className="chip chip-muted">Sin registrar</span>
}

export default function UnitDetailPage({ userId }: { userId: string }) {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [unit, setUnit] = useState<Unit | null>(null)
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [routes, setRoutes] = useState<Route[]>([])
  const [changes, setChanges] = useState<DriverChange[]>([])
  const [checkins, setCheckins] = useState<(Checkin & { checkpoint_name: string })[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Sheet>(null)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const [u, d, r, ch, ck] = await Promise.all([
        fetchUnit(id),
        fetchDrivers(),
        fetchRoutes(),
        fetchDriverChanges(id),
        fetchUnitCheckins(id),
      ])
      setUnit(u)
      setDrivers(d)
      setRoutes(r)
      setChanges(ch)
      setCheckins(ck)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load, userId])

  const driversById = useMemo(() => new Map(drivers.map((d) => [d.id, d])), [drivers])
  const namesById = useMemo(
    () => new Map(drivers.map((d) => [d.id, d.name])),
    [drivers],
  )

  function closeAndReload() {
    setSheet(null)
    void load()
  }

  if (loading) {
    return (
      <div className="fleet-page">
        <p className="muted">Cargando unidad…</p>
      </div>
    )
  }

  if (!unit) {
    return (
      <div className="fleet-page">
        <button type="button" className="back-btn" onClick={() => navigate('/unidades')}>
          <BackIcon /> Unidades
        </button>
        {error && <p className="bad">{error}</p>}
        <p className="fleet-empty">Esta unidad no existe o ya no está registrada.</p>
      </div>
    )
  }

  const planta = unit.driver_id ? (driversById.get(unit.driver_id) ?? null) : null
  const suplente = unit.substitute_driver_id
    ? (driversById.get(unit.substitute_driver_id) ?? null)
    : null
  const suplenteTag = substituteLabel(unit, suplente?.name)
  const routeName = unit.route_id
    ? (routes.find((r) => r.id === unit.route_id)?.name ?? 'Sin ruta')
    : 'Sin ruta'
  const brandModel = [unit.brand, unit.model, unit.model_year ?? '']
    .filter((x) => String(x).trim())
    .join(' ')

  return (
    <div className="fleet-page">
      <div className="detail-head">
        <button
          type="button"
          className="back-btn"
          onClick={() => navigate('/unidades')}
          aria-label="Volver a Unidades"
        >
          <BackIcon />
        </button>
        <span className="eco-badge eco-badge--big">{unit.unit_number}</span>
        <span className={`unit-status unit-status--${unit.status}`}>
          {UNIT_STATUS_LABELS[unit.status]}
        </span>
        <button
          type="button"
          className="btn btn-ghost detail-edit"
          onClick={() => setSheet('editar')}
        >
          Editar unidad
        </button>
      </div>

      {error && <p className="bad">{error}</p>}

      <section className="fleet-section">
        <h2 className="fleet-section-title">Chofer en turno</h2>
        {!planta && !suplente ? (
          <p className="fleet-empty">
            Esta unidad no tiene chofer asignado. Asigna uno con “Cambiar chofer”.
          </p>
        ) : (
          <>
            {suplente && (
              <DriverBlock
                driver={suplente}
                role={suplenteTag ?? 'Suplente'}
                active
              />
            )}
            {planta && (
              <DriverBlock
                driver={planta}
                role="Chofer de planta"
                active={!suplente}
              />
            )}
            {!planta && suplente && (
              <p className="fleet-sub">Sin chofer de planta; maneja el suplente.</p>
            )}
          </>
        )}
        <button
          type="button"
          className="btn btn-primary fleet-wide"
          onClick={() => setSheet('cambiar')}
        >
          Cambiar chofer
        </button>
      </section>

      <section className="fleet-section">
        <h2 className="fleet-section-title">Datos y papeles de la unidad</h2>
        <div className="fleet-card">
          <p className="fleet-sub fleet-sub--strong">
            {unit.plates || 'Sin placas'} · {routeName}
          </p>
          <p className="fleet-sub">{brandModel || 'Sin marca/modelo registrado'}</p>
        </div>
        <div className="doc-grid">
          <DocCard
            title="Póliza de seguro"
            number={unit.insurance_policy}
            expiredWord="vencida"
            expiry={unit.insurance_expiry}
          />
          <DocCard
            title="Concesión / Permiso"
            number={unit.concession_number}
            expiredWord="vencida"
            expiry={unit.concession_expiry}
          />
          <DocCard
            title="Tarjeta de circulación"
            expiredWord="vencida"
            expiry={unit.circulation_expiry}
          />
        </div>
      </section>

      <section className="fleet-section">
        <h2 className="fleet-section-title">Historial reciente</h2>
        <h3 className="fleet-subhead">Cambios de chofer</h3>
        {changes.length === 0 ? (
          <p className="fleet-empty">Sin cambios de chofer registrados todavía.</p>
        ) : (
          <div className="history-list">
            {changes.map((c) => (
              <p key={c.id} className="history-row">
                <span className="history-date">
                  {dayMonthLabel(new Date(c.created_at))}
                </span>
                {driverChangeLabel(c, namesById)}
              </p>
            ))}
          </div>
        )}
        <h3 className="fleet-subhead">Últimas checadas</h3>
        {checkins.length === 0 ? (
          <p className="fleet-empty">Sin checadas registradas todavía.</p>
        ) : (
          <div className="history-list">
            {checkins.map((c) => {
              const when = c.actual_at ?? c.expected_at
              return (
                <p key={c.id} className="history-row">
                  <span className="history-date">
                    {dayMonthLabel(new Date(when))} · {timeLabel(when)}
                  </span>
                  <span className="history-main">{c.checkpoint_name}</span>
                  {checkinStatusChip(c)}
                </p>
              )
            })}
          </div>
        )}
      </section>

      {sheet === 'editar' && (
        <UnitFormSheet
          unit={unit}
          userId={userId}
          routes={routes}
          drivers={drivers}
          onClose={() => setSheet(null)}
          onSaved={closeAndReload}
          onDeleted={() => navigate('/unidades')}
        />
      )}
      {sheet === 'cambiar' && (
        <ChangeDriverSheet
          unit={unit}
          drivers={drivers}
          userId={userId}
          onClose={() => setSheet(null)}
          onSaved={closeAndReload}
        />
      )}
    </div>
  )
}
