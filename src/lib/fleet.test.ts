import { describe, expect, it } from 'vitest'
import type { Driver, DriverChange, Unit } from './checador'
import {
  alertSummary,
  dayMonthLabel,
  docStatus,
  driverChangeLabel,
  driverContextsLabel,
  driverDeleteConfirmText,
  driverRouteIds,
  driverUnits,
  driversOfRoute,
  expiryLabel,
  filterUnits,
  formatPhone,
  isValidPhone,
  matchesSearch,
  normalizeSearch,
  phoneDigits,
  substituteLabel,
  telHref,
  unassignedDrivers,
  unitDeleteConfirmText,
  unitDocAlerts,
  unitsOfRoute,
} from './fleet'

// Hoy fijo para los límites del semáforo: 14 dic 2026.
const TODAY = new Date(2026, 11, 14)

function driver(partial: Partial<Driver>): Driver {
  return {
    id: 'd1',
    user_id: 'u1',
    name: 'Juan Pérez',
    phone: '7711234567',
    license: '',
    status: 'activo',
    license_type: 'Tipo A',
    license_expiry: null,
    has_tarjeton: false,
    tarjeton_folio: '',
    tarjeton_expiry: null,
    created_at: '2026-01-01T00:00:00Z',
    ...partial,
  }
}

function unit(partial: Partial<Unit>): Unit {
  return {
    id: 'un1',
    user_id: 'u1',
    unit_number: 'ECO-04',
    plates: 'ABC-123-D',
    brand: 'Nissan',
    model_year: 2020,
    status: 'activa',
    driver_id: null,
    notes: '',
    route_id: null,
    model: 'Urvan',
    substitute_driver_id: null,
    substitute_since: null,
    concession_number: '',
    concession_expiry: null,
    insurance_policy: '',
    insurance_expiry: null,
    circulation_expiry: null,
    created_at: '2026-01-01T00:00:00Z',
    ...partial,
  }
}

describe('docStatus (semáforo de vigencia)', () => {
  it('sin fecha es gris', () => {
    expect(docStatus(null, TODAY)).toEqual({ status: 'sin_fecha', daysLeft: null })
    expect(docStatus(undefined, TODAY).status).toBe('sin_fecha')
    expect(docStatus('', TODAY).status).toBe('sin_fecha')
  })

  it('ayer ya venció (rojo)', () => {
    expect(docStatus('2026-12-13', TODAY)).toEqual({ status: 'vencido', daysLeft: -1 })
  })

  it('vence hoy es por vencer (amarillo)', () => {
    expect(docStatus('2026-12-14', TODAY)).toEqual({ status: 'por_vencer', daysLeft: 0 })
  })

  it('a +30 días sigue por vencer', () => {
    expect(docStatus('2027-01-13', TODAY)).toEqual({ status: 'por_vencer', daysLeft: 30 })
  })

  it('a +31 días ya es vigente (verde)', () => {
    expect(docStatus('2027-01-14', TODAY)).toEqual({ status: 'vigente', daysLeft: 31 })
  })
})

describe('expiryLabel', () => {
  it('sin fecha', () => {
    expect(expiryLabel(null, TODAY)).toBe('sin fecha')
  })

  it('vigente con fecha y días', () => {
    expect(expiryLabel('2027-03-12', TODAY)).toBe('vence 12 mar 2027 · en 88 días')
  })

  it('vence hoy y mañana', () => {
    expect(expiryLabel('2026-12-14', TODAY)).toContain('vence hoy')
    expect(expiryLabel('2026-12-15', TODAY)).toContain('vence mañana')
  })

  it('vencido hace días', () => {
    expect(expiryLabel('2026-12-11', TODAY)).toBe('venció el 11 dic 2026 · hace 3 días')
    expect(expiryLabel('2026-12-13', TODAY)).toContain('hace 1 día')
  })
})

describe('dayMonthLabel', () => {
  it('día y mes cortos', () => {
    expect(dayMonthLabel(new Date(2026, 11, 14))).toBe('14 dic')
    expect(dayMonthLabel(new Date(2027, 0, 3))).toBe('3 ene')
  })
})

