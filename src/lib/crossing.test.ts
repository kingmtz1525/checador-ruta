import { describe, expect, it } from 'vitest'
import { combineDateTime, expectedCheckinsForItem } from './checador'
import type { Checkin, Checkpoint, CheckpointTime, Role, RoleRound } from './checador'
import {
  CrossingDedup,
  crossingKey,
  findPendingCrossing,
  formatCrossingNotice,
  unitDayStatus,
} from './crossing'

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

describe('findPendingCrossing', () => {
  it('detecta el cruce al entrar en el radio (esperada 06:25, real 06:30)', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    expect(expected).toHaveLength(1)
    expect(expected[0].expectedAt?.getHours()).toBe(6)
    expect(expected[0].expectedAt?.getMinutes()).toBe(25)
    const found = findPendingCrossing({
      lat: 20.07076,
      lng: -98.35621,
      itemId: 'item-1',
      expected,
      doneKeys: new Set<string>(),
    })
    expect(found?.expected.roundIndex).toBe(1)
    expect(found?.expected.checkpoint.name).toBe('BRAVO')
    expect(found?.distanceM).toBeLessThan(1)
  })

  it('fuera del radio no hay cruce', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    // ~500 m al norte del punto: fuera de los 100 m.
    const found = findPendingCrossing({
      lat: 20.07526,
      lng: -98.35621,
      itemId: 'item-1',
      expected,
      doneKeys: new Set<string>(),
    })
    expect(found).toBeNull()
  })

  it('sin tiempo configurado para la banda no hay cruce', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], [])
    const found = findPendingCrossing({
      lat: 20.07076,
      lng: -98.35621,
      itemId: 'item-1',
      expected,
      doneKeys: new Set<string>(),
    })
    expect(found).toBeNull()
  })

  it('sin duplicados: sale y vuelve a entrar, ya registrado no se repite', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const pos = { lat: 20.07076, lng: -98.35621, itemId: 'item-1', expected }
    const dedup = new CrossingDedup()
    // Entra: hay cruce.
    expect(findPendingCrossing({ ...pos, doneKeys: dedup })).not.toBeNull()
    // Se registra y se marca.
    dedup.mark(crossingKey('item-1', 'cp-bravo', 1))
    // Sale del radio…
    expect(
      findPendingCrossing({ ...pos, lat: 20.07526, doneKeys: dedup }),
    ).toBeNull()
    // …y vuelve a entrar: ya no hay cruce.
    expect(findPendingCrossing({ ...pos, doneKeys: dedup })).toBeNull()
  })

  it('la deduplicación también se siembra con las checadas ya registradas', () => {
    const expected = expectedCheckinsForItem(role, rounds, [bravo], times)
    const dedup = new CrossingDedup([checkin('a_tiempo')])
    const found = findPendingCrossing({
      lat: 20.07076,
      lng: -98.35621,
      itemId: 'item-1',
      expected,
      doneKeys: dedup,
    })
    expect(found).toBeNull()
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
