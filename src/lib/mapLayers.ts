// Capas del mapa del Tablero. Sin llave, las 3 gratuitas de siempre
// (Esri, OpenStreetMap, CartoDB). Con la llave de MapTiler Cloud (plan
// Free, variable VITE_MAPTILER_KEY) se agregan Satélite híbrido y Calles
// de MapTiler y el satélite híbrido pasa a ser la capa por defecto:
// muestra la carretera de verdad (trazado, carriles, acotamientos) CON
// los nombres, que es lo que Cesar pidió para ubicar las metas con
// exactitud. Sin llave no se rompe nada: todo sigue como hoy. La elección
// del usuario se recuerda en localStorage y se respeta: el valor por
// defecto solo aplica cuando no hay elección guardada (si tenía guardado
// el satélite de Esri y ahora hay MapTiler, se queda en Esri hasta que él
// cambie).

export type MapLayerId = 'satelite' | 'calles' | 'claro' | 'maptiler-satelite' | 'maptiler-calles'

export interface MapLayerDef {
  id: MapLayerId
  label: string
  url: string
  attribution: string
  maxZoom: number
}

const MAPTILER_ATTRIBUTION =
  '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

// Las 3 capas gratuitas sin llave, tal como estaban.
const FREE_LAYERS: MapLayerDef[] = [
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

/** Llave de MapTiler Cloud (plan Free), o undefined si no está puesta. */
export function maptilerKey(): string | undefined {
  const key = import.meta.env.VITE_MAPTILER_KEY
  return typeof key === 'string' && key.trim().length > 0 ? key.trim() : undefined
}

/** Capa por defecto para una llave: satélite híbrido de MapTiler con llave, Esri sin ella. */
export function defaultMapLayerIdForKey(key: string | undefined | null): MapLayerId {
  return key ? 'maptiler-satelite' : 'satelite'
}

/**
 * Capas disponibles para una llave (pura, testeable). Sin llave: las 3
 * de siempre, con sus etiquetas de siempre. Con llave: primero las dos
 * de MapTiler y después las 3 sin llave como respaldo, con la etiqueta
 * aclarada para no tener dos botones «Satélite» ni dos «Calles».
 */
export function mapLayersForKey(key: string | undefined | null): MapLayerDef[] {
  if (!key) return FREE_LAYERS
  return [
    {
      id: 'maptiler-satelite',
      label: 'Satélite',
      url: `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.jpg?key=${key}`,
      attribution: MAPTILER_ATTRIBUTION,
      maxZoom: 20,
    },
    {
      id: 'maptiler-calles',
      label: 'Calles',
      url: `https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=${key}`,
      attribution: MAPTILER_ATTRIBUTION,
      maxZoom: 20,
    },
    { ...FREE_LAYERS[0], label: 'Satélite Esri' },
    { ...FREE_LAYERS[1], label: 'Calles OSM' },
    FREE_LAYERS[2],
  ]
}

/** Capas disponibles con la llave del entorno (o las 3 sin llave). */
export const MAP_LAYERS: MapLayerDef[] = mapLayersForKey(maptilerKey())

export const MAP_LAYER_STORAGE_KEY = 'checador-map-layer'

/** Capa por defecto con la llave del entorno. */
export const DEFAULT_MAP_LAYER_ID: MapLayerId = defaultMapLayerIdForKey(maptilerKey())

export function mapLayerById(id: MapLayerId): MapLayerDef {
  return MAP_LAYERS.find((l) => l.id === id) ?? MAP_LAYERS[0]
}

/**
 * Valida un valor guardado contra las capas de una llave: lo que sigue
 * existiendo se mantiene (incluido el satélite de Esri aunque ya haya
 * MapTiler); lo desconocido es el valor por defecto de esa llave.
 */
export function parseMapLayerForKey(
  value: string | null | undefined,
  key: string | undefined | null,
): MapLayerId {
  const layers = mapLayersForKey(key)
  if (value && layers.some((l) => l.id === value)) return value as MapLayerId
  return defaultMapLayerIdForKey(key)
}

/** Valida un valor guardado (o cualquiera) con la llave del entorno. */
export function parseMapLayer(value: string | null | undefined): MapLayerId {
  return parseMapLayerForKey(value, maptilerKey())
}

/** Capa guardada por el usuario (localStorage), o el valor por defecto si no hay. */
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
