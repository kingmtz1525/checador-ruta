import { describe, expect, it } from 'vitest'
import {
  addMinutesToTime,
  checkpointDeleteBlockReason,
  clampToleranceMin,
  classifyCheckin,
  combineDateTime,
  daysUntil,
  deltaLabel,
  deltaMinutes,
  deriveRounds,
  expectedAt,
  expectedCheckinsForItem,
  expectedMinutesFor,
  haversineMeters,
  isSpecialStatus,
  permitStatus,
  roundLabel,
  sheetTimeTo24h,
  shortDateLabel,
  timeLabel,
  todayLocal,
  withinRadius,
} from './checador'
import type { Checkpoint, CheckpointTime, Role, RoleRound } from './checador'

describe('deltaMinutes y classifyCheckin', () => {
  it('diferencia positiva = tarde', () => {
    const expected = new Date(2026, 11, 5, 8, 0)
    const actual = new Date(2026, 11, 5, 8, 7)
    expect(deltaMinutes(expected, actual)).toBe(7)
    expect(classifyCheckin(7)).toBe('tarde')
  })

  it('diferencia negativa = temprano', () => {
    const expected = new Date(2026, 11, 5, 8, 0)
    const actual = new Date(2026, 11, 5, 7, 55)
    expect(deltaMinutes(expected, actual)).toBe(-5)
    expect(classifyCheckin(-5)).toBe('temprano')
  })

  it('dentro de la tolerancia de ±3 minutos es a tiempo', () => {
    expect(classifyCheckin(3)).toBe('a_tiempo')
    expect(classifyCheckin(-3)).toBe('a_tiempo')
    expect(classifyCheckin(0)).toBe('a_tiempo')
    expect(classifyCheckin(4)).toBe('tarde')
    expect(classifyCheckin(-4)).toBe('temprano')
  })

  it('la tolerancia es configurable', () => {
    expect(classifyCheckin(5, 5)).toBe('a_tiempo')
    expect(classifyCheckin(6, 5)).toBe('tarde')
  })
})

describe('expectedAt', () => {
  it('salida 06:00 + 25 minutos = 06:25', () => {
    const dep = combineDateTime('2026-12-05', '06:00')
    const at = expectedAt(dep, 25)
    expect(timeLabel(at.toISOString())).toBe('06:25')
  })

  it('cruza la hora: salida 06:50 + 20 minutos = 07:10', () => {
    const dep = combineDateTime('2026-12-05', '06:50')
    expect(timeLabel(expectedAt(dep, 20).toISOString())).toBe('07:10')
  })
})

describe('haversineMeters y withinRadius', () => {
  it('mismo punto = 0 metros', () => {
    expect(haversineMeters(20.0858, -98.3594, 20.0858, -98.3594)).toBe(0)
  })

  it('~100 m en latitud ≈ 0.0009 grados', () => {
    // 1 grado de latitud ≈ 111 km; 0.0009° ≈ 100 m.
    const d = haversineMeters(20.0858, -98.3594, 20.0867, -98.3594)
    expect(d).toBeGreaterThan(90)
    expect(d).toBeLessThan(110)
  })

  it('dentro del radio de 100 m', () => {
    // 0.0008° de latitud ≈ 89 m: dentro de 100 m, fuera de 50 m.
    expect(withinRadius(20.0866, -98.3594, 20.0858, -98.3594, 100)).toBe(true)
    expect(withinRadius(20.0866, -98.3594, 20.0858, -98.3594, 50)).toBe(false)
  })

  it('sin coordenadas no hay distancia útil', () => {
    // Dos puntos a ~11 km: fuera de cualquier radio de checada.
    expect(withinRadius(20.1, -98.4, 20.0858, -98.3594, 100)).toBe(false)
  })
})

describe('deltaLabel', () => {
  it('a tiempo, tarde y temprano', () => {
    expect(deltaLabel(0)).toBe('a tiempo')
    expect(deltaLabel(2)).toBe('a tiempo')
    expect(deltaLabel(8)).toBe('+8 min tarde')
    expect(deltaLabel(-6)).toBe('-6 min temprano')
  })
})

