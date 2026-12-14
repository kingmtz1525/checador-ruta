// Cruce de meta: detección pura y testeable de cuándo una unidad cruza
// la LÍNEA de un punto de checada, y qué aviso sale de ahí.
//
// La línea es un segmento de lado a lado de la carretera (centro +
// orientación + largo), como una meta de carrera: la unidad la cruza
// cuando el segmento entre sus dos posiciones consecutivas CORTA la
// línea. NO es un círculo de radio: pasar por un lado sin cortarla, o
// detenerse antes de ella, no marca nada. La hora del cruce se
// INTERPOLA entre las horas de las dos posiciones según dónde cae la
// intersección.
//
// Un cruce se identifica por (renglón + punto + vuelta del día): una vez
// registrado —a mano o por GPS— no se vuelve a registrar, aunque la
// unidad cruce la línea otra vez (ej. de regreso). Es la misma
// deduplicación del Modo chofer (`registerCheckin` en `src/lib/data.ts`
// no duplica por su único en base de datos); aquí vive la parte pura,
// sin Supabase, para poder probarla y para no pegar a la base de datos
// en cada posición.

import { classifyCheckin, deltaLabel, deltaMinutes, timeLabel } from './checador'
import type { Checkin, CheckinStatus, ExpectedCheckin } from './checador'
import type { LatLng } from './gps'

/** Clave única de un cruce: renglón + punto + vuelta del día. */
export function crossingKey(itemId: string, checkpointId: string, roundIndex: number): string {
  return `${itemId}:${checkpointId}:${roundIndex}`
}

/** Memoria en sesión de los cruces ya registrados: evita volver a pegar
 *  a la base de datos si la unidad vuelve a cruzar la línea. Se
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

// ---------- Geometría local (metros, proyección plana) ----------

// Distancias de decenas de metros: la proyección equirectangular
// alrededor de un punto de referencia es más que suficiente y hace la
// intersección de segmentos matemática plana, testeable.
const M_PER_DEG_LAT = 110540
const M_PER_DEG_LNG_AT_EQUATOR = 111320

function toRad(d: number): number {
  return (d * Math.PI) / 180
}

function toDeg(r: number): number {
  return (r * 180) / Math.PI
}

export interface LocalPoint {
  /** Metros al este del punto de referencia. */
  x: number
  /** Metros al norte del punto de referencia. */
  y: number
}

/** Pasa lat/lng a metros este/norte desde un punto de referencia. */
export function toLocal(lat: number, lng: number, refLat: number, refLng: number): LocalPoint {
  return {
    x: (lng - refLng) * M_PER_DEG_LNG_AT_EQUATOR * Math.cos(toRad(refLat)),
    y: (lat - refLat) * M_PER_DEG_LAT,
  }
}

/** Inversa de `toLocal`: de metros este/norte a lat/lng. */
export function fromLocal(p: LocalPoint, refLat: number, refLng: number): LatLng {
  return {
    lat: refLat + p.y / M_PER_DEG_LAT,
    lng: refLng + p.x / (M_PER_DEG_LNG_AT_EQUATOR * Math.cos(toRad(refLat))),
  }
}

/** Desplaza un punto una distancia en metros hacia el norte y el este. */
export function offsetLatLng(lat: number, lng: number, northM: number, eastM: number): LatLng {
  return fromLocal({ x: eastM, y: northM }, lat, lng)
}

// ---------- La línea de checada ----------

/** Orientación por defecto de la línea, en grados desde el norte: 40°
 *  es la perpendicular al corredor Tulancingo–Cuautepec (el corredor va
 *  a ~130° desde el norte), así la línea queda de lado a lado de la
 *  carretera. */
export const DEFAULT_LINE_BEARING_DEG = 40
/** Largo por defecto de la línea: 30 m (ancho de carretera con margen). */
export const DEFAULT_LINE_LENGTH_M = 30
/** Largo mínimo y máximo al ajustar la línea arrastrando un extremo. */
export const MIN_LINE_LENGTH_M = 10
export const MAX_LINE_LENGTH_M = 300

export interface CheckpointLine {
  /** Extremo "a" del segmento (centro − medio largo, según el bearing). */
  a: LatLng
  /** Extremo "b" del segmento (centro + medio largo, según el bearing). */
  b: LatLng
  center: LatLng
  /** Orientación en grados desde el norte (0–360). */
  bearingDeg: number
  /** Largo total en metros. */
  lengthM: number
}

