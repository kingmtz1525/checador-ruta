import { describe, expect, it } from 'vitest'
import { parseRecoveryHash, validateNewPassword } from './recovery'

describe('parseRecoveryHash', () => {
  it('lee los tokens de un enlace válido', () => {
    const hash = '#access_token=abc123&expires_in=3600&refresh_token=def456&token_type=bearer&type=recovery'
    expect(parseRecoveryHash(hash)).toEqual({
      kind: 'tokens',
      accessToken: 'abc123',
      refreshToken: 'def456',
    })
  })

  it('acepta el hash sin el signo #', () => {
    expect(parseRecoveryHash('access_token=abc&refresh_token=def')).toEqual({
      kind: 'tokens',
      accessToken: 'abc',
      refreshToken: 'def',
    })
  })

  it('reporta el error cuando el enlace venció', () => {
    const hash =
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    expect(parseRecoveryHash(hash)).toEqual({
      kind: 'error',
      message: 'Email link is invalid or has expired',
    })
  })

  it('reporta el error aunque solo venga el código', () => {
    expect(parseRecoveryHash('#error=access_denied')).toEqual({
      kind: 'error',
      message: 'access_denied',
    })
  })

  it('hash vacío o sin tokens devuelve none', () => {
    expect(parseRecoveryHash('')).toEqual({ kind: 'none' })
    expect(parseRecoveryHash('#')).toEqual({ kind: 'none' })
    expect(parseRecoveryHash('#access_token=solo-uno')).toEqual({ kind: 'none' })
    expect(parseRecoveryHash('#refresh_token=solo-uno')).toEqual({ kind: 'none' })
    expect(parseRecoveryHash('#otra=cosa')).toEqual({ kind: 'none' })
  })
})

describe('validateNewPassword', () => {
  it('exige al menos 6 caracteres', () => {
    expect(validateNewPassword('12345', '12345')).toBe(
      'La contraseña debe tener al menos 6 caracteres.',
    )
    expect(validateNewPassword('', '')).toBe(
      'La contraseña debe tener al menos 6 caracteres.',
    )
  })

  it('exige que las dos coincidan', () => {
    expect(validateNewPassword('secreto1', 'secreto2')).toBe('Las contraseñas no coinciden.')
  })

  it('acepta 6 caracteres o más que coinciden', () => {
    expect(validateNewPassword('123456', '123456')).toBeNull()
    expect(validateNewPassword('una-clave-larga', 'una-clave-larga')).toBeNull()
  })
})
