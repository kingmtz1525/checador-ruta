import { describe, expect, it } from 'vitest'
import {
  IDLE_BASE_EDIT,
  applyDraftToBases,
  baseEditIsEditing,
  baseEditName,
  baseEditSavePayload,
  cancelBaseEdit,
  selectBase,
  setBaseDraftFromCoords,
  startBaseEditing,
  updateBaseDraft,
} from './baseEdit'
import type { BaseEditState } from './baseEdit'

const CENTRAL = { lat: 20.08, lng: -98.37 }
const PEDREGAL = { lat: 20.05, lng: -98.33 }

describe('selectBase', () => {
  it('tocar una base abre su diálogo', () => {
    expect(selectBase(IDLE_BASE_EDIT, 'CENTRAL')).toEqual({ status: 'selected', name: 'CENTRAL' })
  })

  it('tocar otra base cambia la selección y descarta el borrador', () => {
    const editing: BaseEditState = {
      status: 'editing',
      name: 'CENTRAL',
      draft: { lat: 20.09, lng: -98.36 },
      saved: CENTRAL,
    }
    expect(selectBase(editing, 'PEDREGAL')).toEqual({ status: 'selected', name: 'PEDREGAL' })
  })

  it('volver a tocar la misma base reabre el diálogo', () => {
    const selected = selectBase(IDLE_BASE_EDIT, 'CENTRAL')
    expect(selectBase(selected, 'CENTRAL')).toEqual({ status: 'selected', name: 'CENTRAL' })
  })
})

describe('startBaseEditing', () => {
  it('desde seleccionada: el borrador nace en la posición guardada', () => {
    const state = startBaseEditing(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), CENTRAL)
    expect(state).toEqual({ status: 'editing', name: 'CENTRAL', draft: CENTRAL, saved: CENTRAL })
  })

  it('sin selección no hace nada', () => {
    expect(startBaseEditing(IDLE_BASE_EDIT, CENTRAL)).toBe(IDLE_BASE_EDIT)
  })

  it('si ya se está editando, no reinicia el borrador', () => {
    const editing: BaseEditState = {
      status: 'editing',
      name: 'CENTRAL',
      draft: { lat: 20.09, lng: -98.36 },
      saved: CENTRAL,
    }
    expect(startBaseEditing(editing, CENTRAL)).toBe(editing)
  })
})

describe('updateBaseDraft', () => {
  it('mueve el borrador mientras se arrastra', () => {
    const editing = startBaseEditing(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), CENTRAL)
    const moved = updateBaseDraft(editing, { lat: 20.09, lng: -98.36 })
    expect(moved).toEqual({
      status: 'editing',
      name: 'CENTRAL',
      draft: { lat: 20.09, lng: -98.36 },
      saved: CENTRAL,
    })
  })

  it('sin edición no hace nada', () => {
    expect(updateBaseDraft(IDLE_BASE_EDIT, { lat: 1, lng: 2 })).toBe(IDLE_BASE_EDIT)
    expect(updateBaseDraft(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), { lat: 1, lng: 2 })).toEqual({
      status: 'selected',
      name: 'CENTRAL',
    })
  })
})

describe('setBaseDraftFromCoords', () => {
  const pasted = { lat: 20.08189, lng: -98.37034 }

  it('desde seleccionada entra en edición con el borrador en las coordenadas pegadas', () => {
    const state = setBaseDraftFromCoords(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), pasted, CENTRAL)
    expect(state).toEqual({ status: 'editing', name: 'CENTRAL', draft: pasted, saved: CENTRAL })
  })

  it('si ya se está editando, mueve el borrador sin tocar lo guardado', () => {
    const editing = startBaseEditing(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), CENTRAL)
    const state = setBaseDraftFromCoords(editing, pasted, CENTRAL)
    expect(state).toEqual({ status: 'editing', name: 'CENTRAL', draft: pasted, saved: CENTRAL })
    expect(baseEditSavePayload(state)).toEqual({ name: 'CENTRAL', lat: 20.08189, lng: -98.37034 })
  })

  it('sin selección no hace nada', () => {
    expect(setBaseDraftFromCoords(IDLE_BASE_EDIT, pasted, CENTRAL)).toBe(IDLE_BASE_EDIT)
  })
})

describe('cancelBaseEdit', () => {
  it('descarta el borrador y cierra el diálogo', () => {
    const editing = updateBaseDraft(
      startBaseEditing(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), CENTRAL),
      { lat: 20.09, lng: -98.36 },
    )
    expect(cancelBaseEdit(editing)).toBe(IDLE_BASE_EDIT)
  })
})

describe('baseEditSavePayload', () => {
  it('devuelve nombre y borrador solo mientras se edita', () => {
    const editing = updateBaseDraft(
      startBaseEditing(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), CENTRAL),
      { lat: 20.09, lng: -98.36 },
    )
    expect(baseEditSavePayload(editing)).toEqual({ name: 'CENTRAL', lat: 20.09, lng: -98.36 })
    expect(baseEditSavePayload(IDLE_BASE_EDIT)).toBeNull()
    expect(baseEditSavePayload(selectBase(IDLE_BASE_EDIT, 'CENTRAL'))).toBeNull()
  })
})

describe('baseEditName / baseEditIsEditing', () => {
  it('nombre del diálogo y cuál se está arrastrando', () => {
    expect(baseEditName(IDLE_BASE_EDIT)).toBeNull()
    expect(baseEditName(selectBase(IDLE_BASE_EDIT, 'PEDREGAL'))).toBe('PEDREGAL')
    const editing = startBaseEditing(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), CENTRAL)
    expect(baseEditIsEditing(editing, 'CENTRAL')).toBe(true)
    expect(baseEditIsEditing(editing, 'PEDREGAL')).toBe(false)
    expect(baseEditIsEditing(IDLE_BASE_EDIT, 'CENTRAL')).toBe(false)
  })
})

describe('applyDraftToBases', () => {
  const bases = [
    { name: 'CENTRAL', lat: CENTRAL.lat, lng: CENTRAL.lng },
    { name: 'PEDREGAL', lat: PEDREGAL.lat, lng: PEDREGAL.lng },
  ]

  it('sin edición devuelve la misma lista', () => {
    expect(applyDraftToBases(bases, IDLE_BASE_EDIT)).toBe(bases)
    expect(applyDraftToBases(bases, selectBase(IDLE_BASE_EDIT, 'CENTRAL'))).toBe(bases)
  })

  it('mientras se edita, solo esa base muestra el borrador', () => {
    const editing = updateBaseDraft(
      startBaseEditing(selectBase(IDLE_BASE_EDIT, 'CENTRAL'), CENTRAL),
      { lat: 20.09, lng: -98.36 },
    )
    const shown = applyDraftToBases(bases, editing)
    expect(shown[0]).toEqual({ name: 'CENTRAL', lat: 20.09, lng: -98.36 })
    expect(shown[1]).toEqual({ name: 'PEDREGAL', lat: PEDREGAL.lat, lng: PEDREGAL.lng })
  })
})
