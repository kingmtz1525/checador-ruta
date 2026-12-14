import { describe, expect, it } from 'vitest'
import { expectedCheckinsForItem } from './checador'
import type { Base, Checkpoint, CheckpointTime, Departure, Role, RoleRound, RoundDeparture } from './checador'
import { offsetLatLng } from './crossing'
import { APPROX_CENTRAL } from './gps'
import {
  BASE_RADIUS_M,
  baseSideForDirection,
  baseSideFromName,
  departureKey,
  findBaseExit,
  findPendingDepartureForExit,
  formatDepartureNotice,
  pendingRoundForItem,
  toRoundDepartures,
} from './departures'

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
  {
    id: 'round-2',
    item_id: 'item-1',
    round_index: 2,
    central_at: '07:50',
    destination_at: '09:10',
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

const paraiso: Checkpoint = {
  id: 'cp-paraiso',
  route_id: 'route-1',
  name: 'PARAÍSO',
  order_index: 1,
  direction: 'retorno',
  lat: 20.05,
  lng: -98.32,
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
  {
    id: 'time-2',
    checkpoint_id: 'cp-bravo',
    band_start: '08:00',
    band_end: '12:00',
    expected_minutes: 40,
    created_at: '',
  },
  {
    id: 'time-3',
    checkpoint_id: 'cp-paraiso',
    band_start: '05:00',
    band_end: '12:00',
    expected_minutes: 30,
    created_at: '',
  },
]

const expected = expectedCheckinsForItem(role, rounds, [bravo, paraiso], times)

function departure(at: Date, baseSide: 'central' | 'destino'): RoundDeparture {
  return {
    at,
    baseName: baseSide === 'central' ? 'CENTRAL' : 'CUAUTEPEC',
    baseSide,
    source: 'manual',
  }
}

describe('pendingRoundForItem', () => {
  it('la primera vuelta sin salida y con checada pendiente (salida, desde CENTRAL)', () => {
    expect(
      pendingRoundForItem({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys: new Set(),
        departures: new Map(),
      }),
    ).toEqual({ roundIndex: 1, direction: 'salida', baseSide: 'central' })
  })

  it('salta la vuelta que ya tiene salida anotada', () => {
    const departures = new Map([[1, departure(new Date(2026, 11, 6, 6, 2), 'central')]])
    expect(
      pendingRoundForItem({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys: new Set(),
        departures,
      }),
    ).toEqual({ roundIndex: 2, direction: 'salida', baseSide: 'central' })
  })

  it('salta la vuelta con todas sus checadas ya registradas', () => {
    const doneKeys = new Set(['item-1:cp-bravo:1', 'item-1:cp-paraiso:1'])
    expect(
      pendingRoundForItem({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys,
        departures: new Map(),
      }),
    ).toEqual({ roundIndex: 2, direction: 'salida', baseSide: 'central' })
  })

  it('el retorno es lo pendiente cuando la salida ya se registró (desde el destino)', () => {
    const doneKeys = new Set(['item-1:cp-bravo:1'])
    expect(
      pendingRoundForItem({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys,
        departures: new Map(),
      }),
    ).toEqual({ roundIndex: 1, direction: 'retorno', baseSide: 'destino' })
  })

  it('null cuando no hay nada pendiente', () => {
    const doneKeys = new Set([
      'item-1:cp-bravo:1',
      'item-1:cp-paraiso:1',
      'item-1:cp-bravo:2',
      'item-1:cp-paraiso:2',
    ])
    expect(
      pendingRoundForItem({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys,
        departures: new Map(),
      }),
    ).toBeNull()
  })

  it('las vueltas sin horas (sin checadas esperadas) no cuentan', () => {
    const emptyRounds: RoleRound[] = [
      ...rounds,
      {
        id: 'round-3',
        item_id: 'item-1',
        round_index: 3,
        central_at: null,
        destination_at: null,
        status: null,
        note: '',
        created_at: '',
      },
    ]
    const doneKeys = new Set([
      'item-1:cp-bravo:1',
      'item-1:cp-paraiso:1',
      'item-1:cp-bravo:2',
      'item-1:cp-paraiso:2',
    ])
    expect(
      pendingRoundForItem({
        itemId: 'item-1',
        rounds: emptyRounds,
        expected,
        doneKeys,
        departures: new Map(),
      }),
    ).toBeNull()
  })
})

describe('findBaseExit', () => {
  it('dentro de la base → fuera: salida', () => {
    const outside = offsetLatLng(APPROX_CENTRAL.lat, APPROX_CENTRAL.lng, 0, BASE_RADIUS_M + 50)
    expect(
      findBaseExit({ prev: APPROX_CENTRAL, lat: outside.lat, lng: outside.lng, base: APPROX_CENTRAL }),
    ).toBe(true)
  })

  it('fuera → fuera: no hay salida', () => {
    const p1 = offsetLatLng(APPROX_CENTRAL.lat, APPROX_CENTRAL.lng, 0, BASE_RADIUS_M + 50)
    const p2 = offsetLatLng(APPROX_CENTRAL.lat, APPROX_CENTRAL.lng, 0, BASE_RADIUS_M + 100)
    expect(findBaseExit({ prev: p1, lat: p2.lat, lng: p2.lng, base: APPROX_CENTRAL })).toBe(false)
  })

  it('sin posición anterior: no hay salida', () => {
    const outside = offsetLatLng(APPROX_CENTRAL.lat, APPROX_CENTRAL.lng, 0, BASE_RADIUS_M + 50)
    expect(
      findBaseExit({ prev: null, lat: outside.lat, lng: outside.lng, base: APPROX_CENTRAL }),
    ).toBe(false)
  })

  it('dentro → dentro: no hay salida', () => {
    const inside = offsetLatLng(APPROX_CENTRAL.lat, APPROX_CENTRAL.lng, 0, BASE_RADIUS_M - 50)
    expect(
      findBaseExit({ prev: APPROX_CENTRAL, lat: inside.lat, lng: inside.lng, base: APPROX_CENTRAL }),
    ).toBe(false)
  })
})

describe('findPendingDepartureForExit', () => {
  it('salida desde CENTRAL: la primera vuelta pendiente', () => {
    expect(
      findPendingDepartureForExit({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys: new Set(),
        departures: new Map(),
        baseSide: 'central',
      }),
    ).toBe(1)
  })

  it('retorno desde el destino: la vuelta cuya salida ya se registró', () => {
    const doneKeys = new Set(['item-1:cp-bravo:1'])
    expect(
      findPendingDepartureForExit({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys,
        departures: new Map(),
        baseSide: 'destino',
      }),
    ).toBe(1)
  })

  it('una vuelta con salida ya anotada no se vuelve a anotar', () => {
    const departures = new Map([
      [1, departure(new Date(2026, 11, 6, 6, 2), 'central')],
      [2, departure(new Date(2026, 11, 6, 8, 5), 'central')],
    ])
    expect(
      findPendingDepartureForExit({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys: new Set(),
        departures,
        baseSide: 'central',
      }),
    ).toBeNull()
  })

  it('la salida de la base equivocada no anota la vuelta que no toca', () => {
    // Vuelta 1 con la salida registrada y el retorno pendiente: salir
    // de CENTRAL no es su tramo; toca la vuelta 2.
    const doneKeys = new Set(['item-1:cp-bravo:1'])
    expect(
      findPendingDepartureForExit({
        itemId: 'item-1',
        rounds,
        expected,
        doneKeys,
        departures: new Map(),
        baseSide: 'central',
      }),
    ).toBe(2)
  })
})

describe('expectedCheckinsForItem con salidas reales', () => {
  it('la hora esperada se cuenta desde la salida real, no desde el TURNO', () => {
    const departures = new Map([[1, departure(new Date(2026, 11, 6, 6, 2), 'central')]])
    const withDep = expectedCheckinsForItem(role, rounds, [bravo, paraiso], times, departures)
    const bravoV1 = withDep.find((e) => e.roundIndex === 1 && e.checkpoint.id === 'cp-bravo')
    expect(bravoV1?.departureRef).toBe('06:02')
    expect(bravoV1?.expectedAt).toEqual(new Date(2026, 11, 6, 6, 27))
    expect(bravoV1?.departure?.baseName).toBe('CENTRAL')
    // Sin salida real, la misma checada se cuenta desde el TURNO.
    const planned = expected.find((e) => e.roundIndex === 1 && e.checkpoint.id === 'cp-bravo')
    expect(planned?.departureRef).toBe('06:00')
    expect(planned?.expectedAt).toEqual(new Date(2026, 11, 6, 6, 25))
    expect(planned?.departure).toBeNull()
  })

  it('la salida de la otra base no mueve este tramo', () => {
    // Salida desde el destino: el retorno se cuenta desde ella, la
    // salida sigue con la hora programada.
    const departures = new Map([[1, departure(new Date(2026, 11, 6, 7, 15), 'destino')]])
    const withDep = expectedCheckinsForItem(role, rounds, [bravo, paraiso], times, departures)
    const bravoV1 = withDep.find((e) => e.roundIndex === 1 && e.checkpoint.id === 'cp-bravo')
    expect(bravoV1?.departure).toBeNull()
    expect(bravoV1?.expectedAt).toEqual(new Date(2026, 11, 6, 6, 25))
    const paraisoV1 = withDep.find((e) => e.roundIndex === 1 && e.checkpoint.id === 'cp-paraiso')
    expect(paraisoV1?.departureRef).toBe('07:15')
    expect(paraisoV1?.expectedAt).toEqual(new Date(2026, 11, 6, 7, 45))
  })

  it('la banda horaria se elige por la hora de la salida real', () => {
    // TURNO 07:50 (banda 05:00–08:00, 25 min) pero salió 08:30
    // (banda 08:00–12:00, 40 min).
    const departures = new Map([[2, departure(new Date(2026, 11, 6, 8, 30), 'central')]])
    const withDep = expectedCheckinsForItem(role, rounds, [bravo, paraiso], times, departures)
    const bravoV2 = withDep.find((e) => e.roundIndex === 2 && e.checkpoint.id === 'cp-bravo')
    expect(bravoV2?.expectedAt).toEqual(new Date(2026, 11, 6, 9, 10))
    const planned = expected.find((e) => e.roundIndex === 2 && e.checkpoint.id === 'cp-bravo')
    expect(planned?.expectedAt).toEqual(new Date(2026, 11, 6, 8, 15))
  })
})

describe('toRoundDepartures', () => {
  const centralBase: Base = {
    id: 'base-central',
    route_id: 'route-1',
    name: 'CENTRAL',
    side: 'central',
    lat: 20.08189,
    lng: -98.37034,
    created_at: '',
  }

  function depRow(over: Partial<Departure>): Departure {
    return {
      id: 'dep-1',
      user_id: 'user-1',
      route_id: 'route-1',
      item_id: 'item-1',
      round_index: 1,
      base_id: 'base-central',
      base_name: 'CENTRAL',
      unit_id: 'unit-1',
      departed_at: '2026-12-06T12:02:00.000Z',
      source: 'manual',
      created_at: '',
      ...over,
    }
  }

  it('el lado sale de la fila de la base', () => {
    const out = toRoundDepartures([depRow({})], new Map([['base-central', centralBase]]))
    expect(out.get(1)).toEqual({
      at: new Date('2026-12-06T12:02:00.000Z'),
      baseName: 'CENTRAL',
      baseSide: 'central',
      source: 'manual',
    })
  })

  it('si la base se borró, el lado sale del nombre guardado en la salida', () => {
    const out = toRoundDepartures(
      [depRow({ base_id: null, base_name: 'CUAUTEPEC' })],
      new Map(),
    )
    expect(out.get(1)?.baseSide).toBe('destino')
    expect(out.get(1)?.baseName).toBe('CUAUTEPEC')
  })
})

describe('helpers de salidas', () => {
  it('departureKey: renglón + vuelta', () => {
    expect(departureKey('item-1', 2)).toBe('item-1:2')
  })

  it('baseSideForDirection: salida es CENTRAL, retorno es destino', () => {
    expect(baseSideForDirection('salida')).toBe('central')
    expect(baseSideForDirection('retorno')).toBe('destino')
  })

  it('baseSideFromName: solo CENTRAL es central', () => {
    expect(baseSideFromName('CENTRAL')).toBe('central')
    expect(baseSideFromName(' central ')).toBe('central')
    expect(baseSideFromName('CUAUTEPEC')).toBe('destino')
    expect(baseSideFromName('BASE PEDREGAL')).toBe('destino')
  })

  it('formatDepartureNotice: unidad, base y hora', () => {
    expect(formatDepartureNotice('20', 'CENTRAL', new Date(2026, 11, 6, 6, 2))).toBe(
      'Unidad 20 salió de CENTRAL a las 06:02',
    )
  })
})

describe('findBaseExit con radio propio de la base (migración 0007)', () => {
  it('con radio de 30 m, salir a 50 m ya cuenta como salida', () => {
    const p50 = offsetLatLng(APPROX_CENTRAL.lat, APPROX_CENTRAL.lng, 0, 50)
    expect(
      findBaseExit({
        prev: APPROX_CENTRAL,
        lat: p50.lat,
        lng: p50.lng,
        base: { ...APPROX_CENTRAL, radiusM: 30 },
      }),
    ).toBe(true)
    // Con el radio por defecto (100 m) ese mismo punto sigue dentro.
    expect(
      findBaseExit({ prev: APPROX_CENTRAL, lat: p50.lat, lng: p50.lng, base: APPROX_CENTRAL }),
    ).toBe(false)
  })

  it('con radio de 150 m, a 120 m todavía está dentro', () => {
    const p120 = offsetLatLng(APPROX_CENTRAL.lat, APPROX_CENTRAL.lng, 0, 120)
    expect(
      findBaseExit({
        prev: APPROX_CENTRAL,
        lat: p120.lat,
        lng: p120.lng,
        base: { ...APPROX_CENTRAL, radiusM: 150 },
      }),
    ).toBe(false)
  })
})
