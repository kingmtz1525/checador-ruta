import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ROUND_COUNT,
  buildSalidasColumns,
  buildVueltasColumns,
  buildVueltasGroups,
  defaultRoundShape,
  detectStatusWord,
  maxRoundsOf,
  nextRoundTimes,
  parseCellTime,
  previousTimeFor,
  roleShapeOf,
  roundShapeOf,
  sortSalidas,
  to12hDisplay,
  vueltaLabel,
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

describe('parseCellTime con regla de secuencia (hora anterior del renglón)', () => {
  it('mañana: después de las 5:30, "6:02" sigue siendo las 06:02', () => {
    expect(parseCellTime('6:02', '05:30')).toBe('06:02')
    expect(parseCellTime('6:02', '05:10')).toBe('06:02')
    expect(parseCellTime('11:30', '10:58')).toBe('11:30')
  })

  it('tarde por secuencia: después de las 12:58, "2:00" es 14:00', () => {
    expect(parseCellTime('2:00', '12:58')).toBe('14:00')
    expect(parseCellTime('2:58', '12:58')).toBe('14:58')
    expect(parseCellTime('4:30', '14:58')).toBe('16:30')
    expect(parseCellTime('1:52', '12:00')).toBe('13:52')
  })

  it('igual que la anterior también es PM: "2:00" después de las 2:00 es 14:00', () => {
    expect(parseCellTime('2:00', '14:00')).toBe('14:00')
    expect(parseCellTime('11:30', '11:30')).toBe('23:30')
  })

  it('las 12 no se mueven: "12:15" es mediodía aunque la anterior sea mayor', () => {
    expect(parseCellTime('12:15', '13:00')).toBe('12:15')
    expect(parseCellTime('12:00', '11:30')).toBe('12:00')
    expect(parseCellTime('12:58', '11:30')).toBe('12:58')
  })

  it('con am/pm escrito, eso manda sobre la regla', () => {
    expect(parseCellTime('2:00 pm', '12:58')).toBe('14:00')
    expect(parseCellTime('2:00 am', '12:58')).toBe('02:00')
    expect(parseCellTime('6:02 am', '12:58')).toBe('06:02')
  })

  it('24 h literal no usa la regla: "18:02" y "00:30" quedan igual', () => {
    expect(parseCellTime('18:02', '12:58')).toBe('18:02')
    expect(parseCellTime('00:30', '12:58')).toBe('00:30')
    expect(parseCellTime('13:52', '12:58')).toBe('13:52')
  })

  it('la hora sola también usa la regla: "2" después de las 12:58 es 14:00', () => {
    expect(parseCellTime('2', '12:58')).toBe('14:00')
    expect(parseCellTime('6', '05:30')).toBe('06:00')
  })

  it('ida y vuelta: "2:00" guardado como 14:00 se reescribe igual', () => {
    // La celda muestra "2:00" (14:00); al reeditarla, la anterior es 12:58.
    expect(parseCellTime('2:00', '12:58')).toBe('14:00')
    // Y una de la mañana se mantiene: "6:02" guardada como 06:02.
    expect(parseCellTime('6:02', '05:30')).toBe('06:02')
  })
})

