// Cruce de meta: detección pura y testeable de cuándo una unidad entra
// en el radio de un punto de checada, y qué aviso sale de ahí.
//
// Un cruce se identifica por (renglón + punto + vuelta del día): una vez
// registrado —a mano o por GPS— no se vuelve a registrar, aunque la
// unidad salga del radio y vuelva a entrar. Es la misma deduplicación del
// Modo chofer (`registerCheckin` en `src/lib/data.ts` no duplica por su
// único en base de datos); aquí vive la parte pura, sin Supabase, para
// poder probarla y para no pegar a la base de datos en cada posición
// mientras la unidad sigue dentro del radio.

import { classifyCheckin, deltaLabel, deltaMinutes, haversineMeters, timeLabel } from './checador'
import type { Checkin, CheckinStatus, ExpectedCheckin } from './checador'

/** Clave única de un cruce: renglón + punto + vuelta del día. */
export function crossingKey(itemId: string, checkpointId: string, roundIndex: number): string {
  return `${itemId}:${checkpointId}:${roundIndex}`
}

/** Memoria en sesión de los cruces ya registrados: evita volver a pegar
 *  a la base de datos mientras la unidad sigue dentro del radio. Se
 *  siembra con las checadas ya registradas del día. */
export class CrossingDedup {
  private seen = new Set<string>()

  constructor(existing: Checkin[] = []) {
    for (const c of existing) {
      this.seen.add(crossingKey(c.item_id, c.checkpoint_id, c.round_index))
    }
  }

  has(key: string): boolean {
    return this.seen.has(key)
  }

  mark(key: string): void {
    this.seen.add(key)
  }
}

export interface PendingCrossing {
  expected: ExpectedCheckin
  /** Distancia en metros de la posición al punto de checada. */
  distanceM: number
}

/** Busca, entre las checadas esperadas de un renglón, la primera que la
 *  posición actual está cruzando: dentro del radio del punto, con tiempo
 *  esperado configurado para su banda horaria y aún sin registrar. Las
 *  checadas vienen en orden de vuelta, así que la primera que aplica es
 *  la vuelta que la unidad está haciendo. Devuelve null si ninguna. */
export function findPendingCrossing(input: {
  lat: number
  lng: number
  itemId: string
  expected: ExpectedCheckin[]
  doneKeys: Set<string> | CrossingDedup
}): PendingCrossing | null {
  const isDone = (key: string) =>
    input.doneKeys instanceof Set ? input.doneKeys.has(key) : input.doneKeys.has(key)
  for (const e of input.expected) {
    if (e.expectedAt === null) continue
    const key = crossingKey(input.itemId, e.checkpoint.id, e.roundIndex)
    if (isDone(key)) continue
    if (e.checkpoint.lat === null || e.checkpoint.lng === null) continue
    const distanceM = haversineMeters(input.lat, input.lng, e.checkpoint.lat, e.checkpoint.lng)
    if (distanceM <= e.checkpoint.radius_m) {
      return { expected: e, distanceM }
    }
  }
  return null
}

/** Texto del aviso de un cruce, como sale en el feed de Avisos del
 *  Tablero: "Unidad 20 cruzó BRAVO a las 6:02 — 3 min tarde". */
export function formatCrossingNotice(
  unitNumber: string,
  checkpointName: string,
  actual: Date,
  expected: Date,
): string {
  const delta = deltaMinutes(expected, actual)
  const status = classifyCheckin(delta)
  const when = timeLabel(actual.toISOString())
  if (status === 'a_tiempo') {
    return `Unidad ${unitNumber} cruzó ${checkpointName} a las ${when} — a tiempo`
  }
  if (status === 'tarde') {
    return `Unidad ${unitNumber} cruzó ${checkpointName} a las ${when} — ${delta} min tarde`
  }
  return `Unidad ${unitNumber} cruzó ${checkpointName} a las ${when} — ${Math.abs(delta)} min temprano`
}

/** Etiqueta corta de la diferencia, para el mapa y el feed. */
export function crossingDeltaLabel(expected: Date, actual: Date): string {
  return deltaLabel(deltaMinutes(expected, actual))
}

/** Estado del día de una unidad según sus checadas: basta un retraso
 *  para que el día se marque tarde; si no, temprano si alguna fue
 *  temprano, a tiempo si todas fueron a tiempo. */
export type UnitDayStatus = 'a_tiempo' | 'tarde' | 'temprano' | 'sin_datos'

export function unitDayStatus(checkins: Checkin[]): UnitDayStatus {
  let seen: CheckinStatus | null = null
  for (const c of checkins) {
    if (c.status === 'tarde') return 'tarde'
    if (c.status === 'temprano') seen = 'temprano'
    else if (c.status === 'a_tiempo' && seen === null) seen = 'a_tiempo'
  }
  return seen ?? 'sin_datos'
}
