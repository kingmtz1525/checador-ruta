// Tablero de hoy (vista compacta): header en App.tsx, barra de
// acciones en 1 fila (solo dueño), mapa protagonista con controles
// flotantes, barra de simulación y leyenda en 1 fila. Todo cabe en una
// sola vista móvil sin scroll.
//
// UN solo estado activo (src/lib/tableroState.ts): un modo de mapa
// (+ Base / + Checada / Trazar ruta) o UN bottom sheet abierto, o nada.
// Los sheets nacen ocultos y se abren al tocar el mapa en un modo o al
// tocar una base/checada en estado limpio; X/guardar/cancelar vuelve
// al estado limpio.

import { useEffect, useMemo, useRef, useState } from 'react'
import UnitMap from '../components/UnitMap'
import type { MapBase, MapCheckpoint, MapUnit } from '../components/UnitMap'
import {
  EditarBaseSheet,
  EditarChecadaSheet,
  NuevaBaseSheet,
  NuevaChecadaSheet,
  TrazarRutaSheet,
} from '../components/TableroSheets'
import {
  addBase,
  addCheckpoint,
  deleteBaseGroup,
  deleteCheckpoint,
  fetchAllBases,
  fetchAllCheckpointTimes,
  fetchAllCheckpoints,
  fetchAllRoutePaths,
  fetchCheckins,
  fetchCheckpoints,
  fetchItemsWithRounds,
  fetchLatestPositions,
  fetchRolesByDate,
  fetchRoutes,
  fetchUnits,
  saveCheckpointAllDayTime,
  saveRoutePath,
  updateBaseGroup,
  updateCheckpoint,
  updateCheckpointLine,
  updateCheckpointOrders,
  updateCheckpointPosition,
} from '../lib/data'
import { timeLabel, todayLocal } from '../lib/checador'
import type {
  Base,
  BaseSide,
  Checkin,
  Checkpoint,
  CheckpointDirection,
  CheckpointTime,
  Role,
  RoleItem,
  RoleRound,
  Route,
  UserLevel,
} from '../lib/checador'
import { APPROX_CENTRAL, SimulatedProvider, resolveCheckpointCoord } from '../lib/gps'
import type { LatLng, UnitPosition } from '../lib/gps'
import {
  CrossingDedup,
  DEFAULT_LINE_BEARING_DEG,
  DEFAULT_LINE_LENGTH_M,
  unitDayStatus,
} from '../lib/crossing'
import { findBaseExit, formatDepartureNotice } from '../lib/departures'
import {
  buildMapBases,
  groupBasesByName,
  routeBaseCoords,
  validateBaseRename,
} from '../lib/mapBases'
import { buildSimPath } from '../lib/routePaths'
import {
  loadLastRouteId,
  orderRouteTabs,
  resolveLastRouteId,
  saveLastRouteId,
} from '../lib/routeTabs'
import {
  TEST_UNIT_NUMBER,
  createTestRun,
  testRunSummary,
  testUnitColorForRoute,
  testUnitCrossing,
  testUnitLegEvent,
} from '../lib/testUnit'
import type { TestRun } from '../lib/testUnit'
import { toMapCheckpoint } from '../lib/mapCheckpoints'
import { MAP_LAYERS, loadMapLayer, saveMapLayer } from '../lib/mapLayers'
import type { MapLayerId } from '../lib/mapLayers'
import {
  IDLE_TABLERO,
  canOpenEditSheet,
  cancelTableroMode,
  chooseTraceRoute,
  closeTableroSheet,
  openTableroSheet,
  toggleTableroMode,
} from '../lib/tableroState'
import type { TableroMode, TableroUiState } from '../lib/tableroState'
import { changedAssignments, insertionRenumber, moveRenumber } from '../lib/checkpointOrder'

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

// Iconos SVG de la barra de acciones y la simulación (trazo azul).
function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21s-7-5.6-7-11a7 7 0 1 1 14 0c0 5.4-7 11-7 11z" />
      <circle cx="12" cy="10" r="2.6" />
    </svg>
  )
}

function FlagIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 21V4" />
      <path d="M5 4h12l-2.5 4L17 12H5" />
    </svg>
  )
}

function RouteIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="5" cy="19" r="2.4" />
      <circle cx="19" cy="5" r="2.4" />
      <path d="M5 16.5C5 10 19 14 19 7.5" strokeDasharray="3 3" />
    </svg>
  )
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  )
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  )
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
    </svg>
  )
}

