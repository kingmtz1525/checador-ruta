import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MAP_LAYER_ID,
  MAP_LAYERS,
  loadMapLayer,
  mapLayerById,
  parseMapLayer,
} from './mapLayers'

describe('capas del mapa', () => {
  it('hay solo 2 capas gratuitas sin llave: satélite de Esri y calles de OSM', () => {
    expect(MAP_LAYERS).toHaveLength(2)
    expect(MAP_LAYERS.map((l) => l.id)).toEqual(['satelite', 'calles'])
    const byId = new Map(MAP_LAYERS.map((l) => [l.id, l]))
    expect(byId.get('satelite')?.label).toBe('Satélite Esri')
    expect(byId.get('satelite')?.url).toContain('server.arcgisonline.com')
    expect(byId.get('satelite')?.attribution).toContain('Esri')
    expect(byId.get('calles')?.label).toBe('Calles OSM')
    expect(byId.get('calles')?.url).toContain('tile.openstreetmap.org')
    expect(byId.get('calles')?.attribution).toContain('OpenStreetMap')
    for (const l of MAP_LAYERS) {
      expect(l.url).toContain('{z}')
      expect(l.url).not.toContain('maptiler')
      expect(l.url).not.toContain('cartocdn')
      expect(l.attribution.length).toBeGreaterThan(0)
    }
  })

  it('la capa por defecto es el satélite de Esri', () => {
    expect(DEFAULT_MAP_LAYER_ID).toBe('satelite')
  })

  it('un valor guardado válido se mantiene y uno viejo o desconocido cae al default', () => {
    expect(parseMapLayer('satelite')).toBe('satelite')
    expect(parseMapLayer('calles')).toBe('calles')
    // Ids viejos que ya no se ofrecen: la capa Claro (rota, exige llave)
    // y las de MapTiler no dejan a nadie con una capa inexistente.
    expect(parseMapLayer('claro')).toBe('satelite')
    expect(parseMapLayer('maptiler-satelite')).toBe('satelite')
    expect(parseMapLayer('maptiler-calles')).toBe('satelite')
    expect(parseMapLayer('otra')).toBe('satelite')
    expect(parseMapLayer(null)).toBe('satelite')
    expect(parseMapLayer(undefined)).toBe('satelite')
  })

  it('mapLayerById devuelve la capa pedida y una válida si no existe', () => {
    expect(mapLayerById('calles').label).toBe('Calles OSM')
    expect(mapLayerById('satelite').url).toContain('{z}')
    expect(mapLayerById('otra' as never).url).toContain('{z}')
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
    stubStorage('satelite')
    expect(loadMapLayer()).toBe('satelite')
  })

  it('loadMapLayer con un id viejo guardado cae al valor por defecto', () => {
    // Quien tenía Claro o una capa de MapTiler guardada no se queda
    // con una capa rota: vuelve al satélite de Esri.
    stubStorage('claro')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage('maptiler-satelite')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage('maptiler-calles')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage('otra')
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
    stubStorage(null)
    expect(loadMapLayer()).toBe(DEFAULT_MAP_LAYER_ID)
  })
})
