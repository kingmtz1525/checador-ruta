// Bases listas para el mapa: las bases con el mismo nombre son el
// MISMO lugar (CENTRAL es una sola base aunque cada ruta tenga su
// fila), así que en el mapa sale UN marcador por nombre y al
// arrastrarlo se actualizan TODAS las filas con ese nombre. Puro y sin
// Supabase, para poder probarlo.

import { APPROX_CENTRAL, approxBaseCoord, approxDestinationCoord } from './gps'
import type { Base, BaseSide } from './checador'
import { offsetLatLng } from './crossing'

export interface GroupedBase {
  /** Nombre del lugar (todas las filas con ese nombre son el mismo
   *  lugar en el mapa). */
  name: string
  lat: number
  lng: number
  /** Lado del lugar (central = CENTRAL; destino = el destino). */
  side: BaseSide
  /** true cuando la coordenada es la aproximada de arranque (ninguna
   *  fila con ese nombre tiene coordenadas guardadas). */
  approximate: boolean
  /** Ids de las filas de la base con ese nombre (una por ruta). */
  baseIds: string[]
  /** Ids de ruta de esas filas. */
  routeIds: string[]
  /** Radio de geocerca del lugar en metros (el de sus filas; 100 por
   *  defecto, migración 0007). */
  radiusM: number
}

/** Desplazamiento para un destino aproximado: hoy TODOS los destinos
 *  comparten el mismo punto aproximado (el final del corredor, el de
 *  Cuautepec), así que sin esto PEDREGAL, RINCONES y JALTEPEC se
 *  enciman en el mismo marcador y no se pueden ver ni agarrar por
 *  separado. CUAUTEPEC no se mueve: es el punto real que dio Cesar.
 *  El desplazamiento depende solo del nombre (ángulo y distancia
 *  fijos), así que el marcador no salta de lugar entre cargas; al
 *  arrastrarlo se guardan las coordenadas reales y ya no aplica. */
