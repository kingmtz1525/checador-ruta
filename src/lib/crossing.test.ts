import { describe, expect, it } from 'vitest'
import { combineDateTime, expectedCheckinsForItem, haversineMeters } from './checador'
import type { Checkin, Checkpoint, CheckpointTime, Role, RoleRound } from './checador'
import {
  APPROX_CENTRAL,
  APPROX_CHECKPOINT_COORDS,
  APPROX_CUAUTEPEC,
  SimulatedProvider,
} from './gps'
import {
  CrossingDedup,
  checkpointLine,
  crossingKey,
  findPendingCrossing,
  formatCrossingNotice,
  lineBearingAndLength,
  offsetLatLng,
  segmentsIntersect,
  unitDayStatus,
} from './crossing'
import type { CrossingPosition } from './crossing'

const role: Role = {
  id: 'role-1',
  user_id: 'user-1',
  route_id: 'route-1',
  work_date: '2026-12-06',
  notes: '',
  status: 'programado',
  created_at: '',
}

const rounds: RoleRound[] = [
  {
    id: 'round-1',
    item_id: 'item-1',
    round_index: 1,
    central_at: '06:00',
    destination_at: '07:10',
    status: null,
    note: '',
    created_at: '',
  },
]

const bravo: Checkpoint = {
  id: 'cp-bravo',
  route_id: 'route-1',
  name: 'BRAVO',
  order_index: 0,
  direction: 'salida',
  lat: 20.07076,
  lng: -98.35621,
  radius_m: 100,
  bearing_deg: null,
  line_length_m: null,
  created_at: '',
}

const times: CheckpointTime[] = [
  {
    id: 'time-1',
    checkpoint_id: 'cp-bravo',
    band_start: '05:00',
    band_end: '08:00',
    expected_minutes: 25,
    created_at: '',
  },
]

function checkin(status: Checkin['status']): Checkin {
  return {
    id: `c-${status}`,
    role_id: 'role-1',
    item_id: 'item-1',
    checkpoint_id: 'cp-bravo',
    round_index: 1,
    expected_at: '2026-12-06T06:25:00',
    actual_at: '2026-12-06T06:30:00',
    delta_minutes: 5,
    status,
    source: 'gps',
    note: '',
    created_at: '',
  }
}

// El corredor CENTRAL → Cuautepec va a ~130° desde el norte; la línea
// (40°) es su perpendicular. Desplazamientos en metros a lo largo del
// corredor: +norte / +este según el rumbo 130°.
const CORRIDOR_NORTH = Math.cos((130 * Math.PI) / 180)
const CORRIDOR_EAST = Math.sin((130 * Math.PI) / 180)

function alongCorridor(meters: number): { northM: number; eastM: number } {
  return { northM: meters * CORRIDOR_NORTH, eastM: meters * CORRIDOR_EAST }
}

function posAt(
  northM: number,
  eastM: number,
  at: Date,
): CrossingPosition {
  const p = offsetLatLng(bravo.lat as number, bravo.lng as number, northM, eastM)
  return { lat: p.lat, lng: p.lng, at }
}

describe('checkpointLine', () => {
  it('extremos a 15 m del centro con bearing 40° y largo 30 m', () => {
    const line = checkpointLine({ lat: 20.07076, lng: -98.35621, bearing_deg: 40, line_length_m: 30 })
    expect(line).not.toBeNull()
    expect(haversineMeters(line!.center.lat, line!.center.lng, line!.a.lat, line!.a.lng)).toBeCloseTo(15, 0)
    expect(haversineMeters(line!.center.lat, line!.center.lng, line!.b.lat, line!.b.lng)).toBeCloseTo(15, 0)
    expect(haversineMeters(line!.a.lat, line!.a.lng, line!.b.lat, line!.b.lng)).toBeCloseTo(30, 0)
    expect(line!.bearingDeg).toBe(40)
    expect(line!.lengthM).toBe(30)
  })

  it('con NULL usa los valores por defecto (40° × 30 m)', () => {
    const line = checkpointLine({ lat: 20.07076, lng: -98.35621, bearing_deg: null, line_length_m: null })
    expect(line).not.toBeNull()
    expect(line!.bearingDeg).toBe(40)
    expect(line!.lengthM).toBe(30)
    expect(haversineMeters(line!.a.lat, line!.a.lng, line!.b.lat, line!.b.lng)).toBeCloseTo(30, 0)
  })

  it('sin coordenadas no hay línea', () => {
    expect(checkpointLine({ lat: null, lng: null, bearing_deg: null, line_length_m: null })).toBeNull()
  })

  it('respeta bearing y largo propios (130° × 60 m)', () => {
    const line = checkpointLine({ lat: 20.07076, lng: -98.35621, bearing_deg: 130, line_length_m: 60 })
    expect(line).not.toBeNull()
    expect(haversineMeters(line!.a.lat, line!.a.lng, line!.b.lat, line!.b.lng)).toBeCloseTo(60, 0)
  })
})

