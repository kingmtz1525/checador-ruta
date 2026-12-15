// Estado de interfaz del Tablero compacto: UN solo estado activo a la
// vez. O hay un modo de mapa activo (+ Base / + Checada / Trazar ruta)
// o hay UN panel emergente (bottom sheet) abierto, o nada (estado
// limpio). Los sheets nacen ocultos y se abren de uno en uno al tocar
// el mapa (o un marcador); cerrar/guardar/cancelar vuelve al estado
// limpio. Puro y sin React, para poder probarlo.

import type { LatLng } from './gps'

/** Modo de mapa activo: agregar base, agregar checada o trazar el
 *  recorrido. 'none' = estado limpio. */
export type TableroMode = 'none' | 'add-base' | 'add-checkpoint' | 'trace'

/** Panel emergente abierto (uno a la vez; null = ninguno). */
export type TableroSheet =
  | { kind: 'nueva-base'; point: LatLng }
  | { kind: 'nueva-checada'; point: LatLng }
  | { kind: 'editar-base'; name: string }
  | { kind: 'editar-checada'; checkpointId: string }
  /** Elegir qué ruta trazar (el mapa ya no lleva selector de ruta). */
  | { kind: 'elegir-ruta-trazo' }

export interface TableroUiState {
  mode: TableroMode
  sheet: TableroSheet | null
}

/** Estado limpio: sin modo y sin sheet. */
export const IDLE_TABLERO: TableroUiState = { mode: 'none', sheet: null }

/** Tocar un botón de acción: activa su modo (y cierra cualquier sheet);
 *  tocar el botón del modo ya activo lo cancela y vuelve al estado
 *  limpio. */
export function toggleTableroMode(
  state: TableroUiState,
  mode: Exclude<TableroMode, 'none'>,
): TableroUiState {
  if (state.mode === mode) return IDLE_TABLERO
  return { mode, sheet: null }
}

/** Cancelar el modo activo (banner "Cancelar"): estado limpio. */
export function cancelTableroMode(_state: TableroUiState): TableroUiState {
  return IDLE_TABLERO
}

/** Abrir un sheet: apaga el modo (el sheet es el único estado activo). */
export function openTableroSheet(
  _state: TableroUiState,
  sheet: TableroSheet,
): TableroUiState {
  return { mode: 'none', sheet }
}

/** Cerrar el sheet (X, guardar o cancelar): estado limpio. */
export function closeTableroSheet(_state: TableroUiState): TableroUiState {
  return IDLE_TABLERO
}

/** Elegir la ruta en el picker de trazo: cierra el sheet y entra al
 *  modo trazo de esa ruta (la ruta elegida la guarda Home). */
export function chooseTraceRoute(_state: TableroUiState): TableroUiState {
  return { mode: 'trace', sheet: null }
}

/** ¿Se puede abrir un sheet de edición tocando un marcador? Solo en
 *  estado limpio: con un modo activo o un sheet abierto, tocar
 *  marcadores no abre otro sheet. */
export function canOpenEditSheet(state: TableroUiState): boolean {
  return state.mode === 'none' && state.sheet === null
}