describe('todayLocal y daysUntil', () => {
  it('hoy tiene formato YYYY-MM-DD', () => {
    expect(todayLocal(new Date(2026, 11, 5))).toBe('2026-12-05')
  })

  it('días hasta el vencimiento', () => {
    const from = new Date(2026, 11, 5)
    expect(daysUntil('2026-12-20', from)).toBe(15)
    expect(daysUntil('2026-12-05', from)).toBe(0)
    expect(daysUntil('2026-12-01', from)).toBe(-4)
  })
})

describe('sheetTimeTo24h (horas de la hoja, 12 h sin AM/PM)', () => {
  it('la mañana queda igual: 5:10 → 05:10', () => {
    expect(sheetTimeTo24h('5:10')).toBe('05:10')
    expect(sheetTimeTo24h('11:30')).toBe('11:30')
  })

  it('1:52 de la hoja es 13:52', () => {
    expect(sheetTimeTo24h('1:52')).toBe('13:52')
    expect(sheetTimeTo24h('4:05')).toBe('16:05')
  })

  it('12:xx es mediodía', () => {
    expect(sheetTimeTo24h('12:15')).toBe('12:15')
  })

  it('texto inválido devuelve null', () => {
    expect(sheetTimeTo24h('TALACHA')).toBeNull()
    expect(sheetTimeTo24h('25:00')).toBeNull()
    expect(sheetTimeTo24h('6:02 - 7:11')).toBeNull()
  })
})

describe('estados especiales y vueltas', () => {
  it('roundLabel', () => {
    expect(roundLabel(1)).toBe('1ª vuelta')
    expect(roundLabel(7)).toBe('7ª vuelta')
  })

  it('isSpecialStatus distingue los estados de la hoja', () => {
    expect(isSpecialStatus('talacha')).toBe(true)
    expect(isSpecialStatus('no_llego')).toBe(true)
    expect(isSpecialStatus('taller')).toBe(true)
    expect(isSpecialStatus('tarde')).toBe(false)
    expect(isSpecialStatus('a_tiempo')).toBe(false)
  })
})

describe('expectedMinutesFor (tiempo por banda horaria)', () => {
  const times = [
    { id: 't1', checkpoint_id: 'c1', band_start: '05:00', band_end: '08:00', expected_minutes: 20, created_at: '' },
    { id: 't2', checkpoint_id: 'c1', band_start: '08:00', band_end: '12:00', expected_minutes: 35, created_at: '' },
    { id: 't3', checkpoint_id: 'c1', band_start: '12:00', band_end: '22:00', expected_minutes: 28, created_at: '' },
  ] as CheckpointTime[]

  it('la banda que contiene la hora de salida', () => {
    expect(expectedMinutesFor(times, '06:15')).toBe(20)
    expect(expectedMinutesFor(times, '09:30')).toBe(35)
    expect(expectedMinutesFor(times, '15:00')).toBe(28)
  })

  it('el inicio de banda es inclusivo y el fin exclusivo', () => {
    expect(expectedMinutesFor(times, '08:00')).toBe(35)
    expect(expectedMinutesFor(times, '12:00')).toBe(28)
  })

  it('sin banda configurada devuelve null', () => {
    expect(expectedMinutesFor(times, '03:00')).toBeNull()
    expect(expectedMinutesFor(times, '23:00')).toBeNull()
    expect(expectedMinutesFor([], '06:15')).toBeNull()
  })
})

