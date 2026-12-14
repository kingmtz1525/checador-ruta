// Convivencia de los bottom sheets con el teclado del teléfono: al
// enfocar un campo, el sheet se encoge (max-height en dvh +
// interactive-widget=resizes-content) y el campo enfocado debe quedar
// visible dentro del scroll interno del sheet. Chrome en Android no
// siempre desplaza el contenedor interno al abrir el teclado, así que
// lo hacemos a mano tras la animación del teclado.

import type { FocusEvent } from 'react'

/** onFocus para el contenedor .sheet: desplaza el campo enfocado a la
 *  vista dentro del sheet. Los eventos de foco burbujean en React, así
 *  que un solo handler en el sheet cubre todos sus campos. */
export function handleSheetFocus(e: FocusEvent<HTMLElement>) {
  const el = e.target
  if (!(el instanceof HTMLElement)) return
  if (!el.matches('input, textarea, select')) return
  window.setTimeout(() => {
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, 300)
}