export function spreadDestinoApprox(
  name: string,
  coord: { lat: number; lng: number },
): { lat: number; lng: number } {
  if (name.trim().toUpperCase() === 'CUAUTEPEC') return coord
  let h = 0
  for (const ch of name.trim().toUpperCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const angleRad = ((h % 360) * Math.PI) / 180
  const distM = 250 + (h % 3) * 100
  return offsetLatLng(coord.lat, coord.lng, distM * Math.cos(angleRad), distM * Math.sin(angleRad))
}

/** Coordenada efectiva de una fila de base: la guardada si la tiene;
 *  si no, la aproximada por lado y nombre (los destinos aproximados
 *  van separados para que no se encimen en el mapa). */
export function resolveBaseRowCoord(b: Base): { lat: number; lng: number; approximate: boolean } {
  if (b.lat !== null && b.lng !== null) {
    return { lat: b.lat, lng: b.lng, approximate: false }
  }
  const approx = approxBaseCoord(b.side, b.name)
  if (b.side === 'destino') {
    return { ...spreadDestinoApprox(b.name, approx), approximate: true }
  }
  return { ...approx, approximate: true }
}

/** Bases → un marcador por nombre de lugar. La coordenada es la
 *  guardada de la primera fila con ese nombre que la tenga; si ninguna
 *  la tiene, la aproximada de arranque. El lado es el de la primera
 *  fila (todas las filas con el mismo nombre son del mismo lado). */
export function groupBasesByName(bases: Base[]): GroupedBase[] {
  const byName = new Map<string, { name: string; rows: Base[] }>()
  for (const b of bases) {
    const key = b.name.trim().toUpperCase()
    if (!key) continue
    const g = byName.get(key) ?? { name: b.name.trim(), rows: [] }
    g.rows.push(b)
    byName.set(key, g)
  }
  const out: GroupedBase[] = []
  for (const { name, rows } of byName.values()) {
    const withCoords = rows.find((r) => r.lat !== null && r.lng !== null)
    const res = withCoords
      ? { lat: withCoords.lat as number, lng: withCoords.lng as number, approximate: false }
      : resolveBaseRowCoord(rows[0])
    out.push({
      name,
      lat: res.lat,
      lng: res.lng,
      side: rows[0].side,
      approximate: res.approximate,
      baseIds: rows.map((r) => r.id),
      routeIds: rows.map((r) => r.route_id),
      radiusM: rows.find((r) => r.radius_m !== undefined)?.radius_m ?? 100,
    })
  }
  return out
}

/** Bases de una ruta con su coordenada efectiva (guardada o
 *  aproximada), para detectar la salida por GPS: la unidad estaba en
 *  la base y salió de ella. Si la ruta no tiene fila para un lado, se
 *  usa la aproximada de arranque con baseId vacío (la salida se
 *  registra igual, con el nombre del lugar). */
export function routeBaseCoords(
  bases: Base[],
  routeId: string,
  routeName: string,
): { baseId: string; name: string; side: BaseSide; lat: number; lng: number; radiusM: number }[] {
  const out = bases
    .filter((b) => b.route_id === routeId)
    .map((b) => {
      const res = resolveBaseRowCoord(b)
      return {
        baseId: b.id,
        name: b.name,
        side: b.side,
        lat: res.lat,
        lng: res.lng,
        radiusM: b.radius_m ?? 100,
      }
    })
  if (!out.some((b) => b.side === 'central')) {
    out.push({ baseId: '', name: 'CENTRAL', side: 'central', radiusM: 100, ...APPROX_CENTRAL })
  }
  if (!out.some((b) => b.side === 'destino')) {
    out.push({
      baseId: '',
      name: routeName,
      side: 'destino',
      radiusM: 100,
      ...spreadDestinoApprox(routeName, approxDestinationCoord(routeName)),
    })
  }
  return out
}

/** Bases del mapa del Tablero: un marcador por nombre de lugar. Sin
 *  filas guardadas, las aproximadas de arranque (CENTRAL + el destino
 *  de cada ruta con rol hoy), por el mismo agrupado para que los
 *  destinos no se encimen. Mientras el sheet de edición está abierto,
 *  la base en edición muestra su borrador arrastrado (`draft`). */
export function buildMapBases(
  bases: Base[],
  trackedRouteNames: string[],
  draft: { name: string; lat: number; lng: number } | null,
): GroupedBase[] {
  const grouped = groupBasesByName(bases)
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
    for (const routeName of new Set(trackedRouteNames)) {
      approxRows.push({
        id: `approx-${routeName}`,
        route_id: '',
        name: routeName,
        side: 'destino',
        lat: null,
        lng: null,
        created_at: '',
      })
    }
    list = groupBasesByName(approxRows)
  }
  if (!draft) return list
  return list.map((b) =>
    b.name === draft.name ? { ...b, lat: draft.lat, lng: draft.lng } : b,
  )
}

/** Resultado de validar el renombre de una base en el sheet de
 *  edición: el nombre limpio a guardar, o el error a mostrar. */
export type BaseRenameResult = { ok: true; name: string } | { ok: false; error: string }

/** Valida el nombre nuevo de una base contra los nombres existentes.
 *  Vacío no se guarda; el mismo nombre (aunque cambien mayúsculas o
 *  espacios) es válido y se guarda con la escritura nueva; un nombre
 *  que ya pertenece a OTRA base se rechaza para no fusionar dos
 *  lugares por accidente (las filas con el mismo nombre son el mismo
 *  lugar en el mapa). Puro, para probarlo. */
export function validateBaseRename(
  currentName: string,
  newName: string,
  existingNames: string[],
): BaseRenameResult {
  const name = newName.trim()
  if (!name) return { ok: false, error: 'Escribe el nombre de la base' }
  const key = name.toUpperCase()
  const currentKey = currentName.trim().toUpperCase()
  if (key !== currentKey && existingNames.some((n) => n.trim().toUpperCase() === key)) {
    return { ok: false, error: 'Ya existe una base con ese nombre' }
  }
  return { ok: true, name }
}

/** Texto de confirmación al eliminar una base: si el lugar vive en
 *  más de una ruta (CENTRAL está en las 4), avisa que se elimina de
 *  todas. Puro, para probarlo. */
export function baseDeleteConfirmText(name: string, routeCount: number): string {
  if (routeCount > 1) {
    return `¿Eliminar la base ${name}? La base ${name} está en ${routeCount} rutas y se elimina de todas.`
  }
  return `¿Eliminar la base ${name}? Se elimina del mapa.`
}