describe('expectedCheckinsForItem (modelo de la hoja + bandas)', () => {
  const role = {
    id: 'r1',
    user_id: 'u1',
    route_id: 'rt1',
    work_date: '2026-12-05',
    notes: '',
    status: 'programado',
    created_at: '',
  } as Role
  // BRAVO es checada intermedia de salida (Central → Cuautepec); PARAÍSO
  // es checada intermedia de retorno (Cuautepec → Central).
  const checkpoints = [
    {
      id: 'c1', route_id: 'rt1', name: 'BRAVO', order_index: 0, direction: 'salida',
      lat: 20.09, lng: -98.36, radius_m: 100, bearing_deg: null, line_length_m: null, created_at: '',
    },
    {
      id: 'c2', route_id: 'rt1', name: 'PARAÍSO', order_index: 1, direction: 'retorno',
      lat: 20.1, lng: -98.4, radius_m: 100, bearing_deg: null, line_length_m: null, created_at: '',
    },
  ] as Checkpoint[]
  const times = [
    { id: 't1', checkpoint_id: 'c1', band_start: '05:00', band_end: '08:00', expected_minutes: 20, created_at: '' },
    { id: 't2', checkpoint_id: 'c1', band_start: '08:00', band_end: '22:00', expected_minutes: 30, created_at: '' },
    { id: 't3', checkpoint_id: 'c2', band_start: '05:00', band_end: '22:00', expected_minutes: 25, created_at: '' },
  ] as CheckpointTime[]
  const rounds = [
    { id: 'rr1', item_id: 'it1', round_index: 1, central_at: '06:15', destination_at: '07:30', status: null, note: '', created_at: '' },
    { id: 'rr2', item_id: 'it1', round_index: 2, central_at: '08:45', destination_at: '10:00', status: null, note: '', created_at: '' },
  ] as RoleRound[]

  it('cada vuelta genera una checada por punto intermedio, con la banda de su salida', () => {
    const list = expectedCheckinsForItem(role, rounds, checkpoints, times)
    expect(list).toHaveLength(4)
    // 1ª vuelta, BRAVO (salida): sale de Central 06:15, banda 05:00-08:00 → 20 min → 06:35.
    expect(list[0].roundIndex).toBe(1)
    expect(list[0].checkpoint.name).toBe('BRAVO')
    expect(list[0].departureRef).toBe('06:15')
    expect(timeLabel(list[0].expectedAt!.toISOString())).toBe('06:35')
    // 1ª vuelta, PARAÍSO (retorno): sale de Cuautepec 07:30 → 25 min → 07:55.
    expect(list[1].checkpoint.name).toBe('PARAÍSO')
    expect(list[1].departureRef).toBe('07:30')
    expect(timeLabel(list[1].expectedAt!.toISOString())).toBe('07:55')
    // 2ª vuelta, BRAVO: sale de Central 08:45, banda 08:00-22:00 → 30 min → 09:15.
    expect(list[2].roundIndex).toBe(2)
    expect(timeLabel(list[2].expectedAt!.toISOString())).toBe('09:15')
    expect(list[3].checkpoint.name).toBe('PARAÍSO')
    expect(timeLabel(list[3].expectedAt!.toISOString())).toBe('10:25')
  })

  it('sin tiempo configurado para la banda, la checada queda sin hora esperada', () => {
    const list = expectedCheckinsForItem(role, rounds, checkpoints, [])
    expect(list).toHaveLength(4)
    expect(list.every((e) => e.expectedAt === null)).toBe(true)
  })

  it('sin vueltas no hay checadas esperadas', () => {
    expect(expectedCheckinsForItem(role, [], checkpoints, times)).toHaveLength(0)
  })

  it('la 7MA vuelta (solo Central) no genera checada de retorno', () => {
    const lastOnly = [
      ...rounds,
      { id: 'rr7', item_id: 'it1', round_index: 7, central_at: '19:00', destination_at: null, status: null, note: '', created_at: '' },
    ] as RoleRound[]
    const list = expectedCheckinsForItem(role, lastOnly, checkpoints, times)
    const seventh = list.filter((e) => e.roundIndex === 7)
    expect(seventh).toHaveLength(1)
    expect(seventh[0].checkpoint.name).toBe('BRAVO')
  })
})

