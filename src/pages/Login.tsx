import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { AuthField, AuthShell } from '../ui/AuthCard'

// Pantalla de entrada y de recuperación de contraseña (misma tarjeta).
// "¿Olvidaste tu contraseña?" cambia la tarjeta a modo recuperación y
// manda el enlace de Supabase a /recuperar (ver RecoverPassword.tsx).
export default function Login() {
  const [mode, setMode] = useState<'login' | 'recover'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  function switchMode(next: 'login' | 'recover') {
    setMode(next)
    setError(null)
    setNotice(null)
  }

  async function submitLogin(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    setBusy(false)
    if (signInError) setError('No se pudo entrar. Revisa el correo y la contraseña.')
  }

  async function submitRecover(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/recuperar`,
    })
    setBusy(false)
    if (resetError) {
      setError('No se pudo enviar el enlace. Revisa el correo e inténtalo de nuevo.')
    } else {
      setNotice('Revisa tu correo: te enviamos un enlace para crear una nueva contraseña.')
    }
  }

  if (mode === 'recover') {
    return (
      <AuthShell
        title="Recuperar contraseña"
        subtitle="Te enviaremos un enlace para crear una nueva contraseña"
      >
        {notice ? (
          <div className="auth-form">
            <p className="auth-notice">{notice}</p>
            <div className="auth-back-row">
              <button type="button" className="auth-link" onClick={() => switchMode('login')}>
                ← Volver a entrar
              </button>
            </div>
          </div>
        ) : (
          <form className="auth-form" onSubmit={submitRecover}>
            <AuthField
              label="Correo electrónico"
              icon="mail"
              type="email"
              autoComplete="email"
              value={email}
              onChange={setEmail}
              placeholder="tu@correo.com"
            />
            {error && <p className="auth-error">{error}</p>}
            <button type="submit" className="auth-cta" disabled={busy}>
              {busy ? 'Enviando…' : 'Enviar enlace'}
            </button>
            <div className="auth-back-row">
              <button type="button" className="auth-link" onClick={() => switchMode('login')}>
                ← Volver a entrar
              </button>
            </div>
          </form>
        )}
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Checador Ruta"
      subtitle="Control de rutas, unidades, choferes y checadas"
    >
      <form className="auth-form" onSubmit={submitLogin}>
        <AuthField
          label="Correo electrónico"
          icon="mail"
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          placeholder="tu@correo.com"
        />
        <AuthField
          label="Contraseña"
          icon="lock"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          placeholder="Tu contraseña"
          eyeToggle
        />
        <div className="auth-forgot-row">
          <button type="button" className="auth-link" onClick={() => switchMode('recover')}>
            ¿Olvidaste tu contraseña?
          </button>
        </div>
        {error && <p className="auth-error">{error}</p>}
        <button type="submit" className="auth-cta" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar →'}
        </button>
      </form>
    </AuthShell>
  )
}