describe('búsqueda sin acentos', () => {
  it('normalizeSearch quita acentos y mayúsculas', () => {
    expect(normalizeSearch('  José ÑANDÚ ')).toBe('jose nandu')
  })

  it('matchesSearch encuentra con o sin acentos', () => {
    expect(matchesSearch('jose', ['José Pérez', '771'])).toBe(true)
    expect(matchesSearch('PÉREZ', ['José Pérez'])).toBe(true)
    expect(matchesSearch('maria', ['José Pérez', null, undefined])).toBe(false)
    expect(matchesSearch('', ['lo que sea'])).toBe(true)
  })
})

describe('teléfono de 10 dígitos', () => {
  it('acepta formatos con espacios, guiones y +52', () => {
    expect(phoneDigits('771 123 4567')).toBe('7711234567')
    expect(phoneDigits('771-123-4567')).toBe('7711234567')
    expect(phoneDigits('+52 771 123 4567')).toBe('7711234567')
    expect(phoneDigits('(771) 123 4567')).toBe('7711234567')
  })

  it('rechaza números que no son de 10 dígitos', () => {
    expect(phoneDigits('12345')).toBeNull()
    expect(phoneDigits('77112345678')).toBeNull()
    expect(phoneDigits('')).toBeNull()
    expect(phoneDigits(null)).toBeNull()
  })

  it('isValidPhone: vacío es válido (opcional)', () => {
    expect(isValidPhone('')).toBe(true)
    expect(isValidPhone('   ')).toBe(true)
    expect(isValidPhone('7711234567')).toBe(true)
    expect(isValidPhone('771123')).toBe(false)
  })

  it('telHref y formatPhone', () => {
    expect(telHref('771 123 4567')).toBe('tel:+527711234567')
    expect(telHref('')).toBeNull()
    expect(telHref('123')).toBeNull()
    expect(formatPhone('7711234567')).toBe('771 123 4567')
    expect(formatPhone('')).toBe('')
  })
})

describe('unitDocAlerts', () => {
  it('sin documentos por vencer no hay alertas', () => {
    const u = unit({ insurance_expiry: '2027-06-01' })
    expect(unitDocAlerts(u, driver({ license_expiry: '2027-06-01' }), null, TODAY)).toEqual([])
  })

  it('sin fechas no alerta (gris no es alerta)', () => {
    expect(unitDocAlerts(unit({}), driver({}), null, TODAY)).toEqual([])
  })

  it('ordena por urgencia: primero el más vencido', () => {
    const u = unit({
      insurance_expiry: '2026-12-20', // por vencer en 6 días
      concession_expiry: '2026-11-01', // vencida hace 43 días
      circulation_expiry: '2026-12-01', // vencida hace 13 días
    })
    const alerts = unitDocAlerts(u, null, null, TODAY)
    expect(alerts.map((a) => a.label)).toEqual([
      'Concesión vencida',
      'Tarjeta de circulación vencida',
      'Seguro por vencer',
    ])
    expect(alertSummary(alerts)).toBe('Concesión vencida · +2 más')
  })

  it('incluye licencia y tarjetón del de planta y del suplente', () => {
    const planta = driver({
      id: 'p',
      license_expiry: '2026-12-10', // vencida
      has_tarjeton: true,
      tarjeton_expiry: '2027-01-01', // por vencer
    })
    const suplente = driver({
      id: 's',
      name: 'Pedro',
      license_expiry: '2026-12-25', // por vencer
      has_tarjeton: false,
      tarjeton_expiry: '2020-01-01', // sin tarjetón: no alerta aunque haya fecha vieja
    })
    const alerts = unitDocAlerts(unit({}), planta, suplente, TODAY)
    expect(alerts.map((a) => a.label)).toEqual([
      'Licencia vencida',
      'Licencia del suplente por vencer',
      'Tarjetón por vencer',
    ])
  })

  it('alertSummary con una sola alerta no agrega "+más"', () => {
    const alerts = unitDocAlerts(unit({ insurance_expiry: '2026-12-20' }), null, null, TODAY)
    expect(alertSummary(alerts)).toBe('Seguro por vencer')
    expect(alertSummary([])).toBeNull()
  })
})