describe('lineBearingAndLength', () => {
  it('un extremo a 15 m en rumbo 40° da 40° × 30 m', () => {
    const center = { lat: 20.07076, lng: -98.35621 }
    const end = offsetLatLng(center.lat, center.lng, 15 * Math.cos((40 * Math.PI) / 180), 15 * Math.sin((40 * Math.PI) / 180))
    const { bearingDeg, lengthM } = lineBearingAndLength(center, end)
    expect(bearingDeg).toBeCloseTo(40, 0)
    expect(lengthM).toBeCloseTo(30, 0)
  })

  it('recorta el largo a [10, 300] m', () => {
    const center = { lat: 20.07076, lng: -98.35621 }
    const near = offsetLatLng(center.lat, center.lng, 1, 0)
    expect(lineBearingAndLength(center, near).lengthM).toBe(10)
    const far = offsetLatLng(center.lat, center.lng, 200, 0)
    expect(lineBearingAndLength(center, far).lengthM).toBe(300)
  })
})

describe('segmentsIntersect', () => {
  const line = checkpointLine(bravo)!
  const before = alongCorridor(-50)
  const after = alongCorridor(50)

  it('el segmento que cruza el centro corta la línea', () => {
    const p1 = offsetLatLng(bravo.lat as number, bravo.lng as number, before.northM, before.eastM)
    const p2 = offsetLatLng(bravo.lat as number, bravo.lng as number, after.northM, after.eastM)
    const hit = segmentsIntersect(p1, p2, line.a, line.b)
    expect(hit).not.toBeNull()
    expect(hit!.fraction).toBeCloseTo(0.5, 1)
  })

  it('pasar por un lado (25 m fuera del extremo) no corta', () => {
    const side = { northM: 25 * Math.cos((40 * Math.PI) / 180), eastM: 25 * Math.sin((40 * Math.PI) / 180) }
    const p1 = offsetLatLng(bravo.lat as number, bravo.lng as number, before.northM + side.northM, before.eastM + side.eastM)
    const p2 = offsetLatLng(bravo.lat as number, bravo.lng as number, after.northM + side.northM, after.eastM + side.eastM)
    expect(segmentsIntersect(p1, p2, line.a, line.b)).toBeNull()
  })

  it('sin movimiento no hay cruce', () => {
    const p1 = offsetLatLng(bravo.lat as number, bravo.lng as number, before.northM, before.eastM)
    expect(segmentsIntersect(p1, p1, line.a, line.b)).toBeNull()
  })
})

