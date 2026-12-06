import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Field } from '../ui/ui'
import UnitMap from '../components/UnitMap'
import type { MapBase, MapCheckpoint, MapUnit } from '../components/UnitMap'
import {
  addBase,
  addCheckpoint,
  addPosition,
  deleteCheckpoint,
  deleteRoutePath,
  fetchAllBases,
  fetchAllCheckpointTimes,
  fetchAllCheckpoints,
  fetchAllRoutePaths,
  fetchCheckins,
  fetchCheckpoints,
  fetchDeparturesByItems,
  fetchItemsWithRounds,
  fetchLatestPositions,
  fetchPermitsExpiring,
  fetchRolesByDate,
  fetchRoutes,
  fetchUnits,
  registerCheckin,
  registerDeparture,
  saveRoutePath,
  updateBasePosition,
  updateCheckpointLine,
  updateCheckpointPosition,
} from '../lib/data'
import { daysUntil, deltaLabel, expectedCheckinsForItem, specialLabel, timeLabel, todayLocal } from '../lib/checador'
import type { Base, BaseSide, Checkin, Checkpoint, CheckpointDirection, CheckpointTime, Permit, Role, RoleItem, RoleRound, RoundDeparture, Route, Unit, UserLevel } from '../lib/checador'
import {
  APPROX_CENTRAL,
  HttpPollingProvider,
  SimulatedProvider,
  pathLengthM,
  resolveCheckpointCoord,
} from '../lib/gps'
import type { LatLng, PositionProvider, SimulatedUnitConfig, UnitPosition } from '../lib/gps'
import { CrossingDedup, DEFAULT_LINE_BEARING_DEG, DEFAULT_LINE_LENGTH_M, crossingKey, findPendingCrossing, formatCrossingNotice, unitDayStatus } from '../lib/crossing'
import { findBaseExit, findPendingDepartureForExit, formatDepartureNotice, toRoundDepartures } from '../lib/departures'
import { groupBasesByName, routeBaseCoords } from '../lib/mapBases'
import {
  IDLE_BASE_EDIT,
  applyDraftToBases,
  baseEditSavePayload,
  cancelBaseEdit,
  selectBase,
  setBaseDraftFromCoords,
  startBaseEditing,
  updateBaseDraft,
} from '../lib/baseEdit'
import type { BaseEditState } from '../lib/baseEdit'
import { buildSimPath } from '../lib/routePaths'
import { TEST_UNIT_ID, TEST_UNIT_NUMBER, createTestRun, testUnitCrossing, testUnitLegEvent } from '../lib/testUnit'
import type { TestRun } from '../lib/testUnit'
import { toMapCheckpoint } from '../lib/mapCheckpoints'
import { loadMapLayer, saveMapLayer } from '../lib/mapLayers'
import type { MapLayerId } from '../lib/mapLayers'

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

/** Camino de simulación de una unidad: el recorrido guardado de su ruta
 *  cuando existe (con las checadas insertadas), si no el corredor recto
 *  CENTRAL → checadas de su ruta → destino. La unidad va y vuelve por
 *  el mismo camino. */
