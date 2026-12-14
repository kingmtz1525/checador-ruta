// Salidas reales desde las bases: lógica pura y testeable.
//
// Una salida real es cuándo salió DE VERDAD una unidad de una base (no
// el TURNO programado). Una por vuelta: único (item_id, round_index).
// La salida es la del tramo que se está haciendo: salida = desde
// CENTRAL, retorno = desde el destino. La hora esperada de la checada
// de ese tramo se cuenta desde la salida real cuando existe
// (`expectedCheckinsForItem` en `src/lib/checador.ts`); si no, desde
// la hora programada de la vuelta, como antes.
//
// La salida automática por GPS usa el mismo patrón que el cruce de
// meta (posición anterior + actual): la unidad ESTABA dentro de la
// base (≤ 100 m de su punto) y la nueva posición está FUERA (> 100 m).
// Sin duplicados: una vuelta ya tiene salida o no la tiene, y el
// único en base de datos (`registerDeparture`) tampoco duplica.

import { haversineMeters } from './checador'
import type {
  Base,
  BaseSide,
  CheckpointDirection,
  Departure,
  ExpectedCheckin,
  RoleRound,
  RoundDeparture,
} from './checador'
import { crossingKey } from './crossing'

/** Radio de una base en metros por defecto: dentro de él la unidad
 *  "está en la base"; fuera, ya salió. Cada base puede traer el suyo
 *  (`radius_m`, migración 0007); este es el respaldo. */
export const BASE_RADIUS_M = 100

/** Clave única de una salida: renglón + vuelta del día. */
export function departureKey(itemId: string, roundIndex: number): string {
  return `${itemId}:${roundIndex}`
}

/** ¿De qué base sale un tramo? La salida es CENTRAL; el retorno, el
 *  destino. */
export function baseSideForDirection(direction: CheckpointDirection): BaseSide {
  return direction === 'salida' ? 'central' : 'destino'
}

/** Lado de una base por su nombre, cuando ya no queda su fila (la base
 *  se borró y solo queda el nombre guardado en la salida): CENTRAL es
 *  central; cualquier otro nombre es un destino. */
export function baseSideFromName(name: string): BaseSide {
  return name.trim().toUpperCase() === 'CENTRAL' ? 'central' : 'destino'
}

/** Salidas de la base de datos → salidas por vuelta, listas para
 *  calcular tiempos. El lado sale de la fila de la base; si la base ya
 *  no existe (se borró), del nombre guardado. */
export function toRoundDepartures(
  departures: Departure[],
  basesById: Map<string, Base>,
): Map<number, RoundDeparture> {
  const out = new Map<number, RoundDeparture>()
  for (const d of departures) {
    const base = d.base_id ? basesById.get(d.base_id) : undefined
    out.set(d.round_index, {
      at: new Date(d.departed_at),
      baseName: d.base_name || 'base',
      baseSide: base ? base.side : baseSideFromName(d.base_name),
      source: d.source ?? 'manual',
    })
  }
  return out
}

/** Primera checada pendiente de una vuelta (en orden de punto), o null
 *  si esa vuelta ya no tiene nada pendiente. */
function firstPendingExpected(
  itemId: string,
  roundIndex: number,
  expected: ExpectedCheckin[],
  doneKeys: Pick<Set<string>, 'has'>,
): ExpectedCheckin | null {
  const list = expected
    .filter((e) => e.roundIndex === roundIndex)
    .filter((e) => !doneKeys.has(crossingKey(itemId, e.checkpoint.id, e.roundIndex)))
    .sort((a, b) => a.checkpoint.order_index - b.checkpoint.order_index)
  return list[0] ?? null
}

/** La vuelta pendiente de un renglón: la primera vuelta (en orden) que
 *  aún tiene una checada sin registrar y todavía no tiene salida
 *  anotada. Devuelve también el tramo que toca (salida o retorno) y de
 *  qué base sale. Null si no hay nada pendiente. La vuelta que ya tiene
 *  salida se salta: una vuelta solo lleva una salida. */
export function pendingRoundForItem(input: {
  itemId: string
  rounds: RoleRound[]
  expected: ExpectedCheckin[]
  doneKeys: Pick<Set<string>, 'has'>
  departures: Map<number, RoundDeparture>
}): { roundIndex: number; direction: CheckpointDirection; baseSide: BaseSide } | null {
  const sorted = [...input.rounds].sort((a, b) => a.round_index - b.round_index)
  for (const round of sorted) {
    if (input.departures.has(round.round_index)) continue
    const first = firstPendingExpected(
      input.itemId,
      round.round_index,
      input.expected,
      input.doneKeys,
    )
    if (!first) continue
    return {
      roundIndex: round.round_index,
      direction: first.checkpoint.direction,
      baseSide: baseSideForDirection(first.checkpoint.direction),
    }
  }
  return null
}

/** ¿La unidad salió de una base? La posición anterior estaba dentro
 *  del radio de la base (su `radiusM`, 100 m por defecto) y la actual
 *  está fuera. Sin posición anterior no hay salida: hace falta el
 *  segmento. */
export function findBaseExit(input: {
  prev: { lat: number; lng: number } | null
  lat: number
  lng: number
  base: { lat: number; lng: number; radiusM?: number }
}): boolean {
  if (input.prev === null) return false
  const radiusM = input.base.radiusM ?? BASE_RADIUS_M
  const wasInside =
    haversineMeters(input.prev.lat, input.prev.lng, input.base.lat, input.base.lng) <= radiusM
  if (!wasInside) return false
  return haversineMeters(input.lat, input.lng, input.base.lat, input.base.lng) > radiusM
}

/** La vuelta pendiente desde una base dada (para la salida automática
 *  por GPS): la primera vuelta que aún tiene pendiente el tramo que
 *  sale de esa base y todavía no tiene salida anotada. Null si no hay
 *  ninguna: así un temblor del GPS cerca de la base no anota salidas
 *  de vueltas que no tocan, y una vuelta con salida ya anotada no se
 *  vuelve a anotar. */
export function findPendingDepartureForExit(input: {
  itemId: string
  rounds: RoleRound[]
  expected: ExpectedCheckin[]
  doneKeys: Pick<Set<string>, 'has'>
  departures: Map<number, RoundDeparture>
  baseSide: BaseSide
}): number | null {
  const sorted = [...input.rounds].sort((a, b) => a.round_index - b.round_index)
  for (const round of sorted) {
    if (input.departures.has(round.round_index)) continue
    const first = firstPendingExpected(
      input.itemId,
      round.round_index,
      input.expected,
      input.doneKeys,
    )
    if (!first) continue
    if (baseSideForDirection(first.checkpoint.direction) !== input.baseSide) continue
    return round.round_index
  }
  return null
}

/** Texto del aviso de una salida (manual o por GPS): "Unidad 20 salió
 *  de CENTRAL a las 6:02". */
export function formatDepartureNotice(
  unitNumber: string,
  baseName: string,
  at: Date,
): string {
  const hh = String(at.getHours()).padStart(2, '0')
  const mm = String(at.getMinutes()).padStart(2, '0')
  return `Unidad ${unitNumber} salió de ${baseName} a las ${hh}:${mm}`
}
