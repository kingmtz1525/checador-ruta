// Edición de bases en el mapa: las bases NO se arrastran directo
// (se movían sin querer al desplazar el mapa con el dedo). El dueño
// toca una base, se abre el diálogo y elige Editar; solo entonces esa
// base es arrastrable, y el movimiento solo vive en pantalla hasta que
// toca Guardar. Puro y sin Supabase, para poder probarlo.

import type { LatLng } from './gps'

/** Estado de la edición de una base en el mapa. */
export type BaseEditState =
  | { status: 'idle' }
  /** Base tocada: el diálogo está abierto, sin arrastrar todavía. */
  | { status: 'selected'; name: string }
  /** Base en edición: arrastrable; `draft` es la posición en pantalla
   *  (aún sin guardar) y `saved` la guardada. */
  | { status: 'editing'; name: string; draft: LatLng; saved: LatLng }

export const IDLE_BASE_EDIT: BaseEditState = { status: 'idle' }

/** Tocar una base: abre su diálogo. Tocar otra cambia la selección
 *  (el borrador de la anterior se descarta). */
export function selectBase(_state: BaseEditState, name: string): BaseEditState {
  return { status: 'selected', name }
}

/** "Editar": solo desde una base seleccionada; el borrador nace en la
 *  posición guardada. Si ya se está editando esa misma base, no cambia. */
export function startBaseEditing(state: BaseEditState, saved: LatLng): BaseEditState {
  if (state.status === 'editing') return state
  if (state.status === 'selected') {
    return { status: 'editing', name: state.name, draft: { ...saved }, saved: { ...saved } }
  }
  return state
}

/** Mover el borrador mientras se arrastra la base en edición. */
export function updateBaseDraft(state: BaseEditState, draft: LatLng): BaseEditState {
  if (state.status !== 'editing') return state
  return { ...state, draft: { ...draft } }
}

/** Poner el borrador en las coordenadas pegadas de Google Maps: si la
 *  base está seleccionada, entra en edición con el borrador en esas
 *  coordenadas (el marcador salta ahí en pantalla, sin guardar
 *  todavía); si ya se está editando, solo mueve el borrador. */
export function setBaseDraftFromCoords(
  state: BaseEditState,
  coords: LatLng,
  saved: LatLng,
): BaseEditState {
  if (state.status === 'selected') {
    return { status: 'editing', name: state.name, draft: { ...coords }, saved: { ...saved } }
  }
  if (state.status === 'editing') {
    return { ...state, draft: { ...coords } }
  }
  return state
}

/** "Cancelar": descarta el borrador y cierra el diálogo; el marcador
 *  vuelve a su posición guardada. */
export function cancelBaseEdit(_state: BaseEditState): BaseEditState {
  return IDLE_BASE_EDIT
}

/** "Guardar": devuelve lo que hay que persistir (null si no se está
 *  editando nada). */
export function baseEditSavePayload(
  state: BaseEditState,
): { name: string; lat: number; lng: number } | null {
  if (state.status !== 'editing') return null
  return { name: state.name, lat: state.draft.lat, lng: state.draft.lng }
}

/** Nombre de la base con el diálogo abierto (null si no hay ninguno). */
export function baseEditName(state: BaseEditState): string | null {
  return state.status === 'idle' ? null : state.name
}

/** true cuando esa base es la que se está arrastrando ahora. */
export function baseEditIsEditing(state: BaseEditState, name: string): boolean {
  return state.status === 'editing' && state.name === name
}

/** Aplica el borrador a la lista de bases para el mapa: mientras se
 *  edita, la base muestra la posición arrastrada en pantalla; las
 *  demás, su posición guardada. */
export function applyDraftToBases<T extends { name: string; lat: number; lng: number }>(
  bases: T[],
  state: BaseEditState,
): T[] {
  if (state.status !== 'editing') return bases
  return bases.map((b) =>
    b.name === state.name ? { ...b, lat: state.draft.lat, lng: state.draft.lng } : b,
  )
}