describe('filterUnits', () => {
  const planta = driver({ id: 'p', name: 'José Pérez' })
  const suplente = driver({ id: 's', name: 'Pedro López' })
  const byId = new Map([
    [planta.id, planta],
    [suplente.id, suplente],
  ])
  const units = [
    unit({ id: 'a', unit_number: 'ECO-04', plates: 'ABC-123', driver_id: 'p' }),
    unit({ id: 'b', unit_number: 'ECO-05', plates: 'XYZ-987', status: 'taller', driver_id: 's' }),
    unit({
      id: 'c',
      unit_number: 'ECO-06',
      plates: 'MNO-456',
      status: 'fuera',
      insurance_expiry: '2026-12-20',
    }),
  ]

  it('todas / activas / taller', () => {
    expect(filterUnits(units, byId, 'todas', '', null, TODAY)).toHaveLength(3)
    expect(filterUnits(units, byId, 'activas', '', null, TODAY).map((u) => u.id)).toEqual(['a'])
    expect(filterUnits(units, byId, 'taller', '', null, TODAY).map((u) => u.id)).toEqual(['b'])
  })

  it('documentos por vencer deja solo las que tienen alerta', () => {
    expect(filterUnits(units, byId, 'documentos', '', null, TODAY).map((u) => u.id)).toEqual(['c'])
  })

  it('busca por número, placas y chofer sin acentos', () => {
    expect(filterUnits(units, byId, 'todas', 'eco-04', null, TODAY).map((u) => u.id)).toEqual(['a'])
    expect(filterUnits(units, byId, 'todas', 'abc', null, TODAY).map((u) => u.id)).toEqual(['a'])
    expect(filterUnits(units, byId, 'todas', 'jose', null, TODAY).map((u) => u.id)).toEqual(['a'])
    expect(filterUnits(units, byId, 'todas', 'pedro', null, TODAY).map((u) => u.id)).toEqual(['b'])
    expect(filterUnits(units, byId, 'todas', 'nadie', null, TODAY)).toEqual([])
  })
})

describe('substituteLabel', () => {
  it('suplente de hoy vs de antes', () => {
    const hoy = unit({ substitute_driver_id: 's', substitute_since: '2026-12-14' })
    expect(substituteLabel(hoy, 'Pedro', TODAY)).toBe('Suplente hoy: Pedro')
    const antes = unit({ substitute_driver_id: 's', substitute_since: '2026-12-10' })
    expect(substituteLabel(antes, 'Pedro', TODAY)).toBe('Suplente: Pedro')
  })

  it('sin suplente no hay etiqueta', () => {
    expect(substituteLabel(unit({}), 'Pedro', TODAY)).toBeNull()
    expect(substituteLabel(unit({ substitute_driver_id: 's' }), null, TODAY)).toBeNull()
  })
})

describe('driverChangeLabel', () => {
  const names = new Map([
    ['p', 'Pedro'],
    ['s', 'Juan'],
  ])
  function change(partial: Partial<DriverChange>): DriverChange {
    return {
      id: 'c1',
      user_id: 'u1',
      unit_id: 'un1',
      from_driver_id: null,
      to_driver_id: null,
      kind: 'suplente',
      created_at: '2026-12-14T12:00:00Z',
      ...partial,
    }
  }

  it('suplente que releva al de planta', () => {
    expect(
      driverChangeLabel(
        change({ kind: 'suplente', from_driver_id: 'p', to_driver_id: 's' }),
        names,
      ),
    ).toBe('Suplente: Juan relevó a Pedro')
  })

  it('cambio definitivo y regreso', () => {
    expect(
      driverChangeLabel(
        change({ kind: 'definitivo', from_driver_id: 'p', to_driver_id: 's' }),
        names,
      ),
    ).toBe('Cambio definitivo: Juan es el nuevo chofer de planta')
    expect(
      driverChangeLabel(
        change({ kind: 'regreso', from_driver_id: 's', to_driver_id: 'p' }),
        names,
      ),
    ).toBe('Regresó el de planta: Pedro')
  })

  it('nombres que ya no existen no rompen la frase', () => {
    expect(driverChangeLabel(change({ kind: 'definitivo' }), names)).toBe(
      'Cambio definitivo: sin chofer de planta',
    )
    expect(driverChangeLabel(change({ kind: 'suplente', to_driver_id: 'x' }), names)).toBe(
      'Suplente asignado',
    )
  })
})

