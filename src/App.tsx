import { useEffect, useState } from 'react'
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { VAN_LOGO } from './assets/vanLogo'
import { bootstrapLevel } from './lib/data'
import { LEVEL_LABELS, shortDateLabel, type UserLevel } from './lib/checador'
import Login from './pages/Login'
import RecoverPassword from './pages/RecoverPassword'
import Home from './pages/Home'
import RoutesPage from './pages/RoutesPage'
import CheckpointTimesPage from './pages/CheckpointTimesPage'
import RolesPage from './pages/RolesPage'
import CheckinsPage from './pages/CheckinsPage'
import DriverModePage from './pages/DriverModePage'
import ReportsPage from './pages/ReportsPage'
import PermitsPage from './pages/PermitsPage'
import WorkshopsPage from './pages/WorkshopsPage'
import UnitsDataPage from './pages/UnitsDataPage'
import CheckersPage from './pages/CheckersPage'

interface NavItem {
  to: string
  label: string
  end?: boolean
}

function navFor(_level: UserLevel): NavItem[] {
  // Por ahora el menú lleva solo el Tablero: los demás apartados se
  // van agregando y ajustando uno por uno. Las rutas siguen existiendo
  // en el router, solo no aparecen en el menú.
  return [{ to: '/tablero', label: 'Tablero' }]
}

/** Título de la cabecera según la ruta (1 sola línea compacta). */
const ROUTE_TITLES: Record<string, string> = {
  '/tablero': 'Tablero de hoy',
  '/roles': 'Roles',
  '/checadas': 'Checadas de hoy',
  '/rutas': 'Rutas y checadas',
  '/tiempos': 'Tiempos de checada',
  '/modo-chofer': 'Modo chofer',
  '/reportes': 'Reportes',
  '/permisos': 'Permisos',
  '/taller': 'Taller',
  '/unidades': 'Unidades y datos',
  '/checadores': 'Checadores',
}

function Shell({ session, level }: { session: Session; level: UserLevel }) {
  const userId = session.user.id
  const isOwner = level === 'dueno'
  const nav = navFor(level)
  const [menuOpen, setMenuOpen] = useState(false)
  const { pathname } = useLocation()
  const isTablero = pathname === '/tablero' || pathname === '/'
  const headerTitle = ROUTE_TITLES[pathname] ?? 'Checador Ruta'

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  return (
    <div className={`app${isTablero ? ' app--tablero' : ''}`}>
      <header className="appbar">
        <button
          type="button"
          className="menu-btn"
          aria-label="Abrir menú"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          ☰
        </button>
        <span className="appbar-van">
          <img src={VAN_LOGO} alt="Combi de la ruta" />
        </span>
        <span className="appbar-heading">
          <span className="appbar-title">{headerTitle}</span>
          {isTablero && <span className="appbar-subtitle">{shortDateLabel()}</span>}
        </span>
        <span className="level-chip">{LEVEL_LABELS[level]}</span>
        <button
          type="button"
          className="appbar-exit"
          onClick={() => void supabase.auth.signOut()}
        >
          Salir
        </button>
      </header>
      {menuOpen && (
        <>
          <div className="drawer-overlay" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <nav className="drawer" aria-label="Menú principal">
            <div className="drawer-head">
              <span className="appbar-title">Checador Ruta</span>
              <button
                type="button"
                className="modal-x"
                onClick={() => setMenuOpen(false)}
                aria-label="Cerrar menú"
              >
                ×
              </button>
            </div>
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav-link ${isActive ? 'nav-link-on' : ''}`}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </>
      )}
      <main className="content">
        <Routes>
          {/* El Tablero es el destino principal: al abrir la app se
              cae directo en él. Las demás rutas siguen existiendo y
              volverán al menú apartado por apartado. */}
          <Route path="/" element={<Navigate to="/tablero" replace />} />
          <Route path="/tablero" element={<Home userId={userId} level={level} />} />
          <Route path="/checadas" element={<CheckinsPage userId={userId} level={level} />} />
          <Route path="/roles" element={<RolesPage userId={userId} level={level} />} />
          <Route path="/rutas" element={<RoutesPage userId={userId} level={level} />} />
          <Route
            path="/tiempos"
            element={<CheckpointTimesPage userId={userId} level={level} />}
          />
          <Route path="/modo-chofer" element={<DriverModePage userId={userId} />} />
          <Route path="/reportes" element={<ReportsPage userId={userId} level={level} />} />
          <Route
            path="/unidades"
            element={isOwner ? <UnitsDataPage userId={userId} /> : <Navigate to="/" replace />}
          />
          <Route path="/unidades-datos" element={<Navigate to="/unidades" replace />} />
          <Route
            path="/permisos"
            element={isOwner ? <PermitsPage /> : <Navigate to="/" replace />}
          />
          <Route
            path="/taller"
            element={isOwner ? <WorkshopsPage /> : <Navigate to="/" replace />}
          />
          <Route
            path="/checadores"
            element={isOwner ? <CheckersPage /> : <Navigate to="/" replace />}
          />
          <Route path="*" element={<Navigate to="/tablero" replace />} />
        </Routes>
      </main>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [level, setLevel] = useState<UserLevel | null>(null)
  const [ready, setReady] = useState(false)
  const [levelError, setLevelError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return
      setSession(data.session)
      setReady(true)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
    })
    return () => {
      alive = false
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!session) {
      setLevel(null)
      return
    }
    let alive = true
    ;(async () => {
      try {
        const l = await bootstrapLevel()
        if (alive) setLevel(l)
      } catch (e) {
        if (alive) setLevelError(e instanceof Error ? e.message : 'Error de conexión')
      }
    })()
    return () => {
      alive = false
    }
  }, [session])

  // El enlace de recuperación llega a /recuperar con los tokens en el
  // hash: esa pantalla se muestra antes del gate de sesión (ella misma
  // crea la sesión con setSession y entra al Tablero al guardar).
  if (window.location.pathname === '/recuperar') return <RecoverPassword />
  if (!ready) {
    return (
      <div className="page">
        <p className="muted">Cargando…</p>
      </div>
    )
  }
  if (!session) return <Login />
  if (levelError) {
    return (
      <div className="page">
        <p className="bad">{levelError}</p>
        <p className="muted">
          No se pudo cargar tu nivel de acceso. Si la migración aún no se aplica, esta pantalla
          aparece hasta aplicarla.
        </p>
      </div>
    )
  }
  if (!level) {
    return (
      <div className="page">
        <p className="muted">Cargando tu acceso…</p>
      </div>
    )
  }
  return (
    <BrowserRouter>
      <Shell session={session} level={level} />
    </BrowserRouter>
  )
}
