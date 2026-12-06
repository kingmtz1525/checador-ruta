import { describe, expect, it } from 'vitest'
import {
  buildSalidasColumns,
  buildVueltasColumns,
  defaultRoundShape,
  detectStatusWord,
  maxRoundsOf,
  parseCellTime,
  roleShapeOf,
  roundShapeOf,
  sortSalidas,
} from './roleGrid'
import type { RoleItem, RoleRound } from './checador'

function round(over: Partial<RoleRound> & { round_index: number }): RoleRound {
  return {
    id: `r${over.round_index}`,
    item_id: 'it1',
    central_at: null,
    destination_at: null,
    status: null,
    note: '',
    created_at: '',
    ...over,
  }
}

describe('parseCellTime (hora escrita como en la hoja → 24 h)', () => {
  it('hora de la mañana queda igual: "6:02" → "06:02"', () => {
    expect(parseCellTime('6:02')).toBe('06:02')
    expect(parseCellTime('06:02')).toBe('06:02')
    expect(parseCellTime('11:30')).toBe('11:30')
  })

  it('24 h literal: "18:02" → "18:02"', () => {
    expect(parseCellTime('18:02')).toBe('18:02')
    expect(parseCellTime('13:52')).toBe('13:52')
    expect(parseCellTime('00:30')).toBe('00:30')
  })

  it('con am/pm: "6:02 pm" → "18:02", "12:15 am" → "00:15"', () => {
    expect(parseCellTime('6:02 pm')).toBe('18:02')
    expect(parseCellTime('6:02 PM')).toBe('18:02')
    expect(parseCellTime('6:02pm')).toBe('18:02')
    expect(parseCellTime('6:02 p.m.')).toBe('18:02')
    expect(parseCellTime('12:15 pm')).toBe('12:15')
    expect(parseCellTime('12:15 am')).toBe('00:15')
    expect(parseCellTime('1:52 pm')).toBe('13:52')
    expect(parseCellTime('6:02 am')).toBe('06:02')
  })

  it('la hora sola: "6" → "06:00"', () => {
    expect(parseCellTime('6')).toBe('06:00')
    expect(parseCellTime('18')).toBe('18:00')
  })

  it('texto inválido devuelve null', () => {
    expect(parseCellTime('')).toBeNull()
    expect(parseCellTime('25:00')).toBeNull()
    expect(parseCellTime('6:60')).toBeNull()
    expect(parseCellTime('TALACHA')).toBeNull()
    expect(parseCellTime('6:02 - 7:11')).toBeNull()
    expect(parseCellTime('abc')).toBeNull()
    expect(parseCellTime('18:02 pm')).toBeNull()
    expect(parseCellTime('24')).toBeNull()
  })
})

describe('detectStatusWord (estado escrito en la celda)', () => {
  it('detecta los 8 estados de la hoja', () => {
    expect(detectStatusWord('TALACHA')).toBe('talacha')
    expect(detectStatusWord('SE SALIÓ')).toBe('se_salio')
    expect(detectStatusWord('PAGO')).toBe('pago')
    expect(detectStatusWord('SANCION')).toBe('sancion')
    expect(detectStatusWord('NO SUBIO')).toBe('no_subio')
    expect(detectStatusWord('NO LLEGO')).toBe('no_llego')
    expect(detectStatusWord('TALLER')).toBe('taller')
    expect(detectStatusWord('PERMISO')).toBe('permiso')
  })

  it('insensible a acentos, mayúsculas y espacios de más', () => {
    expect(detectStatusWord('talacha')).toBe('talacha')
    expect(detectStatusWord('Se salio')).toBe('se_salio')
    expect(detectStatusWord('  no   subio  ')).toBe('no_subio')
    expect(detectStatusWord('sanción')).toBe('sancion')
  })

  it('lo demás no es estado', () => {
    expect(detectStatusWord('6:02')).toBeNull()
    expect(detectStatusWord('')).toBeNull()
    expect(detectStatusWord('TALACHAS')).toBeNull()
    expect(detectStatusWord('SE SALIO TARDE')).toBeNull()
  })
})

