// Unidad de prueba: un microbús simulado ("PRUEBA") que hace el
// recorrido completo de una ruta SIN rol armado. Puro y sin Supabase,
// para poder probarlo.
//
// El simulador actual solo mueve unidades del rol del día y Cesar llena
// los roles a mano (hoy las hojas están vacías), así que no veía nada.
// La unidad de prueba no necesita rol: elige una ruta y arranca desde
// su base, avanza por el recorrido (el guardado de la ruta cuando
// existe, si no el corredor recto), cruza las líneas de checada y
// dispara avisos + checadas como una unidad real.
//
// Sus checadas NO se guardan en `checador_checkins`: esa tabla exige un
// rol y un renglón reales (y crear un rol de prueba ensuciaría los roles
// del día que Cesar llena a mano). Viven en la corrida, en memoria, y se
// muestran en el Tablero como checadas de prueba, siempre con el nombre
// PRUEBA para no confundirlas con las reales.

import { classifyCheckin, deltaMinutes, expectedCheckinsForItem, haversineMeters, hhmm } from './checador'
import type { CheckinStatus, Checkpoint, CheckpointTime, ExpectedCheckin, Role, RoleRound, RoundDeparture } from './checador'
import { crossingKey, findPendingCrossing, formatCrossingNotice } from './crossing'
import type { LatLng } from './gps'

export const TEST_UNIT_ID = 'test-prueba'
export const TEST_UNIT_NUMBER = 'PRUEBA'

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
      id: 'test-round',
      item_id: TEST_UNIT_ID,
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
 *  esperadas: si cruzó la línea de una checada aún sin registrar y esa
 *  checada tiene tiempo configurado, devuelve la checada de prueba con
 *  su aviso (siempre como PRUEBA); si no, null. Sin duplicados. */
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
    itemId: TEST_UNIT_ID,
    expected,
    doneKeys: run.doneKeys,
  })
  if (!pending || pending.expected.expectedAt === null) return null
  const delta = deltaMinutes(pending.expected.expectedAt, pending.crossedAt)
  const status = classifyCheckin(delta)
  const notice = formatCrossingNotice(
    TEST_UNIT_NUMBER,
    pending.expected.checkpoint.name,
    pending.crossedAt,
    pending.expected.expectedAt,
    pending.expected.departure,
  )
  const record: TestCheckin = {
    id: `test-${pending.expected.checkpoint.id}-1`,
    checkpointName: pending.expected.checkpoint.name,
    roundIndex: pending.expected.roundIndex,
    expectedAt: pending.expected.expectedAt,
    actualAt: pending.crossedAt,
    deltaMinutes: delta,
    status,
    notice,
  }
  run.doneKeys.add(
    crossingKey(TEST_UNIT_ID, pending.expected.checkpoint.id, pending.expected.roundIndex),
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
