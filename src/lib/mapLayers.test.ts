import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAP_LAYER_ID,
  MAP_LAYERS,
  loadMapLayer,
  mapLayerById,
  parseMapLayer,
} from './mapLayers'

describe('capas del mapa', () => {
  it('la capa por defecto es el satélite', () => {
    expect(DEFAULT_MAP_LAYER_ID).toBe('satelite')
    expect(mapLayerById('satelite').label).toBe('Satélite')
    expect(loadMapLayer()).toBe('satelite')
  })

  it('hay 3 capas gratuitas y sin llave, con URL y atribución', () => {
    expect(MAP_LAYERS).toHaveLength(3)
    const byId = new Map(MAP_LAYERS.map((l) => [l.id, l]))
    expect(byId.get('satelite')?.url).toContain('server.arcgisonline.com')
    expect(byId.get('satelite')?.attribution).toContain('Esri')
    expect(byId.get('calles')?.url).toContain('tile.openstreetmap.org')
    expect(byId.get('calles')?.attribution).toContain('OpenStreetMap')
    expect(byId.get('claro')?.url).toContain('basemaps.cartocdn.com')
    expect(byId.get('claro')?.attribution).toContain('CARTO')
    for (const l of MAP_LAYERS) {
      expect(l.url).toContain('{z}')
      expect(l.attribution.length).toBeGreaterThan(0)
    }
  })

  it('un valor guardado desconocido o vacío es satélite', () => {
    expect(parseMapLayer('calles')).toBe('calles')
    expect(parseMapLayer('claro')).toBe('claro')
    expect(parseMapLayer('satelite')).toBe('satelite')
    expect(parseMapLayer('otra')).toBe('satelite')
    expect(parseMapLayer(null)).toBe('satelite')
    expect(parseMapLayer(undefined)).toBe('satelite')
  })
})
