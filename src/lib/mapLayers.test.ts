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

describe('capas del mapa sin llave', () => {
  it('hay 3 capas gratuitas y sin llave, con URL y atribución, como siempre', () => {
    const layers = mapLayersForKey(undefined)
    expect(layers).toHaveLength(3)
    const byId = new Map(layers.map((l) => [l.id, l]))
    expect(byId.get('satelite')?.label).toBe('Satélite')
    expect(byId.get('satelite')?.url).toContain('server.arcgisonline.com')
    expect(byId.get('satelite')?.attribution).toContain('Esri')
    expect(byId.get('calles')?.label).toBe('Calles')
    expect(byId.get('calles')?.url).toContain('tile.openstreetmap.org')
    expect(byId.get('calles')?.attribution).toContain('OpenStreetMap')
    expect(byId.get('claro')?.url).toContain('basemaps.cartocdn.com')
    expect(byId.get('claro')?.attribution).toContain('CARTO')
    for (const l of layers) {
      expect(l.url).toContain('{z}')
      expect(l.url).not.toContain('maptiler')
      expect(l.attribution.length).toBeGreaterThan(0)
    }
  })

  it('la capa por defecto sin llave es el satélite de Esri', () => {
    expect(defaultMapLayerIdForKey(undefined)).toBe('satelite')
    expect(defaultMapLayerIdForKey(null)).toBe('satelite')
    expect(defaultMapLayerIdForKey('')).toBe('satelite')
  })

  it('un valor guardado desconocido o vacío es satélite sin llave', () => {
    expect(parseMapLayerForKey('calles', undefined)).toBe('calles')
    expect(parseMapLayerForKey('claro', undefined)).toBe('claro')
    expect(parseMapLayerForKey('satelite', undefined)).toBe('satelite')
    expect(parseMapLayerForKey('maptiler-satelite', undefined)).toBe('satelite')
    expect(parseMapLayerForKey('maptiler-calles', undefined)).toBe('satelite')
    expect(parseMapLayerForKey('otra', undefined)).toBe('satelite')
    expect(parseMapLayerForKey(null, undefined)).toBe('satelite')
    expect(parseMapLayerForKey(undefined, undefined)).toBe('satelite')
  })
})

describe('capas del mapa con llave de MapTiler', () => {
  it('hay 5 capas: primero las dos de MapTiler y después las 3 sin llave', () => {
    const layers = mapLayersForKey(KEY)
    expect(layers).toHaveLength(5)
    expect(layers.map((l) => l.id)).toEqual([
      'maptiler-satelite',
      'maptiler-calles',
      'satelite',
      'calles',
      'claro',
    ])
  })

  it('las URLs de teselas de MapTiler llevan la llave y el estilo', () => {
    const byId = new Map(mapLayersForKey(KEY).map((l) => [l.id, l]))
    const sat = byId.get('maptiler-satelite')
    expect(sat?.label).toBe('Satélite')
    expect(sat?.url).toBe(`https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.jpg?key=${KEY}`)
    expect(sat?.attribution).toContain('MapTiler')
    const calles = byId.get('maptiler-calles')
    expect(calles?.label).toBe('Calles')
    expect(calles?.url).toBe(`https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=${KEY}`)
    expect(calles?.attribution).toContain('MapTiler')
    for (const l of mapLayersForKey(KEY)) {
      expect(l.url).toContain('{z}')
      expect(l.attribution.length).toBeGreaterThan(0)
    }
  })

  it('las capas sin llave quedan como respaldo con etiqueta aclarada', () => {
    const byId = new Map(mapLayersForKey(KEY).map((l) => [l.id, l]))
    expect(byId.get('satelite')?.label).toBe('Satélite Esri')
    expect(byId.get('satelite')?.url).toContain('server.arcgisonline.com')
    expect(byId.get('calles')?.label).toBe('Calles OSM')
    expect(byId.get('calles')?.url).toContain('tile.openstreetmap.org')
    expect(byId.get('claro')?.label).toBe('Claro')
  })

  it('la capa por defecto con llave es el satélite híbrido de MapTiler', () => {
    expect(defaultMapLayerIdForKey(KEY)).toBe('maptiler-satelite')
  })

  it('la elección guardada se respeta con llave: el satélite de Esri no se fuerza a MapTiler', () => {
    expect(parseMapLayerForKey('satelite', KEY)).toBe('satelite')
    expect(parseMapLayerForKey('calles', KEY)).toBe('calles')
    expect(parseMapLayerForKey('claro', KEY)).toBe('claro')
    expect(parseMapLayerForKey('maptiler-satelite', KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey('maptiler-calles', KEY)).toBe('maptiler-calles')
    expect(parseMapLayerForKey('otra', KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey(null, KEY)).toBe('maptiler-satelite')
    expect(parseMapLayerForKey(undefined, KEY)).toBe('maptiler-satelite')
  })
})

describe('capa guardada (localStorage)', () => {
  // Vitest corre en node: no hay window; se simula para probar loadMapLayer.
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
    stubStorage('claro')
    expect(loadMapLayer()).toBe('claro')
    stubStorage('satelite')
    expect(loadMapLayer()).toBe('satelite')
  })

  it('loadMapLayer con valor desconocido devuelve el valor por defecto del entorno', () => {
    stubStorage('otra')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage(null)
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
  })

  it('mapLayerById devuelve la capa pedida y una válida si no existe', () => {
    expect(mapLayerById('calles').label).toContain('Calles')
    expect(mapLayerById('otra' as never).url).toContain('{z}')
    expect(MAP_LAYERS.length).toBeGreaterThanOrEqual(3)
    // parseMapLayer con el entorno se comporta como el de la llave del entorno.
    expect(parseMapLayer('calles')).toBe('calles')
    expect(parseMapLayer('otra')).toBe(DEFAULT_MAP_LAYER_ID)
  })
})