/** La línea de un checkpoint: segmento centrado en su posición, con su
 *  orientación y largo (o los valores por defecto cuando la base trae
 *  NULL, p. ej. antes de aplicar la migración 0004). Null si el
 *  checkpoint no tiene coordenadas. Única fuente de verdad: la usan
 *  tanto la detección de cruce como el mapa. */
export function checkpointLine(checkpoint: {
  lat: number | null | undefined
  lng: number | null | undefined
  bearing_deg?: number | null | undefined
  line_length_m?: number | null | undefined
}): CheckpointLine | null {
  if (checkpoint.lat === null || checkpoint.lat === undefined) return null
  if (checkpoint.lng === null || checkpoint.lng === undefined) return null
  const bearingDeg =
    checkpoint.bearing_deg === null || checkpoint.bearing_deg === undefined
      ? DEFAULT_LINE_BEARING_DEG
      : checkpoint.bearing_deg
  const lengthM =
    checkpoint.line_length_m === null || checkpoint.line_length_m === undefined
      ? DEFAULT_LINE_LENGTH_M
      : checkpoint.line_length_m
  const half = lengthM / 2
  const northM = half * Math.cos(toRad(bearingDeg))
  const eastM = half * Math.sin(toRad(bearingDeg))
  const center = { lat: checkpoint.lat, lng: checkpoint.lng }
  return {
    a: offsetLatLng(center.lat, center.lng, -northM, -eastM),
    b: offsetLatLng(center.lat, center.lng, northM, eastM),
    center,
    bearingDeg,
    lengthM,
  }
}

/** Orientación y largo de la línea desde su centro hasta un extremo
 *  arrastrado: el largo es el doble de la distancia centro–extremo
 *  (recortado a [10, 300] m) y el bearing es la dirección centro →
 *  extremo en grados desde el norte. */
export function lineBearingAndLength(
  center: LatLng,
  end: LatLng,
): { bearingDeg: number; lengthM: number } {
  const d = toLocal(end.lat, end.lng, center.lat, center.lng)
  const distM = Math.hypot(d.x, d.y)
  const lengthM = Math.min(MAX_LINE_LENGTH_M, Math.max(MIN_LINE_LENGTH_M, distM * 2))
  const bearingDeg = distM < 1e-6 ? DEFAULT_LINE_BEARING_DEG : (toDeg(Math.atan2(d.x, d.y)) + 360) % 360
  return { bearingDeg, lengthM }
}

// ---------- Intersección de segmentos ----------

export interface SegmentHit {
  /** Fracción del segmento p1 → p2 donde cae la intersección (0 = en
   *  p1, 1 = en p2). Sirve para interpolar la hora del cruce. */
  fraction: number
}

/** ¿El segmento p1 → p2 corta al segmento a → b? La línea tiene ancho
 *  cero: solo cuenta un corte de verdad (tanto el movimiento como la
 *  línea se recorren de punta a punta; tocar justo un extremo también
 *  cuenta). Devuelve null si no se cortan, si el movimiento es nulo
 *  (la unidad no se movió) o si los segmentos son paralelos. */
export function segmentsIntersect(
  p1: LatLng,
  p2: LatLng,
  a: LatLng,
  b: LatLng,
): SegmentHit | null {
  // Se trabaja en metros alrededor de p1.
  const q1 = { x: 0, y: 0 }
  const q2 = toLocal(p2.lat, p2.lng, p1.lat, p1.lng)
  const r1 = toLocal(a.lat, a.lng, p1.lat, p1.lng)
  const r2 = toLocal(b.lat, b.lng, p1.lat, p1.lng)
  const moveLen = Math.hypot(q2.x - q1.x, q2.y - q1.y)
  if (moveLen < 1e-6) return null
  const d1x = q2.x - q1.x
  const d1y = q2.y - q1.y
  const d2x = r2.x - r1.x
  const d2y = r2.y - r1.y
  const denom = d1x * d2y - d1y * d2x
  if (Math.abs(denom) < 1e-12) return null
  const relX = r1.x - q1.x
  const relY = r1.y - q1.y
  const t = (relX * d2y - relY * d2x) / denom
  const u = (relX * d1y - relY * d1x) / denom
  const EPS = 1e-9
  if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return null
  return { fraction: Math.min(1, Math.max(0, t)) }
}