describe('roundShapeOf y roleShapeOf', () => {
  it('Cuautepec/Pedregal: 7 vueltas, la última solo Central', () => {
    const rounds = [
      round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
      round({ round_index: 2, central_at: '08:35', destination_at: '09:45' }),
      round({ round_index: 7, central_at: '19:00', destination_at: null }),
    ]
    expect(roundShapeOf(rounds)).toEqual({
      lastCentralOnly: true,
      singleTimeAfterFirst: false,
    })
  })

  it('Rincones: 1ª vuelta con 2 horas, resto con una sola', () => {
    const rounds = [
      round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
      round({ round_index: 2, central_at: '08:35', destination_at: null }),
      round({ round_index: 8, central_at: '19:00', destination_at: null }),
    ]
    expect(roundShapeOf(rounds)).toEqual({
      lastCentralOnly: true,
      singleTimeAfterFirst: true,
    })
  })

  it('todas las vueltas con 2 horas: ninguna marca', () => {
    const rounds = [
      round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
      round({ round_index: 2, central_at: '08:35', destination_at: '09:45' }),
    ]
    expect(roundShapeOf(rounds)).toEqual({
      lastCentralOnly: false,
      singleTimeAfterFirst: false,
    })
  })

  it('sin vueltas, la forma por defecto es la de Cuautepec', () => {
    expect(roundShapeOf([])).toEqual(defaultRoundShape())
    expect(roleShapeOf([])).toEqual(defaultRoundShape())
    expect(roleShapeOf([{ rounds: [] }])).toEqual(defaultRoundShape())
  })

  it('roleShapeOf toma la forma del primer renglón con vueltas', () => {
    const items = [
      { rounds: [] },
      {
        rounds: [
          round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
          round({ round_index: 2, central_at: '08:35', destination_at: null }),
        ],
      },
    ]
    expect(roleShapeOf(items)).toEqual({
      lastCentralOnly: true,
      singleTimeAfterFirst: true,
    })
  })

  it('roleShapeOf: basta un renglón con destino en la última vuelta para abrir la columna Destino', () => {
    const items = [
      {
        rounds: [
          round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
          round({ round_index: 2, central_at: '08:35', destination_at: null }),
        ],
      },
      {
        rounds: [
          round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
          round({ round_index: 2, central_at: '08:35', destination_at: '09:45' }),
        ],
      },
    ]
    expect(roleShapeOf(items)).toEqual({
      lastCentralOnly: false,
      singleTimeAfterFirst: false,
    })
  })

  it('roleShapeOf: basta un renglón con destino en la vuelta 2 para abrir las columnas Destino', () => {
    const items = [
      {
        rounds: [
          round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
          round({ round_index: 2, central_at: '08:35', destination_at: null }),
        ],
      },
      {
        rounds: [
          round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
          round({ round_index: 2, central_at: '08:35', destination_at: '09:45' }),
          round({ round_index: 3, central_at: '10:55', destination_at: null }),
        ],
      },
    ]
    expect(roleShapeOf(items)).toEqual({
      lastCentralOnly: true,
      singleTimeAfterFirst: false,
    })
  })
})

describe('maxRoundsOf', () => {
  it('el máximo de vueltas de cualquier renglón', () => {
    const items = [
      { rounds: [round({ round_index: 1 }), round({ round_index: 2 })] },
      {
        rounds: [
          round({ round_index: 1 }),
          round({ round_index: 2 }),
          round({ round_index: 3 }),
          round({ round_index: 4 }),
          round({ round_index: 5 }),
          round({ round_index: 6 }),
          round({ round_index: 7 }),
        ],
      },
      { rounds: [] },
    ]
    expect(maxRoundsOf(items)).toBe(7)
    expect(maxRoundsOf([])).toBe(0)
  })
})

describe('buildVueltasColumns', () => {
  it('Cuautepec, 7 vueltas: V1-V6 con 2 columnas y V7 solo Central', () => {
    const cols = buildVueltasColumns(
      { lastCentralOnly: true, singleTimeAfterFirst: false },
      7,
    )
    // # + UNIDAD + TURNO + CHOFER + 6×2 + 1 + NOTA + acciones = 19
    expect(cols).toHaveLength(19)
    expect(cols.map((c) => c.label)).toEqual([
      '#',
      'UNIDAD',
      'TURNO',
      'CHOFER',
      'V1 Central',
      'V1 Destino',
      'V2 Central',
      'V2 Destino',
      'V3 Central',
      'V3 Destino',
      'V4 Central',
      'V4 Destino',
      'V5 Central',
      'V5 Destino',
      'V6 Central',
      'V6 Destino',
      'V7 Central',
      'NOTA',
      '',
    ])
    expect(cols[16].kind).toBe('round-central')
    expect(cols[16].roundIndex).toBe(7)
  })

  it('Rincones, 8 vueltas: V1 con 2 columnas y V2-V8 con una sola', () => {
    const cols = buildVueltasColumns(
      { lastCentralOnly: true, singleTimeAfterFirst: true },
      8,
    )
    // # + UNIDAD + TURNO + CHOFER + 2 + 7 + NOTA + acciones = 15
    expect(cols).toHaveLength(15)
    expect(cols.map((c) => c.label)).toEqual([
      '#',
      'UNIDAD',
      'TURNO',
      'CHOFER',
      'V1 Central',
      'V1 Destino',
      'V2',
      'V3',
      'V4',
      'V5',
      'V6',
      'V7',
      'V8',
      'NOTA',
      '',
    ])
    expect(cols[6].kind).toBe('round-single')
    expect(cols[6].roundIndex).toBe(2)
  })

  it('sin vueltas, solo las columnas fijas', () => {
    const cols = buildVueltasColumns(defaultRoundShape(), 0)
    expect(cols.map((c) => c.label)).toEqual(['#', 'UNIDAD', 'TURNO', 'CHOFER', 'NOTA', ''])
  })
})

describe('buildSalidasColumns', () => {
  it('Jaltepec: # | HORA | UNIDAD | SD | NOTA | acciones', () => {
    const cols = buildSalidasColumns()
    expect(cols.map((c) => c.label)).toEqual(['#', 'HORA', 'UNIDAD', 'SD', 'NOTA', ''])
    expect(cols.map((c) => c.kind)).toEqual([
      'order',
      'hora',
      'unit',
      'sd',
      'note',
      'actions',
    ])
  })
})

describe('sortSalidas', () => {
  it('ordena las salidas por hora', () => {
    const items = [
      { departure_time: '07:30' },
      { departure_time: '05:10' },
      { departure_time: '06:00' },
    ] as RoleItem[]
    expect(sortSalidas(items).map((i) => i.departure_time)).toEqual([
      '05:10',
      '06:00',
      '07:30',
    ])
    // No muta el arreglo original.
    expect(items[0].departure_time).toBe('07:30')
  })
})
