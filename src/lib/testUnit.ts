// Unidades de prueba: un microbús simulado ("PRUEBA") POR RUTA que
// hace el recorrido completo de su ruta SIN rol armado. Puro y sin
// Supabase, para poder probarlo.
//
// El simulador actual solo mueve unidades del rol del día y Cesar llena
// los roles a mano (hoy las hojas están vacías), así que no veía nada.
// Las unidades de prueba no necesitan rol: "Probar recorrido" arranca
// UNA por ruta (Cuautepec, Pedregal, Rincones y Jaltepec), cada una
// desde CENTRAL por su propio recorrido (el guardado de su ruta cuando
// existe, si no el corredor recto), cruza solo las líneas de su ruta y
// dispara avisos + checadas como una unidad real. Cada una lleva el
// color de su ruta (Cuautepec y Pedregal azul, Rincones gris, Jaltepec
// naranja) y su nombre en los avisos, para no confundirlas entre sí ni
// con las reales.
//
// Sus checadas NO se guardan en `checador_checkins`: esa tabla exige un
// rol y un renglón reales (y crear un rol de prueba ensuciaría los roles
// del día que Cesar llena a mano). Viven en la corrida, en memoria, y se
// muestran en el Tablero como checadas de prueba, siempre con el nombre
// PRUEBA + la ruta para no confundirlas con las reales.

import { classifyCheckin, deltaMinutes, expectedCheckinsForItem, haversineMeters, hhmm } from './checador'
import type { CheckinStatus, Checkpoint, CheckpointTime, ExpectedCheckin, Role, RoleRound, RoundDeparture } from './checador'
import { crossingKey, findPendingCrossing, formatCrossingNotice } from './crossing'
import type { LatLng } from './gps'

export const TEST_UNIT_ID = 'test-prueba'
export const TEST_UNIT_NUMBER = 'PRUEBA'

/** Color de la unidad de prueba por ruta (lo pidió el dueño):
 *  Cuautepec y Pedregal azul, Rincones gris, Jaltepec naranja. */
export const TEST_ROUTE_COLOR_BLUE = '#1d4ed8'
export const TEST_ROUTE_COLOR_GRAY = '#6b7280'
export const TEST_ROUTE_COLOR_ORANGE = '#ea580c'

function normalizeRouteName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

/** Color de la unidad de prueba de una ruta, por su NOMBRE (insensible
 *  a mayúsculas y acentos). Una ruta desconocida queda azul. */
export function testUnitColorForRoute(routeName: string): string {
  const name = normalizeRouteName(routeName)
  if (name === 'rincones') return TEST_ROUTE_COLOR_GRAY
  if (name === 'jaltepec') return TEST_ROUTE_COLOR_ORANGE
  return TEST_ROUTE_COLOR_BLUE
}

/** Id único de la unidad de prueba de una ruta (una por ruta, nunca
 *  duplicadas): test-prueba-cuautepec, test-prueba-pedregal, ... */
export function testUnitIdForRoute(routeName: string): string {
  const slug = normalizeRouteName(routeName).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `test-prueba-${slug || 'ruta'}`
}

/** Nombre que llevan los avisos y checadas de la unidad de prueba de
 *  una ruta: "PRUEBA CUAUTEPEC", "PRUEBA PEDREGAL", ... */
export function testUnitDisplayName(routeName: string): string {
  return `${TEST_UNIT_NUMBER} ${routeName.trim().toUpperCase()}`
}

/** Distancia al extremo del camino para dar por llegada (al destino) o
 *  por recorrido completo (de vuelta en la base). El simulador avanza
 *  ~17 m por tick a 30 km/h, así que no se salta el radio. */
export const TEST_ARRIVAL_RADIUS_M = 60

export interface TestCheckin {
  id: string
  checkpointName: string
  roundIndex: number
  expectedAt: Date
  actualAt: Date
  deltaMinutes: number
  status: CheckinStatus
  notice: string
}

/** Estado de una corrida de prueba: una vuelta completa (salida y
 *  retorno) de la ruta elegida. */
export interface TestRun {
  routeId: string
  routeName: string
  /** Id único de ESTA unidad de prueba (una por ruta). */
  unitId: string
  /** Nombre en avisos y checadas ("PRUEBA CUAUTEPEC"). */
  displayName: string
  /** Nombre de la base destino (ej. CUAUTEPEC). */
  destinationName: string
  checkpoints: Checkpoint[]
  times: CheckpointTime[]
  workDate: string
  /** Tramo que está haciendo: salida (CENTRAL → destino) o retorno. */
  leg: 'salida' | 'retorno'
  /** Hora en que empezó la salida (inicio de la corrida). */
  salidaStartedAt: Date
  /** Hora en que llegó al destino y dio la vuelta (null mientras va). */
  retornoStartedAt: Date | null
  /** Salida real detectada por GPS en este tramo (null hasta que la
   *  unidad se aleja de la base); antes de eso la hora esperada se
   *  cuenta desde el inicio del tramo. */
  legDepartureAt: Date | null
  doneKeys: Set<string>
  checkins: TestCheckin[]
  finished: boolean
}

