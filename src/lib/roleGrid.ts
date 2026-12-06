// Lógica pura de la tabla editable del rol (tipo hoja de cálculo), sin
// Supabase: parseo de horas escritas como en la hoja, detección de
// estados escritos en una celda y cálculo de columnas según el formato
// de la ruta. Testeable sin base de datos.
//
// Formatos fieles a la hoja real ("TRABAJO CENTRAL"):
// - Cuautepec y Pedregal: UNIDAD | TURNO | vueltas 1-7 con 2 horas cada
//   una (Central y destino); la 7MA solo trae Central.
// - Rincones: orden 1-16 + UNIDAD | TURNO | 1ª vuelta con 2 horas y
//   vueltas 2-8 con UNA sola hora cada una.
// - Jaltepec: lista de salidas HORARIO/UNIDAD, algunas con prefijo "SD".
import { SPECIAL_STATUSES } from './checador'
import type { CheckinStatus, RoleItem, RoleRound } from './checador'

/** Forma de las vueltas de un renglón. */
export interface RoundShape {
  /** La última vuelta solo trae llegada a Central (Cuautepec/Pedregal). */
  lastCentralOnly: boolean
  /** De la 2ª vuelta en adelante, una sola hora (Rincones). */
  singleTimeAfterFirst: boolean
}

/** Forma de las vueltas de un renglón, deducida de sus vueltas actuales
 *  (para generar horas nuevas sin inventar el formato de la ruta). */
export function roundShapeOf(rounds: RoleRound[]): RoundShape {
  if (rounds.length === 0) return defaultRoundShape()
  const last = rounds[rounds.length - 1]
  return {
    lastCentralOnly: last?.destination_at === null,
    singleTimeAfterFirst:
      rounds.length > 1 && rounds.slice(1).every((r) => r.destination_at === null),
  }
}

export function defaultRoundShape(): RoundShape {
  return { lastCentralOnly: true, singleTimeAfterFirst: false }
}

/** La forma del rol: la "angosta" (última vuelta solo Central, o una
 *  sola hora desde la 2ª) solo vale si TODOS los renglones con vueltas
 *  la cumplen. Si un solo renglón trae destino en su última vuelta (o
 *  en las vueltas 2+), la tabla necesita esas columnas: si el encabezado
 *  dijera una sola columna y el renglón pintara dos, la tabla se
 *  descuadra. Sin vueltas, la forma por defecto (Cuautepec/Pedregal). */
export function roleShapeOf(items: { rounds: RoleRound[] }[]): RoundShape {
  const withRounds = items.filter((i) => i.rounds.length > 0)
  if (withRounds.length === 0) return defaultRoundShape()
  const multi = withRounds.filter((i) => i.rounds.length > 1)
  return {
    lastCentralOnly: withRounds.every(
      (i) => roundShapeOf(i.rounds).lastCentralOnly,
    ),
    singleTimeAfterFirst:
      multi.length > 0
        ? multi.every((i) => roundShapeOf(i.rounds).singleTimeAfterFirst)
        : false,
  }
}

/** Nº máximo de vueltas de cualquier renglón: la tabla crece en
 *  columnas hasta ahí; los renglones con menos vueltas dejan sus celdas
 *  vacías y editables para agregar su hora. */
export function maxRoundsOf(items: { rounds: RoleRound[] }[]): number {
  return items.reduce((m, i) => Math.max(m, i.rounds.length), 0)
}

const CELL_TIME_AMPM = /^(\d{1,2}):(\d{2})\s*([ap])\.?m?\.?$/
const CELL_TIME_24 = /^(\d{1,2}):(\d{2})$/
const CELL_TIME_HOUR = /^(\d{1,2})$/

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Parsea una hora escrita como en la hoja y la normaliza a 24 h
 *  ("HH:MM"). Acepta "6:02" → "06:02", "06:02", "18:02", "6:02 pm" →
 *  "18:02", "12:15 am" → "00:15" y hasta la hora sola ("6" → "06:00").
 *  Sin AM/PM, la hora se toma literal: "6:02" es de la mañana y "1:52"
 *  es la 1:52 de la mañana — la celda muestra el valor guardado en 24 h,
 *  así que si era de la tarde se ve y se corrige ("1:52 pm" o "13:52").
 *  Devuelve null si el texto no es una hora válida. */