describe('findPendingCrossing', () => {
  const before = alongCorridor(-50)
  const after = alongCorridor(50)
  const atPrev = combineDateTime('2026-12-06', '06:29')
  const atNow = combineDateTime('2026-12-06', '06:31')

  it('cruza la línea: se marca con la hora interpolada (06:30)', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const found = findPendingCrossing({
      prev: posAt(before.northM, before.eastM, atPrev),
      lat: posAt(after.northM, after.eastM, atNow).lat,
      lng: posAt(after.northM, after.eastM, atNow).lng,
      at: atNow,
      itemId: 'item-1',
      expected,
      doneKeys: new Set<string>(),
    })
    expect(found?.expected.roundIndex).toBe(1)
    expect(found?.expected.checkpoint.name).toBe('BRAVO')
    expect(found?.crossedAt.getTime()).toBe(combineDateTime('2026-12-06', '06:30').getTime())
  })

  it('sin posición anterior no hay segmento y no hay cruce', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const cur = posAt(after.northM, after.eastM, atNow)
    expect(
      findPendingCrossing({
        prev: null,
        lat: cur.lat,
        lng: cur.lng,
        at: atNow,
        itemId: 'item-1',
        expected,
        doneKeys: new Set<string>(),
      }),
    ).toBeNull()
  })

  it('pasar por un lado de la línea no marca', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const side = { northM: 25 * Math.cos((40 * Math.PI) / 180), eastM: 25 * Math.sin((40 * Math.PI) / 180) }
    const found = findPendingCrossing({
      prev: posAt(before.northM + side.northM, before.eastM + side.eastM, atPrev),
      lat: posAt(after.northM + side.northM, after.eastM + side.eastM, atNow).lat,
      lng: posAt(after.northM + side.northM, after.eastM + side.eastM, atNow).lng,
      at: atNow,
      itemId: 'item-1',
      expected,
      doneKeys: new Set<string>(),
    })
    expect(found).toBeNull()
  })

  it('detenerse antes de la línea no marca', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const stop = alongCorridor(-20)
    const found = findPendingCrossing({
      prev: posAt(before.northM, before.eastM, atPrev),
      lat: posAt(stop.northM, stop.eastM, atNow).lat,
      lng: posAt(stop.northM, stop.eastM, atNow).lng,
      at: atNow,
      itemId: 'item-1',
      expected,
      doneKeys: new Set<string>(),
    })
    expect(found).toBeNull()
  })

  it('sin tiempo configurado para la banda no hay cruce', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], [])
    const found = findPendingCrossing({
      prev: posAt(before.northM, before.eastM, atPrev),
      lat: posAt(after.northM, after.eastM, atNow).lat,
      lng: posAt(after.northM, after.eastM, atNow).lng,
      at: atNow,
      itemId: 'item-1',
      expected,
      doneKeys: new Set<string>(),
    })
    expect(found).toBeNull()
  })

  it('cruzar dos veces seguidas (ida y vuelta) = un solo reporte', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const dedup = new CrossingDedup()
    const go = {
      prev: posAt(before.northM, before.eastM, atPrev),
      lat: posAt(after.northM, after.eastM, atNow).lat,
      lng: posAt(after.northM, after.eastM, atNow).lng,
      at: atNow,
      itemId: 'item-1',
      expected,
      doneKeys: dedup,
    }
    expect(findPendingCrossing(go)).not.toBeNull()
    dedup.mark(crossingKey('item-1', 'cp-bravo', 1))
    // De regreso por la misma línea: ya registrado, no se repite.
    const back = {
      prev: posAt(after.northM, after.eastM, combineDateTime('2026-12-06', '07:00')),
      lat: posAt(before.northM, before.eastM, combineDateTime('2026-12-06', '07:02')).lat,
      lng: posAt(before.northM, before.eastM, combineDateTime('2026-12-06', '07:02')).lng,
      at: combineDateTime('2026-12-06', '07:02'),
      itemId: 'item-1',
      expected,
      doneKeys: dedup,
    }
    expect(findPendingCrossing(back)).toBeNull()
  })

  it('la deduplicación también se siembra con las checadas ya registradas', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const dedup = new CrossingDedup([checkin('a_tiempo')])
    const found = findPendingCrossing({
      prev: posAt(before.northM, before.eastM, atPrev),
      lat: posAt(after.northM, after.eastM, atNow).lat,
      lng: posAt(after.northM, after.eastM, atNow).lng,
      at: atNow,
      itemId: 'item-1',
      expected,
      doneKeys: dedup,
    })
    expect(found).toBeNull()
  })

  it('la simulación cruza la línea de BRAVO al avanzar por el corredor', () => {
    const provider = new SimulatedProvider(
      [
        {
          unitId: 'unit-20',
          unitNumber: '20',
          roleId: 'role-1',
          itemId: 'item-1',
          path: [APPROX_CENTRAL, APPROX_CHECKPOINT_COORDS.BRAVO, APPROX_CUAUTEPEC],
          speedKmh: 30,
        },
      ],
      1000,
    )
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const seen: CrossingPosition[] = []
    provider.subscribe((pos) => seen.push({ lat: pos.lat, lng: pos.lng, at: pos.at }))
    let found = null as ReturnType<typeof findPendingCrossing>
    for (let i = 0; i < 400 && found === null; i++) {
      provider.step(1000)
      const prev = seen.length >= 2 ? seen[seen.length - 2] : null
      const cur = seen[seen.length - 1]
      if (prev && cur) {
        found = findPendingCrossing({
          prev,
          lat: cur.lat,
          lng: cur.lng,
          at: cur.at,
          itemId: 'item-1',
          expected,
          doneKeys: new Set<string>(),
        })
        if (found) {
          expect(found.crossedAt.getTime()).toBeGreaterThanOrEqual(prev.at.getTime())
          expect(found.crossedAt.getTime()).toBeLessThanOrEqual(cur.at.getTime())
        }
      }
    }
    expect(found).not.toBeNull()
    expect(found?.expected.checkpoint.name).toBe('BRAVO')
  })
})

