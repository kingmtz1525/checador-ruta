// Sección de eliminar dentro de un sheet de edición (unidad, chofer,
// base): botón de peligro separado del Guardar y, al tocarlo,
// confirmación dentro del mismo sheet con el texto de consecuencias.
// Solo se borra desde editar, nunca desde las tarjetas.

import { useState } from 'react'

export function SheetDelete({
  label,
  confirmText,
  busy = false,
  onDelete,
}: {
  /** Texto del botón: "Eliminar unidad", "Eliminar chofer"… */
  label: string
  /** Pregunta de confirmación con las consecuencias del borrado. */
  confirmText: string
  busy?: boolean
  /** Borra de verdad (la página/sheet cierra y refresca al terminar;
   *  si falla, el error lo muestra el sheet que lo envuelve). */
  onDelete: () => void
}) {
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="sheet-delete">
      {!confirming ? (
        <button
          type="button"
          className="btn btn-danger sheet-cta"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          {label}
        </button>
      ) : (
        <div className="sheet-confirm" role="alertdialog" aria-label={label}>
          <p>{confirmText}</p>
          <div className="sheet-confirm-actions">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-danger-solid"
              disabled={busy}
              onClick={onDelete}
            >
              {busy ? 'Eliminando…' : 'Sí, eliminar'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