export interface PendingCrossing {
  expected: ExpectedCheckin
  /** Hora interpolada del cruce entre las dos posiciones. */
  crossedAt: Date
}

export interface CrossingPosition {
  lat: number
  lng: number
  at: Date
}

/** Busca, entre las checadas esperadas de un renglón, la primera que el
 *  segmento entre la posición anterior y la actual CRUZA: la línea de
 *  ese punto, con tiempo esperado configurado para su banda horaria y
 *  aún sin registrar. Las checadas vienen en orden de vuelta, así que
 *  la primera que aplica es la vuelta que la unidad está haciendo.
 *  Devuelve null si ninguna: sin posición anterior no hay segmento, si
 *  la unidad pasa por un lado de la línea no hay corte, y si se detiene
 *  antes de la línea tampoco. */
export function findPendingCrossing(input: {
  prev: CrossingPosition | null
  lat: number
  lng: number
  at: Date
  itemId: string
  expected: ExpectedCheckin[]
  doneKeys: Set<string> | CrossingDedup
}): PendingCrossing | null {
  if (input.prev === null) return null
  const isDone = (key: string) =>
    input.doneKeys instanceof Set ? input.doneKeys.has(key) : input.doneKeys.has(key)
  for (const e of input.expected) {
    if (e.expectedAt === null) continue
    const key = crossingKey(input.itemId, e.checkpoint.id, e.roundIndex)
    if (isDone(key)) continue
    const line = checkpointLine(e.checkpoint)
    if (line === null) continue
    const hit = segmentsIntersect(
      { lat: input.prev.lat, lng: input.prev.lng },
      { lat: input.lat, lng: input.lng },
      line.a,
      line.b,
    )
    if (hit === null) continue
    const crossedAt = new Date(
      input.prev.at.getTime() + (input.at.getTime() - input.prev.at.getTime()) * hit.fraction,
    )
    return { expected: e, crossedAt }
  }
  return null
}

/** Texto del aviso de un cruce, como sale en el feed de Avisos del
 *  Tablero: "Unidad 20 cruzó BRAVO a las 6:02 — 3 min tarde". Con la
 *  salida real de la vuelta (`departure`), muestra también desde qué
 *  base salió y a qué hora, y los minutos que tardó de la base a la
 *  checada: "Unidad 20 salió de CENTRAL 06:02, cruzó BRAVO a las 06:20
 *  — 18 min, a tiempo" (con el número de unidad para que la checada de
 *  la unidad de prueba se identifique como PRUEBA). */
export function formatCrossingNotice(
  unitNumber: string,
  checkpointName: string,
  actual: Date,
  expected: Date,
  departure?: { baseName: string; at: Date } | null,
  toleranceMin?: number,
): string {
  const delta = deltaMinutes(expected, actual)
  const status = classifyCheckin(delta, toleranceMin)
  const when = timeLabel(actual.toISOString())
  if (!departure) {
    if (status === 'a_tiempo') {
      return `Unidad ${unitNumber} cruzó ${checkpointName} a las ${when} — a tiempo`
    }
    if (status === 'tarde') {
      return `Unidad ${unitNumber} cruzó ${checkpointName} a las ${when} — ${delta} min tarde`
    }
    return `Unidad ${unitNumber} cruzó ${checkpointName} a las ${when} — ${Math.abs(delta)} min temprano`
  }
  const elapsed = Math.max(0, Math.round((actual.getTime() - departure.at.getTime()) / 60000))
  const statusText =
    status === 'a_tiempo'
      ? 'a tiempo'
      : status === 'tarde'
        ? `${delta} min tarde`
        : `${Math.abs(delta)} min temprano`
  return `Unidad ${unitNumber} salió de ${departure.baseName} ${timeLabel(departure.at.toISOString())}, cruzó ${checkpointName} a las ${when} — ${elapsed} min, ${statusText}`
}

/** Etiqueta corta de la diferencia, para el mapa y el feed. La
 *  tolerancia es la del punto de checada (migración 0007); sin ella,
 *  la de siempre (±3). */
export function crossingDeltaLabel(
  expected: Date,
  actual: Date,
  toleranceMin?: number,
): string {
  return deltaLabel(deltaMinutes(expected, actual), toleranceMin)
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