describe('formatCrossingNotice', () => {
  const expected = combineDateTime('2026-12-06', '06:25')

  it('tarde: "Unidad 20 cruzó BRAVO a las 06:30 — 5 min tarde"', () => {
    expect(
      formatCrossingNotice('20', 'BRAVO', combineDateTime('2026-12-06', '06:30'), expected),
    ).toBe('Unidad 20 cruzó BRAVO a las 06:30 — 5 min tarde')
  })

  it('a tiempo dentro de la tolerancia (±3 min)', () => {
    expect(
      formatCrossingNotice('20', 'BRAVO', combineDateTime('2026-12-06', '06:27'), expected),
    ).toBe('Unidad 20 cruzó BRAVO a las 06:27 — a tiempo')
  })

  it('temprano', () => {
    expect(
      formatCrossingNotice('20', 'BRAVO', combineDateTime('2026-12-06', '06:20'), expected),
    ).toBe('Unidad 20 cruzó BRAVO a las 06:20 — 5 min temprano')
  })

  it('con salida real: base, hora de salida y minutos de la base a la checada', () => {
    expect(
      formatCrossingNotice(
        '20',
        'BRAVO',
        combineDateTime('2026-12-06', '06:20'),
        combineDateTime('2026-12-06', '06:20'),
        { baseName: 'CENTRAL', at: combineDateTime('2026-12-06', '06:02') },
      ),
    ).toBe('Unidad 20 salió de CENTRAL 06:02, cruzó BRAVO a las 06:20 — 18 min, a tiempo')
  })

  it('con salida real y tarde: los minutos de retraso además del total', () => {
    expect(
      formatCrossingNotice(
        '20',
        'BRAVO',
        combineDateTime('2026-12-06', '06:24'),
        combineDateTime('2026-12-06', '06:20'),
        { baseName: 'CENTRAL', at: combineDateTime('2026-12-06', '06:02') },
      ),
    ).toBe('Unidad 20 salió de CENTRAL 06:02, cruzó BRAVO a las 06:24 — 22 min, 4 min tarde')
  })
})

describe('unitDayStatus', () => {
  it('sin checadas = sin_datos', () => {
    expect(unitDayStatus([])).toBe('sin_datos')
  })

  it('todas a tiempo = a_tiempo', () => {
    expect(unitDayStatus([checkin('a_tiempo')])).toBe('a_tiempo')
  })

  it('una temprano y ninguna tarde = temprano', () => {
    expect(unitDayStatus([checkin('a_tiempo'), checkin('temprano')])).toBe('temprano')
  })

  it('basta un retraso para que el día sea tarde', () => {
    expect(unitDayStatus([checkin('a_tiempo'), checkin('tarde')])).toBe('tarde')
  })
})
