// Capas del mapa del Tablero: solo 2, ambas retina con llave.
// - 'maptiler-satelite' ("Satélite", híbrido de MapTiler Cloud: el
//   satélite CON los nombres de las calles, por defecto). Necesita la
//   llave del plan Free (variable VITE_MAPTILER_KEY); sin llave no se
//   ofrece, porque sin llave las teselas no cargan.
// - 'calles' ("Calles", estilo Streets v2 de MapTiler, claro y nítido
//   como Google Maps). Sin llave cae a OpenStreetMap ("Calles OSM"),
//   gratis y siempre funciona, aunque más borroso y grisáceo.
// Teselas retina: MapTiler sirve teselas de 512 px (sin el segmento
// /256/ en la URL) y con "@2x" las manda de 1024 px; en Leaflet van
// con tileSize 512 y zoomOffset -1, así los nombres quedan de tamaño
// normal y la imagen con el doble de densidad (nítida en el teléfono).
// Ojo: el patrón /256/...@2x.png con tileSize 512 daría nombres al
// doble de tamaño y densidad normal; no usarlo. Verificado contra la
// API real el 2026-12-14 (calles @2x = 1024×1024 PNG, híbrido @2x =
// 1024×1024 JPEG, misma extensión que la tesela sin @2x).
// Fuera de la lista: el satélite sin nombres y 'claro' de CartoDB
// (quedó rota: ahora exige llave y el mapa salía en blanco con
// "API KEY REQUIRED").
// La elección del usuario se recuerda en localStorage y se respeta;
// un valor guardado viejo (claro, maptiler-calles o el satélite sin
// nombres) cae al valor por defecto para que nadie se quede con una
// capa rota o inexistente. Los ids no cambian ('maptiler-satelite' y
// 'calles') para no romper la preferencia guardada.

export type MapLayerId = 'maptiler-satelite' | 'calles'

export interface MapLayerDef {
  id: MapLayerId
  label: string
  url: string
  attribution: string
  maxZoom: number
  /** Tamaño de tesela para Leaflet: 512 en MapTiler, 256 en OSM. */
  tileSize: number
  /** Desfase de zoom para Leaflet: -1 en MapTiler, 0 en OSM. */
  zoomOffset: number
}

const MAPTILER_ATTRIBUTION =
  '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

const CALLES_OSM: MapLayerDef = {
  id: 'calles',
  label: 'Calles OSM',
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  maxZoom: 19,
  tileSize: 256,
  zoomOffset: 0,
}

/** Llave de MapTiler Cloud (plan Free), o undefined si no está puesta. */
export function maptilerKey(): string | undefined {
  const key = import.meta.env.VITE_MAPTILER_KEY
  return typeof key === 'string' && key.trim().length > 0 ? key.trim() : undefined
}

/** Capa por defecto para una llave: satélite híbrido con llave, calles sin ella. */
export function defaultMapLayerIdForKey(key: string | undefined | null): MapLayerId {
  return key ? 'maptiler-satelite' : 'calles'
}

/**
 * Capas disponibles para una llave (pura, testeable). Con llave: el
 * satélite híbrido y las calles Streets v2 de MapTiler, ambas retina
 * (@2x, tileSize 512, zoomOffset -1). Sin llave: solo las calles de
 * OSM (MapTiler no carga sin llave).
 */
export function mapLayersForKey(key: string | undefined | null): MapLayerDef[] {
  if (!key) return [CALLES_OSM]
  return [
    {
      id: 'maptiler-satelite',
      label: 'Satélite',
      url: `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}@2x.jpg?key=${key}`,
      attribution: MAPTILER_ATTRIBUTION,
      maxZoom: 20,
      tileSize: 512,
      zoomOffset: -1,
    },
    {
      id: 'calles',
      label: 'Calles',
      url: `https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}@2x.png?key=${key}`,
      attribution: MAPTILER_ATTRIBUTION,
      maxZoom: 20,
      tileSize: 512,
      zoomOffset: -1,
    },
  ]
}

/** Capas disponibles con la llave del entorno. */
export const MAP_LAYERS: MapLayerDef[] = mapLayersForKey(maptilerKey())

export const MAP_LAYER_STORAGE_KEY = 'checador-map-layer'

/** Capa por defecto con la llave del entorno. */
export const DEFAULT_MAP_LAYER_ID: MapLayerId = defaultMapLayerIdForKey(maptilerKey())

export function mapLayerById(id: MapLayerId): MapLayerDef {
  return MAP_LAYERS.find((l) => l.id === id) ?? MAP_LAYERS[0]
}

/**
 * Valida un valor guardado contra las capas de una llave: lo que sigue
 * existiendo se mantiene; lo desconocido (incluidos los ids viejos
 * 'claro', 'maptiler-calles' y el satélite sin nombres) es el valor
 * por defecto de esa llave.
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
