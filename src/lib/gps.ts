// Proveedores de posiciones GPS para el mapa del Tablero.
//
// La plataforma de GPS de las unidades (movilidad.com) es PARTICULAR y NO
// se usa: Cesar NO está autorizado a usarla. El proveedor GPS es genérico
// y se conecta después; el punto ÚNICO de integración es
// `HttpPollingProvider` (abajo): conectar la API real es implementar su
// `fetch`, sin tocar el mapa ni la lógica de cruces (`src/lib/crossing.ts`).
//
// ---------------------------------------------------------------------------
// Formato JSON del endpoint de posiciones (HttpPollingProvider)
// ---------------------------------------------------------------------------
// Configuración: variable de entorno `VITE_GPS_API_URL` con la URL del
// endpoint (GET, sin autenticación por defecto; si la API pide clave, se
// añade en el `fetch` del proveedor). El endpoint debe devolver:
//
//   {
//     "units": [
//       {
//         "unit": "20",            // número o nombre de la unidad, como en la hoja
//         "unit_id": "uuid...",   // opcional; si falta, se usa "unit" como id
//         "lat": 20.05518,        // latitud decimal
//         "lng": -98.33642,       // longitud decimal
//         "at": "2026-12-06T12:02:00-06:00",  // opcional; si falta, hora de recepción
//         "speed_kmh": 32         // opcional
//       }
//     ]
//   }
//
// También se acepta el arreglo pelado (`[{ "unit": "20", "lat": ..., ... }]`).
// Las entradas sin `unit`, `lat` o `lng` válidos se ignoran. El proveedor
// consulta cada `pollMs` (10 s por defecto) y emite cada posición válida.
//
// Lo que necesita Cesar para conectar la API real: la URL del endpoint y
// su documentación (cómo autenticarse, qué campo identifica a la unidad y
// cada cuánto se actualiza). Con eso se ajusta el `fetch` del proveedor;
// el resto de la app no cambia.
// ---------------------------------------------------------------------------
//
// Coordenadas APROXIMADAS del corredor Tulancingo–Cuautepec (arranque):
// CENTRAL (Tulancingo) 20.08189, -98.37034 y Cuautepec 20.03737, -98.31381
// son los dos puntos que dio Cesar; BRAVO, PARAÍSO y CHURUBUSCO se
// interpolan sobre ese corredor (25 %, 60 % y 40 % del trayecto). NO son
// coordenadas exactas: el mapa las marca como aproximadas y Cesar las
// arrastra a su lugar real; al soltar, la posición queda guardada en la
// fila del checkpoint en la base de datos (`updateCheckpointPosition` en
// `src/lib/data.ts`). Las aproximaciones viven SOLO en estas constantes,
// nunca se escriben en la base de datos.

import { haversineMeters } from './checador'

export interface LatLng {
  lat: number
  lng: number
}

/** Una posición de una unidad, venga del proveedor que venga. */
export interface UnitPosition {
  unitId: string
  unitNumber: string
  roleId: string | null
  itemId: string | null
  lat: number
  lng: number
  at: Date
  speedKmh?: number
}

export type PositionCallback = (pos: UnitPosition) => void

/** Interfaz común de los proveedores de posiciones: el mapa y la lógica
 *  de cruces solo hablan con esto, nunca con el GPS directamente. */
export interface PositionProvider {
  readonly name: string
  subscribe(cb: PositionCallback): () => void
  getLatest(): Map<string, UnitPosition>
  start(): void
  stop(): void
}

/** Base común: suscriptores y última posición por unidad. */
abstract class BaseProvider implements PositionProvider {
  abstract readonly name: string
  private subscribers = new Set<PositionCallback>()
  private latest = new Map<string, UnitPosition>()

  subscribe(cb: PositionCallback): () => void {
    this.subscribers.add(cb)
    return () => {
      this.subscribers.delete(cb)
    }
  }

  getLatest(): Map<string, UnitPosition> {
    return new Map(this.latest)
  }

  protected emit(pos: UnitPosition): void {
    this.latest.set(pos.unitId, pos)
    for (const cb of this.subscribers) cb(pos)
  }

  abstract start(): void
  abstract stop(): void
}

/** Punto sobre un camino (polilínea) a una distancia dada del inicio. */
function pointAlongPath(path: LatLng[], distanceM: number): LatLng {
  if (path.length === 0) return { lat: 0, lng: 0 }
  if (path.length === 1) return path[0]
  let remaining = Math.max(0, distanceM)
  for (let i = 0; i < path.length - 1; i++) {
    const seg = haversineMeters(path[i].lat, path[i].lng, path[i + 1].lat, path[i + 1].lng)
    if (remaining <= seg || seg === 0) {
      const f = seg === 0 ? 0 : remaining / seg
      return {
        lat: path[i].lat + (path[i + 1].lat - path[i].lat) * f,
        lng: path[i].lng + (path[i + 1].lng - path[i].lng) * f,
      }
    }
    remaining -= seg
  }
  return path[path.length - 1]
}

