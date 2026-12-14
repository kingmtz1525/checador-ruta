import { useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { VAN_LOGO } from './assets/vanLogo'
import { bootstrapLevel } from './lib/data'
import { LEVEL_LABELS, shortDateLabel, type UserLevel } from './lib/checador'
import { isNavItemActive, navFor, type NavIconName } from './lib/navMenu'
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
import UnitsPage from './pages/UnitsPage'
import UnitDetailPage from './pages/UnitDetailPage'
import DriversPage from './pages/DriversPage'
import CheckersPage from './pages/CheckersPage'

/** Iconos del menú lateral (trazo, heredan el color del renglón). */
function NavIcon({ name }: { name: NavIconName }) {
  const paths: Record<NavIconName, ReactNode> = {
    // Tablero: mapa con pin.
    tablero: (
      <>
        <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" />
        <path d="M9 4v14M15 6v14" />
      </>
    ),
    // Rutas y Bases: recorrido con dos puntos.
    rutas: (
      <>
        <circle cx="5" cy="19" r="2.2" />
        <circle cx="19" cy="5" r="2.2" />
        <path d="M5 16.8V12a3 3 0 0 1 3-3h8a3 3 0 0 0 3-3" strokeDasharray="3 2.4" />
      </>
    ),
    // Unidades: combi de frente.
    unidades: (
      <>
        <rect x="4" y="4" width="16" height="13" rx="2.5" />
        <path d="M4 11h16M7.5 20v-3M16.5 20v-3" />
        <circle cx="8" cy="14.2" r="0.6" fill="currentColor" stroke="none" />
        <circle cx="16" cy="14.2" r="0.6" fill="currentColor" stroke="none" />
      </>
    ),
    // Choferes: persona.
    choferes: (
      <>
        <circle cx="12" cy="8" r="3.6" />
        <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
      </>
    ),
    // Historial de Checadas: reloj.
    historial: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </>
    ),
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}

function SignOutIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
      <path d="M10 8l-4 4 4 4M6 12h11" />
    </svg>
  )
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
  '/unidades': 'Unidades',
  '/choferes': 'Choferes',
  '/checadores': 'Checadores',
}

function Shell({ session, level }: { session: Session; level: UserLevel }) {
  const userId = session.user.id
  const isOwner = level === 'dueno'
  const nav = navFor(level)
  const [menuOpen, setMenuOpen] = useState(false)
  const { pathname } = useLocation()
  const isTablero = pathname === '/tablero' || pathname === '/'
  const headerTitle =
    ROUTE_TITLES[pathname] ??
    (pathname.startsWith('/unidades/') ? 'Detalle de unidad' : 'Checador Ruta')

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
      {/* Menú lateral: fondo oscuro + panel como hermanos directos de
          la raíz, fijos y en la capa más alta (ver escala z-index en
          index.css) para que ningún control del mapa se vea encima.
          Siempre montados: abrir/cerrar anima el deslizamiento y el
          fundido; cerrado queda invisible y fuera del alcance táctil. */}
      <div
        className={`drawer-overlay${menuOpen ? ' drawer-overlay--open' : ''}`}
        onClick={() => setMenuOpen(false)}
        aria-hidden="true"
      />
      <nav
        className={`drawer${menuOpen ? ' drawer--open' : ''}`}
        aria-label="Menú principal"
        aria-hidden={!menuOpen}
      >
        <div className="drawer-head">
          <span className="drawer-heading">
            <span className="drawer-title">Checador Ruta</span>
            <span className="drawer-subtitle">SUCSA · Panel de Control</span>
          </span>
          <button
            type="button"
            className="drawer-x"
            onClick={() => setMenuOpen(false)}
            aria-label="Cerrar menú"
            tabIndex={menuOpen ? 0 : -1}
          >
            ×
          </button>
        </div>
        <div className="drawer-list">
          {nav.map((item) =>
            item.disabled || item.to === null ? (
              <span
                key={item.label}
                className="drawer-item drawer-item--disabled"
                aria-disabled="true"
              >
                <NavIcon name={item.icon} />
                <span className="drawer-item-label">{item.label}</span>
                {item.tag && <span className="drawer-tag">{item.tag}</span>}
              </span>
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                className={`drawer-item${isNavItemActive(item, pathname) ? ' drawer-item--on' : ''}`}
                onClick={() => setMenuOpen(false)}
                tabIndex={menuOpen ? 0 : -1}
              >
                <NavIcon name={item.icon} />
                <span className="drawer-item-label">{item.label}</span>
              </NavLink>
            ),
          )}
        </div>
        <div className="drawer-foot">
          <button
            type="button"
            className="drawer-signout"
            onClick={() => void supabase.auth.signOut()}
            tabIndex={menuOpen ? 0 : -1}
          >
            <SignOutIcon />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </nav>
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
            element={isOwner ? <UnitsPage userId={userId} /> : <Navigate to="/" replace />}
          />
          <Route
            path="/unidades/:id"
            element={
              isOwner ? <UnitDetailPage userId={userId} /> : <Navigate to="/" replace />
            }
          />
          <Route
            path="/choferes"
            element={isOwner ? <DriversPage userId={userId} /> : <Navigate to="/" replace />}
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
