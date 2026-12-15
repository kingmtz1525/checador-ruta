import { describe, expect, it } from 'vitest'
import {
  IDLE_TABLERO,
  canOpenEditSheet,
  cancelTableroMode,
  chooseTraceRoute,
  closeTableroSheet,
  openTableroSheet,
  toggleTableroMode,
} from './tableroState'
import type { TableroUiState } from './tableroState'

const point = { lat: 20.08, lng: -98.37 }

describe('tableroState (un solo estado activo)', () => {
  it('el estado limpio no tiene modo ni sheet', () => {
    expect(IDLE_TABLERO).toEqual({ mode: 'none', sheet: null })
    expect(canOpenEditSheet(IDLE_TABLERO)).toBe(true)
  })

  it('tocar una acción activa su modo sin sheet', () => {
    expect(toggleTableroMode(IDLE_TABLERO, 'add-base')).toEqual({
      mode: 'add-base',
      sheet: null,
    })
    expect(toggleTableroMode(IDLE_TABLERO, 'add-checkpoint')).toEqual({
      mode: 'add-checkpoint',
      sheet: null,
    })
    expect(toggleTableroMode(IDLE_TABLERO, 'trace')).toEqual({
      mode: 'trace',
      sheet: null,
    })
  })

  it('tocar de nuevo la acción activa cancela el modo', () => {
    const active: TableroUiState = { mode: 'trace', sheet: null }
    expect(toggleTableroMode(active, 'trace')).toEqual(IDLE_TABLERO)
  })

  it('cambiar de modo reemplaza el anterior (nunca dos a la vez)', () => {
    const active: TableroUiState = { mode: 'add-base', sheet: null }
    expect(toggleTableroMode(active, 'add-checkpoint')).toEqual({
      mode: 'add-checkpoint',
      sheet: null,
    })
  })

  it('activar un modo cierra el sheet abierto', () => {
    const withSheet: TableroUiState = {
      mode: 'none',
      sheet: { kind: 'editar-base', name: 'CENTRAL' },
    }
    expect(toggleTableroMode(withSheet, 'add-base')).toEqual({
      mode: 'add-base',
      sheet: null,
    })
  })

  it('abrir un sheet apaga el modo', () => {
    const active: TableroUiState = { mode: 'add-checkpoint', sheet: null }
    expect(openTableroSheet(active, { kind: 'nueva-checada', point })).toEqual({
      mode: 'none',
      sheet: { kind: 'nueva-checada', point },
    })
  })

  it('abrir un sheet reemplaza el sheet anterior (uno a la vez)', () => {
    const withSheet: TableroUiState = {
      mode: 'none',
      sheet: { kind: 'nueva-base', point },
    }
    expect(
      openTableroSheet(withSheet, { kind: 'editar-checada', checkpointId: 'cp-1' }),
    ).toEqual({ mode: 'none', sheet: { kind: 'editar-checada', checkpointId: 'cp-1' } })
  })

  it('cerrar el sheet o cancelar el modo vuelve al estado limpio', () => {
    const withSheet: TableroUiState = {
      mode: 'none',
      sheet: { kind: 'nueva-base', point },
    }
    expect(closeTableroSheet(withSheet)).toEqual(IDLE_TABLERO)
    const active: TableroUiState = { mode: 'add-base', sheet: null }
    expect(cancelTableroMode(active)).toEqual(IDLE_TABLERO)
  })

  it('el picker de trazo es un sheet más y elegir ruta entra a trazar', () => {
    const picker = openTableroSheet(IDLE_TABLERO, { kind: 'elegir-ruta-trazo' })
    expect(picker).toEqual({ mode: 'none', sheet: { kind: 'elegir-ruta-trazo' } })
    expect(canOpenEditSheet(picker)).toBe(false)
    expect(chooseTraceRoute(picker)).toEqual({ mode: 'trace', sheet: null })
    // Cancelar el picker (X) vuelve al estado limpio sin trazar.
    expect(closeTableroSheet(picker)).toEqual(IDLE_TABLERO)
  })

  it('con modo activo o sheet abierto no se abren sheets de edición', () => {
    expect(canOpenEditSheet({ mode: 'add-base', sheet: null })).toBe(false)
    expect(canOpenEditSheet({ mode: 'trace', sheet: null })).toBe(false)
    expect(
      canOpenEditSheet({ mode: 'none', sheet: { kind: 'editar-base', name: 'CENTRAL' } }),
    ).toBe(false)
  })
})
