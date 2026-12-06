import { describe, expect, it } from 'vitest'
import { toMapCheckpoint } from './mapCheckpoints'
import type { Checkpoint } from './checador'

function checkpoint(overrides: Partial<Checkpoint>): Checkpoint {
  return {
    id: 'cp-1',
    route_id: 'route-pedregal',
    name: 'CHURUBUSCO',
    order_index: 0,
    direction: 'salida',
    lat: null,
    lng: null,
    radius_m: 100,
    bearing_deg: null,
    line_length_m: null,
    created_at: '2026-12-06T00:00:00Z',
    ...overrides,
  }
}

describe('toMapCheckpoint (puntos sin coordenadas → aproximados)', () => {
  it('CHURUBUSCO sin coordenadas se dibuja en su posición aproximada', () => {
    const m = toMapCheckpoint(checkpoint({}))
    expect(m).not.toBeNull()
    expect(m?.lat).toBeCloseTo(20.06408, 5)
    expect(m?.lng).toBeCloseTo(-98.34773, 5)
    expect(m?.approximate).toBe(true)
    // La línea usa los valores por defecto (bearing/largo NULL en base).
    expect(m?.bearingDeg).toBeNull()
    expect(m?.lineLengthM).toBeNull()
  })

  it('PARAÍSO de Pedregal sin coordenadas también resuelve a su aproximada', () => {
    const m = toMapCheckpoint(checkpoint({ name: 'PARAÍSO' }))
    expect(m).not.toBeNull()
    expect(m?.approximate).toBe(true)
  })

  it('un punto con coordenadas guardadas no es aproximado', () => {
    const m = toMapCheckpoint(
      checkpoint({ lat: 20.07076, lng: -98.35621, bearing_deg: 87.5, line_length_m: 13.9 }),
    )
    expect(m).not.toBeNull()
    expect(m?.lat).toBe(20.07076)
    expect(m?.lng).toBe(-98.35621)
    expect(m?.approximate).toBe(false)
    expect(m?.bearingDeg).toBe(87.5)
    expect(m?.lineLengthM).toBe(13.9)
  })

  it('un punto sin coordenadas ni aproximación por nombre no se dibuja', () => {
    expect(toMapCheckpoint(checkpoint({ name: 'PUNTO NUEVO' }))).toBeNull()
  })
})