export function pathLengthM(path: LatLng[]): number {
  let total = 0
  for (let i = 0; i < path.length - 1; i++) {
    total += haversineMeters(path[i].lat, path[i].lng, path[i + 1].lat, path[i + 1].lng)
  }
  return total
}

export interface SimulatedUnitConfig {
  unitId: string
  unitNumber: string
  roleId: string | null
  itemId: string | null
  /** Camino ida: CENTRAL → checadas → destino. La unidad va y vuelve
   *  por el mismo camino (ping-pong), como una vuelta real. */
  path: LatLng[]
  /** Velocidad en km/h (30 por defecto, realista en ciudad). */
  speedKmh?: number
  /** Distancia inicial sobre el camino, para no arrancar todas juntas. */
  startOffsetM?: number
}

interface SimulatedUnitState {
  config: SimulatedUnitConfig
  lengthM: number
  distanceM: number
  direction: 1 | -1
}

/** Proveedor de DEMO: mueve las unidades del rol del día por el corredor
 *  CENTRAL–destino a velocidad realista, va y vuelve, cruza los puntos de
 *  checada y dispara todo el flujo (posición guardada, cruce, aviso).
 *  Se activa con el interruptor "Simulación" del Tablero, apagado por
 *  defecto. No toca ninguna API externa. */
export class SimulatedProvider extends BaseProvider {
  readonly name = 'Simulación'
  private units: SimulatedUnitState[]
  private tickMs: number
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(units: SimulatedUnitConfig[], tickMs = 2000) {
    super()
    this.tickMs = tickMs
    this.units = units.map((config) => ({
      config,
      lengthM: pathLengthM(config.path),
      distanceM: config.startOffsetM ?? 0,
      direction: 1 as const,
    }))
  }

  /** Avanza la simulación `dtMs` milisegundos. Lo usa el intervalo
   *  interno; expuesto para poder probarlo sin temporizadores. */
  step(dtMs: number): void {
    const now = new Date()
    for (const u of this.units) {
      if (u.lengthM === 0 || u.config.path.length < 2) continue
      // El offset inicial puede superar el camino (muchas unidades):
      // se recorta al extremo y se empieza de regreso.
      if (u.distanceM > u.lengthM) {
        u.distanceM = u.lengthM
        u.direction = -1
      }
      if (u.distanceM < 0) {
        u.distanceM = 0
        u.direction = 1
      }
      const speedKmh = u.config.speedKmh ?? 30
      let advance = ((speedKmh * 1000) / 3600) * (dtMs / 1000)
      while (advance > 0) {
        const toEnd = u.direction === 1 ? u.lengthM - u.distanceM : u.distanceM
        if (advance <= toEnd) {
          u.distanceM += u.direction * advance
          advance = 0
        } else {
          advance -= toEnd
          u.distanceM = u.direction === 1 ? u.lengthM : 0
          u.direction = u.direction === 1 ? -1 : 1
        }
      }
      const point = pointAlongPath(u.config.path, u.distanceM)
      this.emit({
        unitId: u.config.unitId,
        unitNumber: u.config.unitNumber,
        roleId: u.config.roleId,
        itemId: u.config.itemId,
        lat: point.lat,
        lng: point.lng,
        at: now,
        speedKmh: u.config.speedKmh ?? 30,
      })
    }
  }

  start(): void {
    if (this.timer !== null) return
    this.step(0)
    this.timer = setInterval(() => this.step(this.tickMs), this.tickMs)
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}

/** Una entrada del JSON del endpoint de posiciones. */
export interface GpsApiUnit {
  unit: string
  unit_id?: string
  lat: number
  lng: number
  at?: string
  speed_kmh?: number
}

export type GpsApiPayload = { units: GpsApiUnit[] } | GpsApiUnit[]

export type GpsFetchFn = (url: string) => Promise<unknown>

/** Parsea el JSON del endpoint de posiciones (ver el formato en el
 *  encabezado del archivo). Devuelve solo las entradas válidas; las
 *  demás se ignoran sin romper el resto. */
export function parseGpsPayload(payload: unknown): Omit<UnitPosition, 'roleId' | 'itemId'>[] {
  const list: unknown[] = Array.isArray(payload)
    ? payload
    : payload !== null && typeof payload === 'object' && Array.isArray((payload as { units?: unknown }).units)
      ? ((payload as { units: unknown[] }).units as unknown[])
      : []
  const out: Omit<UnitPosition, 'roleId' | 'itemId'>[] = []
  for (const raw of list) {
    if (raw === null || typeof raw !== 'object') continue
    const u = raw as Record<string, unknown>
    const unit = typeof u.unit === 'string' ? u.unit.trim() : ''
    const lat = typeof u.lat === 'number' ? u.lat : Number(u.lat)
    const lng = typeof u.lng === 'number' ? u.lng : Number(u.lng)
    if (!unit || !Number.isFinite(lat) || !Number.isFinite(lng)) continue
    const atRaw = typeof u.at === 'string' ? new Date(u.at) : null
    const at = atRaw !== null && !Number.isNaN(atRaw.getTime()) ? atRaw : new Date()
    const speed =
      typeof u.speed_kmh === 'number' && Number.isFinite(u.speed_kmh) ? u.speed_kmh : undefined
    out.push({
      unitId: typeof u.unit_id === 'string' && u.unit_id.trim() ? u.unit_id.trim() : unit,
      unitNumber: unit,
      lat,
      lng,
      at,
      speedKmh: speed,
    })
  }
  return out
}

/** Esqueleto del proveedor GPS real: consulta cada `pollMs` un endpoint
 *  configurable por `VITE_GPS_API_URL` y emite sus posiciones. Es EL
 *  punto único de integración: conectar la API real es ajustar este
 *  `fetch` (URL, cabeceras, autenticación), sin tocar el mapa ni la
 *  lógica de cruces. Sin URL configurada no arranca. */
export class HttpPollingProvider extends BaseProvider {
  readonly name = 'GPS en vivo'
  private url: string
  private pollMs: number
  private fetchFn: GpsFetchFn
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(url: string, pollMs = 10000, fetchFn: GpsFetchFn = defaultGpsFetch) {
    super()
    this.url = url
    this.pollMs = pollMs
    this.fetchFn = fetchFn
  }

