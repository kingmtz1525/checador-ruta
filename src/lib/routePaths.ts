// Recorridos de ruta: la polilínea que deben tomar las unidades de una
// ruta, marcada tocando el mapa en el Tablero. Puro y sin Supabase, para
// poder probarlo.
//
// El simulador —la unidad de prueba y las unidades del rol del día—
// sigue el recorrido guardado de la ruta cuando existe; si no hay
// recorrido marcado, sigue el corredor recto CENTRAL → checadas →
// destino, como hoy. Las coordenadas de las checadas se insertan en el
// camino guardado (en su punto más cercano), así el recorrido pasa por
// las líneas de checada y los cruces se detectan igual que en el
// corredor recto.

import { APPROX_CENTRAL, approxDestinationCoord } from './gps'
import type { LatLng } from './gps'
import { toLocal } from './crossing'

/** Una fila de `checador_route_paths` (sin id): ruta, orden y punto. */
export interface RoutePathRow {
  route_id: string
  order_index: number
  lat: number
  lng: number
}

/** Puntos del mapa → filas para guardar (orden 0, 1, 2…). */
export function toPathRows(routeId: string, points: LatLng[]): RoutePathRow[] {
  return points.map((p, i) => ({
    route_id: routeId,
    order_index: i,
    lat: p.lat,
    lng: p.lng,
  }))
}

/** Filas cargadas → puntos en orden. */
export function fromPathRows(
  rows: { order_index: number; lat: number; lng: number }[],
): LatLng[] {
  return [...rows]
    .sort((a, b) => a.order_index - b.order_index)
    .map((r) => ({ lat: r.lat, lng: r.lng }))
}

/** Punto de un camino (polilínea) más cercano a un waypoint: en qué
 *  segmento cae y a qué fracción de él. null si el camino tiene menos
 *  de 2 puntos. */
function nearestOnPath(
  path: LatLng[],
  waypoint: LatLng,
): { segment: number; fraction: number; distM: number } | null {
  if (path.length < 2) return null
  const refLat = path[0].lat
  const refLng = path[0].lng
  const w = toLocal(waypoint.lat, waypoint.lng, refLat, refLng)
  let best: { segment: number; fraction: number; distM: number } | null = null
  for (let i = 0; i < path.length - 1; i++) {
    const a = toLocal(path[i].lat, path[i].lng, refLat, refLng)
    const b = toLocal(path[i + 1].lat, path[i + 1].lng, refLat, refLng)
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((w.x - a.x) * dx + (w.y - a.y) * dy) / len2))
    const px = a.x + dx * t
    const py = a.y + dy * t
    const dist = Math.hypot(w.x - px, w.y - py)
    if (!best || dist < best.distM) best = { segment: i, fraction: t, distM: dist }
  }
  return best
}

function samePoint(a: LatLng, b: LatLng): boolean {
  return Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6
}

/** Inserta waypoints (ej. las checadas) en un camino, cada uno en su
 *  punto más cercano del camino y en orden de recorrido: el camino
 *  resultante pasa por todos los waypoints. Un waypoint que ya coincide
 *  con un vértice del camino (a menos de ~5 m) no se duplica. Con camino
 *  vacío, devuelve los waypoints sin duplicar. */
export function spliceWaypointsIntoPath(path: LatLng[], waypoints: LatLng[]): LatLng[] {
  if (waypoints.length === 0) return [...path]
  if (path.length === 0) {
    const out: LatLng[] = []
    for (const w of waypoints) {
      if (!out.some((p) => samePoint(p, w))) out.push(w)
    }
    return out
  }
  if (path.length === 1) {
    const out = [path[0]]
    for (const w of waypoints) {
      if (!out.some((p) => samePoint(p, w))) out.push(w)
    }
    return out
  }
  // Cada waypoint: su segmento y fracción sobre el camino.
  const placed = waypoints
    .map((w) => ({ w, at: nearestOnPath(path, w) }))
    .filter((p): p is { w: LatLng; at: { segment: number; fraction: number; distM: number } } => p.at !== null)
    // Cerca de un vértice: no se inserta (ya pasa por ahí).
    .filter((p) => p.at.distM > 5)
    .sort((a, b) => a.at.segment - b.at.segment || a.at.fraction - b.at.fraction)
  const out: LatLng[] = []
  let k = 0
  for (let i = 0; i < path.length; i++) {
    out.push(path[i])
    // Waypoints que caen en el segmento que sale de este vértice.
    while (k < placed.length && placed[k].at.segment === i) {
      const w = placed[k].w
      if (!out.some((p) => samePoint(p, w))) out.push(w)
      k++
    }
  }
  // Por si alguno quedó sin colocar (no debería pasar).
  while (k < placed.length) {
    const w = placed[k].w
    if (!out.some((p) => samePoint(p, w))) out.push(w)
    k++
  }
  return out
}

/** Camino que sigue el simulador para una ruta: el recorrido guardado
 *  (con las checadas insertadas en su punto más cercano) cuando existe
 *  y tiene al menos 2 puntos; si no, el corredor recto CENTRAL →
 *  checadas → destino, como hoy. */
export function buildSimPath(
  checkpointCoords: LatLng[],
  savedPath: LatLng[] | null,
  routeName: string,
): LatLng[] {
  if (savedPath && savedPath.length >= 2) {
    return spliceWaypointsIntoPath(savedPath, checkpointCoords)
  }
  return [APPROX_CENTRAL, ...checkpointCoords, approxDestinationCoord(routeName)]
}
