import { describe, expect, it, vi } from 'vitest'
import { haversineMeters } from './checador'
import {
  APPROX_CENTRAL,
  APPROX_CHECKPOINT_COORDS,
  APPROX_CUAUTEPEC,
  HttpPollingProvider,
  SimulatedProvider,
  approxCheckpointCoord,
  parseGpsPayload,
  resolveCheckpointCoord,
} from './gps'

const PATH = [APPROX_CENTRAL, APPROX_CHECKPOINT_COORDS.BRAVO, APPROX_CUAUTEPEC]

describe('parseGpsPayload', () => {
  it('acepta el formato { units: [...] } y descarta entradas inválidas', () => {
    const parsed = parseGpsPayload({
      units: [
        { unit: '20', lat: 20.05518, lng: -98.33642, at: '2026-12-06T12:02:00-06:00', speed_kmh: 32 },
        { unit: '31', unit_id: 'uuid-31', lat: 20.06, lng: -98.34 },
        { unit: '', lat: 20.06, lng: -98.34 },
        { unit: '99', lat: 'no-numero', lng: -98.34 },
        null,
      ],
    })
    expect(parsed).toHaveLength(2)
    expect(parsed[0].unitNumber).toBe('20')
    expect(parsed[0].unitId).toBe('20')
    expect(parsed[0].speedKmh).toBe(32)
    expect(parsed[0].at.getTime()).toBe(new Date('2026-12-06T12:02:00-06:00').getTime())
    expect(parsed[1].unitNumber).toBe('31')
    expect(parsed[1].unitId).toBe('uuid-31')
  })

  it('acepta el arreglo pelado', () => {
    const parsed = parseGpsPayload([{ unit: '20', lat: 20.05, lng: -98.34 }])
    expect(parsed).toHaveLength(1)
    expect(parsed[0].unitNumber).toBe('20')
  })

  it('un payload que no es lista devuelve vacío', () => {
    expect(parseGpsPayload({})).toEqual([])
    expect(parseGpsPayload(null)).toEqual([])
    expect(parseGpsPayload('nada')).toEqual([])
  })
})

describe('approxCheckpointCoord', () => {
  it('BRAVO, PARAÍSO y CHURUBUSCO caen sobre el corredor CENTRAL–Cuautepec', () => {
    for (const name of ['BRAVO', 'PARAÍSO', 'CHURUBUSCO']) {
      const c = approxCheckpointCoord(name)
      expect(c).not.toBeNull()
      // Sobre el corredor: entre CENTRAL y Cuautepec en latitud y longitud.
      expect(c!.lat).toBeLessThan(APPROX_CENTRAL.lat)
      expect(c!.lat).toBeGreaterThan(APPROX_CUAUTEPEC.lat)
      expect(c!.lng).toBeGreaterThan(APPROX_CENTRAL.lng)
      expect(c!.lng).toBeLessThan(APPROX_CUAUTEPEC.lng)
    }
    expect(approxCheckpointCoord('NOEXISTE')).toBeNull()
  })
})