export function parseCellTime(raw: string): string | null {
  const s = raw.trim().toLowerCase()
  if (!s) return null
  const ampm = s.match(CELL_TIME_AMPM)
  if (ampm) {
    let h = Number(ampm[1])
    const min = Number(ampm[2])
    if (h < 1 || h > 12 || min > 59) return null
    if (ampm[3] === 'p' && h !== 12) h += 12
    if (ampm[3] === 'a' && h === 12) h = 0
    return `${pad2(h)}:${pad2(min)}`
  }
  const hm = s.match(CELL_TIME_24)
  if (hm) {
    const h = Number(hm[1])
    const min = Number(hm[2])
    if (h > 23 || min > 59) return null
    return `${pad2(h)}:${pad2(min)}`
  }
  const hour = s.match(CELL_TIME_HOUR)
  if (hour) {
    const h = Number(hour[1])
    if (h > 23) return null
    return `${pad2(h)}:00`
  }
  return null
}

function normalizeWord(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

/** Si el texto de una celda es un estado de la hoja (TALACHA, SE SALIÓ,
 *  PAGO, SANCION, NO SUBIO, NO LLEGO, TALLER, PERMISO), lo devuelve;
 *  insensible a acentos y mayúsculas ("se salió" = "SE SALIO"). En
 *  cualquier otro caso, null. */
export function detectStatusWord(raw: string): CheckinStatus | null {
  const norm = normalizeWord(raw)
  if (!norm) return null
  const found = SPECIAL_STATUSES.find((s) => normalizeWord(s.label) === norm)
  return found ? found.value : null
}

export type GridColumnKind =
  | 'order'
  | 'unit'
  | 'turno'
  | 'driver'
  | 'round-central'
  | 'round-destination'
  | 'round-single'
  | 'note'
  | 'actions'
  | 'hora'
  | 'sd'

export interface GridColumn {
  key: string
  label: string
  kind: GridColumnKind
  roundIndex?: number
}

/** Columnas de la tabla de vueltas: # | UNIDAD | TURNO | CHOFER | V1
 *  Central | V1 Destino | … | NOTA | acciones. La última vuelta solo
 *  trae Central cuando la forma lo dice, y en Rincones las vueltas 2+
 *  son una sola columna ("V2", "V3"…). */
export function buildVueltasColumns(shape: RoundShape, maxRounds: number): GridColumn[] {
  const cols: GridColumn[] = [
    { key: 'order', label: '#', kind: 'order' },
    { key: 'unit', label: 'UNIDAD', kind: 'unit' },
    { key: 'turno', label: 'TURNO', kind: 'turno' },
    { key: 'driver', label: 'CHOFER', kind: 'driver' },
  ]
  for (let i = 1; i <= maxRounds; i++) {
    if (shape.singleTimeAfterFirst && i > 1) {
      cols.push({ key: `r${i}`, label: `V${i}`, kind: 'round-single', roundIndex: i })
    } else if (shape.lastCentralOnly && i === maxRounds) {
      cols.push({
        key: `r${i}c`,
        label: `V${i} Central`,
        kind: 'round-central',
        roundIndex: i,
      })
    } else {
      cols.push(
        {
          key: `r${i}c`,
          label: `V${i} Central`,
          kind: 'round-central',
          roundIndex: i,
        },
        {
          key: `r${i}d`,
          label: `V${i} Destino`,
          kind: 'round-destination',
          roundIndex: i,
        },
      )
    }
  }
  cols.push(
    { key: 'note', label: 'NOTA', kind: 'note' },
    { key: 'actions', label: '', kind: 'actions' },
  )
  return cols
}

/** Columnas de la tabla de salidas de Jaltepec: # | HORA | UNIDAD | SD
 *  | NOTA | acciones. */
export function buildSalidasColumns(): GridColumn[] {
  return [
    { key: 'order', label: '#', kind: 'order' },
    { key: 'hora', label: 'HORA', kind: 'hora' },
    { key: 'unit', label: 'UNIDAD', kind: 'unit' },
    { key: 'sd', label: 'SD', kind: 'sd' },
    { key: 'note', label: 'NOTA', kind: 'note' },
    { key: 'actions', label: '', kind: 'actions' },
  ]
}

/** Salidas de Jaltepec ordenadas por hora (como en la hoja). */
export function sortSalidas<T extends RoleItem>(items: T[]): T[] {
  return [...items].sort((a, b) => a.departure_time.localeCompare(b.departure_time))
}
