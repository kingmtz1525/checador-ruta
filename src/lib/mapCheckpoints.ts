// Puntos de checada listos para el mapa: resuelven su coordenada (la
// guardada en la base, o la aproximada de arranque por nombre) y marcan
// si es aproximada. Un punto SIN coordenadas y SIN aproximación por nombre
// no se puede dibujar: devuelve null y quien llama lo ignora (ese punto
// se ubica desde "Rutas y checadas" o tocando el mapa para agregarlo).
// Puro y sin Supabase, para poder probarlo.

import { resolveCheckpointCoord } from './gps'
import type { Checkpoint } from './checador'

export interface ResolvedMapCheckpoint {
  id: string
  name: string
  /** Número del punto dentro de su ruta y sentido (el círculo del
   *  mapa lo muestra; la migración 0007 numeró las existentes 1..n). */
  orderIndex: number
  lat: number
  lng: number
  bearingDeg: number | null
  lineLengthM: number | null
  approximate: boolean
}

/** Checkpoint → punto del mapa, o null si no hay dónde dibujarlo. */
export function toMapCheckpoint(c: Checkpoint): ResolvedMapCheckpoint | null {
  const res = resolveCheckpointCoord(c.name, c.lat, c.lng)
  if (!res) return null
  return {
    id: c.id,
    name: c.name,
    orderIndex: c.order_index,
    lat: res.lat,
    lng: res.lng,
    bearingDeg: c.bearing_deg ?? null,
    lineLengthM: c.line_length_m ?? null,
    approximate: res.approximate,
  }
}
