import { describe, expect, it } from 'vitest'
import { haversineMeters } from './checador'
import type { Checkpoint, CheckpointTime } from './checador'
import { buildSimPath } from './routePaths'
import { pathLengthM } from './gps'
import type { LatLng } from './gps'
import {
  TEST_UNIT_NUMBER,
  createTestRun,
  testRunSummary,
  testUnitColorForRoute,
  testUnitCrossing,
  testUnitDisplayName,
  testUnitIdForRoute,
  testUnitLegEvent,
} from './testUnit'
import type { TestRun } from './testUnit'

const bravo: Checkpoint = {
  id: 'cp-bravo',
  route_id: 'route-1',
  name: 'BRAVO',
  order_index: 0,
  direction: 'salida',
  lat: 20.07076,
  lng: -98.35621,
  radius_m: 100,
  bearing_deg: 40,
  line_length_m: 30,
  created_at: '',
}

const paraiso: Checkpoint = {
  id: 'cp-paraiso',
  route_id: 'route-1',
  name: 'PARAÍSO',
  order_index: 1,
  direction: 'retorno',
  lat: 20.05518,
  lng: -98.33642,
  radius_m: 100,
  bearing_deg: 40,
  line_length_m: 30,
  created_at: '',
}

const times: CheckpointTime[] = [
  {
    id: 'time-1',
    checkpoint_id: 'cp-bravo',
    band_start: '05:00',
    band_end: '08:00',
    expected_minutes: 25,
    created_at: '',
  },
  {
    id: 'time-2',
    checkpoint_id: 'cp-paraiso',
    band_start: '05:00',
    band_end: '12:00',
    expected_minutes: 30,
    created_at: '',
  },
]

const bravoCoord: LatLng = { lat: 20.07076, lng: -98.35621 }
const paraisoCoord: LatLng = { lat: 20.05518, lng: -98.33642 }

/** Punto del camino a una distancia dada del inicio (interpolación
 *  lineal por segmento, como el simulador). */
function pointAt(path: LatLng[], distanceM: number): LatLng {
  let remaining = Math.max(0, distanceM)
  for (let i = 0; i < path.length - 1; i++) {
    const seg = haversineMeters(path[i].lat, path[i].lng, path[i + 1].lat, path[i + 1].lng)
    if (remaining <= seg || seg === 0) {
      const f = seg === 0 ? 0 : remaining / seg
      return {
        lat: path[i].lat + (path[i + 1].lat - path[i].lat) * f,
        lng: path[i].lng + (path[i + 1].lng - path[i].lng) * f,
      }
    }
    remaining -= seg
  }
  return path[path.length - 1]
}

/** Posiciones cada `stepM` metros sobre el camino, a 30 km/h, como las
 *  que emite el simulador. */
function samplePath(
  path: LatLng[],
  start: Date,
  stepM = 100,
): { lat: number; lng: number; at: Date }[] {
  const speedMps = (30 * 1000) / 3600
  const total = pathLengthM(path)
  const out: { lat: number; lng: number; at: Date }[] = []
  for (let d = 0; d < total; d += stepM) {
    out.push({ ...pointAt(path, d), at: new Date(start.getTime() + (d / speedMps) * 1000) })
  }
  out.push({ ...path[path.length - 1], at: new Date(start.getTime() + (total / speedMps) * 1000) })
  return out
}

function makeRun(startedAt = new Date(2026, 11, 6, 6, 0)): TestRun {
  return createTestRun({
    routeId: 'route-1',
    routeName: 'CUAUTEPEC',
    destinationName: 'CUAUTEPEC',
    checkpoints: [bravo, paraiso],
    times,
    workDate: '2026-12-06',
    startedAt,
  })
}

describe('testUnitColorForRoute', () => {
  it('Cuautepec y Pedregal azul', () => {
    expect(testUnitColorForRoute('CUAUTEPEC')).toBe('#1d4ed8')
    expect(testUnitColorForRoute('Cuautepec')).toBe('#1d4ed8')
    expect(testUnitColorForRoute('cuautepec')).toBe('#1d4ed8')
    expect(testUnitColorForRoute('PEDREGAL')).toBe('#1d4ed8')
    expect(testUnitColorForRoute('Pedregal')).toBe('#1d4ed8')
  })

  it('Rincones gris', () => {
    expect(testUnitColorForRoute('RINCONES')).toBe('#6b7280')
    expect(testUnitColorForRoute('Rincones')).toBe('#6b7280')
  })

  it('Jaltepec naranja, sin importar mayúsculas ni acentos', () => {
    expect(testUnitColorForRoute('JALTEPEC')).toBe('#ea580c')
    expect(testUnitColorForRoute('Jaltepec')).toBe('#ea580c')
    expect(testUnitColorForRoute('jaltépec')).toBe('#ea580c')
    expect(testUnitColorForRoute('  JALTEPEC  ')).toBe('#ea580c')
  })

  it('una ruta desconocida queda azul', () => {
    expect(testUnitColorForRoute('OTRA RUTA')).toBe('#1d4ed8')
    expect(testUnitColorForRoute('')).toBe('#1d4ed8')
  })
})