describe('choferes y unidades por ruta', () => {
  // Juan: planta en CUAUTEPEC (ECO-04), suplente en PEDREGAL (ECO-07)
  // y suplente también en CUAUTEPEC (ECO-11). Pedro: planta en
  // PEDREGAL y en CUAUTEPEC. Luis: planta en una unidad sin ruta.
  // María: sin unidad.
  const juan = driver({ id: 'juan', name: 'Juan Pérez' })
  const pedro = driver({ id: 'pedro', name: 'Pedro López' })
  const luis = driver({ id: 'luis', name: 'Luis Díaz' })
  const maria = driver({ id: 'maria', name: 'María Ruiz' })
  const drivers = [juan, pedro, luis, maria]
  const units = [
    unit({ id: 'u1', unit_number: 'ECO-04', route_id: 'r-cua', driver_id: 'juan' }),
    unit({
      id: 'u2',
      unit_number: 'ECO-07',
      route_id: 'r-ped',
      driver_id: 'pedro',
      substitute_driver_id: 'juan',
    }),
    unit({ id: 'u3', unit_number: 'ECO-09', route_id: null, driver_id: 'luis' }),
    unit({
      id: 'u5',
      unit_number: 'ECO-11',
      route_id: 'r-cua',
      status: 'taller',
      driver_id: 'pedro',
      substitute_driver_id: 'juan',
    }),
  ]

  it('driverUnits: planta y suplente con su papel', () => {
    expect(driverUnits('juan', units).map((c) => `${c.unit.id}:${c.role}`)).toEqual([
      'u1:planta',
      'u2:suplente',
      'u5:suplente',
    ])
    expect(driverUnits('maria', units)).toEqual([])
  })

  it('driverRouteIds: rutas según sus unidades, sin repetir', () => {
    expect(driverRouteIds('juan', units)).toEqual(['r-cua', 'r-ped'])
    expect(driverRouteIds('pedro', units)).toEqual(['r-ped', 'r-cua'])
    // Unidad sin ruta: no mete a su chofer en ninguna ruta.
    expect(driverRouteIds('luis', units)).toEqual([])
    expect(driverRouteIds('maria', units)).toEqual([])
  })

  it('driversOfRoute: planta en una ruta y suplente en otra aparece en ambas', () => {
    const cua = driversOfRoute(drivers, units, 'r-cua')
    expect(cua.map((r) => r.driver.id)).toEqual(['juan', 'pedro'])
    // Juan tiene dos unidades en CUAUTEPEC: planta y suplente.
    expect(cua[0].contexts.map((c) => `${c.unit.unit_number}:${c.role}`)).toEqual([
      'ECO-04:planta',
      'ECO-11:suplente',
    ])
    expect(cua[1].contexts.map((c) => c.unit.id)).toEqual(['u5'])

    const ped = driversOfRoute(drivers, units, 'r-ped')
    expect(ped.map((r) => r.driver.id)).toEqual(['juan', 'pedro'])
    expect(ped[0].contexts[0].role).toBe('suplente')
    expect(ped[1].contexts[0].role).toBe('planta')

    // Luis (unidad sin ruta) y María (sin unidad) no salen en ninguna.
    expect(driversOfRoute(drivers, units, 'r-rin')).toEqual([])
  })

  it('unassignedDrivers: solo quien no tiene unidad', () => {
    expect(unassignedDrivers(drivers, units).map((d) => d.id)).toEqual(['maria'])
  })

  it('unitsOfRoute: solo las de la ruta', () => {
    expect(unitsOfRoute(units, 'r-cua').map((u) => u.id)).toEqual(['u1', 'u5'])
    expect(unitsOfRoute(units, 'r-ped').map((u) => u.id)).toEqual(['u2'])
    expect(unitsOfRoute(units, 'r-jal')).toEqual([])
  })

  it('driverContextsLabel: línea de contexto con unidad y papel', () => {
    const cua = driversOfRoute(drivers, units, 'r-cua')
    expect(driverContextsLabel(cua[0].contexts)).toBe(
      'ECO-04 · de planta, ECO-11 · suplente',
    )
    expect(driverContextsLabel(cua[1].contexts)).toBe('ECO-11 · de planta')
  })

  it('filterUnits combina ruta + estado + búsqueda', () => {
    const byId = new Map(drivers.map((d) => [d.id, d]))
    expect(filterUnits(units, byId, 'todas', '', 'r-cua', TODAY).map((u) => u.id)).toEqual([
      'u1',
      'u5',
    ])
    expect(filterUnits(units, byId, 'taller', '', 'r-cua', TODAY).map((u) => u.id)).toEqual([
      'u5',
    ])
    expect(filterUnits(units, byId, 'activas', '', 'r-cua', TODAY).map((u) => u.id)).toEqual([
      'u1',
    ])
    // La búsqueda no se sale de la ruta elegida.
    expect(filterUnits(units, byId, 'todas', 'eco-04', 'r-ped', TODAY)).toEqual([])
    expect(filterUnits(units, byId, 'todas', 'juan', 'r-ped', TODAY).map((u) => u.id)).toEqual([
      'u2',
    ])
    // Sin ruta elegida (null) salen todas, incluida la unidad sin ruta.
    expect(filterUnits(units, byId, 'todas', '', null, TODAY)).toHaveLength(4)
  })
})

