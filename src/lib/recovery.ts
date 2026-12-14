// Recuperación de contraseña: parseo del enlace que manda Supabase por
// correo y validación de la contraseña nueva. Puro y sin Supabase, para
// poder probarlo.
//
// El cliente de Supabase tiene detectSessionInUrl: false, así que el
// enlace de recuperación NO crea sesión solo: la pantalla /recuperar lee
// el hash de la URL con esta función y llama supabase.auth.setSession.

export type RecoveryHash =
  | { kind: 'tokens'; accessToken: string; refreshToken: string }
  | { kind: 'error'; message: string }
  | { kind: 'none' }

/** Lee el hash de la URL del enlace de recuperación. Supabase manda
 *  #access_token=…&refresh_token=…&type=recovery cuando el enlace es
 *  válido, y #error=…&error_description=… cuando ya venció o no sirve. */
export function parseRecoveryHash(hash: string): RecoveryHash {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (!raw.trim()) return { kind: 'none' }
  const params = new URLSearchParams(raw)
  const errorDescription = params.get('error_description')
  const error = params.get('error')
  if (errorDescription || error) {
    return { kind: 'error', message: errorDescription ?? error ?? '' }
  }
  const accessToken = params.get('access_token')
  const refreshToken = params.get('refresh_token')
  if (accessToken && refreshToken) {
    return { kind: 'tokens', accessToken, refreshToken }
  }
  return { kind: 'none' }
}

/** Valida la contraseña nueva: mínimo 6 caracteres y que coincida con
 *  la repetición. Devuelve el mensaje de error o null si está bien. */
export function validateNewPassword(password: string, repeat: string): string | null {
  if (password.length < 6) return 'La contraseña debe tener al menos 6 caracteres.'
  if (password !== repeat) return 'Las contraseñas no coinciden.'
  return null
}