describe('deriveRounds (horas de las vueltas desde el TURNO)', () => {
  it('primera Central a los 65 min, luego cada tramo 70 min', () => {
    const rounds = deriveRounds('05:10', 2)
    expect(rounds).toEqual([
      { centralAt: '06:15', destinationAt: '07:25' },
      { centralAt: '08:35', destinationAt: '09:45' },
    ])
  })

  it('la última vuelta solo trae Central cuando se pide', () => {
    const rounds = deriveRounds('05:10', 2, { lastCentralOnly: true })
    expect(rounds[1]).toEqual({ centralAt: '08:35', destinationAt: null })
  })

  it('Rincones: de la 2ª vuelta en adelante una sola hora', () => {
    const rounds = deriveRounds('05:10', 3, { singleTimeAfterFirst: true })
    expect(rounds[0]).toEqual({ centralAt: '06:15', destinationAt: '07:25' })
    expect(rounds[1]).toEqual({ centralAt: '08:35', destinationAt: null })
    expect(rounds[2]).toEqual({ centralAt: '09:45', destinationAt: null })
  })
})

describe('addMinutesToTime', () => {
  it('suma minutos y da la vuelta a medianoche', () => {
    expect(addMinutesToTime('05:10', 65)).toBe('06:15')
    expect(addMinutesToTime('23:30', 60)).toBe('00:30')
  })
})

describe('permitStatus (estatus del permiso por días restantes)', () => {
  it('vencido con días negativos', () => {
    expect(permitStatus(-1)).toBe('vencido')
  })

  it('por vencer a 15 días o menos, incluido hoy', () => {
    expect(permitStatus(0)).toBe('por_vencer')
    expect(permitStatus(15)).toBe('por_vencer')
  })

  it('vigente con más de 15 días', () => {
    expect(permitStatus(16)).toBe('vigente')
  })
})

describe('checkpointDeleteBlockReason (quitar un punto con historia)', () => {
  it('sin checadas se puede quitar', () => {
    expect(checkpointDeleteBlockReason(0, 'BRAVO')).toBeNull()
  })

  it('con checadas se bloquea y el mensaje dice cuántas', () => {
    expect(checkpointDeleteBlockReason(1, 'BRAVO')).toContain('1 checada registrada')
    expect(checkpointDeleteBlockReason(1, 'BRAVO')).toContain('BRAVO')
    expect(checkpointDeleteBlockReason(3, 'CHURUBUSCO')).toContain('3 checadas registradas')
  })
})

describe('shortDateLabel (fecha corta de la cabecera)', () => {
  it('lunes 14 de diciembre de 2026 → "Lun, 14 dic"', () => {
    expect(shortDateLabel(new Date(2026, 11, 14))).toBe('Lun, 14 dic')
  })

  it('domingo y miércoles llevan su acento', () => {
    // 2026-12-13 es domingo; 2026-12-16 es miércoles.
    expect(shortDateLabel(new Date(2026, 11, 13))).toBe('Dom, 13 dic')
    expect(shortDateLabel(new Date(2026, 11, 16))).toBe('Mié, 16 dic')
  })

  it('enero se abrevia ene', () => {
    // 2027-01-01 es viernes.
    expect(shortDateLabel(new Date(2027, 0, 1))).toBe('Vie, 1 ene')
  })
})

describe('clampToleranceMin (tolerancia por checada)', () => {
  it('sin valor cae a la tolerancia por defecto (±3)', () => {
    expect(clampToleranceMin(undefined)).toBe(3)
    expect(clampToleranceMin(null)).toBe(3)
    expect(clampToleranceMin(Number.NaN)).toBe(3)
  })

  it('recorta a 0..30 y redondea', () => {
    expect(clampToleranceMin(0)).toBe(0)
    expect(clampToleranceMin(2)).toBe(2)
    expect(clampToleranceMin(-5)).toBe(0)
    expect(clampToleranceMin(45)).toBe(30)
    expect(clampToleranceMin(2.6)).toBe(3)
  })
})
