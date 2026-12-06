import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MAP_LAYER_ID,
  MAP_LAYERS,
  defaultMapLayerIdForKey,
  loadMapLayer,
  mapLayerById,
  mapLayersForKey,
  parseMapLayer,
  parseMapLayerForKey,
} from './mapLayers'

const KEY = 'LLAVE-DE-PRUEBA'

describe('capas del mapa con llave de MapTiler', () => {
  it('hay solo 2 capas: el satélite híbrido de MapTiler y las calles de OSM', () => {
    const layers = mapLayersForKey(KEY)
    expect(layers).toHaveLength(2)
    expect(layers.map((l) => l.id)).toEqual(['maptiler-satelite', 'calles'])
    const byId = new Map(layers.map((l) => [l.id, l]))
    expect(byId.get('maptiler-satelite')?.label).toBe('Satélite')
    expect(byId.get('maptiler-satelite')?.url).toBe(
      `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.jpg?key=${KEY}`,
    )
    expect(byId.get('maptiler-satelite')?.attribution).toContain('MapTiler')
    expect(byId.get('calles')?.label).toBe('Calles OSM')
    expect(byId.get('calles')?.url).toContain('tile.openstreetmap.org')
    expect(byId.get('calles')?.attribution).toContain('OpenStreetMap')
    for (const l of layers) {
      expect(l.url).toContain('{z}')
      expect(l.url).not.toContain('streets-v2')
      expect(l.url).not.toContain('cartocdn')
      expect(l.url).not.toContain('arcgisonline')
      expect(l.attribution.length).toBeGreaterThan(0)
    }
  })

  it('la capa por defecto con llave es el satélite híbrido de MapTiler', () => {
    expect(defaultMapLayerIdForKey(KEY)).toBe('maptiler-satelite')
  })

  it('la elección guardada se respeta con llave y un id viejo cae al default', () => {
    expect(parseMapLayerForKey('maptiler-satelite', KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey('calles', KEY)).toBe('calles')
    // Ids viejos que ya no se ofrecen: Calles de MapTiler, el satélite
    // sin nombres y Claro (rota) vuelven al satélite híbrido.
    expect(parseMapLayerForKey('maptiler-calles', KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey('satelite', KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey('claro', KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey('otra', KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey(null, KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey(undefined, KEY)).toBe('maptiler-satelite')
  })
})

describe('capas del mapa sin llave', () => {
  it('sin llave solo se ofrece Calles OSM: el híbrido no carga sin llave', () => {
    const layers = mapLayersForKey(undefined)
    expect(layers).toHaveLength(1)
    expect(layers[0].id).toBe('calles')
    expect(layers[0].label).toBe('Calles OSM')
    expect(mapLayersForKey(null)).toHaveLength(1)
    expect(mapLayersForKey('')).toHaveLength(1)
  })

  it('la capa por defecto sin llave es Calles OSM', () => {
    expect(defaultMapLayerIdForKey(undefined)).toBe('calles')
    expect(defaultMapLayerIdForKey(null)).toBe('calles')
    expect(defaultMapLayerIdForKey('')).toBe('calles')
  })

  it('sin llave, un id guardado viejo cae a Calles OSM', () => {
    expect(parseMapLayerForKey('calles', undefined)).toBe('calles')
    expect(parseMapLayerForKey('maptiler-satelite', undefined)).toBe('calles')
    expect(parseMapLayerForKey('satelite', undefined)).toBe('calles')
    expect(parseMapLayerForKey('claro', undefined)).toBe('calles')
    expect(parseMapLayerForKey('maptiler-calles', undefined)).toBe('calles')
    expect(parseMapLayerForKey('otra', undefined)).toBe('calles')
    expect(parseMapLayerForKey(null, undefined)).toBe('calles')
    expect(parseMapLayerForKey(undefined, undefined)).toBe('calles')
  })
})

describe('capa guardada (localStorage)', () => {
  // Vitest corre en node: no hay window ni llave de MapTiler en el
  // entorno de tests, así que el default aquí es Calles OSM.
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubStorage(stored: string | null) {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => stored,
        setItem: () => undefined,
      },
    })
  }

  it('loadMapLayer devuelve la guardada cuando sigue existiendo', () => {
    stubStorage('calles')
    expect(loadMapLayer()).toBe('calles')
  })

  it('loadMapLayer con un id viejo guardado cae al valor por defecto del entorno', () => {
    stubStorage('claro')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage('satelite')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage('maptiler-calles')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage('maptiler-satelite')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage('otra')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage(null)
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
  })

  it('mapLayerById devuelve la capa pedida y una válida si no existe', () => {
    expect(mapLayerById('calles').label).toBe('Calles OSM')
    expect(mapLayerById('otra' as never).url).toContain('{z}')
    expect(MAP_LAYERS.length).toBeGreaterThanOrEqual(1)
    // parseMapLayer con el entorno se comporta como el de la llave del entorno.
    expect(parseMapLayer('calles')).toBe('calles')
    expect(parseMapLayer('otra')).toBe(DEFAULT_MAP_LAYER_ID)
  })
})