describe('una unidad de prueba por ruta', () => {
  it('cada ruta tiene su propio id y nombre en los avisos', () => {
    const cuautepec = makeRun()
    const pedregal = createTestRun({
      routeId: 'route-2',
      routeName: 'PEDREGAL',
      destinationName: 'PEDREGAL',
      checkpoints: [bravo],
      times,
      workDate: '2026-12-06',
      startedAt: new Date(2026, 11, 6, 6, 0),
    })
    expect(cuautepec.unitId).toBe('test-prueba-cuautepec')
    expect(pedregal.unitId).toBe('test-prueba-pedregal')
    expect(cuautepec.unitId).not.toBe(pedregal.unitId)
    expect(cuautepec.displayName).toBe('PRUEBA CUAUTEPEC')
    expect(pedregal.displayName).toBe('PRUEBA PEDREGAL')
    expect(testUnitIdForRoute('Jaltepec')).toBe('test-prueba-jaltepec')
    expect(testUnitDisplayName('rincones')).toBe('PRUEBA RINCONES')
  })

  it('dos rutas cruzando el mismo punto registran su propia checada, sin contaminarse', () => {
    const cuautepec = makeRun()
    const pedregal = createTestRun({
      routeId: 'route-2',
      routeName: 'PEDREGAL',
      destinationName: 'PEDREGAL',
      checkpoints: [bravo],
      times,
      workDate: '2026-12-06',
      startedAt: new Date(2026, 11, 6, 6, 0),
    })
    const path = buildSimPath([bravoCoord], null, 'CUAUTEPEC')
    const positions = samplePath(path, new Date(2026, 11, 6, 6, 0))
    let prev: { lat: number; lng: number; at: Date } | null = null
    let recordC: ReturnType<typeof testUnitCrossing> = null
    let recordP: ReturnType<typeof testUnitCrossing> = null
    for (const pos of positions) {
      recordC = testUnitCrossing(cuautepec, prev, pos) ?? recordC
      recordP = testUnitCrossing(pedregal, prev, pos) ?? recordP
      prev = pos
      if (recordC && recordP) break
    }
    expect(recordC).not.toBeNull()
    expect(recordP).not.toBeNull()
    expect(recordC?.id).not.toBe(recordP?.id)
    expect(recordC?.notice).toContain('PRUEBA CUAUTEPEC')
    expect(recordP?.notice).toContain('PRUEBA PEDREGAL')
    expect(cuautepec.checkins).toHaveLength(1)
    expect(pedregal.checkins).toHaveLength(1)
  })
})

describe('createTestRun', () => {
  it('nace en salida, sin checadas y sin terminar', () => {
    const run = makeRun()
    expect(run.leg).toBe('salida')
    expect(run.retornoStartedAt).toBeNull()
    expect(run.checkins).toEqual([])
    expect(run.finished).toBe(false)
  })
})

describe('testUnitLegEvent', () => {
  const path = buildSimPath([bravoCoord, paraisoCoord], null, 'CUAUTEPEC')

  it('llegada al destino: da la vuelta', () => {
    const run = makeRun()
    const end = path[path.length - 1]
    expect(testUnitLegEvent(run, end, path)).toBe('turnaround')
    expect(testUnitLegEvent(run, path[0], path)).toBeNull()
  })

  it('de vuelta en la base: recorrido completo', () => {
    const run = makeRun()
    run.leg = 'retorno'
    expect(testUnitLegEvent(run, path[0], path)).toBe('complete')
    expect(testUnitLegEvent(run, path[path.length - 1], path)).toBeNull()
  })

  it('a mitad del camino: nada', () => {
    const run = makeRun()
    expect(testUnitLegEvent(run, pointAt(path, pathLengthM(path) / 2), path)).toBeNull()
  })
})

