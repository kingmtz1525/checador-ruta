import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Field } from '../ui/ui'
import UnitMap from '../components/UnitMap'
import type { MapBase, MapCheckpoint, MapUnit } from '../components/UnitMap'
import {
  addCheckpoint,
  addPosition,
  deleteCheckpoint,
  fetchAllCheckpointTimes,
  fetchAllCheckpoints,
  fetchCheckins,
  fetchItemsWithRounds,
  fetchLatestPositions,
  fetchPermitsExpiring,
  fetchRolesByDate,
  fetchRoutes,
  fetchUnits,
  registerCheckin,
  updateCheckpointLine,
  updateCheckpointPosition,
} from '../lib/data'
import { daysUntil, deltaLabel, expectedCheckinsForItem, specialLabel, timeLabel, todayLocal } from '../lib/checador'
import type { Checkin, Checkpoint, CheckpointDirection, CheckpointTime, Permit, Role, RoleItem, RoleRound, Route, Unit, UserLevel } from '../lib/checador'
import {
  APPROX_CENTRAL,
  HttpPollingProvider,
  SimulatedProvider,
  approxDestinationCoord,
  pathLengthM,
  resolveCheckpointCoord,
} from '../lib/gps'
import type { LatLng, PositionProvider, SimulatedUnitConfig, UnitPosition } from '../lib/gps'
import { CrossingDedup, DEFAULT_LINE_BEARING_DEG, DEFAULT_LINE_LENGTH_M, crossingKey, findPendingCrossing, formatCrossingNotice, unitDayStatus } from '../lib/crossing'
import { toMapCheckpoint } from '../lib/mapCheckpoints'

/** URL del endpoint de posiciones en vivo (ver el formato en
 *  `src/lib/gps.ts`). Sin ella, el GPS real no se puede activar. */
const GPS_API_URL = import.meta.env.VITE_GPS_API_URL as string | undefined

/** Una unidad del rol del día, con todo lo necesario para seguirla en el
 *  mapa y detectar sus cruces. Las checadas llevan lat/lng resueltos
 *  (guardados en la base o aproximados de arranque). */
interface TrackedUnit {
  role: Role
  routeId: string
  routeName: string
  item: RoleItem
  rounds: RoleRound[]
  checkpoints: Checkpoint[]
  times: CheckpointTime[]
  unitId: string
  unitNumber: string
}

interface Notice {
  id: string
  text: string
  at: Date
  late: boolean
}

interface MapPosition {
  lat: number
  lng: number
  at: Date
}

/** Camino de simulación de una unidad: CENTRAL → checadas de su ruta →
 *  destino. La unidad va y vuelve por el mismo camino. */
function buildSimConfigs(tracked: TrackedUnit[]): SimulatedUnitConfig[] {
  return tracked.map((t, i) => {
    const cps = [...t.checkpoints]
      .sort((a, b) => a.order_index - b.order_index)
      .filter((c) => c.lat !== null && c.lng !== null)
    const path: LatLng[] = [
      APPROX_CENTRAL,
      ...cps.map((c) => ({ lat: c.lat as number, lng: c.lng as number })),
      approxDestinationCoord(t.routeName),
    ]
    const length = pathLengthM(path)
    return {
      unitId: t.unitId,
      unitNumber: t.unitNumber,
      roleId: t.role.id,
      itemId: t.item.id,
      path,
      speedKmh: 28 + (i % 3) * 3,
      startOffsetM: length > 0 ? (i * 1500) % length : 0,
    }
  })
}