export default function Home({ userId, level }: { userId: string; level: UserLevel }) {
  const isOwner = level === 'dueno'
  const [routeNames, setRouteNames] = useState<Map<string, string>>(new Map())
  const [allRoutes, setAllRoutes] = useState<Route[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Mapa en vivo y cruces.
  const [tracked, setTracked] = useState<TrackedUnit[]>([])
  const [checkpointsState, setCheckpointsState] = useState<Checkpoint[]>([])
  const [todayCheckins, setTodayCheckins] = useState<Checkin[]>([])
  const [positions, setPositions] = useState<Map<string, MapPosition>>(new Map())
  const [notices, setNotices] = useState<Notice[]>([])
  const [mapError, setMapError] = useState<string | null>(null)

  // UN solo estado activo: modo de mapa o bottom sheet o nada.
  const [ui, setUi] = useState<TableroUiState>(IDLE_TABLERO)
  /** Borrador de la base cuyo sheet de edición está abierto: posición
   *  en pantalla (arrastrada o ubicada), sin guardar todavía. */
  const [baseDraft, setBaseDraft] = useState<{ name: string; lat: number; lng: number } | null>(
    null,
  )
  const [fullMapOpen, setFullMapOpen] = useState(false)
  // El mapa ya no lleva selector de ruta: la ruta se elige dentro de
  // cada flujo (+ Checada, Trazar ruta, Nueva Base) y se recuerda la
  // última elegida para preseleccionarla.
  const [lastRouteRaw, setLastRouteRaw] = useState<string | null>(() => loadLastRouteId())
  /** Ruta que se está trazando (solo en modo trazo). */
  const [traceRouteId, setTraceRouteId] = useState<string | null>(null)
  const orderedRoutes = useMemo(() => orderRouteTabs(allRoutes), [allRoutes])
  const lastRouteId = resolveLastRouteId(lastRouteRaw, orderedRoutes)

  /** Recuerda la ruta elegida en un flujo para preseleccionarla la
   *  próxima vez. */
  function rememberRoute(routeId: string) {
    if (!routeId) return
    setLastRouteRaw(routeId)
    saveLastRouteId(routeId)
  }
  /** Capa del mapa: una sola fuente de verdad para el mapa normal y
   *  el completo (se recuerda en localStorage). */
  const [mapLayerId, setMapLayerId] = useState<MapLayerId>(() => loadMapLayer())
  /** Cambiar de capa: se recuerda y los dos mapas muestran la misma. */
  function handleLayerChange(id: MapLayerId) {
    setMapLayerId(id)
    saveMapLayer(id)
  }
  // Datos vivos que los handlers de metas necesitan sin recrear
  // callbacks en cada cambio (las metas se pueden arrastrar en caliente).
  const liveDataRef = useRef({ tracked: [] as TrackedUnit[], dedup: new CrossingDedup() })
  // Bases de todas las rutas (para el mapa).
  const [basesState, setBasesState] = useState<Base[]>([])
  const routeBaseCoordsRef = useRef(new Map<string, ReturnType<typeof routeBaseCoords>>())
  const basesByIdRef = useRef(new Map<string, Base>())

  useEffect(() => {
    liveDataRef.current.tracked = tracked
  }, [tracked])

  // Bases por ruta con su coordenada efectiva (guardada o aproximada):
  // la salida por GPS se detecta contra ellas (con su radio).
  useEffect(() => {
    const map = new Map<string, ReturnType<typeof routeBaseCoords>>()
    for (const r of allRoutes) {
      map.set(r.id, routeBaseCoords(basesState, r.id, r.name))
    }
    routeBaseCoordsRef.current = map
    basesByIdRef.current = new Map(basesState.map((b) => [b.id, b]))
  }, [basesState, allRoutes])

  // Recorridos guardados por ruta (polilíneas del mapa): todos con el
  // mismo estilo; el de la ruta que se traza se resalta.
  const [pathsByRoute, setPathsByRoute] = useState<Map<string, LatLng[]>>(new Map())
  const pathsByRouteRef = useRef(new Map<string, LatLng[]>())
  // Borrador del recorrido que se está trazando.
  const [draftPath, setDraftPath] = useState<LatLng[]>([])
  // Unidades de prueba (microbuses simulados PRUEBA, sin rol armado):
  // UNA POR RUTA, cada una con su propio color y corrida. El proveedor
  // es uno solo con las 4 unidades; las posiciones viven en un mapa
  // por id de unidad y las corridas en otro, también por id.
  const [testRuns, setTestRuns] = useState<TestRun[]>([])
  const [testPositions, setTestPositions] = useState<
    Map<string, { lat: number; lng: number; at: Date }>
  >(new Map())
  const [testPaused, setTestPaused] = useState(false)
  const [testBusy, setTestBusy] = useState(false)
  const testRunsRef = useRef(new Map<string, TestRun>())
  const testProviderRef = useRef<SimulatedProvider | null>(null)
  const testPathsRef = useRef(new Map<string, LatLng[]>())
  const testPrevPosRef = useRef(new Map<string, { lat: number; lng: number; at: Date }>())

  /** Refleja las corridas de prueba en el estado (para pintar). */
  function refreshTestRuns() {
    setTestRuns([...testRunsRef.current.values()])
  }

  function pushNotice(text: string, late = false) {
    setNotices((prev) =>
      [{ id: `n-${Date.now()}-${Math.random()}`, text, at: new Date(), late }, ...prev].slice(
        0,
        20,
      ),
    )
  }

  useEffect(() => {
    pathsByRouteRef.current = pathsByRoute
  }, [pathsByRoute])

  // Escape cierra el mapa completo.
  useEffect(() => {
    if (!fullMapOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullMapOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullMapOpen])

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
        setRouteNames(names)
        setAllRoutes(routes)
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
        const trackedList: TrackedUnit[] = []
        for (const role of r) {
          const items = await fetchItemsWithRounds(role.id)
          const rawCps = cpsByRoute.get(role.route_id) ?? []
          const resolved = rawCps.map((cp) => {
            const res = resolveCheckpointCoord(cp.name, cp.lat, cp.lng)
            return res ? { ...cp, lat: res.lat, lng: res.lng } : cp
          })
          const times = rawCps.flatMap((cp) => timesByCp.get(cp.id) ?? [])
          for (const it of items) {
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
        setTracked(trackedList)
        const checkins = await fetchCheckins(r.map((x) => x.id))
        if (!alive) return
        setTodayCheckins(checkins)
        liveDataRef.current.dedup = new CrossingDedup(checkins)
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

  /** Vuelve a cargar los puntos de todas las rutas (tras agregar, editar
   *  o quitar uno). */
  async function reloadCheckpoints() {
    const allCps = await fetchAllCheckpoints(allRoutes.map((x) => x.id))
    setCheckpointsState(allCps)
  }

  /** Vuelve a cargar las bases de todas las rutas (tras agregar una). */
  async function reloadBases() {
    const allBases = await fetchAllBases(allRoutes.map((x) => x.id))
    setBasesState(allBases)
  }

  /** Vuelve a cargar los recorridos guardados de todas las rutas. */
  async function reloadPaths() {
    const allPaths = await fetchAllRoutePaths(allRoutes.map((x) => x.id))
    setPathsByRoute(allPaths)
  }

  // ---------- Estado único: modos y sheets ----------

  /** Aplica un estado nuevo limpiando lo que ya no aplica: el borrador
   *  de base solo vive con su sheet abierto y el borrador de recorrido
   *  solo en modo trazo. */
  function applyUi(next: TableroUiState) {
    if (next.sheet?.kind !== 'editar-base') setBaseDraft(null)
    if (next.mode !== 'trace') {
      setDraftPath([])
      setTraceRouteId(null)
    }
    setUi(next)
  }

  /** Botón de la barra de acciones: activa su modo o lo cancela si ya
   *  estaba activo. "Trazar ruta" primero pregunta qué ruta trazar
   *  (sheet picker); tocarlo trazando cancela el trazo, y tocarlo con
   *  el picker abierto lo cierra. */
  function handleAction(mode: Exclude<TableroMode, 'none'>) {
    if (!isOwner) return
    if (mode === 'trace') {
      if (ui.mode === 'trace' || ui.sheet?.kind === 'elegir-ruta-trazo') {
        applyUi(IDLE_TABLERO)
        return
      }
      if (allRoutes.length === 0) return
      applyUi(openTableroSheet(ui, { kind: 'elegir-ruta-trazo' }))
      return
    }
    applyUi(toggleTableroMode(ui, mode))
  }

  /** Elegir la ruta en el picker de trazo: se recuerda como última
   *  usada, se carga su recorrido guardado para editarlo y se entra
   *  al modo trazo de esa ruta. */
  function handleChooseTraceRoute(routeId: string) {
    rememberRoute(routeId)
    setTraceRouteId(routeId)
    setBaseDraft(null)
    setDraftPath([...(pathsByRoute.get(routeId) ?? [])])
    setUi(chooseTraceRoute(ui))
  }

  /** Tocar el mapa en un modo: + Base / + Checada abren su sheet con
   *  el punto tocado; trazar agrega un punto del recorrido. */
  function handleMapClick(lat: number, lng: number) {
    if (ui.mode === 'add-base') {
      applyUi(openTableroSheet(ui, { kind: 'nueva-base', point: { lat, lng } }))
    } else if (ui.mode === 'add-checkpoint') {
      applyUi(openTableroSheet(ui, { kind: 'nueva-checada', point: { lat, lng } }))
    } else if (ui.mode === 'trace') {
      setDraftPath((prev) => [...prev, { lat, lng }])
    }
  }

  /** Nombre de la base de origen de un sentido, para "#1 — después de
   *  X": CENTRAL en salida, la base destino en retorno. */
  function originNameFor(routeId: string, direction: CheckpointDirection): string {
    const side: BaseSide = direction === 'salida' ? 'central' : 'destino'
    const base = basesState.find((b) => b.route_id === routeId && b.side === side)
    if (base) return base.name
    return direction === 'salida' ? 'CENTRAL' : (routeNames.get(routeId) ?? 'destino')
  }

  // ---------- Guardar desde los sheets ----------

  async function handleSaveNewBase(
    point: LatLng,
    input: { name: string; routeId: string; radiusM: number },
  ) {
    const side: BaseSide = input.name.trim().toUpperCase() === 'CENTRAL' ? 'central' : 'destino'
    await addBase(
      input.routeId,
      input.name,
      side,
      String(point.lat),
      String(point.lng),
      input.radiusM,
    )
    rememberRoute(input.routeId)
    await reloadBases()
    setMapError(null)
    applyUi(closeTableroSheet(ui))
    pushNotice(`Base ${input.name} creada — ya se ve en el mapa.`)
  }

  async function handleSaveNewCheckpoint(
    point: LatLng,
    input: {
      routeId: string
      name: string
      direction: CheckpointDirection
      order: number
      minutes: number | null
      toleranceMin: number
    },
  ) {
    const sameDirection = checkpointsState.filter(
      (c) => c.route_id === input.routeId && c.direction === input.direction,
    )
    const created = await addCheckpoint({
      routeId: input.routeId,
      name: input.name,
      orderIndex: input.order,
      direction: input.direction,
      lat: String(point.lat),
      lng: String(point.lng),
      bearingDeg: DEFAULT_LINE_BEARING_DEG,
      lineLengthM: DEFAULT_LINE_LENGTH_M,
      toleranceMin: input.toleranceMin,
    })
    const changed = changedAssignments(sameDirection, insertionRenumber(sameDirection, input.order))
    if (changed.length > 0) await updateCheckpointOrders(changed)
    if (input.minutes !== null) await saveCheckpointAllDayTime(created.id, input.minutes)
    rememberRoute(input.routeId)
    await reloadCheckpoints()
    setMapError(null)
    applyUi(closeTableroSheet(ui))
    pushNotice(`Punto ${created.name} creado — ya se ve en el mapa.`)
  }

  async function handleSaveEditCheckpoint(
    checkpoint: Checkpoint,
    input: {
      name: string
      order: number
      minutes: number | null | 'keep'
      toleranceMin: number
    },
  ) {
    await updateCheckpoint(checkpoint.id, {
      name: input.name,
      toleranceMin: input.toleranceMin,
    })
    const sameDirection = checkpointsState.filter(
      (c) => c.route_id === checkpoint.route_id && c.direction === checkpoint.direction,
    )
    const changed = changedAssignments(
      sameDirection,
      moveRenumber(sameDirection, checkpoint.id, input.order),
    )
    if (changed.length > 0) await updateCheckpointOrders(changed)
    if (input.minutes !== 'keep') {
      await saveCheckpointAllDayTime(checkpoint.id, input.minutes)
    }
    await reloadCheckpoints()
    setMapError(null)
    applyUi(closeTableroSheet(ui))
    pushNotice(`Punto ${input.name} guardado.`)
  }

  async function handleDeleteCheckpoint(checkpoint: Checkpoint) {
    if (
      !window.confirm(
        `¿Quitar el punto ${checkpoint.name}? Sus tiempos por banda se borran con él.`,
      )
    )
      return
    // Si ya tiene checadas registradas, deleteCheckpoint lanza el
    // mensaje de bloqueo y el sheet se queda abierto mostrándolo.
    await deleteCheckpoint(checkpoint.id, checkpoint.name)
    await reloadCheckpoints()
    setMapError(null)
    applyUi(closeTableroSheet(ui))
    pushNotice(`Punto ${checkpoint.name} quitado.`)
  }

  /** Guardar la base en edición: nombre (renombra TODAS las filas con
   *  el nombre anterior — CENTRAL es una sola aunque cada ruta tenga
   *  su fila), posición (borrador) y radio. Si el nombre nuevo ya es
   *  de otra base, no guarda: fusionaría dos lugares en uno. */
  async function handleSaveEditBase(input: { name: string; radiusM: number }) {
    if (!baseDraft) return
    const groups = groupBasesByName(basesState)
    const group = groups.find(
      (g) => g.name.trim().toUpperCase() === baseDraft.name.trim().toUpperCase(),
    )
    const ids = group?.baseIds ?? []
    if (ids.length === 0) {
      throw new Error('Esa base aún no está guardada: créala primero con "+ Base".')
    }
    const rename = validateBaseRename(
      baseDraft.name,
      input.name,
      groups.map((g) => g.name),
    )
    if (!rename.ok) throw new Error(rename.error)
    await updateBaseGroup(ids, {
      name: rename.name,
      lat: baseDraft.lat,
      lng: baseDraft.lng,
      radiusM: input.radiusM,
    })
    setBasesState((prev) =>
      prev.map((b) =>
        ids.includes(b.id)
          ? {
              ...b,
              name: rename.name,
              lat: baseDraft.lat,
              lng: baseDraft.lng,
              radius_m: input.radiusM,
            }
          : b,
      ),
    )
    setMapError(null)
    applyUi(closeTableroSheet(ui))
    pushNotice(`Base ${rename.name} guardada.`)
  }

  /** Eliminar la base en edición: borra TODAS las filas con ese
   *  nombre (CENTRAL vive en las 4 rutas). Al confirmar, el sheet se
   *  cierra y el marcador desaparece del mapa. */
  async function handleDeleteBase(name: string) {
    await deleteBaseGroup(name)
    await reloadBases()
    setMapError(null)
    applyUi(closeTableroSheet(ui))
    pushNotice(`Base ${name} eliminada.`)
  }

  /** Guardar el recorrido trazado: reemplaza el de la ruta que se
   *  está trazando (con 0 puntos, lo borra). */
  async function handleSavePath() {
    if (!traceRouteId) return
    try {
      await saveRoutePath(traceRouteId, draftPath)
      await reloadPaths()
      const routeName = routeNames.get(traceRouteId) ?? 'ruta'
      const count = draftPath.length
      setMapError(null)
      applyUi(IDLE_TABLERO)
      pushNotice(
        count === 0
          ? `Recorrido de ${routeName} borrado.`
          : `Recorrido de ${routeName} guardado con ${count} punto${count === 1 ? '' : 's'}.`,
      )
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo guardar el recorrido')
    }
  }

  // ---------- Tocar marcadores (solo dueño, estado limpio) ----------

  function handleBaseClick(name: string) {
    if (!isOwner || !canOpenEditSheet(ui)) return
    const marker = mapBases.find((b) => b.name === name)
    if (!marker) return
    setBaseDraft({ name, lat: marker.lat, lng: marker.lng })
    setUi(openTableroSheet(ui, { kind: 'editar-base', name }))
  }

  function handleCheckpointClick(checkpointId: string) {
    if (!isOwner || !canOpenEditSheet(ui)) return
    setUi(openTableroSheet(ui, { kind: 'editar-checada', checkpointId }))
  }

  /** Arrastrar la base en edición: el borrador se mueve en pantalla,
   *  sin guardar todavía. */
  function handleBaseDrag(name: string, lat: number, lng: number) {
    setBaseDraft((prev) => (prev && prev.name === name ? { name, lat, lng } : prev))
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
      pushNotice(`Meta ${name} movida a ${lat.toFixed(5)}, ${lng.toFixed(5)} — guardada.`)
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
      pushNotice(
        `Meta ${name} ajustada: ${Math.round(bearingDeg)}° × ${Math.round(lineLengthM)} m — guardada.`,
      )
    } catch (e) {
      setMapError(e instanceof Error ? e.message : 'No se pudo guardar el ajuste de la meta')
    }
  }

  /** Una posición de una unidad de prueba: se revisa la salida de la
   *  base, los cruces de meta y el cambio de tramo, SOLO contra las
   *  checadas de SU ruta (cada corrida lleva su propio id). Todo en
   *  memoria: sus checadas no se guardan en las checadas del día
   *  (no hay rol). */
  function handleTestPosition(pos: UnitPosition) {
    const run = testRunsRef.current.get(pos.unitId)
    if (!run || run.finished) return
    const prevPos = testPrevPosRef.current.get(pos.unitId) ?? null
    testPrevPosRef.current.set(pos.unitId, { lat: pos.lat, lng: pos.lng, at: pos.at })
    setTestPositions((prev) => {
      const next = new Map(prev)
      next.set(pos.unitId, { lat: pos.lat, lng: pos.lng, at: pos.at })
      return next
    })
    // Salida de la base de este tramo (CENTRAL en salida, destino en
    // retorno): estaba dentro de su radio y salió.
    const routeBases = routeBaseCoordsRef.current.get(run.routeId) ?? []
    const base = routeBases.find((b) => b.side === (run.leg === 'salida' ? 'central' : 'destino'))
    if (prevPos && base && run.legDepartureAt === null) {
      if (findBaseExit({ prev: prevPos, lat: pos.lat, lng: pos.lng, base })) {
        run.legDepartureAt = pos.at
        setNotices((prev) => [
          {
            id: `test-dep-${run.unitId}-${Date.now()}`,
            text: formatDepartureNotice(run.displayName, base.name, pos.at),
            at: pos.at,
            late: false,
          },
          ...prev,
        ].slice(0, 20))
      }
    }
    const record = testUnitCrossing(run, prevPos, pos)
    if (record) {
      refreshTestRuns()
      setNotices((prev) => [
        { id: record.id, text: record.notice, at: record.actualAt, late: record.status === 'tarde' },
        ...prev,
      ].slice(0, 20))
    }
    const event = testUnitLegEvent(run, pos, testPathsRef.current.get(pos.unitId) ?? [])
    if (event === 'turnaround') {
      run.leg = 'retorno'
      run.retornoStartedAt = pos.at
      run.legDepartureAt = pos.at
      refreshTestRuns()
      setNotices((prev) => [
        {
          id: `test-turn-${run.unitId}-${Date.now()}`,
          text: `${run.displayName} llegó a ${run.destinationName} — vuelve a CENTRAL.`,
          at: pos.at,
          late: false,
        },
        ...prev,
      ].slice(0, 20))
    } else if (event === 'complete') {
      run.finished = true
      testPrevPosRef.current.delete(pos.unitId)
      testPathsRef.current.delete(pos.unitId)
      setTestPositions((prev) => {
        const next = new Map(prev)
        next.delete(pos.unitId)
        return next
      })
      refreshTestRuns()
      setNotices((prev) => [
        {
          id: `test-done-${run.unitId}-${Date.now()}`,
          text: `${run.displayName} completó el recorrido de ${run.routeName}.`,
          at: pos.at,
          late: false,
        },
        ...prev,
      ].slice(0, 20))
      // Si ya terminaron las 4, se apaga el proveedor.
      if ([...testRunsRef.current.values()].every((r) => r.finished)) {
        testProviderRef.current?.stop()
        testProviderRef.current = null
        setTestPaused(false)
      }
    }
  }
  const handleTestPositionRef = useRef(handleTestPosition)
  useEffect(() => {
    handleTestPositionRef.current = handleTestPosition
  })

  // Al salir del Tablero, se detiene la unidad de prueba.
  useEffect(
    () => () => {
      testProviderRef.current?.stop()
    },
    [],
  )

  /** Lanza las unidades de prueba: UNA POR RUTA, sin rol armado.
   *  Cada una sale de CENTRAL, sigue el recorrido guardado de su ruta
   *  (o el corredor recto) y cruza solo las líneas de checada de su
   *  ruta como una unidad real. Si ya hay una corrida activa no se
   *  duplica (el botón se deshabilita mientras haya una en curso). */
  async function handleStartTest() {
    if (testProviderRef.current || allRoutes.length === 0) return
    setTestBusy(true)
    setMapError(null)
    try {
      const routes = orderRouteTabs(allRoutes)
      const startedAt = new Date()
      const built = await Promise.all(
        routes.map(async (route) => {
          try {
            const routeName = routeNames.get(route.id) ?? route.name
            const cps = await fetchCheckpoints(route.id)
            const times = await fetchAllCheckpointTimes(cps.map((c) => c.id))
            const resolved = cps.map((cp) => {
              const res = resolveCheckpointCoord(cp.name, cp.lat, cp.lng)
              return res ? { ...cp, lat: res.lat, lng: res.lng } : cp
            })
            const saved = pathsByRouteRef.current.get(route.id) ?? []
            const path = buildSimPath(
              resolved
                .filter((c) => c.lat !== null && c.lng !== null)
                .map((c) => ({ lat: c.lat as number, lng: c.lng as number })),
              saved.length >= 2 ? saved : null,
              routeName,
            )
            if (path.length < 2) return null
            const destBase = (routeBaseCoordsRef.current.get(route.id) ?? []).find(
              (b) => b.side === 'destino',
            )
            const run = createTestRun({
              routeId: route.id,
              routeName,
              destinationName: destBase?.name ?? routeName,
              checkpoints: resolved,
              times,
              workDate: todayLocal(),
              startedAt,
            })
            return { run, path }
          } catch {
            return null
          }
        }),
      )
      const ready = built.filter((b): b is { run: TestRun; path: LatLng[] } => b !== null)
      if (ready.length === 0) {
        setMapError('No hay camino para simular en ninguna ruta.')
        return
      }
      const provider = new SimulatedProvider(
        ready.map(({ run, path }) => ({
          unitId: run.unitId,
          unitNumber: TEST_UNIT_NUMBER,
          roleId: null,
          itemId: run.unitId,
          path,
          speedKmh: 30,
        })),
      )
      testRunsRef.current = new Map(ready.map(({ run }) => [run.unitId, run]))
      testPathsRef.current = new Map(ready.map(({ run, path }) => [run.unitId, path]))
      testPrevPosRef.current = new Map()
      refreshTestRuns()
      setTestPositions(new Map())
      setTestPaused(false)
      provider.subscribe((pos) => void handleTestPositionRef.current(pos))
      provider.start()
      testProviderRef.current = provider
      setNotices((prev) => [
        ...ready.map(({ run }) => ({
          id: `test-start-${run.unitId}-${Date.now()}`,
          text: `${run.displayName} salió a probar el recorrido de ${run.routeName}.`,
          at: new Date(),
          late: false,
        })),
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
    if (!provider || testRunsRef.current.size === 0) return
    if ([...testRunsRef.current.values()].every((r) => r.finished)) return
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
    for (const run of testRunsRef.current.values()) {
      run.finished = true
    }
    testPathsRef.current = new Map()
    testPrevPosRef.current = new Map()
    refreshTestRuns()
    setTestPositions(new Map())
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
    // Unidades de prueba (una por ruta, con su color y etiqueta):
    // no son del rol del día.
    for (const [unitId, pos] of testPositions) {
      const run = testRuns.find((r) => r.unitId === unitId)
      if (!run) continue
      out.push({
        unitId,
        unitNumber: TEST_UNIT_NUMBER,
        lat: pos.lat,
        lng: pos.lng,
        status: 'prueba',
        color: testUnitColorForRoute(run.routeName),
        label: run.routeName,
      })
    }
    return out
  }, [tracked, positions, checkinsByUnit, testPositions, testRuns])

  const testActive = testRuns.some((r) => !r.finished)

  // Recorridos: todos con el mismo estilo; solo se resalta el de la
  // ruta que se está trazando.
  const mapRoutePaths = useMemo(
    () =>
      allRoutes.map((r) => ({
        routeId: r.id,
        routeName: r.name,
        points: pathsByRoute.get(r.id) ?? [],
        highlighted: ui.mode === 'trace' && r.id === traceRouteId,
      })),
    [allRoutes, pathsByRoute, ui.mode, traceRouteId],
  )

  const mapCheckpoints: MapCheckpoint[] = useMemo(
    () =>
      checkpointsState.flatMap((c) => {
        const m = toMapCheckpoint(c)
        return m ? [m] : []
      }),
    [checkpointsState],
  )

  const mapBases: MapBase[] = buildMapBases(
    basesState,
    tracked.map((t) => t.routeName),
    baseDraft,
  )

  const lastNotice = notices[0] ?? null
  const traceRouteName = traceRouteId ? (routeNames.get(traceRouteId) ?? '') : ''
  const sheet = ui.sheet
  const editingCheckpoint =
    sheet?.kind === 'editar-checada'
      ? (checkpointsState.find((c) => c.id === sheet.checkpointId) ?? null)
      : null
  const editingBaseGroup =
    sheet?.kind === 'editar-base'
      ? groupBasesByName(basesState).find((g) => g.name === sheet.name)
      : undefined
  const editingBaseRadius = editingBaseGroup?.radiusM ?? 100
  const editingBaseRouteCount = editingBaseGroup
    ? new Set(editingBaseGroup.routeIds).size
    : 1

  if (loading) {
    return (
      <div className="page">
        <p className="muted">Cargando…</p>
      </div>
    )
  }

  // Mapa + controles flotantes + banner de modo + barra de trazo +
  // aviso. Se monta en el Tablero o, en mapa completo, en el overlay
  // (nunca los dos a la vez).
  const mapSection = (
    <div className="tablero-mapwrap">
      <UnitMap
        units={mapUnits}
        checkpoints={mapCheckpoints}
        bases={mapBases}
        routePaths={mapRoutePaths}
        draftPath={ui.mode === 'trace' ? draftPath : null}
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
        placing={ui.mode !== 'none'}
        onMapClick={handleMapClick}
        pendingPoint={
          sheet?.kind === 'nueva-base' || sheet?.kind === 'nueva-checada' ? sheet.point : null
        }
        pendingLabel={sheet?.kind === 'nueva-base' ? 'Nueva base' : 'Nuevo punto'}
        onCheckpointClick={isOwner ? handleCheckpointClick : undefined}
        selectedCheckpointId={sheet?.kind === 'editar-checada' ? sheet.checkpointId : null}
        canEditBases={isOwner}
        onBaseClick={handleBaseClick}
        editingBaseName={sheet?.kind === 'editar-base' ? sheet.name : null}
        onBaseDrag={handleBaseDrag}
        layerId={mapLayerId}
      />
      {/* Arriba a la derecha: mapa completo y switch de capas. */}
      <div className="map-float map-float--tr">
        {fullMapOpen ? (
          <button
            type="button"
            className="map-chip-btn"
            onClick={() => setFullMapOpen(false)}
          >
            ✕ Cerrar
          </button>
        ) : (
          <button
            type="button"
            className="map-chip-btn"
            onClick={() => setFullMapOpen(true)}
          >
            Mapa completo ⤢
          </button>
        )}
        <div className="layer-switch" role="group" aria-label="Capa del mapa">
          {MAP_LAYERS.map((l) => (
            <button
              key={l.id}
              type="button"
              className={`layer-switch-btn${l.id === mapLayerId ? ' layer-switch-btn--on' : ''}`}
              aria-pressed={l.id === mapLayerId}
              onClick={() => handleLayerChange(l.id)}
            >
              {l.id === 'calles' ? 'Calles' : l.label}
            </button>
          ))}
        </div>
      </div>
      {/* Banner del modo activo (+ Base / + Checada). */}
      {(ui.mode === 'add-base' || ui.mode === 'add-checkpoint') && (
        <div className="map-banner" role="status">
          <span>
            {ui.mode === 'add-base'
              ? 'Toca el mapa para ubicar la base'
              : 'Toca el mapa para ubicar el punto de checada'}
          </span>
          <button
            type="button"
            className="map-banner-cancel"
            onClick={() => applyUi(cancelTableroMode(ui))}
          >
            Cancelar
          </button>
        </div>
      )}
      {/* Barra de trazo: contador + Deshacer + Guardar recorrido. */}
      {ui.mode === 'trace' && (
        <div className="map-tracebar">
          <span className="map-trace-count">
            {traceRouteName ? `${traceRouteName} · ` : ''}
            {draftPath.length} punto{draftPath.length === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            className="map-trace-btn"
            disabled={draftPath.length === 0}
            onClick={() => setDraftPath((prev) => prev.slice(0, -1))}
          >
            Deshacer
          </button>
          <button
            type="button"
            className="map-trace-btn map-trace-btn--primary"
            onClick={() => void handleSavePath()}
          >
            Guardar recorrido
          </button>
        </div>
      )}
      {/* Último aviso (cruces, guardados), solo en estado limpio o con
          sheet abierto (el sheet lo tapa si se enciman). */}
      {lastNotice && ui.mode === 'none' && (
        <div className={`map-notice-overlay${lastNotice.late ? ' map-notice-overlay--late' : ''}`}>
          {timeLabel(lastNotice.at.toISOString())} · {lastNotice.text}
        </div>
      )}
    </div>
  )

  // Barra de acciones (solo dueño): en el Tablero y también dentro del
  // mapa completo, para que los modos se puedan activar ahí dentro.
  const actionBar = isOwner ? (
    <div className="action-bar" role="group" aria-label="Acciones del mapa">
      <button
        type="button"
        className={`action-btn${ui.mode === 'add-base' ? ' action-btn--on' : ''}`}
        aria-pressed={ui.mode === 'add-base'}
        onClick={() => handleAction('add-base')}
      >
        <PinIcon />
        <span>+ Base</span>
      </button>
      <button
        type="button"
        className={`action-btn${ui.mode === 'add-checkpoint' ? ' action-btn--on' : ''}`}
        aria-pressed={ui.mode === 'add-checkpoint'}
        onClick={() => handleAction('add-checkpoint')}
      >
        <FlagIcon />
        <span>+ Checada</span>
      </button>
      <button
        type="button"
        className={`action-btn${
          ui.mode === 'trace' || ui.sheet?.kind === 'elegir-ruta-trazo'
            ? ' action-btn--on'
            : ''
        }`}
        aria-pressed={ui.mode === 'trace' || ui.sheet?.kind === 'elegir-ruta-trazo'}
        onClick={() => handleAction('trace')}
      >
        <RouteIcon />
        <span>Trazar ruta</span>
      </button>
    </div>
  ) : null

  return (
    <div className="tablero">
      {error && <p className="bad tablero-error">{error}</p>}
      {mapError && <p className="bad tablero-error">{mapError}</p>}

      {!fullMapOpen && actionBar}

      <div className="tablero-map">{!fullMapOpen && mapSection}</div>

      <div className="sim-bar">
        <button
          type="button"
          className="sim-btn sim-btn--primary"
          disabled={testBusy || testActive || allRoutes.length === 0}
          onClick={() => void handleStartTest()}
        >
          <PlayIcon />
          <span>Probar recorrido</span>
        </button>
        <button
          type="button"
          className="sim-btn"
          disabled={!testActive}
          onClick={handlePauseTest}
        >
          <PauseIcon />
          <span>{testPaused ? 'Reanudar' : 'Pausar'}</span>
        </button>
        <button
          type="button"
          className="sim-btn"
          disabled={!testActive}
          onClick={handleStopTest}
        >
          <StopIcon />
          <span>Detener</span>
        </button>
      </div>

      <div className="tablero-legend">
        <span className="legend-item">
          <span className="dot" style={{ background: '#16a34a' }} />
          A tiempo
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: '#dc2626' }} />
          Tarde
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: '#2563eb' }} />
          Temprano
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: '#64748b' }} />
          Sin checadas
        </span>
        <span className="legend-summary">{testRunSummary(testRuns, testPaused)}</span>
      </div>

      {fullMapOpen && (
        <div className="map-full-overlay" role="dialog" aria-label="Mapa completo">
          {actionBar}
          {mapSection}
        </div>
      )}

      {sheet?.kind === 'nueva-base' && (
        <NuevaBaseSheet
          key={`nueva-base-${sheet.point.lat}-${sheet.point.lng}`}
          point={sheet.point}
          routes={orderedRoutes}
          defaultRouteId={lastRouteId}
          onClose={() => applyUi(closeTableroSheet(ui))}
          onSave={(input) => handleSaveNewBase(sheet.point, input)}
        />
      )}
      {sheet?.kind === 'nueva-checada' && (
        <NuevaChecadaSheet
          key={`nueva-checada-${sheet.point.lat}-${sheet.point.lng}`}
          routes={orderedRoutes}
          defaultRouteId={lastRouteId}
          checkpoints={checkpointsState}
          originNameFor={originNameFor}
          onClose={() => applyUi(closeTableroSheet(ui))}
          onSave={(input) => handleSaveNewCheckpoint(sheet.point, input)}
        />
      )}
      {sheet?.kind === 'editar-base' && baseDraft && (
        <EditarBaseSheet
          key={`editar-base-${sheet.name}`}
          name={sheet.name}
          draft={baseDraft}
          radiusM={editingBaseRadius}
          routeCount={editingBaseRouteCount}
          onDraftChange={(coords) =>
            setBaseDraft({ name: sheet.name, lat: coords.lat, lng: coords.lng })
          }
          onClose={() => applyUi(closeTableroSheet(ui))}
          onSave={(input) => handleSaveEditBase(input)}
          onDelete={() => handleDeleteBase(sheet.name)}
        />
      )}
      {sheet?.kind === 'editar-checada' && editingCheckpoint && (
        <EditarChecadaSheet
          key={`editar-checada-${editingCheckpoint.id}`}
          checkpoint={editingCheckpoint}
          routeName={routeNames.get(editingCheckpoint.route_id) ?? ''}
          checkpoints={checkpointsState.filter(
            (c) => c.route_id === editingCheckpoint.route_id,
          )}
          originName={originNameFor(editingCheckpoint.route_id, editingCheckpoint.direction)}
          onClose={() => applyUi(closeTableroSheet(ui))}
          onSave={(input) => handleSaveEditCheckpoint(editingCheckpoint, input)}
          onDelete={() => handleDeleteCheckpoint(editingCheckpoint)}
        />
      )}
      {sheet?.kind === 'elegir-ruta-trazo' && (
        <TrazarRutaSheet
          routes={orderedRoutes}
          pathsByRoute={pathsByRoute}
          lastRouteId={lastRouteId}
          onClose={() => applyUi(closeTableroSheet(ui))}
          onChoose={handleChooseTraceRoute}
        />
      )}
    </div>
  )
}
