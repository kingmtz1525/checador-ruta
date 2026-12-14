import { describe, expect, it } from 'vitest'
import {
  changedAssignments,
  checkpointOrderOptions,
  checkpointPosition,
  insertionRenumber,
  moveRenumber,
  sortCheckpoints,
} from './checkpointOrder'
import type { OrderedCheckpoint } from './checkpointOrder'

const bravo: OrderedCheckpoint = { id: 'bravo', name: 'BRAVO', order_index: 1 }
const paraiso: OrderedCheckpoint = { id: 'paraiso', name: 'PARAÍSO', order_index: 2 }
const churubusco: OrderedCheckpoint = { id: 'churu', name: 'CHURUBUSCO', order_index: 3 }
const list = [paraiso, churubusco, bravo]

describe('sortCheckpoints / checkpointPosition', () => {
  it('ordena por order_index sin mutar la lista', () => {
    expect(sortCheckpoints(list).map((c) => c.id)).toEqual(['bravo', 'paraiso', 'churu'])
    expect(list.map((c) => c.id)).toEqual(['paraiso', 'churu', 'bravo'])
  })

  it('la posición es 1..n en orden de recorrido', () => {
    expect(checkpointPosition(list, 'bravo')).toBe(1)
    expect(checkpointPosition(list, 'churu')).toBe(3)
    expect(checkpointPosition(list, 'no-esta')).toBe(0)
  })
})

describe('checkpointOrderOptions ("#k — después de X")', () => {
  it('con checadas existentes: k de 1 a n+1, la primera después de la base', () => {
    expect(checkpointOrderOptions(list, 'CENTRAL')).toEqual([
      { order: 1, label: '#1 — después de CENTRAL' },
      { order: 2, label: '#2 — después de BRAVO' },
      { order: 3, label: '#3 — después de PARAÍSO' },
      { order: 4, label: '#4 — después de CHURUBUSCO' },
    ])
  })

  it('sin checadas: solo #1 después de la base de origen', () => {
    expect(checkpointOrderOptions([], 'CUAUTEPEC')).toEqual([
      { order: 1, label: '#1 — después de CUAUTEPEC' },
    ])
  })

  it('al editar, la propia checada no aparece como "después de"', () => {
    expect(checkpointOrderOptions(list, 'CENTRAL', 'paraiso')).toEqual([
      { order: 1, label: '#1 — después de CENTRAL' },
      { order: 2, label: '#2 — después de BRAVO' },
      { order: 3, label: '#3 — después de CHURUBUSCO' },
    ])
  })
})

describe('insertionRenumber', () => {
  it('insertar al final no mueve a nadie', () => {
    expect(insertionRenumber(list, 4)).toEqual([
      { id: 'bravo', orderIndex: 1 },
      { id: 'paraiso', orderIndex: 2 },
      { id: 'churu', orderIndex: 3 },
    ])
  })

  it('insertar en medio desplaza +1 desde esa posición', () => {
    expect(insertionRenumber(list, 2)).toEqual([
      { id: 'bravo', orderIndex: 1 },
      { id: 'paraiso', orderIndex: 3 },
      { id: 'churu', orderIndex: 4 },
    ])
  })

  it('insertar al principio desplaza a todas', () => {
    expect(insertionRenumber(list, 1).map((a) => a.orderIndex)).toEqual([2, 3, 4])
  })

  it('una posición fuera de rango se recorta a 1..n+1', () => {
    expect(insertionRenumber(list, 99).map((a) => a.orderIndex)).toEqual([1, 2, 3])
    expect(insertionRenumber(list, 0).map((a) => a.orderIndex)).toEqual([2, 3, 4])
  })
})

describe('moveRenumber', () => {
  it('mover la última al principio renumera 1..n', () => {
    expect(moveRenumber(list, 'churu', 1)).toEqual([
      { id: 'churu', orderIndex: 1 },
      { id: 'bravo', orderIndex: 2 },
      { id: 'paraiso', orderIndex: 3 },
    ])
  })

  it('mover la primera al final renumera 1..n', () => {
    expect(moveRenumber(list, 'bravo', 3)).toEqual([
      { id: 'paraiso', orderIndex: 1 },
      { id: 'churu', orderIndex: 2 },
      { id: 'bravo', orderIndex: 3 },
    ])
  })

  it('mover a su misma posición no cambia nada', () => {
    expect(moveRenumber(list, 'paraiso', 2)).toEqual([
      { id: 'bravo', orderIndex: 1 },
      { id: 'paraiso', orderIndex: 2 },
      { id: 'churu', orderIndex: 3 },
    ])
  })
})

describe('changedAssignments', () => {
  it('solo devuelve las filas cuyo orden cambia', () => {
    expect(changedAssignments(list, insertionRenumber(list, 2))).toEqual([
      { id: 'paraiso', orderIndex: 3 },
      { id: 'churu', orderIndex: 4 },
    ])
    expect(changedAssignments(list, insertionRenumber(list, 4))).toEqual([])
  })
})