function buildSimConfigs(
  tracked: TrackedUnit[],
  pathsByRoute?: Map<string, LatLng[]>,
): SimulatedUnitConfig[] {
  return tracked.map((t, i) => {
    const cps = [...t.checkpoints]
      .sort((a, b) => a.order_index - b.order_index)
      .filter((c) => c.lat !== null && c.lng !== null)
      .map((c) => ({ lat: c.lat as number, lng: c.lng as number }))
    const path = buildSimPath(cps, pathsByRoute?.get(t.routeId) ?? null, t.routeName)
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
  // Agregar base desde el mapa (solo el dueño): igual que el punto, se
  // toca el mapa para ubicarla y luego se confirma con nombre, ruta y
  // extremo. Los modos de "agregar" son excluyentes.
  const [placingBase, setPlacingBase] = useState(false)
  const [pendingBasePoint, setPendingBasePoint] = useState<LatLng | null>(null)
  const [newBaseName, setNewBaseName] = useState('')
  const [newBaseRouteId, setNewBaseRouteId] = useState('')
  const [newBaseSide, setNewBaseSide] = useState<BaseSide>('central')
  /** Mapa completo (pantalla especial) y edición de bases. */
  const [fullMapOpen, setFullMapOpen] = useState(false)
  const [baseEdit, setBaseEdit] = useState<BaseEditState>(IDLE_BASE_EDIT)
  /** Capa del mapa: una sola fuente de verdad para el mapa normal y
   *  el completo (se recuerda en localStorage). */
  const [mapLayerId, setMapLayerId] = useState<MapLayerId>(() => loadMapLayer())
  /** Cambiar de capa: se recuerda y los dos mapas muestran la misma. */
  function handleLayerChange(id: MapLayerId) {
    setMapLayerId(id)
    saveMapLayer(id)
  }
  // Datos vivos que el callback de posiciones necesita sin recrear el
  // proveedor en cada cambio (las metas se pueden arrastrar en caliente).
  const liveDataRef = useRef({ tracked: [] as TrackedUnit[], dedup: new CrossingDedup() })
  const lastSavedRef = useRef(new Map<string, number>())
  // Posición anterior por unidad: el cruce es el segmento entre la
  // posición anterior y la actual (no un punto aislado).
  const prevPosRef = useRef(new Map<string, { lat: number; lng: number; at: Date }>())
  // Bases de todas las rutas (para el mapa) y salidas reales del día
  // por renglón (para contar los tiempos desde la salida real).
  const [basesState, setBasesState] = useState<Base[]>([])
  const departuresRef = useRef(new Map<string, Map<number, RoundDeparture>>())
  const routeBaseCoordsRef = useRef(
    new Map<string, ReturnType<typeof routeBaseCoords>>(),
  )
  const basesByIdRef = useRef(new Map<string, Base>())

  useEffect(() => {
    liveDataRef.current.tracked = tracked
  }, [tracked])

  // Bases por ruta con su coordenada efectiva (guardada o aproximada):
  // la salida por GPS se detecta contra ellas.
  useEffect(() => {
    const map = new Map<string, ReturnType<typeof routeBaseCoords>>()
    for (const r of allRoutes) {
      map.set(r.id, routeBaseCoords(basesState, r.id, r.name))
    }
    routeBaseCoordsRef.current = map
    basesByIdRef.current = new Map(basesState.map((b) => [b.id, b]))
  }, [basesState, allRoutes])

  // Recorridos guardados por ruta (polilíneas del mapa) y ruta
  // seleccionada en el mapa: es la que se marca, la que se resalta y la
  // que corre la unidad de prueba.
  const [pathsByRoute, setPathsByRoute] = useState<Map<string, LatLng[]>>(new Map())
  const pathsByRouteRef = useRef(new Map<string, LatLng[]>())
  const [mapRouteId, setMapRouteId] = useState('')
  // Marcar recorrido (solo el dueño): tocar el mapa agrega puntos de
  // paso; se arrastran para moverlos y se guardan para la ruta.
  const [markingPath, setMarkingPath] = useState(false)
  const [draftPath, setDraftPath] = useState<LatLng[]>([])
  // Unidad de prueba (microbús simulado PRUEBA, sin rol armado).
  const [testRun, setTestRun] = useState<TestRun | null>(null)
  const [testPos, setTestPos] = useState<{ lat: number; lng: number; at: Date } | null>(null)
  const [testPaused, setTestPaused] = useState(false)
  const [testBusy, setTestBusy] = useState(false)
  const testRunRef = useRef<TestRun | null>(null)
  const testProviderRef = useRef<SimulatedProvider | null>(null)
  const testPathRef = useRef<LatLng[]>([])
  const testPrevPosRef = useRef<{ lat: number; lng: number; at: Date } | null>(null)

  useEffect(() => {
    pathsByRouteRef.current = pathsByRoute
  }, [pathsByRoute])

  useEffect(() => {
    if (!mapRouteId && allRoutes.length > 0) setMapRouteId(allRoutes[0].id)
  }, [allRoutes, mapRouteId])

  // Escape cierra el mapa completo.
  useEffect(() => {
    if (!fullMapOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullMapOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullMapOpen])

  // Al entrar en un modo de agregar (punto / base / recorrido) se
  // cierra el diálogo de edición de bases, para que no se encime con
  // el aviso del modo.
  useEffect(() => {
    if (placing || placingBase || markingPath) setBaseEdit(IDLE_BASE_EDIT)
  }, [placing, placingBase, markingPath])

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
        // Bases de todas las rutas: en el mapa sale un marcador por
        // nombre de lugar (CENTRAL es una sola aunque cada ruta tenga
        // su fila) y con ellas se detecta la salida por GPS.
        const allBases = await fetchAllBases(routes.map((x) => x.id))
        if (!alive) return
        setBasesState(allBases)
        basesByIdRef.current = new Map(allBases.map((b) => [b.id, b]))
        // Recorridos guardados: el mapa dibuja el de cada ruta y el
        // simulador lo sigue cuando existe.
        const allPaths = await fetchAllRoutePaths(routes.map((x) => x.id))
        if (!alive) return
        setPathsByRoute(allPaths)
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
        // Salidas reales ya registradas hoy: con ellas la hora esperada
        // de cada checada se cuenta desde la salida real, no desde el
        // TURNO programado.
        const deps = await fetchDeparturesByItems(trackedList.map((t) => t.item.id))
        if (!alive) return
        const depsByItem = new Map<string, Map<number, RoundDeparture>>()
        for (const t of trackedList) {
          const rows = deps.filter((d) => d.item_id === t.item.id)
          if (rows.length > 0) {
            depsByItem.set(t.item.id, toRoundDepartures(rows, basesByIdRef.current))
          }
        }
        departuresRef.current = depsByItem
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
    const itemDepartures = departuresRef.current.get(unit.item.id) ?? new Map<number, RoundDeparture>()
    let expected = expectedCheckinsForItem(
      unit.role,
      unit.rounds,
      unit.checkpoints,
      unit.times,
      itemDepartures,
    )
    // Salida automática por GPS: la unidad ESTABA en una base (dentro
    // de ~100 m) y la nueva posición está FUERA. Se registra la salida
    // sola para su siguiente vuelta pendiente desde esa base (una por
    // vuelta; si ya tiene salida o no le toca ese tramo, no se anota
    // nada). La salida recién registrada cambia la hora esperada de
    // este tramo, así que se recalcula antes de revisar el cruce.
    if (prevPos) {
      const routeBases = routeBaseCoordsRef.current.get(unit.routeId) ?? []
      for (const rb of routeBases) {
        if (!findBaseExit({ prev: prevPos, lat: pos.lat, lng: pos.lng, base: rb })) continue
        const depRound = findPendingDepartureForExit({
          itemId: unit.item.id,
          rounds: unit.rounds,
          expected,
          doneKeys: data.dedup,
          departures: itemDepartures,
          baseSide: rb.side,
        })
        if (depRound === null) continue
        try {
          const dep = await registerDeparture({
            userId,
            routeId: unit.routeId,
            itemId: unit.item.id,
            roundIndex: depRound,
            baseId: rb.baseId || null,
            baseName: rb.name,
            unitId: unit.unitId,
            departedAt: pos.at,
            source: 'gps',
          })
          const next = new Map(itemDepartures)
          next.set(depRound, {
            at: new Date(dep.departed_at),
            baseName: dep.base_name,
            baseSide: rb.side,
            source: 'gps',
          })
          departuresRef.current.set(unit.item.id, next)
          expected = expectedCheckinsForItem(
            unit.role,
            unit.rounds,
            unit.checkpoints,
            unit.times,
            next,
          )
          setNotices((prev) => [
            {
              id: dep.id,
              text: formatDepartureNotice(unit.unitNumber, dep.base_name, pos.at),
              at: pos.at,
              late: false,
            },
            ...prev,
          ].slice(0, 20))
        } catch (e) {
          setMapError(e instanceof Error ? e.message : 'No se pudo registrar la salida')
        }
        break // una salida por posición
      }
    }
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
        pending.expected.departure,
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
    if (simOn) {
      providers.push(
        new SimulatedProvider(buildSimConfigs(liveDataRef.current.tracked, pathsByRouteRef.current)),
      )
    }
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

  /** Vuelve a cargar las bases de todas las rutas (tras agregar una o
   *  moverla en el mapa). */
  async function reloadBases() {
    const allBases = await fetchAllBases(allRoutes.map((x) => x.id))
    setBasesState(allBases)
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

  /** Crear una base tocando el mapa (solo el dueño): nace con las
   *  coordenadas del punto tocado, así que ya se ve en su lugar real.
   *  Las bases con el mismo nombre son el mismo lugar en el mapa. */
  async function handleCreateBase() {
    if (!pendingBasePoint || !newBaseName.trim() || !newBaseRouteId) return
    try {
      await addBase(
        newBaseRouteId,
        newBaseName,
        newBaseSide,
        String(pendingBasePoint.lat),
        String(pendingBasePoint.lng),
      )
      await reloadBases()
      setPlacingBase(false)
      setPendingBasePoint(null)
      setNewBaseName('')
      setMapError(null)
      setNotices((prev) => [
        {
          id: `base-add-${Date.now()}`,
          text: `Base ${newBaseName.trim()} creada — ya se ve en el mapa.`,
          at: new Date(),
          late: false,
        },
        ...prev,
      ].slice(0, 20))
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo crear la base')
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

  /** Guardar la posición arrastrada de una base (solo el dueño, desde
   *  el diálogo del mapa): se actualizan TODAS las filas con ese
   *  nombre — las bases con el mismo nombre son el mismo lugar
   *  (CENTRAL es una sola aunque cada ruta tenga su fila). Devuelve
   *  false si no se pudo guardar (el diálogo se queda abierto). */
  async function handleBaseDragged(name: string, lat: number, lng: number): Promise<boolean> {
    const group = groupBasesByName(basesState).find(
      (g) => g.name.trim().toUpperCase() === name.trim().toUpperCase(),
    )
    const ids = group?.baseIds ?? basesState.filter((b) => b.name === name).map((b) => b.id)
    if (ids.length === 0) {
      setMapError('Esa base aún no está guardada: créala primero con "＋ Agregar base".')
      return false
    }
    try {
      await Promise.all(ids.map((id) => updateBasePosition(id, lat, lng)))
      setBasesState((prev) => prev.map((b) => (ids.includes(b.id) ? { ...b, lat, lng } : b)))
      setMapError(null)
      setNotices((prev) => [
        {
          id: `base-${name}-${Date.now()}`,
          text: `Base ${name} guardada.`,
          at: new Date(),
          late: false,
        },
        ...prev,
      ].slice(0, 20))
      return true
    } catch (e) {
      setMapError(
        e instanceof Error ? e.message : 'No se pudo guardar la nueva posición de la base',
      )
      return false
    }
  }

  /** Tocar una base en el mapa (solo el dueño): abre su diálogo
   *  (Editar / Guardar / Cancelar). Fuera de los modos de agregar
   *  punto / base / recorrido. */
  function handleBaseClick(name: string) {
    if (!isOwner) return
    if (placing || placingBase || markingPath) return
    setBaseEdit((prev) => selectBase(prev, name))
  }

  /** "Editar" en el diálogo: solo esa base se vuelve arrastrable. */
  function handleBaseEditStart(name: string) {
    const group = groupBasesByName(basesState).find((g) => g.name === name)
    if (!group) return
    setBaseEdit((prev) => startBaseEditing(prev, { lat: group.lat, lng: group.lng }))
  }

  /** Arrastrar la base en edición: el borrador se mueve en pantalla,
   *  sin guardar todavía. */
  function handleBaseDrag(name: string, lat: number, lng: number) {
    setBaseEdit((prev) => {
      if (prev.status !== 'editing' || prev.name !== name) return prev
      return updateBaseDraft(prev, { lat, lng })
    })
  }

  /** "Guardar" en el diálogo: persiste la posición arrastrada. */
  async function handleBaseSave(name: string) {
    const payload = baseEditSavePayload(baseEdit)
    if (!payload || payload.name !== name) return
    const ok = await handleBaseDragged(payload.name, payload.lat, payload.lng)
    if (ok) setBaseEdit(IDLE_BASE_EDIT)
  }

  /** "Cancelar" en el diálogo: descarta el movimiento y el marcador
   *  vuelve a su posición guardada. */
  function handleBaseCancel() {
    setBaseEdit((prev) => cancelBaseEdit(prev))
  }

  /** "Ubicar" en el diálogo: coordenadas pegadas de Google Maps; el
   *  marcador salta a esa posición como borrador (sin guardar
   *  todavía; se guarda con Guardar). */
  function handleBaseCoords(name: string, coords: LatLng) {
    const group = groupBasesByName(basesState).find((g) => g.name === name)
    if (!group) return
    setBaseEdit((prev) => setBaseDraftFromCoords(prev, coords, { lat: group.lat, lng: group.lng }))
  }

  /** Vuelve a cargar los recorridos guardados de todas las rutas. */
  async function reloadPaths() {
    const allPaths = await fetchAllRoutePaths(allRoutes.map((x) => x.id))
    setPathsByRoute(allPaths)
  }

  /** Empieza a marcar el recorrido de la ruta seleccionada: el borrador
   *  nace con el recorrido guardado (si hay) para editarlo. */
  function handleStartMarking() {
    if (!mapRouteId) return
    setMarkingPath(true)
    setDraftPath([...(pathsByRoute.get(mapRouteId) ?? [])])
    setPlacing(false)
    setPendingPoint(null)
    setPlacingBase(false)
    setPendingBasePoint(null)
  }

  async function handleSavePath() {
    if (!mapRouteId) return
    try {
      await saveRoutePath(mapRouteId, draftPath)
      await reloadPaths()
      setMarkingPath(false)
      setDraftPath([])
      setMapError(null)
      const routeName = routeNames.get(mapRouteId) ?? 'ruta'
      setNotices((prev) => [
        {
          id: `path-${mapRouteId}-${Date.now()}`,
          text:
            draftPath.length === 0
              ? `Recorrido de ${routeName} borrado.`
              : `Recorrido de ${routeName} guardado con ${draftPath.length} puntos.`,
          at: new Date(),
          late: false,
        },
        ...prev,
      ].slice(0, 20))
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo guardar el recorrido')
    }
  }

  async function handleDeletePath() {
    if (!mapRouteId) return
    const routeName = routeNames.get(mapRouteId) ?? 'ruta'
    if (!window.confirm(`¿Borrar el recorrido guardado de ${routeName}?`)) return
    try {
      await deleteRoutePath(mapRouteId)
      await reloadPaths()
      setDraftPath([])
      setMapError(null)
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo borrar el recorrido')
    }
  }

  /** Una posición de la unidad de prueba: se revisa la salida de la
   *  base, los cruces de meta y el cambio de tramo. Todo en memoria:
   *  sus checadas no se guardan en las checadas del día (no hay rol). */
  function handleTestPosition(pos: UnitPosition) {
    const run = testRunRef.current
    if (!run || run.finished) return
    const prevPos = testPrevPosRef.current
    testPrevPosRef.current = { lat: pos.lat, lng: pos.lng, at: pos.at }
    setTestPos({ lat: pos.lat, lng: pos.lng, at: pos.at })
    // Salida de la base de este tramo (CENTRAL en salida, destino en
    // retorno): estaba dentro y salió.
    const routeBases = routeBaseCoordsRef.current.get(run.routeId) ?? []
    const base = routeBases.find((b) => b.side === (run.leg === 'salida' ? 'central' : 'destino'))
    if (prevPos && base && run.legDepartureAt === null) {
      if (findBaseExit({ prev: prevPos, lat: pos.lat, lng: pos.lng, base })) {
        run.legDepartureAt = pos.at
        setNotices((prev) => [
          {
            id: `test-dep-${Date.now()}`,
            text: formatDepartureNotice(TEST_UNIT_NUMBER, base.name, pos.at),
            at: pos.at,
            late: false,
          },
          ...prev,
        ].slice(0, 20))
      }
    }
    const record = testUnitCrossing(run, prevPos, pos)
    if (record) {
      setTestRun({ ...run })
      setNotices((prev) => [
        { id: record.id, text: record.notice, at: record.actualAt, late: record.status === 'tarde' },
        ...prev,
      ].slice(0, 20))
    }
    const event = testUnitLegEvent(run, pos, testPathRef.current)
    if (event === 'turnaround') {
      run.leg = 'retorno'
      run.retornoStartedAt = pos.at
      run.legDepartureAt = pos.at
      setTestRun({ ...run })
      setNotices((prev) => [
        {
          id: `test-turn-${Date.now()}`,
          text: `${TEST_UNIT_NUMBER} llegó a ${run.destinationName} — vuelve a CENTRAL.`,
          at: pos.at,
          late: false,
        },
        ...prev,
      ].slice(0, 20))
    } else if (event === 'complete') {
      run.finished = true
      testProviderRef.current?.stop()
      testProviderRef.current = null
      setTestPos(null)
      setTestPaused(false)
      setTestRun({ ...run })
      setNotices((prev) => [
        {
          id: `test-done-${Date.now()}`,
          text: `${TEST_UNIT_NUMBER} completó el recorrido de ${run.routeName}.`,
          at: pos.at,
          late: false,
        },
        ...prev,
      ].slice(0, 20))
    }
  }
  const handleTestPositionRef = useRef(handleTestPosition)
  useEffect(() => {
    handleTestPositionRef.current = handleTestPosition
  })
  useEffect(() => {
    testRunRef.current = testRun
  }, [testRun])

  // Al salir del Tablero, se detiene la unidad de prueba.
  useEffect(
    () => () => {
      testProviderRef.current?.stop()
    },
    [],
  )

  /** Lanza la unidad de prueba en la ruta seleccionada: sin rol armado.
   *  Sale de su base, sigue el recorrido guardado (o el corredor recto)
   *  y cruza las líneas de checada como una unidad real. */
  async function handleStartTest() {
    if (!mapRouteId || testProviderRef.current) return
    setTestBusy(true)
    setMapError(null)
    try {
      const routeName = routeNames.get(mapRouteId) ?? 'ruta'
      const cps = await fetchCheckpoints(mapRouteId)
      const times = await fetchAllCheckpointTimes(cps.map((c) => c.id))
      const resolved = cps.map((cp) => {
        const res = resolveCheckpointCoord(cp.name, cp.lat, cp.lng)
        return res ? { ...cp, lat: res.lat, lng: res.lng } : cp
      })
      const saved = pathsByRouteRef.current.get(mapRouteId) ?? []
      const path = buildSimPath(
        resolved
          .filter((c) => c.lat !== null && c.lng !== null)
          .map((c) => ({ lat: c.lat as number, lng: c.lng as number })),
        saved.length >= 2 ? saved : null,
        routeName,
      )
      if (path.length < 2) {
        setMapError('No hay camino para simular en esta ruta.')
        return
      }
      const destBase = (routeBaseCoordsRef.current.get(mapRouteId) ?? []).find(
        (b) => b.side === 'destino',
      )
      const run = createTestRun({
        routeId: mapRouteId,
        routeName,
        destinationName: destBase?.name ?? routeName,
        checkpoints: resolved,
        times,
        workDate: todayLocal(),
        startedAt: new Date(),
      })
      const provider = new SimulatedProvider([
        {
          unitId: TEST_UNIT_ID,
          unitNumber: TEST_UNIT_NUMBER,
          roleId: null,
          itemId: TEST_UNIT_ID,
          path,
          speedKmh: 30,
        },
      ])
      testPathRef.current = path
      testPrevPosRef.current = null
      testRunRef.current = run
      setTestRun(run)
      setTestPos(null)
      setTestPaused(false)
      provider.subscribe((pos) => void handleTestPositionRef.current(pos))
      provider.start()
      testProviderRef.current = provider
      setNotices((prev) => [
        {
          id: `test-start-${Date.now()}`,
          text: `${TEST_UNIT_NUMBER} salió a probar el recorrido de ${routeName}.`,
          at: new Date(),
          late: false,
        },
        ...prev,
      ].slice(0, 20))
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo lanzar la unidad de prueba')
    } finally {
      setTestBusy(false)
    }
  }

  function handlePauseTest() {
    const provider = testProviderRef.current
    if (!provider || !testRunRef.current || testRunRef.current.finished) return
    if (testPaused) {
      provider.start()
      setTestPaused(false)
    } else {
      provider.stop()
      setTestPaused(true)
    }
  }

  function handleStopTest() {
    testProviderRef.current?.stop()
    testProviderRef.current = null
    if (testRunRef.current) {
      testRunRef.current.finished = true
      setTestRun({ ...testRunRef.current })
    }
    setTestPos(null)
    setTestPaused(false)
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

  const mapUnits: MapUnit[] = useMemo(() => {
    const out: MapUnit[] = tracked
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
      })
    // Unidad de prueba (PRUEBA, morada): no es del rol del día.
    if (testPos) {
      out.push({
        unitId: TEST_UNIT_ID,
        unitNumber: TEST_UNIT_NUMBER,
        lat: testPos.lat,
        lng: testPos.lng,
        status: 'prueba',
      })
    }
    return out
  }, [tracked, positions, checkinsByUnit, testPos])

  const testActive = testRun !== null && !testRun.finished

  const mapRoutePaths = useMemo(
    () =>
      allRoutes.map((r) => ({
        routeId: r.id,
        routeName: r.name,
        points: pathsByRoute.get(r.id) ?? [],
        selected: r.id === mapRouteId,
      })),
    [allRoutes, pathsByRoute, mapRouteId],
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
    // Un marcador por nombre de lugar: CENTRAL es una sola aunque cada
    // ruta tenga su fila. Sin filas en la base, la aproximada de
    // arranque (CENTRAL + el destino de cada ruta con rol hoy), por el
    // mismo agrupado para que los destinos no se encimen.
    const grouped = groupBasesByName(basesState)
    let list = grouped
    if (grouped.length === 0) {
      const approxRows: Base[] = [
        {
          id: 'approx-central',
          route_id: '',
          name: 'CENTRAL',
          side: 'central',
          lat: null,
          lng: null,
          created_at: '',
        },
      ]
      const seen = new Set<string>()
      for (const t of tracked) {
        if (seen.has(t.routeName)) continue
        seen.add(t.routeName)
        approxRows.push({
          id: `approx-${t.routeName}`,
          route_id: '',
          name: t.routeName,
          side: 'destino',
          lat: null,
          lng: null,
          created_at: '',
        })
      }
      list = groupBasesByName(approxRows)
    }
    // Mientras se edita una base, muestra su borrador arrastrado en
    // pantalla; si no, la lista tal cual.
    if (baseEdit.status !== 'editing') return list
    return applyDraftToBases(list, baseEdit)
  }, [basesState, tracked, baseEdit])

  const lastNotice = notices[0] ?? null
  const hasApprox = mapCheckpoints.some((c) => c.approximate)
  const hasApproxBases = mapBases.some((b) => b.approximate)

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
              onClick={() => setFullMapOpen(true)}
            >
              ⤢ Mapa completo
            </button>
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
                  setPlacingBase(false)
                  setPendingBasePoint(null)
                  setMarkingPath(false)
                  setDraftPath([])
                  if (allRoutes.length > 0) setNewCpRouteId(allRoutes[0].id)
                }}
                aria-pressed={placing}
              >
                ＋ Agregar punto
              </button>
            )}
            {isOwner && (
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => {
                  setPlacingBase((v) => !v)
                  setPendingBasePoint(null)
                  setPlacing(false)
                  setPendingPoint(null)
                  setMarkingPath(false)
                  setDraftPath([])
                  if (allRoutes.length > 0) setNewBaseRouteId(allRoutes[0].id)
                }}
                aria-pressed={placingBase}
              >
                ＋ Agregar base
              </button>
            )}
            {isOwner && (
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => {
                  if (markingPath) {
                    setMarkingPath(false)
                    setDraftPath([])
                  } else {
                    handleStartMarking()
                  }
                }}
                aria-pressed={markingPath}
              >
                ✎ Marcar recorrido
              </button>
            )}
            <Field label="Ruta del mapa">
              <select value={mapRouteId} onChange={(e) => setMapRouteId(e.target.value)}>
                {allRoutes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>
        {mapError && <p className="bad">{mapError}</p>}
        {lastNotice && (
          <div className={`map-notice${lastNotice.late ? ' map-notice--late' : ''}`}>
            {timeLabel(lastNotice.at.toISOString())} · {lastNotice.text}
          </div>
        )}
        {!fullMapOpen && (
          <UnitMap
          units={mapUnits}
          checkpoints={mapCheckpoints}
          bases={mapBases}
          routePaths={mapRoutePaths}
          draftPath={markingPath ? draftPath : null}
          onDraftPointDragged={(index, lat, lng) =>
            setDraftPath((prev) => prev.map((p, i) => (i === index ? { lat, lng } : p)))
          }
          onDraftPointDelete={(index) =>
            setDraftPath((prev) => prev.filter((_, i) => i !== index))
          }
          center={APPROX_CENTRAL}
          canDrag
          onCheckpointDragged={(id, lat, lng) => void handleCheckpointDragged(id, lat, lng)}
          onCheckpointLineChanged={(id, bearingDeg, lineLengthM) =>
            void handleCheckpointLineChanged(id, bearingDeg, lineLengthM)
          }
          placing={placing || placingBase || markingPath}
          onMapClick={(lat, lng) => {
            if (markingPath) setDraftPath((prev) => [...prev, { lat, lng }])
            else if (placingBase) setPendingBasePoint({ lat, lng })
            else setPendingPoint({ lat, lng })
          }}
          pendingPoint={placingBase ? pendingBasePoint : pendingPoint}
          pendingLabel={placingBase ? 'Nueva base' : 'Nuevo punto'}
          canDelete={isOwner}
          onCheckpointDelete={(id, name) => void handleDeleteCheckpoint(id, name)}
          canEditBases={isOwner}
          onBaseClick={(name) => handleBaseClick(name)}
          editingBaseName={baseEdit.status === 'editing' ? baseEdit.name : null}
          onBaseDrag={(name, lat, lng) => handleBaseDrag(name, lat, lng)}
          baseEdit={baseEdit}
          onBaseEditStart={(name) => handleBaseEditStart(name)}
          onBaseSave={(name) => void handleBaseSave(name)}
          onBaseCancel={() => handleBaseCancel()}
          onBaseCoords={(name, coords) => handleBaseCoords(name, coords)}
          layerId={mapLayerId}
          onLayerChange={handleLayerChange}
        />
        )}
        {fullMapOpen && (
          <div className="map-full-overlay" role="dialog" aria-label="Mapa completo">
            <div className="map-full-head">
              <h2 className="section-title">Mapa completo</h2>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setFullMapOpen(false)}
              >
                ✕ Cerrar
              </button>
            </div>
            <div className="map-full-body">
                      <UnitMap
          units={mapUnits}
          checkpoints={mapCheckpoints}
          bases={mapBases}
          routePaths={mapRoutePaths}
          draftPath={markingPath ? draftPath : null}
          onDraftPointDragged={(index, lat, lng) =>
            setDraftPath((prev) => prev.map((p, i) => (i === index ? { lat, lng } : p)))
          }
          onDraftPointDelete={(index) =>
            setDraftPath((prev) => prev.filter((_, i) => i !== index))
          }
          center={APPROX_CENTRAL}
          canDrag
          onCheckpointDragged={(id, lat, lng) => void handleCheckpointDragged(id, lat, lng)}
          onCheckpointLineChanged={(id, bearingDeg, lineLengthM) =>
            void handleCheckpointLineChanged(id, bearingDeg, lineLengthM)
          }
          placing={placing || placingBase || markingPath}
          onMapClick={(lat, lng) => {
            if (markingPath) setDraftPath((prev) => [...prev, { lat, lng }])
            else if (placingBase) setPendingBasePoint({ lat, lng })
            else setPendingPoint({ lat, lng })
          }}
          pendingPoint={placingBase ? pendingBasePoint : pendingPoint}
          pendingLabel={placingBase ? 'Nueva base' : 'Nuevo punto'}
          canDelete={isOwner}
          onCheckpointDelete={(id, name) => void handleDeleteCheckpoint(id, name)}
          canEditBases={isOwner}
          onBaseClick={(name) => handleBaseClick(name)}
          editingBaseName={baseEdit.status === 'editing' ? baseEdit.name : null}
          onBaseDrag={(name, lat, lng) => handleBaseDrag(name, lat, lng)}
          baseEdit={baseEdit}
          onBaseEditStart={(name) => handleBaseEditStart(name)}
          onBaseSave={(name) => void handleBaseSave(name)}
          onBaseCancel={() => handleBaseCancel()}
          onBaseCoords={(name, coords) => handleBaseCoords(name, coords)}
          layerId={mapLayerId}
          onLayerChange={handleLayerChange}
        />
            </div>
          </div>
        )}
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
        {placingBase && (
          <div className="card">
            <h3 className="section-title">Base nueva</h3>
            {pendingBasePoint ? (
              <>
                <p className="muted">
                  Ubicación: {pendingBasePoint.lat.toFixed(5)}, {pendingBasePoint.lng.toFixed(5)} ·
                  la base nace ahí y luego la mueves arrastrándola.
                </p>
                <div className="row">
                  <Field label="Nombre de la base">
                    <input
                      value={newBaseName}
                      onChange={(e) => setNewBaseName(e.target.value)}
                      placeholder="BASE PEDREGAL"
                    />
                  </Field>
                  <Field label="Ruta">
                    <select
                      value={newBaseRouteId}
                      onChange={(e) => setNewBaseRouteId(e.target.value)}
                    >
                      {allRoutes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Extremo">
                    <div className="row">
                      <button
                        type="button"
                        className={`chip ${newBaseSide === 'central' ? 'chip-ok' : 'chip-muted'}`}
                        onClick={() => setNewBaseSide('central')}
                      >
                        Central
                      </button>
                      <button
                        type="button"
                        className={`chip ${newBaseSide === 'destino' ? 'chip-ok' : 'chip-muted'}`}
                        onClick={() => setNewBaseSide('destino')}
                      >
                        Destino
                      </button>
                    </div>
                  </Field>
                  <Button
                    onClick={() => void handleCreateBase()}
                    disabled={!newBaseName.trim() || !newBaseRouteId}
                  >
                    Crear base
                  </Button>
                  <Button
                    onClick={() => {
                      setPlacingBase(false)
                      setPendingBasePoint(null)
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </>
            ) : (
              <p className="muted">
                Toca el mapa en el lugar de la base nueva. Las bases con el mismo nombre son el
                mismo lugar en el mapa.
              </p>
            )}
          </div>
        )}
        {markingPath && (
          <div className="card">
            <h3 className="section-title">
              Recorrido de {routeNames.get(mapRouteId) ?? 'ruta'}
            </h3>
            <p className="muted">
              Toca el mapa para agregar puntos de paso del recorrido, por la carretera que deben
              tomar las unidades. Arrastra un punto para moverlo; tócalo para quitarlo.
              {draftPath.length > 0
                ? ` Llevas ${draftPath.length} punto${draftPath.length === 1 ? '' : 's'}.`
                : ' Todavía no hay puntos.'}
            </p>
            <div className="row">
              <Button onClick={() => void handleSavePath()}>
                Guardar recorrido
              </Button>
              <Button onClick={() => setDraftPath([])} disabled={draftPath.length === 0}>
                Limpiar
              </Button>
              {(pathsByRoute.get(mapRouteId) ?? []).length > 0 && (
                <Button onClick={() => void handleDeletePath()}>Borrar guardado</Button>
              )}
              <Button
                onClick={() => {
                  setMarkingPath(false)
                  setDraftPath([])
                }}
              >
                Cancelar
              </Button>
            </div>
          </div>
        )}
        <div className="card">
          <h3 className="section-title">Unidad de prueba</h3>
          <p className="muted">
            Un microbús simulado (PRUEBA, morado) que hace el recorrido completo de la ruta
            elegida sin necesitar rol armado: sale de su base, cruza las líneas de checada y
            dispara avisos como una unidad real. Sus checadas son solo de prueba y no se
            guardan en las checadas del día.
          </p>
          <div className="row">
            <Button
              onClick={() => void handleStartTest()}
              disabled={testBusy || testActive || !mapRouteId}
            >
              Probar recorrido
            </Button>
            <Button onClick={handlePauseTest} disabled={!testActive}>
              {testPaused ? 'Reanudar' : 'Pausar'}
            </Button>
            <Button onClick={handleStopTest} disabled={!testActive}>
              Detener
            </Button>
            {testRun && (
              <span className="muted">
                PRUEBA · {testRun.routeName} ·{' '}
                {testRun.finished
                  ? 'recorrido terminado'
                  : testRun.leg === 'salida'
                    ? 'de salida'
                    : 'de retorno'}
                {testPaused && !testRun.finished ? ' · en pausa' : ''} ·{' '}
                {testRun.checkins.length} checada
                {testRun.checkins.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
          {testRun && testRun.checkins.length > 0 && (
            <div className="list" style={{ marginTop: '0.6rem' }}>
              {testRun.checkins.map((c) => (
                <div key={c.id} className="list-row">
                  <div>
                    <b>
                      PRUEBA · {c.checkpointName} · {c.roundIndex}ª vuelta
                    </b>
                    <div className="muted">
                      Esperada {timeLabel(c.expectedAt.toISOString())} · Real{' '}
                      {timeLabel(c.actualAt.toISOString())} ·{' '}
                      {c.deltaMinutes === 0
                        ? 'a tiempo'
                        : `${Math.abs(c.deltaMinutes)} min ${c.status === 'tarde' ? 'tarde' : 'temprano'}`}
                    </div>
                  </div>
                  <span
                    className={`chip ${c.status === 'tarde' ? 'chip-late' : c.status === 'temprano' ? 'chip-early' : 'chip-ok'}`}
                  >
                    {c.status === 'tarde' ? 'Tarde' : c.status === 'temprano' ? 'Temprano' : 'A tiempo'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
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
              <span className="dot" style={{ background: '#7c3aed' }} />
              Unidad de prueba (PRUEBA)
            </span>
            <span>
              Recorrido: línea azul (la ruta seleccionada); las demás rutas, tenues
            </span>
            <span>
              Meta: línea de lado a lado — arrastra el centro para moverla, los extremos para
              girarla o alargarla
            </span>
            <span>
              Base: cuadro azul — el dueño toca una base para editarla y guardarla; las bases
              con el mismo nombre son el mismo lugar. ＋ Agregar base: toca el mapa para crear
              una.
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
        {hasApproxBases && (
          <p className="muted">
            Las bases marcadas como «aprox.» están en su posición estimada. Toca una base para
            editarla y llevarla a su lugar real, y luego guarda.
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
