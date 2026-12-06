// Lógica pura de las pestañas de ruta estilo Excel (Roles): la ruta
// activa es la seleccionada mientras siga en la lista; si no hay
// selección (o la ruta ya no está visible), la primera de la lista.
// Los nombres vienen de fetchRoutes, nunca hardcodeados aquí; solo el
// ORDEN es canónico (el de la hoja: Cuautepec, Pedregal, Rincones,
// Jaltepec) y las rutas nuevas van después, por nombre.
import type { Route } from './checador'

/** Orden canónico de las pestañas (el de la hoja de Cesar). */
const CANONICAL_ROUTE_ORDER = ['CUAUTEPEC', 'PEDREGAL', 'RINCONES', 'JALTEPEC']

/** Rutas ordenadas para las pestañas: primero las canónicas en su
 *  orden, luego cualquier otra por nombre. No muta la lista. */
export function orderRouteTabs(routes: Route[]): Route[] {
  const rank = (name: string): number => {
    const i = CANONICAL_ROUTE_ORDER.indexOf(name.trim().toUpperCase())
    return i === -1 ? CANONICAL_ROUTE_ORDER.length : i
  }
  return [...routes].sort(
    (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name),
  )
}

/** Id de la ruta activa: la seleccionada si sigue en la lista; si no,
 *  la primera. '' cuando no hay rutas visibles. */
export function resolveActiveRouteId(routes: Route[], selectedId: string): string {
  if (selectedId && routes.some((r) => r.id === selectedId)) return selectedId
  return routes[0]?.id ?? ''
}

/** Siguiente ruta de la lista (circular): para avanzar de pestaña sin
 *  volver a la lista. '' cuando no hay rutas visibles. */
export function nextRouteId(routes: Route[], currentId: string): string {
  if (routes.length === 0) return ''
  const i = routes.findIndex((r) => r.id === currentId)
  return routes[(i + 1) % routes.length].id
}
