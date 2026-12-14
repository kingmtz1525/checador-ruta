// Menú lateral (drawer): qué secciones ve cada nivel y cuál está
// activa. Puro y sin React, para poder probarlo.
//
// El dueño ve Tablero, Unidades y Choferes vivos, y las secciones que
// faltan deshabilitadas con la pastilla "Próximamente" (se activan
// cambiando su flag cuando cada apartado quede ajustado, uno por
// uno). Jefe y checador ven solo el Tablero, como hasta hoy.

import type { UserLevel } from './checador'

export type NavIconName = 'tablero' | 'rutas' | 'unidades' | 'choferes' | 'historial'

export interface NavItem {
  /** Ruta de la sección; null mientras la sección no exista todavía. */
  to: string | null
  label: string
  icon: NavIconName
  /** Sección futura: se ve en gris, no se puede tocar. */
  disabled: boolean
  /** Pastilla sutil junto a la etiqueta, p. ej. "Próximamente". */
  tag?: string
}

const TABLERO: NavItem = { to: '/tablero', label: 'Tablero', icon: 'tablero', disabled: false }

/** Secciones del dueño, en el orden del menú. */
const OWNER_ITEMS: NavItem[] = [
  TABLERO,
  { to: '/unidades', label: 'Unidades', icon: 'unidades', disabled: false },
  { to: '/choferes', label: 'Choferes', icon: 'choferes', disabled: false },
  { to: null, label: 'Rutas y Bases', icon: 'rutas', disabled: true, tag: 'Próximamente' },
  { to: null, label: 'Historial de Checadas', icon: 'historial', disabled: true, tag: 'Próximamente' },
]

export function navFor(level: UserLevel): NavItem[] {
  if (level === 'dueno') return OWNER_ITEMS
  return [TABLERO]
}

/** ¿La sección es la que se está viendo? La raíz "/" cae en el
 *  Tablero, así que también lo marca activo. Una subruta marca su
 *  sección (el detalle /unidades/:id marca "Unidades"). Una sección
 *  futura (deshabilitada o sin ruta) nunca está activa. */
export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.disabled || item.to === null) return false
  if (pathname === item.to) return true
  if (pathname.startsWith(`${item.to}/`)) return true
  return item.to === '/tablero' && pathname === '/'
}
