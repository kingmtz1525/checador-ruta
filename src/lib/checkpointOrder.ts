// Orden de las checadas dentro de su ruta y sentido: el número que se
// ve en el círculo del mapa y el selector "Orden en la ruta" de los
// sheets ("#2 — después de BRAVO"). Puro y sin Supabase.
//
// La migración 0007 numeró las checadas existentes 1..n por ruta y
// sentido; estas funciones mantienen esa numeración al insertar una
// checada nueva en una posición o al mover una existente: la secuencia
// final siempre queda 1..n sin huecos ni repetidos.

/** Lo mínimo de una checada para ordenarla. */
export interface OrderedCheckpoint {
  id: string
  name: string
  order_index: number
  created_at?: string
}

/** Asignación de orden para una fila existente. */
export interface OrderAssignment {
  id: string
  orderIndex: number
}

/** Checadas en orden de recorrido: por order_index y, en empate (datos
 *  viejos), por fecha de creación y nombre, para que el orden sea
 *  estable. No muta la lista. */
export function sortCheckpoints<T extends OrderedCheckpoint>(list: T[]): T[] {
  return [...list].sort(
    (a, b) =>
      a.order_index - b.order_index ||
      (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
      a.name.localeCompare(b.name),
  )
}

/** Posición (1..n) de una checada en su lista ruta+sentido, o 0 si no
 *  está en la lista. */
export function checkpointPosition(list: OrderedCheckpoint[], id: string): number {
  const idx = sortCheckpoints(list).findIndex((c) => c.id === id)
  return idx === -1 ? 0 : idx + 1
}

/** Opciones del selector "Orden en la ruta": "#k — después de X", con
 *  k de 1 a n+1 sobre la lista SIN la checada que se está creando o
 *  editando (`excludeId`). X es la base de origen cuando k = 1
 *  (CENTRAL en salida, la base destino en retorno) y el nombre de la
 *  checada anterior en los demás casos. */
export function checkpointOrderOptions(
  list: OrderedCheckpoint[],
  originName: string,
  excludeId?: string,
): { order: number; label: string }[] {
  const sorted = sortCheckpoints(list.filter((c) => c.id !== excludeId))
  const out: { order: number; label: string }[] = []
  for (let k = 1; k <= sorted.length + 1; k++) {
    const after = k === 1 ? originName : sorted[k - 2].name
    out.push({ order: k, label: `#${k} — después de ${after}` })
  }
  return out
}

/** Renumeración al insertar una checada nueva en la posición
 *  `insertOrder` (1..n+1): las existentes desde esa posición se
 *  desplazan +1. Devuelve la asignación 1..n de TODAS las existentes
 *  (quien guarda actualiza solo las que cambian). */
export function insertionRenumber(
  list: OrderedCheckpoint[],
  insertOrder: number,
): OrderAssignment[] {
  const sorted = sortCheckpoints(list)
  const at = Math.min(Math.max(1, insertOrder), sorted.length + 1)
  return sorted.map((c, i) => ({
    id: c.id,
    orderIndex: i + 1 < at ? i + 1 : i + 2,
  }))
}

/** Renumeración al mover una checada existente a la posición
 *  `targetOrder` (1..n): se saca de la secuencia y se inserta ahí; la
 *  secuencia final queda 1..n. Devuelve la asignación de todas. */
export function moveRenumber(
  list: OrderedCheckpoint[],
  movingId: string,
  targetOrder: number,
): OrderAssignment[] {
  const sorted = sortCheckpoints(list)
  const from = sorted.findIndex((c) => c.id === movingId)
  if (from === -1) return sorted.map((c, i) => ({ id: c.id, orderIndex: i + 1 }))
  const [moving] = sorted.splice(from, 1)
  const at = Math.min(Math.max(1, targetOrder), sorted.length + 1)
  sorted.splice(at - 1, 0, moving)
  return sorted.map((c, i) => ({ id: c.id, orderIndex: i + 1 }))
}

/** Solo las asignaciones que cambian respecto al order_index actual
 *  (para no pegar a la base de datos con filas que ya están bien). */
export function changedAssignments(
  list: OrderedCheckpoint[],
  assignments: OrderAssignment[],
): OrderAssignment[] {
  const current = new Map(list.map((c) => [c.id, c.order_index]))
  return assignments.filter((a) => current.get(a.id) !== a.orderIndex)
}
