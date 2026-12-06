import { useEffect, useState } from 'react'
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { bootstrapLevel } from './lib/data'
import { LEVEL_LABELS, type UserLevel } from './lib/checador'
import Login from './pages/Login'
import Home from './pages/Home'
import RoutesPage from './pages/RoutesPage'
import CheckpointTimesPage from './pages/CheckpointTimesPage'
import RolesPage from './pages/RolesPage'
import CheckinsPage from './pages/CheckinsPage'
import DriverModePage from './pages/DriverModePage'
import UnitsDataPage from './pages/UnitsDataPage'
import CheckersPage from './pages/CheckersPage'

interface NavItem {
  to: string
  label: string
  end?: boolean
}

function navFor(level: UserLevel): NavItem[] {
  const base: NavItem[] = [
    { to: '/', label: 'Tablero', end: true },
    { to: '/checadas', label: 'Checadas de hoy' },
    { to: '/roles', label: 'Roles' },
    { to: '/rutas', label: 'Rutas' },
    { to: '/tiempos', label: 'Tiempos de checada' },
    { to: '/modo-chofer', label: 'Modo chofer' },
  ]
  if (level === 'dueno') {
    // El apartado oculto y la gestión de cuentas solo existen para el dueño:
    // para los demás ni siquiera aparecen en el menú.
    base.push({ to: '/unidades-datos', label: 'Unidades y datos' })
    base.push({ to: '/checadores', label: 'Checadores' })
  }
  return base
}

function Shell({ session, level }: { session: Session; level: UserLevel }) {
  const userId = session.user.id
  const isOwner = level === 'dueno'
  const nav = navFor(level)
  return (
    <div className="app">
      <header className="appbar">
        <span className="appbar-logo">✓</span>
        <span className="appbar-title">Checador Ruta</span>
        <span className="level-chip">{LEVEL_LABELS[level]}</span>
        <span className="appbar-spacer" />
        <button type="button" className="link" onClick={() => void supabase.auth.signOut()}>
          Salir
        </button>
      </header>
      <nav className="main-nav">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link-on' : ''}`}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
      <main className="content">
        <Routes>
          <Route path="/" element={<Home userId={userId} />} />
          <Route path="/checadas" element={<CheckinsPage level={level} />} />
          <Route path="/roles" element={<RolesPage userId={userId} level={level} />} />
          <Route path="/rutas" element={<RoutesPage userId={userId} level={level} />} />
          <Route
            path="/tiempos"
            element={<CheckpointTimesPage userId={userId} level={level} />}
          />
          <Route path="/modo-chofer" element={<DriverModePage userId={userId} />} />
          <Route
            path="/unidades-datos"
            element={isOwner ? <UnitsDataPage userId={userId} /> : <Navigate to="/" replace />}
          />
          <Route
            path="/checadores"
            element={isOwner ? <CheckersPage /> : <Navigate to="/" replace />}
          />
          <Route path="*" element={<Home userId={userId} />} />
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