describe('unidad de prueba: recorrido completo sin rol armado', () => {
  it('sale, cruza BRAVO, da la vuelta, cruza PARAÍSO y completa — todo como PRUEBA', () => {
    const run = makeRun()
    const path = buildSimPath([bravoCoord, paraisoCoord], null, 'CUAUTEPEC')
    const start = new Date(2026, 11, 6, 6, 0)
    // Ida por el camino y vuelta por el mismo (ping-pong).
    const forward = samplePath(path, start)
    const back = samplePath([...path].reverse(), forward[forward.length - 1].at).slice(1)
    const positions = [...forward, ...back]

    let prev: { lat: number; lng: number; at: Date } | null = null
    let turnaroundAt: Date | null = null
    for (const pos of positions) {
      const record = testUnitCrossing(run, prev, pos)
      if (record) {
        expect(record.notice).toContain(TEST_UNIT_NUMBER)
      }
      const event = testUnitLegEvent(run, pos, path)
      if (event === 'turnaround' && run.leg === 'salida') {
        run.leg = 'retorno'
        run.retornoStartedAt = pos.at
        run.legDepartureAt = pos.at
        turnaroundAt = pos.at
      } else if (event === 'complete' && run.leg === 'retorno') {
        run.finished = true
      }
      prev = pos
      if (run.finished) break
    }

    expect(turnaroundAt).not.toBeNull()
    expect(run.finished).toBe(true)
    expect(run.checkins).toHaveLength(2)

    const bravoCheck = run.checkins.find((c) => c.checkpointName === 'BRAVO')
    expect(bravoCheck).toBeDefined()
    // Salió 06:00 + 25 min de banda = esperada 06:25; cruzó mucho
    // antes (el camino es corto a 30 km/h): temprano.
    expect(bravoCheck?.expectedAt).toEqual(new Date(2026, 11, 6, 6, 25))
    expect(bravoCheck?.status).toBe('temprano')
    expect(bravoCheck?.deltaMinutes).toBeLessThan(0)
    expect(bravoCheck?.notice).toContain('PRUEBA')
    expect(bravoCheck?.notice).toContain('BRAVO')

    const paraisoCheck = run.checkins.find((c) => c.checkpointName === 'PARAÍSO')
    expect(paraisoCheck).toBeDefined()
    // Esperada = llegada al destino + 30 min de banda.
    expect(paraisoCheck?.expectedAt.getTime()).toBe(
      (turnaroundAt as Date).getTime() + 30 * 60000,
    )
    expect(paraisoCheck?.notice).toContain('PRUEBA')
    expect(paraisoCheck?.notice).toContain('PARAÍSO')
  })

  it('sin duplicados: cruzar la misma línea dos veces solo registra una checada', () => {
    const run = makeRun()
    const path = buildSimPath([bravoCoord], null, 'CUAUTEPEC')
    const start = new Date(2026, 11, 6, 6, 0)
    const forward = samplePath(path, start)
    const back = samplePath([...path].reverse(), forward[forward.length - 1].at).slice(1)
    const positions = [...forward, ...back]
    let prev: { lat: number; lng: number; at: Date } | null = null
    for (const pos of positions) {
      testUnitCrossing(run, prev, pos)
      const event = testUnitLegEvent(run, pos, path)
      if (event === 'turnaround' && run.leg === 'salida') {
        run.leg = 'retorno'
        run.retornoStartedAt = pos.at
        run.legDepartureAt = pos.at
      } else if (event === 'complete' && run.leg === 'retorno') {
        run.finished = true
      }
      prev = pos
      if (run.finished) break
    }
    // BRAVO solo se cruza de ida (de vuelta ya está registrado).
    expect(run.checkins.filter((c) => c.checkpointName === 'BRAVO')).toHaveLength(1)
  })

  it('la hora esperada se cuenta desde la salida real detectada por GPS', () => {
    const run = makeRun()
    // La unidad salió de CENTRAL a las 06:05 (detectado al alejarse
    // de la base), no a las 06:00 del inicio: esperada 06:30.
    run.legDepartureAt = new Date(2026, 11, 6, 6, 5)
    const path = buildSimPath([bravoCoord], null, 'CUAUTEPEC')
    const start = new Date(2026, 11, 6, 6, 0)
    const positions = samplePath(path, start)
    let prev: { lat: number; lng: number; at: Date } | null = null
    let record: ReturnType<typeof testUnitCrossing> = null
    for (const pos of positions) {
      record = testUnitCrossing(run, prev, pos)
      if (record) break
      prev = pos
    }
    expect(record).not.toBeNull()
    expect(record?.expectedAt).toEqual(new Date(2026, 11, 6, 6, 30))
    expect(record?.notice).toContain('Unidad PRUEBA CUAUTEPEC salió de CENTRAL 06:05')
  })

  it('sin tiempo configurado para la banda: no registra checada', () => {
    const run = createTestRun({
      routeId: 'route-1',
      routeName: 'CUAUTEPEC',
      destinationName: 'CUAUTEPEC',
      checkpoints: [bravo],
      times: [],
      workDate: '2026-12-06',
      startedAt: new Date(2026, 11, 6, 6, 0),
    })
    const path = buildSimPath([bravoCoord], null, 'CUAUTEPEC')
    const positions = samplePath(path, new Date(2026, 11, 6, 6, 0))
    let prev: { lat: number; lng: number; at: Date } | null = null
    for (const pos of positions) {
      testUnitCrossing(run, prev, pos)
      prev = pos
    }
    expect(run.checkins).toEqual([])
  })
})

describe('testRunSummary (leyenda del Tablero compacto)', () => {
  it('sin corridas: sin iniciar', () => {
    expect(testRunSummary([], false)).toBe('Prueba: sin iniciar')
  })

  it('con corridas en curso: cuántas van', () => {
    expect(
      testRunSummary([{ finished: false }, { finished: false }, { finished: true }], false),
    ).toBe('Prueba: 2 en curso')
  })

  it('en pausa se dice pausa', () => {
    expect(testRunSummary([{ finished: false }], true)).toBe('Prueba: en pausa')
  })

  it('todas terminadas: terminada', () => {
    expect(testRunSummary([{ finished: true }, { finished: true }], false)).toBe(
      'Prueba: terminada',
    )
  })
})