describe('SimulatedProvider', () => {
  it('avanza por el corredor y cruza BRAVO', () => {
    const provider = new SimulatedProvider(
      [
        {
          unitId: 'unit-20',
          unitNumber: '20',
          roleId: 'role-1',
          itemId: 'item-1',
          path: PATH,
          speedKmh: 30,
        },
      ],
      1000,
    )
    const seen: { lat: number; lng: number }[] = []
    provider.subscribe((pos) => seen.push({ lat: pos.lat, lng: pos.lng }))
    // 30 km/h = 8.33 m/s; el camino mide ~7.3 km: 15 min lo recorren.
    for (let i = 0; i < 900; i++) provider.step(1000)
    expect(seen.length).toBe(900)
    // La primera posición es CENTRAL.
    expect(haversineMeters(seen[0].lat, seen[0].lng, APPROX_CENTRAL.lat, APPROX_CENTRAL.lng)).toBeLessThan(10)
    // En algún momento pasa a menos de 100 m de BRAVO.
    const minToBravo = Math.min(
      ...seen.map((p) =>
        haversineMeters(p.lat, p.lng, APPROX_CHECKPOINT_COORDS.BRAVO.lat, APPROX_CHECKPOINT_COORDS.BRAVO.lng),
      ),
    )
    expect(minToBravo).toBeLessThan(100)
    // getLatest refleja la última posición.
    const latest = provider.getLatest().get('unit-20')
    expect(latest).toBeDefined()
    expect(latest!.unitNumber).toBe('20')
  })

  it('va y vuelve: tras recorrer el camino, se acerca de nuevo a CENTRAL', () => {
    const provider = new SimulatedProvider(
      [{ unitId: 'u', unitNumber: '7', roleId: null, itemId: null, path: PATH, speedKmh: 60 }],
      1000,
    )
    const seen: { lat: number; lng: number }[] = []
    provider.subscribe((pos) => seen.push({ lat: pos.lat, lng: pos.lng }))
    for (let i = 0; i < 900; i++) provider.step(1000)
    const distToCentral = (p: { lat: number; lng: number }) =>
      haversineMeters(p.lat, p.lng, APPROX_CENTRAL.lat, APPROX_CENTRAL.lng)
    const maxDist = Math.max(...seen.map(distToCentral))
    // 60 km/h recorre los ~7.3 km en ~7 min; en 15 min ya va de regreso.
    expect(maxDist).toBeGreaterThan(6000)
    expect(distToCentral(seen[seen.length - 1])).toBeLessThan(maxDist - 1000)
  })

  it('start/stop usa el intervalo y no emite dos veces al arrancar', () => {
    vi.useFakeTimers()
    try {
      const provider = new SimulatedProvider(
        [{ unitId: 'u', unitNumber: '7', roleId: null, itemId: null, path: PATH, speedKmh: 30 }],
        2000,
      )
      const cb = vi.fn()
      provider.subscribe(cb)
      provider.start()
      provider.start()
      expect(cb).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(6000)
      expect(cb).toHaveBeenCalledTimes(4)
      provider.stop()
      vi.advanceTimersByTime(10000)
      expect(cb).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('HttpPollingProvider', () => {
  it('consulta el endpoint y emite sus posiciones', async () => {
    const fetchFn = vi.fn(async () => ({
      units: [
        { unit: '20', lat: 20.05518, lng: -98.33642 },
        { unit: '31', lat: 20.06, lng: -98.34, speed_kmh: 25 },
      ],
    }))
    const provider = new HttpPollingProvider('https://ejemplo.test/gps', 10000, fetchFn)
    const seen: string[] = []
    provider.subscribe((pos) => seen.push(pos.unitNumber))
    await provider.pollOnce()
    expect(fetchFn).toHaveBeenCalledWith('https://ejemplo.test/gps')
    expect(seen).toEqual(['20', '31'])
    expect(provider.getLatest().get('20')?.lat).toBe(20.05518)
    expect(provider.getLatest().get('31')?.speedKmh).toBe(25)
  })

  it('un endpoint caído o un JSON inválido no rompe el proveedor', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('sin red')
    })
    const provider = new HttpPollingProvider('https://ejemplo.test/gps', 10000, fetchFn)
    const cb = vi.fn()
    provider.subscribe(cb)
    await expect(provider.pollOnce()).resolves.toBeUndefined()
    expect(cb).not.toHaveBeenCalled()
  })
})

describe('resolveCheckpointCoord (punto sin coordenadas → aproximado)', () => {
  it('CHURUBUSCO sin coordenadas resuelve a su aproximada y se marca', () => {
    const res = resolveCheckpointCoord('CHURUBUSCO', null, null)
    expect(res).not.toBeNull()
    expect(res?.lat).toBeCloseTo(20.06408, 5)
    expect(res?.lng).toBeCloseTo(-98.34773, 5)
    expect(res?.approximate).toBe(true)
  })

  it('con coordenadas guardadas no es aproximada', () => {
    const res = resolveCheckpointCoord('BRAVO', 20.07076, -98.35621)
    expect(res).toEqual({ lat: 20.07076, lng: -98.35621, approximate: false })
  })

  it('sin coordenadas ni aproximación por nombre es null', () => {
    expect(resolveCheckpointCoord('PUNTO NUEVO', null, null)).toBeNull()
  })
})
