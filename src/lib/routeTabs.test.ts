import { describe, expect, it } from 'vitest'
import {
  nextRouteId,
  orderRouteTabs,
  resolveActiveRouteId,
  resolveLastRouteId,
  routePathStatusLabel,
} from './routeTabs'
import type { Route } from './checador'

function route(id: string, name: string): Route {
  return { id, user_id: 'u1', name, description: '', format: 'vueltas', created_at: '' }
}

const routes = [
  route('r1', 'CUAUTEPEC'),
  route('r2', 'PEDREGAL'),
  route('r3', 'RINCONES'),
]

describe('resolveActiveRouteId (pestaña activa de Roles)', () => {
  it('sin selección, la activa es la primera de la lista', () => {
    expect(resolveActiveRouteId(routes, '')).toBe('r1')
  })

  it('la selección se mantiene mientras la ruta siga en la lista', () => {
    expect(resolveActiveRouteId(routes, 'r3')).toBe('r3')
  })

  it('si la ruta seleccionada ya no está visible, vuelve a la primera', () => {
    expect(resolveActiveRouteId(routes, 'r9')).toBe('r1')
  })

  it('sin rutas visibles no hay activa', () => {
    expect(resolveActiveRouteId([], '')).toBe('')
    expect(resolveActiveRouteId([], 'r1')).toBe('')
  })
})

describe('nextRouteId (avanzar de pestaña)', () => {
  it('avanza a la siguiente en orden', () => {
    expect(nextRouteId(routes, 'r1')).toBe('r2')
    expect(nextRouteId(routes, 'r2')).toBe('r3')
  })

  it('desde la última vuelve a la primera (circular)', () => {
    expect(nextRouteId(routes, 'r3')).toBe('r1')
  })

  it('sin selección o con una desconocida, va a la primera', () => {
    expect(nextRouteId(routes, '')).toBe('r1')
    expect(nextRouteId(routes, 'r9')).toBe('r1')
  })

  it('sin rutas no hay siguiente', () => {
    expect(nextRouteId([], 'r1')).toBe('')
  })
})

describe('orderRouteTabs', () => {
  it('ordena en el orden canónico de la hoja', () => {
    const routes = [
      route('r4', 'JALTEPEC'),
      route('r2', 'PEDREGAL'),
      route('r3', 'RINCONES'),
      route('r1', 'CUAUTEPEC'),
    ]
    expect(orderRouteTabs(routes).map((r) => r.name)).toEqual([
      'CUAUTEPEC',
      'PEDREGAL',
      'RINCONES',
      'JALTEPEC',
    ])
  })
  it('deja las rutas nuevas después, por nombre, sin mutar la lista', () => {
    const routes = [route('r9', 'ZAPOTITLÁN'), route('r1', 'CUAUTEPEC'), route('r8', 'ACAXOCHITLÁN')]
    const sorted = orderRouteTabs(routes)
    expect(sorted.map((r) => r.name)).toEqual(['CUAUTEPEC', 'ACAXOCHITLÁN', 'ZAPOTITLÁN'])
    expect(routes[0].name).toBe('ZAPOTITLÁN')
  })
})

describe('resolveLastRouteId (última ruta usada en el Tablero)', () => {
  const unordered = [
    route('r4', 'JALTEPEC'),
    route('r2', 'PEDREGAL'),
    route('r1', 'CUAUTEPEC'),
  ]

  it('sin guardada, preselecciona la primera en orden canónico', () => {
    expect(resolveLastRouteId(null, unordered)).toBe('r1')
    expect(resolveLastRouteId(undefined, unordered)).toBe('r1')
    expect(resolveLastRouteId('', unordered)).toBe('r1')
  })

  it('la guardada se respeta mientras la ruta exista', () => {
    expect(resolveLastRouteId('r2', unordered)).toBe('r2')
    expect(resolveLastRouteId('r4', unordered)).toBe('r4')
  })

  it('guardada de una ruta que ya no existe: vuelve a la primera', () => {
    expect(resolveLastRouteId('r9', unordered)).toBe('r1')
  })

  it('sin rutas no hay preselección', () => {
    expect(resolveLastRouteId('r1', [])).toBe('')
    expect(resolveLastRouteId(null, [])).toBe('')
  })
})

describe('routePathStatusLabel (picker de Trazar ruta)', () => {
  it('sin puntos: sin recorrido', () => {
    expect(routePathStatusLabel(0)).toBe('sin recorrido')
  })

  it('un punto y varios puntos', () => {
    expect(routePathStatusLabel(1)).toBe('1 punto')
    expect(routePathStatusLabel(12)).toBe('12 puntos')
  })
})