describe('to12hDisplay (24 h → como la hoja, 12 h sin AM/PM)', () => {
  it('la tarde baja a 12 h y la mañana queda igual', () => {
    expect(to12hDisplay('14:00')).toBe('2:00')
    expect(to12hDisplay('13:52')).toBe('1:52')
    expect(to12hDisplay('18:02')).toBe('6:02')
    expect(to12hDisplay('06:02')).toBe('6:02')
    expect(to12hDisplay('05:10')).toBe('5:10')
    expect(to12hDisplay('11:30')).toBe('11:30')
    expect(to12hDisplay('12:15')).toBe('12:15')
    expect(to12hDisplay('00:15')).toBe('12:15')
    expect(to12hDisplay('23:45')).toBe('11:45')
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

  it('detecta los estados nuevos de la hoja (migración 0003)', () => {
    expect(detectStatusWord('MANTENIMIENTO')).toBe('mantenimiento')
    expect(detectStatusWord('SIN CHOFER')).toBe('sin_chofer')
    expect(detectStatusWord('ENFERMO')).toBe('enfermo')
    expect(detectStatusWord('NO TRABAJO')).toBe('no_trabajo')
    expect(detectStatusWord('DOCTOR')).toBe('doctor')
    expect(detectStatusWord('NO HUBO')).toBe('no_hubo')
    expect(detectStatusWord('NO SACO')).toBe('no_saco')
    expect(detectStatusWord('DESCOMPUESTA')).toBe('descompuesta')
    expect(detectStatusWord('NO ARRANCÓ')).toBe('no_arranco')
    expect(detectStatusWord('SERVICIO')).toBe('servicio')
    expect(detectStatusWord('PONCHADO')).toBe('ponchado')
    expect(detectStatusWord('VACÍO')).toBe('vacio')
    expect(detectStatusWord('PERSONAL')).toBe('personal')
    expect(detectStatusWord('FAMILIAR')).toBe('familiar')
    expect(detectStatusWord('MOTOR')).toBe('motor')
    expect(detectStatusWord('PUERTA')).toBe('puerta')
    expect(detectStatusWord('MUELLE')).toBe('muelle')
  })

  it('alias de la hoja: MANTTO, NO TRABAJA, PONCHADA, MÉDICO, P. PERSONAL, P. FAMILIAR, SALIO', () => {
    expect(detectStatusWord('MANTTO')).toBe('mantenimiento')
    expect(detectStatusWord('NO TRABAJA')).toBe('no_trabajo')
    expect(detectStatusWord('PONCHADA')).toBe('ponchado')
    expect(detectStatusWord('MÉDICO')).toBe('doctor')
    expect(detectStatusWord('P. PERSONAL')).toBe('personal')
    expect(detectStatusWord('P. FAMILIAR')).toBe('familiar')
    expect(detectStatusWord('SALIO')).toBe('se_salio')
    // "NO SACÓ" y "NO TRABAJÓ" no necesitan alias: normalizados son sus etiquetas.
    expect(detectStatusWord('NO SACÓ')).toBe('no_saco')
    expect(detectStatusWord('NO TRABAJÓ')).toBe('no_trabajo')
  })

  it('lo demás no es estado', () => {
    expect(detectStatusWord('6:02')).toBeNull()
    expect(detectStatusWord('')).toBeNull()
    expect(detectStatusWord('TALACHAS')).toBeNull()
    expect(detectStatusWord('SE SALIO TARDE')).toBeNull()
  })
})

describe('roundShapeOf y roleShapeOf', () => {
  it('Cuautepec/Pedregal: 8 vueltas, la última solo Central', () => {
    const rounds = [
      round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
      round({ round_index: 2, central_at: '08:35', destination_at: '09:45' }),
      round({ round_index: 8, central_at: '19:00', destination_at: null }),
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

describe('previousTimeFor (hora anterior de una celda de vuelta)', () => {
  const rounds = [
    round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
    round({ round_index: 2, central_at: '08:35', destination_at: '09:45' }),
    round({ round_index: 3, central_at: '11:00', destination_at: '12:10' }),
  ]

  it('el destino toma la Central de su propia vuelta', () => {
    expect(previousTimeFor(rounds, 2, 'destinationAt', '05:10')).toBe('08:35')
  })

  it('la Central toma el destino de la vuelta anterior', () => {
    expect(previousTimeFor(rounds, 2, 'centralAt', '05:10')).toBe('07:25')
    expect(previousTimeFor(rounds, 3, 'centralAt', '05:10')).toBe('09:45')
  })

  it('la primera Central toma el TURNO', () => {
    expect(previousTimeFor(rounds, 1, 'centralAt', '05:10')).toBe('05:10')
  })

  it('si la vuelta anterior no tiene destino, toma su Central; si no hay nada, el TURNO', () => {
    const sparse = [
      round({ round_index: 1, central_at: '06:15', destination_at: null }),
      round({ round_index: 3, central_at: '11:00', destination_at: null }),
    ]
    expect(previousTimeFor(sparse, 3, 'centralAt', '05:10')).toBe('06:15')
    expect(previousTimeFor(sparse, 1, 'centralAt', '05:10')).toBe('05:10')
    expect(previousTimeFor([], 1, 'centralAt', '05:10')).toBe('05:10')
  })
})

describe('buildVueltasColumns', () => {
  it('Cuautepec, 8 vueltas: V1-V7 con 2 columnas y V8 solo Central', () => {
    const cols = buildVueltasColumns(
      { lastCentralOnly: true, singleTimeAfterFirst: false },
      8,
    )
    // # + UNIDAD + TURNO + CHOFER + 7×2 + 1 + NOTA + acciones = 21
    expect(cols).toHaveLength(21)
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
      'V7 Destino',
      'V8 Central',
      'NOTA',
      '',
    ])
    expect(cols[18].kind).toBe('round-central')
    expect(cols[18].roundIndex).toBe(8)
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

describe('vueltaLabel y buildVueltasGroups (encabezado de dos filas)', () => {
  it('los nombres de vuelta son los de la hoja', () => {
    expect(vueltaLabel(1)).toBe('PRIMERA VUELTA')
    expect(vueltaLabel(2)).toBe('SEGUNDA VUELTA')
    expect(vueltaLabel(7)).toBe('SÉPTIMA VUELTA')
    expect(vueltaLabel(8)).toBe('OCTAVA VUELTA')
    expect(vueltaLabel(13)).toBe('13ª VUELTA')
  })

  it('por defecto los renglones nuevos llevan 8 vueltas', () => {
    expect(DEFAULT_ROUND_COUNT).toBe(8)
  })

  it('Cuautepec, 8 vueltas: PRIMERA–SÉPTIMA con CENTRAL + destino, OCTAVA solo CENTRAL', () => {
    const groups = buildVueltasGroups(
      { lastCentralOnly: true, singleTimeAfterFirst: false },
      8,
      'CUAUTEPEC',
    )
    expect(groups).toHaveLength(8)
    expect(groups.map((g) => g.label)).toEqual([
      'PRIMERA VUELTA',
      'SEGUNDA VUELTA',
      'TERCERA VUELTA',
      'CUARTA VUELTA',
      'QUINTA VUELTA',
      'SEXTA VUELTA',
      'SÉPTIMA VUELTA',
      'OCTAVA VUELTA',
    ])
    expect(groups[0]).toEqual({
      label: 'PRIMERA VUELTA',
      span: 2,
      sub: ['CENTRAL', 'CUAUTEPEC'],
      roundIndex: 1,
    })
    expect(groups[7]).toEqual({
      label: 'OCTAVA VUELTA',
      span: 1,
      sub: ['CENTRAL'],
      roundIndex: 8,
    })
  })

  it('Pedregal: el destino es el nombre de la ruta en mayúsculas', () => {
    const groups = buildVueltasGroups(
      { lastCentralOnly: true, singleTimeAfterFirst: false },
      8,
      'PEDREGAL',
    )
    expect(groups[0].sub).toEqual(['CENTRAL', 'PEDREGAL'])
  })

  it('Rincones, 8 vueltas: PRIMERA con 2 columnas, SEGUNDA–OCTAVA de una sola sin sub-fila', () => {
    const groups = buildVueltasGroups(
      { lastCentralOnly: true, singleTimeAfterFirst: true },
      8,
      'RINCONES',
    )
    expect(groups).toHaveLength(8)
    expect(groups[0]).toEqual({
      label: 'PRIMERA VUELTA',
      span: 2,
      sub: ['CENTRAL', 'RINCONES'],
      roundIndex: 1,
    })
    expect(groups[1]).toEqual({
      label: 'SEGUNDA VUELTA',
      span: 1,
      sub: null,
      roundIndex: 2,
    })
    expect(groups[7]).toEqual({
      label: 'OCTAVA VUELTA',
      span: 1,
      sub: null,
      roundIndex: 8,
    })
  })
})

describe('nextRoundTimes (horas de la siguiente vuelta)', () => {
  const shapeCuautepec = { lastCentralOnly: true, singleTimeAfterFirst: false }
  const shapeRincones = { lastCentralOnly: true, singleTimeAfterFirst: true }

  it('sin vueltas: primera vuelta desde el TURNO (Central a los 65 min, con destino)', () => {
    expect(nextRoundTimes([], '05:10', shapeCuautepec)).toEqual({
      centralAt: '06:15',
      destinationAt: '07:25',
    })
    expect(nextRoundTimes([], '06:30', shapeRincones)).toEqual({
      centralAt: '07:35',
      destinationAt: '08:45',
    })
  })

  it('con vueltas: deriva de la última (+70 min) y la nueva última solo trae Central', () => {
    const rounds = [
      round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
      round({ round_index: 2, central_at: '08:35', destination_at: '09:45' }),
    ]
    expect(nextRoundTimes(rounds, '05:10', shapeCuautepec)).toEqual({
      centralAt: '10:55',
      destinationAt: null,
    })
  })

  it('Rincones: la vuelta nueva trae una sola hora', () => {
    const rounds = [
      round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
      round({ round_index: 2, central_at: '08:35', destination_at: null }),
    ]
    expect(nextRoundTimes(rounds, '05:10', shapeRincones)).toEqual({
      centralAt: '09:45',
      destinationAt: null,
    })
  })

  it('sin forma angosta: la vuelta nueva trae las dos horas', () => {
    const rounds = [
      round({ round_index: 1, central_at: '06:15', destination_at: '07:25' }),
    ]
    expect(
      nextRoundTimes(rounds, '05:10', {
        lastCentralOnly: false,
        singleTimeAfterFirst: false,
      }),
    ).toEqual({ centralAt: '08:35', destinationAt: '09:45' })
  })

  it('si la última no trae destino, deriva de su Central', () => {
    const rounds = [
      round({ round_index: 1, central_at: '06:15', destination_at: null }),
    ]
    expect(nextRoundTimes(rounds, '05:10', shapeCuautepec)).toEqual({
      centralAt: '07:25',
      destinationAt: null,
    })
  })

  it('con huecos (vueltas 1, 2, 3 y 5): deriva de la 5, la de mayor índice', () => {
    const rounds = [
      round({ round_index: 1, central_at: '08:30', destination_at: '09:28' }),
      round({ round_index: 2, central_at: '11:00', destination_at: '12:28' }),
      round({ round_index: 3, central_at: '13:30', destination_at: '14:28' }),
      round({ round_index: 5, central_at: '18:00', destination_at: null }),
    ]
    expect(nextRoundTimes(rounds, '07:20', shapeCuautepec)).toEqual({
      centralAt: '19:10',
      destinationAt: null,
    })
  })
})