describe('confirmaciones de borrado (editar unidad / chofer)', () => {
  it('eliminar unidad avisa que su historial se borra con ella', () => {
    expect(unitDeleteConfirmText(unit({ unit_number: 'ECO-04' }))).toBe(
      '¿Eliminar la unidad ECO-04? Se borra también su historial de cambios de chofer.',
    )
  })

  it('eliminar chofer sin asignaciones: confirmación simple', () => {
    expect(driverDeleteConfirmText(driver({ id: 'juan', name: 'Juan' }), [])).toBe(
      '¿Eliminar al chofer Juan? Esta acción no se puede deshacer.',
    )
  })

  it('eliminar chofer de planta avisa la unidad que queda sin planta', () => {
    const units = [unit({ id: 'u1', unit_number: 'ECO-04', driver_id: 'juan' })]
    expect(driverDeleteConfirmText(driver({ id: 'juan', name: 'Juan' }), units)).toBe(
      '¿Eliminar al chofer Juan? Está asignado a ECO-04; esa unidad quedará sin chofer de planta.',
    )
  })

  it('eliminar chofer suplente avisa que queda sin suplente', () => {
    const units = [
      unit({ id: 'u1', unit_number: 'ECO-07', substitute_driver_id: 'juan' }),
    ]
    expect(driverDeleteConfirmText(driver({ id: 'juan', name: 'Juan' }), units)).toBe(
      '¿Eliminar al chofer Juan? Está asignado a ECO-07; esa unidad quedará sin chofer suplente.',
    )
  })

  it('planta en una y suplente en otra: avisa ambas unidades', () => {
    const units = [
      unit({ id: 'u1', unit_number: 'ECO-04', driver_id: 'juan' }),
      unit({ id: 'u2', unit_number: 'ECO-07', substitute_driver_id: 'juan' }),
    ]
    const text = driverDeleteConfirmText(driver({ id: 'juan', name: 'Juan' }), units)
    expect(text).toContain('ECO-04; esa unidad quedará sin chofer de planta.')
    expect(text).toContain('ECO-07; esa unidad quedará sin chofer suplente.')
  })
})
