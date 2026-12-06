// Tono de color sólido por estado de la hoja, para el chip de la celda
// de vuelta (como el relleno de una celda en Excel). Los 25 estados
// especiales se agrupan por familia; los tres estados por hora también
// tienen tono por si aparecen.
import type { CheckinStatus } from './checador'

export type StatusTone = 'red' | 'amber' | 'blue' | 'green' | 'slate'

const TONES: Record<CheckinStatus, StatusTone> = {
  // Por hora.
  a_tiempo: 'green',
  tarde: 'red',
  temprano: 'blue',
  // Salida / sanción: la unidad no trabajó como debía.
  se_salio: 'red',
  sancion: 'red',
  no_llego: 'red',
  no_subio: 'red',
  // Taller / mecánica: la unidad está en reparación.
  taller: 'amber',
  mantenimiento: 'amber',
  descompuesta: 'amber',
  no_arranco: 'amber',
  motor: 'amber',
  puerta: 'amber',
  muelle: 'amber',
  ponchado: 'amber',
  talacha: 'amber',
  servicio: 'amber',
  // Permiso / personal: ausencia justificada.
  permiso: 'blue',
  personal: 'blue',
  familiar: 'blue',
  doctor: 'blue',
  enfermo: 'blue',
  // Sin unidad / sin trabajo: gris neutro.
  pago: 'slate',
  no_trabajo: 'slate',
  no_hubo: 'slate',
  no_saco: 'slate',
  vacio: 'slate',
  sin_chofer: 'slate',
}

/** Tono sólido del estado (clase CSS `st-<tono>`). */
export function statusTone(status: CheckinStatus): StatusTone {
  return TONES[status] ?? 'slate'
}