  async pollOnce(): Promise<void> {
    try {
      const payload = await this.fetchFn(this.url)
      for (const pos of parseGpsPayload(payload)) {
        this.emit({ ...pos, roleId: null, itemId: null })
      }
    } catch {
      // Sin red o endpoint caído: se reintenta en el siguiente ciclo sin
      // romper el mapa; el aviso de error vive en quien lo usa.
    }
  }

  start(): void {
    if (this.timer !== null) return
    void this.pollOnce()
    this.timer = setInterval(() => void this.pollOnce(), this.pollMs)
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}

async function defaultGpsFetch(url: string): Promise<unknown> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`GPS API: HTTP ${res.status}`)
  return (await res.json()) as unknown
}

// ---------- Coordenadas aproximadas (arranque, editables) ----------

/** Base CENTRAL (Tulancingo). Punto dado por Cesar. */
export const APPROX_CENTRAL: LatLng = { lat: 20.08189, lng: -98.37034 }

/** Destino de Cuautepec. Punto dado por Cesar. */
export const APPROX_CUAUTEPEC: LatLng = { lat: 20.03737, lng: -98.31381 }

/** Puntos intermedios aproximados sobre el corredor CENTRAL → Cuautepec:
 *  BRAVO al 25 %, CHURUBUSCO al 40 % y PARAÍSO al 60 % del trayecto.
 *  Son aproximaciones de arranque: Cesar los arrastra en el mapa a su
 *  lugar real y la posición queda guardada en el checkpoint. */
export const APPROX_CHECKPOINT_COORDS: Record<string, LatLng> = {
  BRAVO: { lat: 20.07076, lng: -98.35621 },
  CHURUBUSCO: { lat: 20.06408, lng: -98.34773 },
  'PARAÍSO': { lat: 20.05518, lng: -98.33642 },
}

/** Coordenada aproximada de un punto de checada por su nombre, o null si
 *  no hay aproximación para ese nombre. */
export function approxCheckpointCoord(name: string): LatLng | null {
  return APPROX_CHECKPOINT_COORDS[name.toUpperCase()] ?? null
}

export interface ResolvedCheckpointCoord extends LatLng {
  /** true cuando la coordenada es la aproximada de arranque (no está
   *  guardada en la base de datos): el mapa la marca como tal. */
  approximate: boolean
}

/** Coordenada efectiva de un checkpoint: la guardada en la base si la
 *  tiene; si no, la aproximada por nombre. Null si no hay ninguna. */
export function resolveCheckpointCoord(
  name: string,
  lat: number | null,
  lng: number | null,
): ResolvedCheckpointCoord | null {
  if (lat !== null && lng !== null) return { lat, lng, approximate: false }
  const approx = approxCheckpointCoord(name)
  return approx ? { ...approx, approximate: true } : null
}

/** Coordenada aproximada del destino de una ruta. Solo Cuautepec tiene
 *  punto dado por Cesar; las demás rutas usan el final del corredor como
 *  aproximación hasta que Cesar mueva sus puntos en el mapa. */
export function approxDestinationCoord(routeName: string): LatLng {
  if (routeName.toUpperCase() === 'CUAUTEPEC') return APPROX_CUAUTEPEC
  return APPROX_CUAUTEPEC
}

/** Coordenada aproximada de una base (CENTRAL o destino) de una ruta. */
export function approxBaseCoord(side: 'central' | 'destino', routeName: string): LatLng {
  return side === 'central' ? APPROX_CENTRAL : approxDestinationCoord(routeName)
}
