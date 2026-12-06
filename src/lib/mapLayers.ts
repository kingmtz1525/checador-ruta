// Capas del mapa del Tablero. Todas gratuitas y sin llave. La capa por
// defecto es el satélite: muestra la carretera de verdad (trazado, carriles,
// acotamientos), que es lo que Cesar pidió para ubicar las metas con
// exactitud; Calles (OpenStreetMap) y Claro (CartoDB Positron) quedan como
// alternativa. La elección se recuerda en localStorage.

export type MapLayerId = 'satelite' | 'calles' | 'claro'

export interface MapLayerDef {
  id: MapLayerId
  label: string
  url: string
  attribution: string
  maxZoom: number
}

export const MAP_LAYERS: MapLayerDef[] = [
  {
    id: 'satelite',
    label: 'Satélite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Esri, Maxar, Earthstar Geographics, y la comunidad de usuarios de GIS',
    maxZoom: 19,
  },
  {
    id: 'calles',
    label: 'Calles',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  },
  {
    id: 'claro',
    label: 'Claro',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 20,
  },
]

export const MAP_LAYER_STORAGE_KEY = 'checador-map-layer'

/** Capa por defecto: satélite. */
export const DEFAULT_MAP_LAYER_ID: MapLayerId = 'satelite'

export function mapLayerById(id: MapLayerId): MapLayerDef {
  return MAP_LAYERS.find((l) => l.id === id) ?? MAP_LAYERS[0]
}

/** Valida un valor guardado (o cualquiera): lo desconocido es satélite. */
export function parseMapLayer(value: string | null | undefined): MapLayerId {
  if (value === 'calles' || value === 'claro' || value === 'satelite') return value
  return DEFAULT_MAP_LAYER_ID
}

/** Capa guardada por el usuario (localStorage), o satélite si no hay. */
export function loadMapLayer(): MapLayerId {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return DEFAULT_MAP_LAYER_ID
  }
  try {
    return parseMapLayer(window.localStorage.getItem(MAP_LAYER_STORAGE_KEY))
  } catch {
    return DEFAULT_MAP_LAYER_ID
  }
}

/** Recuerda la capa elegida (localStorage). No rompe si no hay acceso. */
export function saveMapLayer(id: MapLayerId): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return
  try {
    window.localStorage.setItem(MAP_LAYER_STORAGE_KEY, id)
  } catch {
    // Sin almacenamiento: la capa se olvida al recargar, nada más.
  }
}
