import { describe, expect, it } from 'vitest'
import { haversineMeters } from './checador'
import type { Base } from './checador'
import { APPROX_CENTRAL, APPROX_CUAUTEPEC } from './gps'
import {
  baseDeleteConfirmText,
  buildMapBases,
  groupBasesByName,
  resolveBaseRowCoord,
  routeBaseCoords,
  spreadDestinoApprox,
  validateBaseRename,
} from './mapBases'

function base(over: Partial<Base>): Base {
  return {
    id: 'base-1',
    route_id: 'route-1',
    name: 'CENTRAL',
    side: 'central',
    lat: null,
    lng: null,
    created_at: '',
    ...over,
  }
}

describe('groupBasesByName', () => {
  it('CENTRAL es un solo marcador aunque cada ruta tenga su fila', () => {
    const rows = ['route-1', 'route-2', 'route-3', 'route-4'].map((route_id, i) =>
      base({ id: `b-${i}`, route_id }),
    )
    const groups = groupBasesByName(rows)
    expect(groups).toHaveLength(1)
    expect(groups[0].name).toBe('CENTRAL')
    expect(groups[0].baseIds).toHaveLength(4)
    expect(groups[0].routeIds).toHaveLength(4)
    expect(groups[0].side).toBe('central')
  })

  it('nombres con distinto mayúsculas/minúsculas y espacios se agrupan', () => {
    const rows = [
      base({ id: 'b-1', name: 'CENTRAL' }),
      base({ id: 'b-2', name: 'Central', route_id: 'route-2' }),
      base({ id: 'b-3', name: ' central ', route_id: 'route-3' }),
    ]
    const groups = groupBasesByName(rows)
    expect(groups).toHaveLength(1)
    expect(groups[0].baseIds).toHaveLength(3)
  })

  it('la coordenada guardada gana a la aproximada', () => {
    const rows = [
      base({ id: 'b-1', lat: null, lng: null }),
      base({ id: 'b-2', lat: 20.09, lng: -98.36, route_id: 'route-2' }),
    ]
    const groups = groupBasesByName(rows)
    expect(groups[0].lat).toBe(20.09)
    expect(groups[0].lng).toBe(-98.36)
    expect(groups[0].approximate).toBe(false)
  })

  it('sin coordenadas guardadas: CENTRAL en su aproximada', () => {
    const groups = groupBasesByName([base({})])
    expect(groups[0].lat).toBe(APPROX_CENTRAL.lat)
    expect(groups[0].lng).toBe(APPROX_CENTRAL.lng)
    expect(groups[0].approximate).toBe(true)
  })

  it('los destinos aproximados no se enciman: cada uno en su punto', () => {
    const rows = [
      base({ id: 'b-c', name: 'CUAUTEPEC', side: 'destino' }),
      base({ id: 'b-p', name: 'PEDREGAL', side: 'destino', route_id: 'route-2' }),
      base({ id: 'b-r', name: 'RINCONES', side: 'destino', route_id: 'route-3' }),
      base({ id: 'b-j', name: 'JALTEPEC', side: 'destino', route_id: 'route-4' }),
    ]
    const groups = groupBasesByName(rows)
    expect(groups).toHaveLength(4)
    // CUAUTEPEC no se mueve: es el punto real que dio Cesar.
    const cuautepec = groups.find((g) => g.name === 'CUAUTEPEC')
    expect(cuautepec?.lat).toBe(APPROX_CUAUTEPEC.lat)
    expect(cuautepec?.lng).toBe(APPROX_CUAUTEPEC.lng)
    // Los demás están cerca del final del corredor pero separados
    // entre sí (si no, no se podrían agarrar por separado en el mapa).
    const others = groups.filter((g) => g.name !== 'CUAUTEPEC')
    for (const g of others) {
      const d = haversineMeters(g.lat, g.lng, APPROX_CUAUTEPEC.lat, APPROX_CUAUTEPEC.lng)
      expect(d).toBeGreaterThan(200)
      expect(d).toBeLessThan(500)
      expect(g.approximate).toBe(true)
    }
    for (let i = 0; i < others.length; i++) {
      for (let j = i + 1; j < others.length; j++) {
        const d = haversineMeters(others[i].lat, others[i].lng, others[j].lat, others[j].lng)
        expect(d).toBeGreaterThan(100)
      }
    }
  })

  it('una base guardada no se desplaza', () => {
    const rows = [base({ name: 'PEDREGAL', side: 'destino', lat: 20.05, lng: -98.33 })]
    const groups = groupBasesByName(rows)
    expect(groups[0].lat).toBe(20.05)
    expect(groups[0].lng).toBe(-98.33)
    expect(groups[0].approximate).toBe(false)
  })
})

describe('spreadDestinoApprox', () => {
  it('CUAUTEPEC no se mueve; el desplazamiento depende solo del nombre', () => {
    expect(spreadDestinoApprox('CUAUTEPEC', APPROX_CUAUTEPEC)).toEqual(APPROX_CUAUTEPEC)
    const a = spreadDestinoApprox('PEDREGAL', APPROX_CUAUTEPEC)
    const b = spreadDestinoApprox('PEDREGAL', APPROX_CUAUTEPEC)
    expect(a).toEqual(b)
    expect(a).not.toEqual(APPROX_CUAUTEPEC)
  })
})

describe('resolveBaseRowCoord', () => {
  it('usa la guardada cuando existe; si no, la aproximada', () => {
    expect(resolveBaseRowCoord(base({ lat: 20.09, lng: -98.36 }))).toEqual({
      lat: 20.09,
      lng: -98.36,
      approximate: false,
    })
    expect(resolveBaseRowCoord(base({}))).toEqual({
      ...APPROX_CENTRAL,
      approximate: true,
    })
  })
})

