import { useEffect, useState } from 'react'
import { Button, Field } from '../ui/ui'
import {
  createAccount,
  fetchAllAccess,
  fetchAllUsers,
  fetchRoutes,
  grantRouteAccess,
  revokeRouteAccess,
  setUserLevel,
  setUserName,
} from '../lib/data'
import { LEVEL_LABELS, type ChecadorUser, type Route, type RouteAccess, type UserLevel } from '../lib/checador'

/**
 * Gestión de cuentas — solo el dueño. Aquí crea cuentas de los 3 niveles
 * (dueño, jefe, checador) y asigna rutas a los checadores. La creación usa la
 * Edge Function `checador-users`, que debe estar desplegada; sin ella, las
 * cuentas se crean en el panel de Supabase (Authentication → Add user) y al
 * entrar por primera vez aparecen aquí para asignarles nivel y rutas.
 */
export default function CheckersPage() {
  const [users, setUsers] = useState<ChecadorUser[]>([])
  const [access, setAccess] = useState<RouteAccess[]>([])
  const [routes, setRoutes] = useState<Route[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [level, setLevel] = useState<UserLevel>('checador')
  const [selectedRoutes, setSelectedRoutes] = useState<string[]>([])
  const [renaming, setRenaming] = useState<Record<string, string>>({})

  async function load() {
    try {
      const [u, a, r] = await Promise.all([fetchAllUsers(), fetchAllAccess(), fetchRoutes()])
      setUsers(u)
      setAccess(a)
      setRoutes(r)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      await load()
      if (alive) setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [])

  function accessOf(userId: string) {
    return new Set(access.filter((a) => a.user_id === userId).map((a) => a.route_id))
  }

  async function handleCreate() {
    if (!name.trim() || !email.trim() || password.length < 6) {
      setError('Nombre, correo válido y contraseña de al menos 6 caracteres.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const created = await createAccount({
        email: email.trim(),
        password,
        name: name.trim(),
        level,
        routeIds: level === 'checador' ? selectedRoutes : [],
      })
      setNotice(
        `Cuenta creada para ${created.name} (${LEVEL_LABELS[created.level]}). Ya puede entrar con su correo y contraseña.`,
      )
      setName('')
      setEmail('')
      setPassword('')
      setLevel('checador')
      setSelectedRoutes([])
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setBusy(false)
    }
  }

  async function handleLevel(userId: string, next: UserLevel) {
    setError(null)
    try {
      await setUserLevel(userId, next)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function handleRename(userId: string) {
    const next = (renaming[userId] ?? '').trim()
    if (!next) return
    setError(null)
    try {
      await setUserName(userId, next)
      setRenaming((prev) => ({ ...prev, [userId]: '' }))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  async function toggleAccess(userId: string, routeId: string, has: boolean) {
    setError(null)
    try {
      if (has) await revokeRouteAccess(userId, routeId)
      else await grantRouteAccess(userId, routeId)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    }
  }

  if (loading) {
    return (
      <div className="page">
        <p className="muted">Cargando…</p>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Checadores</h1>
        <p className="muted">
          Cuentas de los checadores y del jefe. Cada checador solo ve las rutas que le asignes;
          el jefe ve todos los roles pero no el apartado oculto ni gestiona cuentas. Solo el dueño
          ve esta pantalla.
        </p>
      </div>
      {error && <p className="bad">{error}</p>}
      {notice && <p className="good">{notice}</p>}

      <div className="card">
        <h2 className="section-title">Crear cuenta</h2>
        <p className="muted">
          La cuenta se crea con su correo y una contraseña; al entrar por primera vez ya puede
          trabajar. Si la función del servidor aún no está desplegada, crea la cuenta en el panel
          de Supabase (Authentication → Add user) y al entrar aparecerá en la lista de abajo.
        </p>
        <div className="row">
          <Field label="Nombre">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Juan Pérez" />
          </Field>
          <Field label="Correo">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.com"
              autoComplete="off"
            />
          </Field>
          <Field label="Contraseña">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="mínimo 6 caracteres"
              autoComplete="new-password"
            />
          </Field>
          <Field label="Nivel">
            <div className="row">
              {(['dueno', 'jefe', 'checador'] as UserLevel[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  className={`chip ${level === l ? 'chip-ok' : 'chip-muted'}`}
                  onClick={() => setLevel(l)}
                >
                  {LEVEL_LABELS[l]}
                </button>
              ))}
            </div>
          </Field>
        </div>
        {level === 'checador' && (
          <div style={{ marginTop: '0.6rem' }}>
            <span className="field-label">Rutas que verá</span>
            <div className="row" style={{ marginTop: '0.4rem' }}>
              {routes.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`chip ${selectedRoutes.includes(r.id) ? 'chip-ok' : 'chip-muted'}`}
                  onClick={() =>
                    setSelectedRoutes((prev) =>
                      prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id],
                    )
                  }
                >
                  {r.name}
                </button>
              ))}
              {routes.length === 0 && <span className="muted">Sin rutas todavía.</span>}
            </div>
          </div>
        )}
        <div style={{ marginTop: '0.8rem' }}>
          <Button onClick={handleCreate} busy={busy}>
            Crear cuenta
          </Button>
        </div>
      </div>

      <div className="card">
        <h2 className="section-title">Cuentas</h2>
        {users.length === 0 && <p className="muted">No hay cuentas todavía.</p>}
        <div className="list">
          {users.map((u) => {
            const has = accessOf(u.user_id)
            return (
              <div key={u.user_id} className="list-row">
                <div style={{ flex: 1 }}>
                  <div className="row-between">
                    <b>{u.name || 'Sin nombre'}</b>
                    <span className="chip chip-muted">{LEVEL_LABELS[u.level]}</span>
                  </div>
                  <div className="row" style={{ marginTop: '0.4rem' }}>
                    {(['dueno', 'jefe', 'checador'] as UserLevel[]).map((l) => (
                      <button
                        key={l}
                        type="button"
                        className={`chip ${u.level === l ? 'chip-ok' : 'chip-muted'}`}
                        onClick={() => handleLevel(u.user_id, l)}
                      >
                        {LEVEL_LABELS[l]}
                      </button>
                    ))}
                    <input
                      value={renaming[u.user_id] ?? ''}
                      onChange={(e) => setRenaming((prev) => ({ ...prev, [u.user_id]: e.target.value }))}
                      placeholder="Cambiar nombre…"
                      aria-label={`Nombre de ${u.name}`}
                    />
                    <Button variant="ghost" onClick={() => handleRename(u.user_id)}>
                      Guardar nombre
                    </Button>
                  </div>
                  {u.level === 'checador' && (
                    <div style={{ marginTop: '0.4rem' }}>
                      <span className="field-label">Rutas asignadas</span>
                      <div className="row" style={{ marginTop: '0.3rem' }}>
                        {routes.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            className={`chip ${has.has(r.id) ? 'chip-ok' : 'chip-muted'}`}
                            onClick={() => toggleAccess(u.user_id, r.id, has.has(r.id))}
                          >
                            {r.name}
                          </button>
                        ))}
                        {routes.length === 0 && <span className="muted">Sin rutas todavía.</span>}
                      </div>
                    </div>
                  )}
                  {u.level !== 'checador' && (
                    <p className="muted" style={{ marginTop: '0.4rem' }}>
                      {u.level === 'dueno'
                        ? 'Ve todo, incluido el apartado oculto, y gestiona cuentas.'
                        : 'Ve todos los roles y el tablero; no ve el apartado oculto ni gestiona cuentas.'}
                    </p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
