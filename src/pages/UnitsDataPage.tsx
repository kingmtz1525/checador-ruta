import { useState } from 'react'
import DriversPage from './DriversPage'
import UnitsPage from './UnitsPage'

/**
 * Apartado oculto: solo el dueño lo ve. En App.tsx esta pantalla solo aparece
 * en el menú y en las rutas cuando level === 'dueno', y la RLS del servidor
 * también niega el acceso a unidades/choferes/talleres/permisos a quien no es dueño.
 */
export default function UnitsDataPage({ userId }: { userId: string }) {
  const [tab, setTab] = useState<'unidades' | 'choferes'>('unidades')
  return (
    <div className="page">
      <div className="page-head">
        <h1>Unidades y datos</h1>
        <p className="muted">
          Control completo de unidades, choferes, talleres y permisos. Solo el dueño ve este
          apartado; los demás checadores ni siquiera lo ven en el menú.
        </p>
      </div>
      <div className="row">
        <button
          type="button"
          className={`chip ${tab === 'unidades' ? 'chip-ok' : 'chip-muted'}`}
          onClick={() => setTab('unidades')}
        >
          Unidades
        </button>
        <button
          type="button"
          className={`chip ${tab === 'choferes' ? 'chip-ok' : 'chip-muted'}`}
          onClick={() => setTab('choferes')}
        >
          Choferes
        </button>
      </div>
      {tab === 'unidades' ? <UnitsPage userId={userId} /> : <DriversPage userId={userId} />}
    </div>
  )
}
