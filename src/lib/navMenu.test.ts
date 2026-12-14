import { describe, expect, it } from 'vitest'
import { isNavItemActive, navFor } from './navMenu'

describe('navFor', () => {
  it('el dueño ve Tablero, Unidades y Choferes vivos y 2 secciones futuras', () => {
    const nav = navFor('dueno')
    expect(nav.map((i) => i.label)).toEqual([
      'Tablero',
      'Unidades',
      'Choferes',
      'Rutas y Bases',
      'Historial de Checadas',
    ])
    expect(nav[0]).toMatchObject({ to: '/tablero', disabled: false })
    expect(nav[1]).toMatchObject({ to: '/unidades', disabled: false })
    expect(nav[2]).toMatchObject({ to: '/choferes', disabled: false })
    for (const item of nav.slice(3)) {
      expect(item.disabled).toBe(true)
      expect(item.to).toBeNull()
      expect(item.tag).toBe('Próximamente')
    }
  })

  it('jefe y checador ven solo el Tablero', () => {
    for (const level of ['jefe', 'checador'] as const) {
      const nav = navFor(level)
      expect(nav).toHaveLength(1)
      expect(nav[0]).toMatchObject({ to: '/tablero', label: 'Tablero', disabled: false })
    }
  })
})

describe('isNavItemActive', () => {
  const [tablero, unidades, choferes, rutas] = navFor('dueno')

  it('Tablero activo en /tablero y en la raíz', () => {
    expect(isNavItemActive(tablero, '/tablero')).toBe(true)
    expect(isNavItemActive(tablero, '/')).toBe(true)
  })

  it('Tablero no activo en otra ruta', () => {
    expect(isNavItemActive(tablero, '/roles')).toBe(false)
    expect(isNavItemActive(tablero, '/unidades')).toBe(false)
  })

  it('Unidades activo en su lista y en el detalle /unidades/:id', () => {
    expect(isNavItemActive(unidades, '/unidades')).toBe(true)
    expect(isNavItemActive(unidades, '/unidades/abc-123')).toBe(true)
    expect(isNavItemActive(unidades, '/unidades-datos')).toBe(false)
    expect(isNavItemActive(unidades, '/choferes')).toBe(false)
  })

  it('Choferes activo solo en /choferes', () => {
    expect(isNavItemActive(choferes, '/choferes')).toBe(true)
    expect(isNavItemActive(choferes, '/unidades')).toBe(false)
  })

  it('una sección futura nunca está activa', () => {
    expect(isNavItemActive(rutas, '/rutas')).toBe(false)
    expect(isNavItemActive(rutas, '/tablero')).toBe(false)
  })
})
