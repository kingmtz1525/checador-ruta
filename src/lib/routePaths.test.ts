import { describe, expect, it } from 'vitest'
import { APPROX_CENTRAL, APPROX_CUAUTEPEC } from './gps'
import type { LatLng } from './gps'
import { buildSimPath, fromPathRows, spliceWaypointsIntoPath, toPathRows } from './routePaths'

// Camino recto CENTRAL → Cuautepec (4 vértices).
const path: LatLng[] = [
  { lat: 20.08189, lng: -98.37034 },
  { lat: 20.07, lng: -98.356 },
  { lat: 20.055, lng: -98.336 },
  { lat: 20.03737, lng: -98.31381 },
]

const bravo: LatLng = { lat: 20.07076, lng: -98.35621 }
const paraiso: LatLng = { lat: 20.05518, lng: -98.33642 }

describe('toPathRows / fromPathRows', () => {
  it('guardar: orden 0, 1, 2… con la ruta', () => {
    expect(toPathRows('route-1', path)).toEqual([
      { route_id: 'route-1', order_index: 0, lat: 20.08189, lng: -98.37034 },
      { route_id: 'route-1', order_index: 1, lat: 20.07, lng: -98.356 },
      { route_id: 'route-1', order_index: 2, lat: 20.055, lng: -98.336 },
      { route_id: 'route-1', order_index: 3, lat: 20.03737, lng: -98.31381 },
    ])
  })

  it('cargar: ordena por order_index aunque vengan revueltos', () => {
    const rows = toPathRows('route-1', path)
    const shuffled = [rows[2], rows[0], rows[3], rows[1]]
    expect(fromPathRows(shuffled)).toEqual(path)
  })

  it('cargar vacío: sin puntos', () => {
    expect(fromPathRows([])).toEqual([])
  })
})

describe('spliceWaypointsIntoPath', () => {
  it('inserta las checadas en el camino, en orden de recorrido', () => {
    const out = spliceWaypointsIntoPath(path, [bravo, paraiso])
    expect(out).toContainEqual(bravo)
    expect(out).toContainEqual(paraiso)
    const iBravo = out.findIndex((p) => p.lat === bravo.lat && p.lng === bravo.lng)
    const iParaiso = out.findIndex((p) => p.lat === paraiso.lat && p.lng === paraiso.lng)
    expect(iBravo).toBeGreaterThan(0)
    expect(iBravo).toBeLessThan(iParaiso)
    expect(iParaiso).toBeLessThan(out.length - 1)
    // Los vértices originales siguen en orden.
    expect(out[0]).toEqual(path[0])
    expect(out[out.length - 1]).toEqual(path[path.length - 1])
  })

  it('un waypoint que ya es vértice no se duplica', () => {
    const out = spliceWaypointsIntoPath(path, [path[1]])
    expect(out).toEqual(path)
  })

  it('sin waypoints: el camino tal cual', () => {
    const out = spliceWaypointsIntoPath(path, [])
    expect(out).toEqual(path)
    expect(out).not.toBe(path)
  })

  it('camino vacío: solo los waypoints, sin duplicar', () => {
    expect(spliceWaypointsIntoPath([], [bravo, paraiso, bravo])).toEqual([bravo, paraiso])
  })

  it('un waypoint lejos del camino se inserta en su segmento más cercano', () => {
    const far = { lat: 20.09, lng: -98.36 }
    const out = spliceWaypointsIntoPath(path, [far])
    expect(out).toContainEqual(far)
    // Quedó entre el inicio y el segundo vértice.
    const i = out.findIndex((p) => p.lat === far.lat && p.lng === far.lng)
    expect(i).toBeGreaterThan(0)
    expect(i).toBeLessThan(out.length)
  })
})

describe('buildSimPath', () => {
  it('con recorrido guardado: lo sigue, con las checadas insertadas', () => {
    const saved: LatLng[] = [
      { lat: 20.08189, lng: -98.37034 },
      { lat: 20.075, lng: -98.362 },
      { lat: 20.06, lng: -98.34 },
      { lat: 20.03737, lng: -98.31381 },
    ]
    const out = buildSimPath([bravo, paraiso], saved, 'CUAUTEPEC')
    expect(out[0]).toEqual(saved[0])
    expect(out[out.length - 1]).toEqual(saved[saved.length - 1])
    expect(out).toContainEqual(bravo)
    expect(out).toContainEqual(paraiso)
  })

  it('sin recorrido guardado: corredor recto CENTRAL → checadas → destino', () => {
    const out = buildSimPath([bravo, paraiso], null, 'CUAUTEPEC')
    expect(out).toEqual([APPROX_CENTRAL, bravo, paraiso, APPROX_CUAUTEPEC])
  })

  it('con recorrido de menos de 2 puntos: corredor recto', () => {
    const out = buildSimPath([bravo], [{ lat: 20.08, lng: -98.37 }], 'CUAUTEPEC')
    expect(out).toEqual([APPROX_CENTRAL, bravo, APPROX_CUAUTEPEC])
  })
})
