import { describe, expect, it } from 'vitest'
import { isNavItemActive, navFor } from './navMenu'

describe('navFor', () => {
  it('el dueño ve Tablero activo y las 4 secciones futuras deshabilitadas', () => {
    const nav = navFor('dueno')
    expect(nav.map((i) => i.label)).toEqual([
      'Tablero',
      'Rutas y Bases',
      'Unidades',
      'Choferes',
      'Historial de Checadas',
    ])
    expect(nav[0]).toMatchObject({ to: '/tablero', disabled: false })
    for (const item of nav.slice(1)) {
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
  const [tablero, rutas] = navFor('dueno')

  it('Tablero activo en /tablero y en la raíz', () => {
    expect(isNavItemActive(tablero, '/tablero')).toBe(true)
    expect(isNavItemActive(tablero, '/')).toBe(true)
  })

  it('Tablero no activo en otra ruta', () => {
    expect(isNavItemActive(tablero, '/roles')).toBe(false)
    expect(isNavItemActive(tablero, '/rutas')).toBe(false)
  })

  it('una sección futura nunca está activa', () => {
    expect(isNavItemActive(rutas, '/rutas')).toBe(false)
    expect(isNavItemActive(rutas, '/tablero')).toBe(false)
  })
})