export function createTestRun(input: {
  routeId: string
  routeName: string
  destinationName: string
  checkpoints: Checkpoint[]
  times: CheckpointTime[]
  workDate: string
  startedAt: Date
}): TestRun {
  return {
    ...input,
    unitId: testUnitIdForRoute(input.routeName),
    displayName: testUnitDisplayName(input.routeName),
    leg: 'salida',
    salidaStartedAt: input.startedAt,
    retornoStartedAt: null,
    legDepartureAt: null,
    doneKeys: new Set<string>(),
    checkins: [],
    finished: false,
  }
}

/** Checadas esperadas de la unidad de prueba, con un rol y una vuelta
 *  SINTÉTICOS (nunca se guardan): la hora esperada se cuenta desde la
 *  salida real de cada tramo —inicio de la corrida en salida, llegada
 *  al destino en retorno— y la banda horaria se elige por esa hora. */
function syntheticExpected(run: TestRun): ExpectedCheckin[] {
  const role: Role = {
    id: 'test-role',
    user_id: '',
    route_id: run.routeId,
    work_date: run.workDate,
    notes: '',
    status: 'programado',
    created_at: '',
  }
  const rounds: RoleRound[] = [
    {
      id: `test-round-${run.unitId}`,
      item_id: run.unitId,
      round_index: 1,
      central_at: hhmm(run.salidaStartedAt),
      destination_at: run.retornoStartedAt ? hhmm(run.retornoStartedAt) : null,
      status: null,
      note: '',
      created_at: '',
    },
  ]
  const legStart =
    run.leg === 'salida'
      ? run.salidaStartedAt
      : (run.retornoStartedAt ?? run.salidaStartedAt)
  const departure: RoundDeparture = {
    at: run.legDepartureAt ?? legStart,
    baseName: run.leg === 'salida' ? 'CENTRAL' : run.destinationName,
    baseSide: run.leg === 'salida' ? 'central' : 'destino',
    source: 'manual',
  }
  return expectedCheckinsForItem(role, rounds, run.checkpoints, run.times, new Map([[1, departure]]))
}

/** Revisa una posición de la unidad de prueba contra las checadas
 *  esperadas de SU ruta: si cruzó la línea de una checada aún sin
 *  registrar y esa checada tiene tiempo configurado, devuelve la
 *  checada de prueba con su aviso (siempre como PRUEBA + su ruta);
 *  si no, null. Sin duplicados. Cada corrida lleva su propio id de
 *  unidad, así que dos rutas no se contaminan aunque crucen el mismo
 *  punto. */
export function testUnitCrossing(
  run: TestRun,
  prev: { lat: number; lng: number; at: Date } | null,
  pos: { lat: number; lng: number; at: Date },
): TestCheckin | null {
  if (run.finished) return null
  const expected = syntheticExpected(run)
  const pending = findPendingCrossing({
    prev,
    lat: pos.lat,
    lng: pos.lng,
    at: pos.at,
    itemId: run.unitId,
    expected,
    doneKeys: run.doneKeys,
  })
  if (!pending || pending.expected.expectedAt === null) return null
  const delta = deltaMinutes(pending.expected.expectedAt, pending.crossedAt)
  // La clasificación usa la tolerancia del punto (migración 0007);
  // sin ella, la de siempre (±3).
  const toleranceMin = pending.expected.checkpoint.tolerance_min
  const status = classifyCheckin(delta, toleranceMin)
  const notice = formatCrossingNotice(
    run.displayName,
    pending.expected.checkpoint.name,
    pending.crossedAt,
    pending.expected.expectedAt,
    pending.expected.departure,
    toleranceMin,
  )
  const record: TestCheckin = {
    id: `test-${run.unitId}-${pending.expected.checkpoint.id}-1`,
    checkpointName: pending.expected.checkpoint.name,
    roundIndex: pending.expected.roundIndex,
    expectedAt: pending.expected.expectedAt,
    actualAt: pending.crossedAt,
    deltaMinutes: delta,
    status,
    notice,
  }
  run.doneKeys.add(
    crossingKey(run.unitId, pending.expected.checkpoint.id, pending.expected.roundIndex),
  )
  run.checkins.push(record)
  return record
}

/** ¿La unidad de prueba llegó al final del camino (destino, da la
 *  vuelta) o volvió al inicio (recorrido completo)? */
export function testUnitLegEvent(
  run: TestRun,
  pos: { lat: number; lng: number },
  path: LatLng[],
): 'turnaround' | 'complete' | null {
  if (run.finished || path.length < 2) return null
  if (run.leg === 'salida') {
    const end = path[path.length - 1]
    if (haversineMeters(pos.lat, pos.lng, end.lat, end.lng) <= TEST_ARRIVAL_RADIUS_M) {
      return 'turnaround'
    }
    return null
  }
  const start = path[0]
  if (haversineMeters(pos.lat, pos.lng, start.lat, start.lng) <= TEST_ARRIVAL_RADIUS_M) {
    return 'complete'
  }
  return null
}

/** Estado resumido de las unidades de prueba para la leyenda del
 *  Tablero compacto: "Prueba: sin iniciar", "Prueba: 3 en curso",
 *  "Prueba: en pausa" o "Prueba: terminada". */
export function testRunSummary(
  runs: { finished: boolean }[],
  paused: boolean,
): string {
  if (runs.length === 0) return 'Prueba: sin iniciar'
  const active = runs.filter((r) => !r.finished).length
  if (active === 0) return 'Prueba: terminada'
  if (paused) return 'Prueba: en pausa'
  return `Prueba: ${active} en curso`
}
