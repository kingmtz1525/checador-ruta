// Menú lateral (drawer): qué secciones ve cada nivel y cuál está
// activa. Puro y sin React, para poder probarlo.
//
// Por ahora solo "Tablero" está vivo: las demás secciones del dueño se
// muestran deshabilitadas con la pastilla "Próximamente" y se activan
// cambiando su flag (disabled: false y su ruta en `to`) cuando cada
// apartado quede ajustado, uno por uno. Jefe y checador ven solo el
// Tablero, como hasta hoy.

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

/** Secciones futuras del dueño, en el orden en que se irán abriendo. */
const FUTURE_OWNER_ITEMS: NavItem[] = [
  { to: null, label: 'Rutas y Bases', icon: 'rutas', disabled: true, tag: 'Próximamente' },
  { to: null, label: 'Unidades', icon: 'unidades', disabled: true, tag: 'Próximamente' },
  { to: null, label: 'Choferes', icon: 'choferes', disabled: true, tag: 'Próximamente' },
  { to: null, label: 'Historial de Checadas', icon: 'historial', disabled: true, tag: 'Próximamente' },
]

export function navFor(level: UserLevel): NavItem[] {
  if (level === 'dueno') return [TABLERO, ...FUTURE_OWNER_ITEMS]
  return [TABLERO]
}

/** ¿La sección es la que se está viendo? La raíz "/" cae en el
 *  Tablero, así que también lo marca activo. Una sección futura
 *  (deshabilitada o sin ruta) nunca está activa. */
export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.disabled || item.to === null) return false
  if (pathname === item.to) return true
  return item.to === '/tablero' && pathname === '/'
}
