// Capas del mapa del Tablero: solo 2, las gratuitas sin llave de
// siempre (Esri y OpenStreetMap). No hay llave de mapas: la capa
// "Claro" de CartoDB quedó rota (ahora exige llave y el mapa salía en
// blanco con "API KEY REQUIRED") y las de MapTiler se quitaron del
// selector a pedido de Cesar. La elección del usuario se recuerda en
// localStorage y se respeta; un valor guardado viejo (claro,
// maptiler-satelite, maptiler-calles) cae al valor por defecto para que
// nadie se quede con una capa rota o inexistente.

export type MapLayerId = 'satelite' | 'calles'

export interface MapLayerDef {
  id: MapLayerId
  label: string
  url: string
  attribution: string
  maxZoom: number
}

/** Las 2 capas disponibles: satélite de Esri y calles de OpenStreetMap. */
export const MAP_LAYERS: MapLayerDef[] = [
  {
    id: 'satelite',
    label: 'Satélite Esri',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Esri, Maxar, Earthstar Geographics, y la comunidad de usuarios de GIS',
    maxZoom: 19,
  },
  {
    id: 'calles',
    label: 'Calles OSM',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  },
]

export const MAP_LAYER_STORAGE_KEY = 'checador-map-layer'

/** Capa por defecto: el satélite de Esri. */
export const DEFAULT_MAP_LAYER_ID: MapLayerId = 'satelite'

export function mapLayerById(id: MapLayerId): MapLayerDef {
  return MAP_LAYERS.find((l) => l.id === id) ?? MAP_LAYERS[0]
}

/**
 * Valida un valor guardado: lo que sigue existiendo se mantiene; lo
 * desconocido (incluidos los ids viejos 'claro', 'maptiler-satelite' y
 * 'maptiler-calles') es el valor por defecto.
 */
export function parseMapLayer(value: string | null | undefined): MapLayerId {
  if (value && MAP_LAYERS.some((l) => l.id === value)) return value as MapLayerId
  return DEFAULT_MAP_LAYER_ID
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
