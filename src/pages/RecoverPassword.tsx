import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { parseRecoveryHash, validateNewPassword } from '../lib/recovery'
import { AuthField, AuthShell } from '../ui/AuthCard'

// Pantalla del enlace de recuperación (/recuperar). El cliente de
// Supabase tiene detectSessionInUrl: false, así que aquí se lee el hash
// del enlace y se crea la sesión a mano con setSession; con esa sesión
// se guarda la contraseña nueva con updateUser y se entra al Tablero.
export default function RecoverPassword() {
  const [state, setState] = useState<'checking' | 'ready' | 'invalid'>('checking')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    const parsed = parseRecoveryHash(window.location.hash)
    if (parsed.kind !== 'tokens') {
      setState('invalid')
      return
    }
    supabase.auth
      .setSession({ access_token: parsed.accessToken, refresh_token: parsed.refreshToken })
      .then(({ error: sessionError }) => {
        if (!alive) return
        if (sessionError) {
          setState('invalid')
          return
        }
        // Los tokens ya no deben quedarse en la barra de direcciones.
        window.history.replaceState(null, '', window.location.pathname)
        setState('ready')
      })
    return () => {
      alive = false
    }
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = validateNewPassword(password, repeat)
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    setBusy(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (updateError) {
      setError('No se pudo guardar la contraseña. Pide un enlace nuevo e inténtalo otra vez.')
      return
    }
    window.location.replace('/')
  }

  return (
    <AuthShell
      title="Nueva contraseña"
      subtitle="Escribe tu nueva contraseña para entrar a Checador Ruta"
    >
      {state === 'checking' && <p className="auth-notice">Verificando el enlace…</p>}
      {state === 'invalid' && (
        <div className="auth-form">
          <p className="auth-error">
            El enlace no es válido o ya venció. Pide uno nuevo desde la pantalla de entrada.
          </p>
          <div className="auth-back-row">
            <a className="auth-link" href="/">
              ← Volver a entrar
            </a>
          </div>
        </div>
      )}
      {state === 'ready' && (
        <form className="auth-form" onSubmit={submit}>
          <AuthField
            label="Nueva contraseña"
            icon="lock"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            placeholder="Nueva contraseña"
            eyeToggle
          />
          <AuthField
            label="Repetir contraseña"
            icon="lock"
            autoComplete="new-password"
            value={repeat}
            onChange={setRepeat}
            placeholder="Repite tu contraseña"
            eyeToggle
          />
          {error && <p className="auth-error">{error}</p>}
          <button type="submit" className="auth-cta" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar contraseña'}
          </button>
        </form>
      )}
    </AuthShell>
  )
}