describe('routeBaseCoords', () => {
  it('una base por lado, con respaldo aproximado si falta un lado', () => {
    const rows = [base({ id: 'b-1', route_id: 'route-1' })]
    const coords = routeBaseCoords(rows, 'route-1', 'CUAUTEPEC')
    expect(coords).toHaveLength(2)
    const central = coords.find((c) => c.side === 'central')
    expect(central?.lat).toBe(APPROX_CENTRAL.lat)
    const destino = coords.find((c) => c.side === 'destino')
    expect(destino?.name).toBe('CUAUTEPEC')
    expect(destino?.lat).toBe(APPROX_CUAUTEPEC.lat)
    expect(destino?.baseId).toBe('')
  })

  it('sin filas: CENTRAL + destino aproximado (separado si no es Cuautepec)', () => {
    const coords = routeBaseCoords([], 'route-9', 'PEDREGAL')
    expect(coords).toHaveLength(2)
    expect(coords.find((c) => c.side === 'central')?.name).toBe('CENTRAL')
    const destino = coords.find((c) => c.side === 'destino')
    expect(destino?.name).toBe('PEDREGAL')
    const d = haversineMeters(destino!.lat, destino!.lng, APPROX_CUAUTEPEC.lat, APPROX_CUAUTEPEC.lng)
    expect(d).toBeGreaterThan(200)
  })
})

describe('radio de geocerca por base (migración 0007)', () => {
  it('el grupo lleva el radius_m de sus filas; sin él, 100', () => {
    expect(groupBasesByName([base({ radius_m: 30 })])[0].radiusM).toBe(30)
    expect(groupBasesByName([base({})])[0].radiusM).toBe(100)
  })

  it('routeBaseCoords lleva el radio de cada base y 100 en el respaldo', () => {
    const coords = routeBaseCoords([base({ radius_m: 50 })], 'route-1', 'CUAUTEPEC')
    expect(coords.find((c) => c.side === 'central')?.radiusM).toBe(50)
    expect(coords.find((c) => c.side === 'destino')?.radiusM).toBe(100)
  })
})

describe('buildMapBases (marcadores del Tablero)', () => {
  it('con filas guardadas agrupa por nombre', () => {
    const list = buildMapBases([base({ lat: 20.09, lng: -98.36 })], [], null)
    expect(list).toHaveLength(1)
    expect(list[0].name).toBe('CENTRAL')
    expect(list[0].approximate).toBe(false)
  })

  it('sin filas: CENTRAL + destinos aproximados de las rutas con rol', () => {
    const list = buildMapBases([], ['CUAUTEPEC', 'CUAUTEPEC', 'PEDREGAL'], null)
    expect(list.map((b) => b.name).sort()).toEqual(['CENTRAL', 'CUAUTEPEC', 'PEDREGAL'])
    expect(list.every((b) => b.approximate)).toBe(true)
  })

  it('el borrador de edición mueve solo esa base en pantalla', () => {
    const rows = [
      base({ id: 'b-1', lat: 20.09, lng: -98.36 }),
      base({ id: 'b-2', name: 'CUAUTEPEC', side: 'destino', lat: 20.05, lng: -98.33 }),
    ]
    const list = buildMapBases(rows, [], { name: 'CENTRAL', lat: 20.1, lng: -98.4 })
    expect(list.find((b) => b.name === 'CENTRAL')).toMatchObject({ lat: 20.1, lng: -98.4 })
    expect(list.find((b) => b.name === 'CUAUTEPEC')).toMatchObject({ lat: 20.05, lng: -98.33 })
  })
})

describe('validateBaseRename', () => {
  const existing = ['CENTRAL', 'CUAUTEPEC', 'PEDREGAL']

  it('nombre vacío o de puros espacios no se guarda', () => {
    expect(validateBaseRename('CENTRAL', '', existing)).toEqual({
      ok: false,
      error: 'Escribe el nombre de la base',
    })
    expect(validateBaseRename('CENTRAL', '   ', existing).ok).toBe(false)
  })

  it('el mismo nombre es válido (sin renombrar)', () => {
    expect(validateBaseRename('CENTRAL', 'CENTRAL', existing)).toEqual({
      ok: true,
      name: 'CENTRAL',
    })
  })

  it('el mismo nombre con otra escritura es válido y guarda la nueva', () => {
    expect(validateBaseRename('CENTRAL', '  Central  ', existing)).toEqual({
      ok: true,
      name: 'Central',
    })
  })

  it('un nombre de otra base se rechaza para no fusionar lugares', () => {
    expect(validateBaseRename('CENTRAL', 'CUAUTEPEC', existing)).toEqual({
      ok: false,
      error: 'Ya existe una base con ese nombre',
    })
    expect(validateBaseRename('CENTRAL', ' pedregal ', existing).ok).toBe(false)
  })

  it('un nombre nuevo libre es válido y se limpia', () => {
    expect(validateBaseRename('CENTRAL', '  Base Central  ', existing)).toEqual({
      ok: true,
      name: 'Base Central',
    })
  })
})

describe('baseDeleteConfirmText', () => {
  it('base en una sola ruta: confirmación simple', () => {
    expect(baseDeleteConfirmText('PEDREGAL', 1)).toBe(
      '¿Eliminar la base PEDREGAL? Se elimina del mapa.',
    )
  })

  it('CENTRAL en las 4 rutas: avisa que se elimina de todas', () => {
    expect(baseDeleteConfirmText('CENTRAL', 4)).toBe(
      '¿Eliminar la base CENTRAL? La base CENTRAL está en 4 rutas y se elimina de todas.',
    )
  })
})