export default function Home({ userId, level }: { userId: string; level: UserLevel }) {
  const isOwner = level === 'dueno'
  const [roles, setRoles] = useState<Role[]>([])
  const [routeNames, setRouteNames] = useState<Map<string, string>>(new Map())
  const [allRoutes, setAllRoutes] = useState<Route[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [workingCount, setWorkingCount] = useState(0)
  const [itemUnit, setItemUnit] = useState<Map<string, string>>(new Map())
  const [late, setLate] = useState<Checkin[]>([])
  const [permits, setPermits] = useState<(Permit & { unit_number: string })[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Mapa en vivo y cruces.
  const [tracked, setTracked] = useState<TrackedUnit[]>([])
  const [checkpointsState, setCheckpointsState] = useState<Checkpoint[]>([])
  const [todayCheckins, setTodayCheckins] = useState<Checkin[]>([])
  const [positions, setPositions] = useState<Map<string, MapPosition>>(new Map())
  const [notices, setNotices] = useState<Notice[]>([])
  const [simOn, setSimOn] = useState(false)
  const [liveOn, setLiveOn] = useState(false)
  const [mapError, setMapError] = useState<string | null>(null)
  // Agregar punto desde el mapa (solo el dueño): se toca el mapa para
  // ubicarlo y luego se confirma con nombre, ruta y sentido.
  const [placing, setPlacing] = useState(false)
  const [pendingPoint, setPendingPoint] = useState<LatLng | null>(null)
  const [newCpName, setNewCpName] = useState('')
  const [newCpRouteId, setNewCpRouteId] = useState('')
  const [newCpDirection, setNewCpDirection] = useState<CheckpointDirection>('salida')
  // Datos vivos que el callback de posiciones necesita sin recrear el
  // proveedor en cada cambio (las metas se pueden arrastrar en caliente).
  const liveDataRef = useRef({ tracked: [] as TrackedUnit[], dedup: new CrossingDedup() })
  const lastSavedRef = useRef(new Map<string, number>())
  // Posición anterior por unidad: el cruce es el segmento entre la
  // posición anterior y la actual (no un punto aislado).
  const prevPosRef = useRef(new Map<string, { lat: number; lng: number; at: Date }>())

  useEffect(() => {
    liveDataRef.current.tracked = tracked
  }, [tracked])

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
        const names = new Map(routes.map((x) => [x.id, x.name]))
        setRoles(r)
        setRouteNames(names)
        setAllRoutes(routes)
        setUnits(u)
        const unitById = new Map(u.map((x) => [x.id, x.unit_number]))
        // El mapa muestra los puntos de TODAS las rutas, no solo las
        // que tienen rol hoy: si no, un punto como CHURUBUSCO (Pedregal)
        // no se ve cuando esa ruta aún no tiene rol armado.
        const allCps = await fetchAllCheckpoints(routes.map((x) => x.id))
        if (!alive) return
        setCheckpointsState(allCps)
        const cpsByRoute = new Map<string, Checkpoint[]>()
        for (const cp of allCps) {
          const list = cpsByRoute.get(cp.route_id) ?? []
          list.push(cp)
          cpsByRoute.set(cp.route_id, list)
        }
        const allTimes = await fetchAllCheckpointTimes(allCps.map((c) => c.id))
        if (!alive) return
        const timesByCp = new Map<string, CheckpointTime[]>()
        for (const t of allTimes) {
          const list = timesByCp.get(t.checkpoint_id) ?? []
          list.push(t)
          timesByCp.set(t.checkpoint_id, list)
        }
        let working = 0
        const itemToUnit = new Map<string, string>()
        const trackedList: TrackedUnit[] = []
        for (const role of r) {
          const items = await fetchItemsWithRounds(role.id)
          working += items.length
          const rawCps = cpsByRoute.get(role.route_id) ?? []
          const resolved = rawCps.map((cp) => {
            const res = resolveCheckpointCoord(cp.name, cp.lat, cp.lng)
            return res ? { ...cp, lat: res.lat, lng: res.lng } : cp
          })
          const times = rawCps.flatMap((cp) => timesByCp.get(cp.id) ?? [])
          for (const it of items) {
            if (it.unit_id) itemToUnit.set(it.id, unitById.get(it.unit_id) ?? '—')
            if (it.unit_id) {
              trackedList.push({
                role,
                routeId: role.route_id,
                routeName: names.get(role.route_id) ?? '',
                item: it,
                rounds: it.rounds,
                checkpoints: resolved,
                times,
                unitId: it.unit_id,
                unitNumber: unitById.get(it.unit_id) ?? '—',
              })
            }
          }
        }
        if (!alive) return
        setWorkingCount(working)
        setItemUnit(itemToUnit)
        setTracked(trackedList)
        const [checkins, exp] = await Promise.all([
          fetchCheckins(r.map((x) => x.id)),
          fetchPermitsExpiring(
            u.map((x) => x.id),
            15,
          ),
        ])
        if (!alive) return
        setTodayCheckins(checkins)
        liveDataRef.current.dedup = new CrossingDedup(checkins)
        setLate(
          checkins
            .filter((c) => c.status === 'tarde')
            .sort((a, b) => (b.delta_minutes ?? 0) - (a.delta_minutes ?? 0)),
        )
        setPermits(exp)
        const latest = await fetchLatestPositions(trackedList.map((t) => t.unitId))
        if (!alive) return
        setPositions(
          new Map(
            [...latest].map(([id, p]) => [
              id,
              { lat: p.lat, lng: p.lng, at: new Date(p.recorded_at) },
            ]),
          ),
        )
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

  // Cada posición que llega (de cualquier proveedor): se guarda en el
  // historial y se revisa si el segmento desde la posición anterior
  // cruzó la línea de una meta. Sin duplicados: la deduplicación en
  // sesión (`CrossingDedup`, sembrada con las checadas del día) y el
  // `registerCheckin` que no duplica en base de datos.
  async function handlePosition(pos: UnitPosition) {
    setPositions((prev) => {
      const next = new Map(prev)
      next.set(pos.unitId, { lat: pos.lat, lng: pos.lng, at: pos.at })
      return next
    })
    const prevPos = prevPosRef.current.get(pos.unitId) ?? null
    prevPosRef.current.set(pos.unitId, { lat: pos.lat, lng: pos.lng, at: pos.at })
    const last = lastSavedRef.current.get(pos.unitId) ?? 0
    if (pos.at.getTime() - last >= 10000) {
      lastSavedRef.current.set(pos.unitId, pos.at.getTime())
      try {
        await addPosition({
          unitId: pos.unitId,
          roleId: pos.roleId,
          lat: pos.lat,
          lng: pos.lng,
          recordedAt: pos.at,
        })
      } catch {
        // Se reintenta con la siguiente posición; el mapa no se rompe.
      }
    }
    const data = liveDataRef.current
    const unit =
      data.tracked.find((t) => pos.itemId !== null && t.item.id === pos.itemId) ??
      data.tracked.find((t) => t.unitNumber === pos.unitNumber)
    if (!unit) return
    const expected = expectedCheckinsForItem(unit.role, unit.rounds, unit.checkpoints, unit.times)
    const pending = findPendingCrossing({
      prev: prevPos,
      lat: pos.lat,
      lng: pos.lng,
      at: pos.at,
      itemId: unit.item.id,
      expected,
      doneKeys: data.dedup,
    })
    if (!pending || pending.expected.expectedAt === null) return
    try {
      const registered = await registerCheckin({
        roleId: unit.role.id,
        itemId: unit.item.id,
        checkpointId: pending.expected.checkpoint.id,
        roundIndex: pending.expected.roundIndex,
        expected: pending.expected.expectedAt,
        actual: pending.crossedAt,
        source: 'gps',
      })
      data.dedup.mark(crossingKey(unit.item.id, pending.expected.checkpoint.id, pending.expected.roundIndex))
      setTodayCheckins((prev) => [...prev, registered])
      if (registered.status === 'tarde') {
        setLate((prev) =>
          [...prev, registered].sort((a, b) => (b.delta_minutes ?? 0) - (a.delta_minutes ?? 0)),
        )
      }
      const text = formatCrossingNotice(
        unit.unitNumber,
        pending.expected.checkpoint.name,
        pending.crossedAt,
        pending.expected.expectedAt,
      )
      setNotices((prev) =>
        [{ id: registered.id, text, at: pending.crossedAt, late: registered.status === 'tarde' }, ...prev].slice(0, 20),
      )
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo registrar la checada')
    }
  }
  const handlePositionRef = useRef(handlePosition)
  useEffect(() => {
    handlePositionRef.current = handlePosition
  })

  // Proveedores de posiciones: simulación (demo) y/o GPS en vivo. Al
  // apagarlos, se detienen y dejan de emitir.
  useEffect(() => {
    if (!simOn && !liveOn) return
    const providers: PositionProvider[] = []
    if (simOn) providers.push(new SimulatedProvider(buildSimConfigs(liveDataRef.current.tracked)))
    if (liveOn && GPS_API_URL) providers.push(new HttpPollingProvider(GPS_API_URL))
    if (providers.length === 0) return
    const unsubs = providers.map((p) => p.subscribe((pos) => void handlePositionRef.current(pos)))
    for (const p of providers) p.start()
    return () => {
      for (const unsub of unsubs) unsub()
      for (const p of providers) p.stop()
    }
    // Solo importan los interruptores: los datos vivos van por ref.
  }, [simOn, liveOn])

  /** Vuelve a cargar los puntos de todas las rutas (tras agregar o
   *  quitar uno). */
  async function reloadCheckpoints() {
    const allCps = await fetchAllCheckpoints(allRoutes.map((x) => x.id))
    setCheckpointsState(allCps)
  }

  async function handleCreateCheckpoint() {
    if (!pendingPoint || !newCpName.trim() || !newCpRouteId) return
    try {
      const created = await addCheckpoint({
        routeId: newCpRouteId,
        name: newCpName,
        orderIndex: checkpointsState.filter((c) => c.route_id === newCpRouteId).length,
        direction: newCpDirection,
        lat: String(pendingPoint.lat),
        lng: String(pendingPoint.lng),
        bearingDeg: DEFAULT_LINE_BEARING_DEG,
        lineLengthM: DEFAULT_LINE_LENGTH_M,
      })
      await reloadCheckpoints()
      setPlacing(false)
      setPendingPoint(null)
      setNewCpName('')
      setMapError(null)
      setNotices((prev) =>
        [
          {
            id: `add-${created.id}`,
            text: `Punto ${created.name} creado — ya se ve en el mapa.`,
            at: new Date(),
            late: false,
          },
          ...prev,
        ].slice(0, 20),
      )
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo crear el punto')
    }
  }

  async function handleDeleteCheckpoint(checkpointId: string, name: string) {
    if (
      !window.confirm(
        `¿Quitar el punto ${name}? Sus tiempos por banda se borran con él.`,
      )
    )
      return
    try {
      await deleteCheckpoint(checkpointId, name)
      await reloadCheckpoints()
      setMapError(null)
      setNotices((prev) =>
        [
          {
            id: `del-${checkpointId}-${Date.now()}`,
            text: `Punto ${name} quitado.`,
            at: new Date(),
            late: false,
          },
          ...prev,
        ].slice(0, 20),
      )
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo quitar el punto')
    }
  }

  async function handleCheckpointDragged(checkpointId: string, lat: number, lng: number) {
    const name =
      checkpointsState.find((c) => c.id === checkpointId)?.name ??
      liveDataRef.current.tracked
        .flatMap((t) => t.checkpoints)
        .find((c) => c.id === checkpointId)?.name ??
      'checada'
    try {
      await updateCheckpointPosition(checkpointId, lat, lng)
      setCheckpointsState((prev) =>
        prev.map((c) => (c.id === checkpointId ? { ...c, lat, lng } : c)),
      )
      setTracked((prev) =>
        prev.map((t) => ({
          ...t,
          checkpoints: t.checkpoints.map((c) =>
            c.id === checkpointId ? { ...c, lat, lng } : c,
          ),
        })),
      )
      setMapError(null)
      setNotices((prev) =>
        [
          {
            id: `drag-${checkpointId}-${Date.now()}`,
            text: `Meta ${name} movida a ${lat.toFixed(5)}, ${lng.toFixed(5)} — guardada.`,
            at: new Date(),
            late: false,
          },
          ...prev,
        ].slice(0, 20),
      )
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo guardar la nueva posición')
    }
  }

  async function handleCheckpointLineChanged(
    checkpointId: string,
    bearingDeg: number,
    lineLengthM: number,
  ) {
    const name =
      checkpointsState.find((c) => c.id === checkpointId)?.name ??
      liveDataRef.current.tracked
        .flatMap((t) => t.checkpoints)
        .find((c) => c.id === checkpointId)?.name ??
      'checada'
    try {
      await updateCheckpointLine(checkpointId, bearingDeg, lineLengthM)
      setCheckpointsState((prev) =>
        prev.map((c) =>
          c.id === checkpointId ? { ...c, bearing_deg: bearingDeg, line_length_m: lineLengthM } : c,
        ),
      )
      setTracked((prev) =>
        prev.map((t) => ({
          ...t,
          checkpoints: t.checkpoints.map((c) =>
            c.id === checkpointId ? { ...c, bearing_deg: bearingDeg, line_length_m: lineLengthM } : c,
          ),
        })),
      )
      setMapError(null)
      setNotices((prev) =>
        [
          {
            id: `line-${checkpointId}-${Date.now()}`,
            text: `Meta ${name} ajustada: ${Math.round(bearingDeg)}° × ${Math.round(lineLengthM)} m — guardada.`,
            at: new Date(),
            late: false,
          },
          ...prev,
        ].slice(0, 20),
      )
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo guardar el ajuste de la meta')
    }
  }

  const checkinsByUnit = useMemo(() => {
    const byItem = new Map<string, string>()
    for (const t of tracked) byItem.set(t.item.id, t.unitId)
    const out = new Map<string, Checkin[]>()
    for (const c of todayCheckins) {
      const unitId = byItem.get(c.item_id)
      if (!unitId) continue
      const list = out.get(unitId) ?? []
      list.push(c)
      out.set(unitId, list)
    }
    return out
  }, [todayCheckins, tracked])

  const mapUnits: MapUnit[] = useMemo(
    () =>
      tracked
        .filter((t) => positions.has(t.unitId))
        .map((t) => {
          const pos = positions.get(t.unitId) as MapPosition
          return {
            unitId: t.unitId,
            unitNumber: t.unitNumber,
            lat: pos.lat,
            lng: pos.lng,
            status: unitDayStatus(checkinsByUnit.get(t.unitId) ?? []),
          }
        }),
    [tracked, positions, checkinsByUnit],
  )

  const mapCheckpoints: MapCheckpoint[] = useMemo(
    () =>
      checkpointsState.flatMap((c) => {
        const m = toMapCheckpoint(c)
        return m ? [m] : []
      }),
    [checkpointsState],
  )

  const mapBases: MapBase[] = useMemo(() => {
    const seen = new Set<string>()
    const out: MapBase[] = [{ name: 'CENTRAL', ...APPROX_CENTRAL }]
    for (const t of tracked) {
      if (seen.has(t.routeName)) continue
      seen.add(t.routeName)
      out.push({ name: t.routeName, ...approxDestinationCoord(t.routeName) })
    }
    return out
  }, [tracked])

  const lastNotice = notices[0] ?? null
  const hasApprox = mapCheckpoints.some((c) => c.approximate)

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
        <div className="row-between">
          <h2 className="section-title">Mapa en vivo</h2>
          <div className="row">
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => setSimOn((v) => !v)}
              aria-pressed={simOn}
            >
              Simulación: {simOn ? 'encendida' : 'apagada'}
            </button>
            {GPS_API_URL ? (
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => setLiveOn((v) => !v)}
                aria-pressed={liveOn}
              >
                GPS en vivo: {liveOn ? 'encendido' : 'apagado'}
              </button>
            ) : (
              <span className="muted">Sin API de GPS configurada (VITE_GPS_API_URL)</span>
            )}
            {isOwner && (
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => {
                  setPlacing((v) => !v)
                  setPendingPoint(null)
                  if (allRoutes.length > 0) setNewCpRouteId(allRoutes[0].id)
                }}
                aria-pressed={placing}
              >
                ＋ Agregar punto
              </button>
            )}
          </div>
        </div>
        {mapError && <p className="bad">{mapError}</p>}
        {lastNotice && (
          <div className={`map-notice${lastNotice.late ? ' map-notice--late' : ''}`}>
            {timeLabel(lastNotice.at.toISOString())} · {lastNotice.text}
          </div>
        )}
        <UnitMap
          units={mapUnits}
          checkpoints={mapCheckpoints}
          bases={mapBases}
          center={APPROX_CENTRAL}
          canDrag
          onCheckpointDragged={(id, lat, lng) => void handleCheckpointDragged(id, lat, lng)}
          onCheckpointLineChanged={(id, bearingDeg, lineLengthM) =>
            void handleCheckpointLineChanged(id, bearingDeg, lineLengthM)
          }
          placing={placing}
          onMapClick={(lat, lng) => setPendingPoint({ lat, lng })}
          pendingPoint={pendingPoint}
          canDelete={isOwner}
          onCheckpointDelete={(id, name) => void handleDeleteCheckpoint(id, name)}
        />
        {placing && (
          <div className="card">
            <h3 className="section-title">Punto nuevo</h3>
            {pendingPoint ? (
              <>
                <p className="muted">
                  Ubicación: {pendingPoint.lat.toFixed(5)}, {pendingPoint.lng.toFixed(5)} · la
                  línea nace de lado a lado (40° × 30 m) y luego la ajustas arrastrándola.
                </p>
                <div className="row">
                  <Field label="Nombre del punto">
                    <input
                      value={newCpName}
                      onChange={(e) => setNewCpName(e.target.value)}
                      placeholder="CHURUBUSCO"
                    />
                  </Field>
                  <Field label="Ruta">
                    <select
                      value={newCpRouteId}
                      onChange={(e) => setNewCpRouteId(e.target.value)}
                    >
                      {allRoutes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Sentido">
                    <div className="row">
                      <button
                        type="button"
                        className={`chip ${newCpDirection === 'salida' ? 'chip-ok' : 'chip-muted'}`}
                        onClick={() => setNewCpDirection('salida')}
                      >
                        Salida (desde Central)
                      </button>
                      <button
                        type="button"
                        className={`chip ${newCpDirection === 'retorno' ? 'chip-ok' : 'chip-muted'}`}
                        onClick={() => setNewCpDirection('retorno')}
                      >
                        Retorno (desde el destino)
                      </button>
                    </div>
                  </Field>
                  <Button
                    onClick={() => void handleCreateCheckpoint()}
                    disabled={!newCpName.trim() || !newCpRouteId}
                  >
                    Crear punto
                  </Button>
                  <Button
                    onClick={() => {
                      setPlacing(false)
                      setPendingPoint(null)
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </>
            ) : (
              <p className="muted">
                Toca el mapa en el lugar del punto nuevo (sobre la carretera, donde cruzan las
                unidades).
              </p>
            )}
          </div>
        )}
        <div className="map-bar">
          <div className="map-legend">
            <span>
              <span className="dot" style={{ background: '#16a34a' }} />A tiempo
            </span>
            <span>
              <span className="dot" style={{ background: '#dc2626' }} />
              Tarde
            </span>
            <span>
              <span className="dot" style={{ background: '#2563eb' }} />
              Temprano
            </span>
            <span>
              <span className="dot" style={{ background: '#64748b' }} />
              Sin checadas
            </span>
            <span>
              Meta: línea de lado a lado — arrastra el centro para moverla, los extremos para
              girarla o alargarla
            </span>
            <span>Mapa: satélite por defecto; cambia la capa arriba a la derecha.</span>
            {isOwner && <span>Toca una meta para quitarla.</span>}
          </div>
        </div>
        {hasApprox && (
          <p className="muted">
            Las metas marcadas como «aprox.» están en su posición estimada sobre el corredor
            Tulancingo–Cuautepec. Arrástralas en el mapa a su lugar real: la posición queda
            guardada.
          </p>
        )}
        {tracked.length === 0 && (
          <p className="muted">No hay unidades en el rol de hoy para mostrar en el mapa.</p>
        )}
        {simOn && tracked.length === 0 && (
          <p className="muted">La simulación no tiene unidades: arma primero el rol del día.</p>
        )}
        {!simOn && !liveOn && mapUnits.length === 0 && tracked.length > 0 && (
          <p className="muted">
            Enciende la simulación para ver las unidades moverse, o el GPS en vivo cuando la API
            esté conectada.
          </p>
        )}
      </section>

      <section className="stack">
        <h2 className="section-title">Avisos</h2>
        {notices.length === 0 ? (
          <p className="muted">
            Aquí salen los cruces de meta en cuanto pasan: hora y si fue a tiempo o tarde. Las
            checadas automáticas también se ven en «Checadas de hoy» con fuente GPS.
          </p>
        ) : (
          <div className="list">
            {notices.map((n) => (
              <div key={n.id} className="list-row">
                <div>
                  <b>{n.text}</b>
                  <div className="muted">{timeLabel(n.at.toISOString())}</div>
                </div>
                {n.late && <span className="chip chip-late">Tarde</span>}
              </div>
            ))}
          </div>
        )}
      </section>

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
