import { describe, expect, it } from 'vitest'
import { SPECIAL_STATUSES, type CheckinStatus } from './checador'
import { statusTone, type StatusTone } from './statusTone'

describe('statusTone (color sólido por estado de la hoja)', () => {
  it('cubre los 25 estados especiales sin dejar ninguno en gris por defecto', () => {
    for (const s of SPECIAL_STATUSES) {
      expect(statusTone(s.value)).toMatch(/^(red|amber|blue|green|slate)$/)
    }
  })

  it('familias: taller y mecánica en ámbar, salida/sanción en rojo', () => {
    const amber: CheckinStatus[] = [
      'taller',
      'mantenimiento',
      'descompuesta',
      'no_arranco',
      'motor',
      'ponchado',
      'talacha',
    ]
    for (const s of amber) expect(statusTone(s)).toBe('amber')
    const red: CheckinStatus[] = ['se_salio', 'sancion', 'no_llego', 'no_subio']
    for (const s of red) expect(statusTone(s)).toBe('red')
  })

  it('permiso y ausencias justificadas en azul; sin chofer / sin trabajo en gris', () => {
    const blue: CheckinStatus[] = ['permiso', 'personal', 'familiar', 'doctor', 'enfermo']
    for (const s of blue) expect(statusTone(s)).toBe('blue')
    const slate: CheckinStatus[] = ['sin_chofer', 'no_trabajo', 'no_hubo', 'vacio']
    for (const s of slate) expect(statusTone(s)).toBe('slate')
  })

  it('estados por hora: a tiempo verde, tarde rojo, temprano azul', () => {
    expect(statusTone('a_tiempo')).toBe('green')
    expect(statusTone('tarde')).toBe('red')
    expect(statusTone('temprano')).toBe('blue')
  })

  it('todos los tonos devueltos existen como clase CSS st-<tono>', () => {
    const tones = new Set<StatusTone>(SPECIAL_STATUSES.map((s) => statusTone(s.value)))
    expect([...tones].sort()).toEqual(['amber', 'blue', 'red', 'slate'])
  })
})
