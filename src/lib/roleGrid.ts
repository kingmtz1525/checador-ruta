// Lógica pura de la tabla editable del rol (tipo hoja de cálculo), sin
// Supabase: parseo de horas escritas como en la hoja, detección de
// estados escritos en una celda y cálculo de columnas según el formato
// de la ruta. Testeable sin base de datos.
//
// Formatos fieles a la hoja real ("TRABAJO CENTRAL"):
// - Cuautepec y Pedregal: UNIDAD | TURNO | vueltas 1-8 con 2 horas cada
//   una (Central y destino); la 8VA solo trae Central.
// - Rincones: orden 1-16 + UNIDAD | TURNO | 1ª vuelta con 2 horas y
//   vueltas 2-8 con UNA sola hora cada una.
// - Jaltepec: lista de salidas HORARIO/UNIDAD, algunas con prefijo "SD".
import { SPECIAL_STATUSES, addMinutesToTime, deriveRounds } from './checador'
import type { CheckinStatus, RoleItem, RoleRound } from './checador'

/** Vueltas que se generan al agregar un renglón con unidad a un rol
 *  vacío (Cuautepec, Pedregal y Rincones llevan 8, como la hoja). */
export const DEFAULT_ROUND_COUNT = 8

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

/** Minutos desde medianoche de una hora 24 h ("HH:MM"). */
export function toMinutes24(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** Muestra una hora guardada en 24 h como en la hoja: 12 h SIN AM/PM
 *  ("14:00" → "2:00", "06:02" → "6:02", "12:15" → "12:15"). La jornada
 *  corre de ~05:00 a ~22:00, así que "12:15" se lee como mediodía. */
export function to12hDisplay(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${pad2(m)}`
}

/** Regla de secuencia de la hoja: una hora escrita sin AM/PM (1–12)
 *  se interpreta como AM, salvo que así quede MENOR O IGUAL que la hora
 *  anterior del renglón (`previous24`, en 24 h), en cuyo caso es PM
 *  (+12 h). La jornada crece durante el día: después de las 12:58,
 *  "2:00" es las 14:00; después de las 5:30, "6:02" sigue siendo las
 *  06:02. Las 12 nunca se mueven (12 es mediodía). Sin hora anterior,
 *  la hora se toma literal como AM. */
function applySequence(h: number, min: number, previous24?: string | null): string {
  if (h === 12 || !previous24) return `${pad2(h)}:${pad2(min)}`
  if (h * 60 + min <= toMinutes24(previous24)) {
    return `${pad2(h + 12)}:${pad2(min)}`
  }
  return `${pad2(h)}:${pad2(min)}`
}

/** Parsea una hora escrita como en la hoja y la normaliza a 24 h
 *  ("HH:MM"). Acepta "6:02" → "06:02", "06:02", "18:02", "6:02 pm" →
 *  "18:02", "12:15 am" → "00:15" y hasta la hora sola ("6" → "06:00").
 *  Con `previous24` (la hora de la celda anterior del renglón, en 24 h)
 *  aplica la regla de secuencia: sin AM/PM explícito, "2:00" después
 *  de las 12:58 es 14:00. Con "pm"/"am" escrito, eso manda sobre la
 *  regla. Devuelve null si el texto no es una hora válida.
 *
 *  Ida y vuelta: una celda guardada como 14:00 se muestra "2:00"; al
 *  reeditarla, la regla la devuelve a 14:00 porque 02:00 es menor que
 *  la hora anterior (12:58), así que no se corrompe. */
export function parseCellTime(raw: string, previous24?: string | null): string | null {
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
    if (h === 0 || h > 12) return `${pad2(h)}:${pad2(min)}`
    return applySequence(h, min, previous24)
  }
  const hour = s.match(CELL_TIME_HOUR)
  if (hour) {
    const h = Number(hour[1])
    if (h > 23) return null
    if (h === 0 || h > 12) return `${pad2(h)}:00`
    return applySequence(h, 0, previous24)
  }
  return null
}

/** Hora anterior (24 h) de una celda de vuelta, para la regla de
 *  secuencia: la hora de la celda que va antes en el mismo renglón.
 *  Para el destino de una vuelta, su propia Central; para la Central
 *  de una vuelta, el destino (o la Central) de la vuelta anterior que
 *  sí tenga hora; si no hay ninguna, el TURNO del renglón. */
export function previousTimeFor(
  rounds: RoleRound[],
  roundIndex: number,
  field: 'centralAt' | 'destinationAt',
  turno: string,
): string {
  if (field === 'destinationAt') {
    const self = rounds.find((r) => r.round_index === roundIndex)
    if (self?.central_at) return self.central_at
  }
  for (let i = roundIndex - 1; i >= 1; i--) {
    const prev = rounds.find((r) => r.round_index === i)
    if (!prev) continue
    if (prev.destination_at) return prev.destination_at
    if (prev.central_at) return prev.central_at
  }
  return turno
}

function normalizeWord(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

/** Alias que se escriben en la hoja para un estado (claves ya
 *  normalizadas: sin acentos, en minúsculas, un solo espacio). "NO SACÓ"
 *  y "NO TRABAJÓ" no necesitan alias: normalizados son "no saco" y "no
 *  trabajo", iguales a sus etiquetas. */
const STATUS_ALIASES: Record<string, CheckinStatus> = {
  mantto: 'mantenimiento',
  'no trabaja': 'no_trabajo',
  ponchada: 'ponchado',
  medico: 'doctor',
  'p. personal': 'personal',
  'p. familiar': 'familiar',
  salio: 'se_salio',
}

/** Si el texto de una celda es un estado de la hoja (TALACHA, SE SALIÓ,
 *  PAGO, SANCION, NO SUBIO, NO LLEGO, TALLER, PERMISO, MANTENIMIENTO,
 *  SIN CHOFER…), lo devuelve; insensible a acentos y mayúsculas
 *  ("se salió" = "SE SALIO") y con alias ("MANTTO" = MANTENIMIENTO,
 *  "P. PERSONAL" = PERSONAL). En cualquier otro caso, null. */
export function detectStatusWord(raw: string): CheckinStatus | null {
  const norm = normalizeWord(raw)
  if (!norm) return null
  const byLabel = SPECIAL_STATUSES.find((s) => normalizeWord(s.label) === norm)
  if (byLabel) return byLabel.value
  return STATUS_ALIASES[norm] ?? null
}

/** Horas de la SIGUIENTE vuelta de un renglón (la que se agrega con ＋,
 *  por renglón o a todo el rol). Sin vueltas, es la primera vuelta
 *  derivada del TURNO (primera Central a los 65 min, como al generar el
 *  renglón); con vueltas, deriva de la última que trae (patrón 70 min).
 *  Respeta la forma: en Rincones la vuelta nueva trae una sola hora, y
 *  la última de Cuautepec/Pedregal solo trae Central. */
export function nextRoundTimes(
  rounds: RoleRound[],
  turno: string,
  shape: RoundShape,
): { centralAt: string | null; destinationAt: string | null } {
  if (rounds.length === 0) {
    return deriveRounds(turno, 1, {
      lastCentralOnly: false,
      singleTimeAfterFirst: shape.singleTimeAfterFirst,
    })[0]
  }
  // La última es la de mayor round_index (los renglones pueden traer
  // huecos: ej. CAPIBARA con vueltas 1, 2, 3 y 5, sin la 4).
  const last = rounds.reduce((a, b) => (b.round_index > a.round_index ? b : a))
  const base = last?.destination_at ?? last?.central_at ?? turno
  const central = addMinutesToTime(base, 70)
  const destination =
    shape.singleTimeAfterFirst || shape.lastCentralOnly
      ? null
      : addMinutesToTime(central, 70)
  return { centralAt: central, destinationAt: destination }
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

const ORDINALS = [
  'PRIMERA',
  'SEGUNDA',
  'TERCERA',
  'CUARTA',
  'QUINTA',
  'SEXTA',
  'SÉPTIMA',
  'OCTAVA',
  'NOVENA',
  'DÉCIMA',
  'UNDÉCIMA',
  'DUODÉCIMA',
]

/** "PRIMERA VUELTA", "SEGUNDA VUELTA"…; más allá de 12, "13ª VUELTA". */
export function vueltaLabel(i: number): string {
  const ord = ORDINALS[i - 1]
  return `${ord ?? `${i}ª`} VUELTA`
}

export interface VueltasGroup {
  /** "PRIMERA VUELTA", "SEGUNDA VUELTA"… (fila superior del encabezado). */
  label: string
  /** Columnas que agrupa. */
  span: number
  /** Sub-encabezados de la segunda fila ("CENTRAL" y el destino); null =
   *  el grupo ocupa las dos filas (vueltas de una sola hora en Rincones). */
  sub: string[] | null
  roundIndex: number
}

/** Grupos del encabezado de dos filas, como la hoja: arriba el nombre
 *  de la vuelta ("PRIMERA VUELTA"…) y debajo "CENTRAL" y el nombre del
 *  destino en mayúsculas ("CUAUTEPEC", "PEDREGAL", "RINCONES"). En
 *  Rincones las vueltas 2–8 son una sola columna y su grupo ocupa las
 *  dos filas. */
export function buildVueltasGroups(
  shape: RoundShape,
  maxRounds: number,
  destinationName: string,
): VueltasGroup[] {
  const groups: VueltasGroup[] = []
  for (let i = 1; i <= maxRounds; i++) {
    if (shape.singleTimeAfterFirst && i > 1) {
      groups.push({ label: vueltaLabel(i), span: 1, sub: null, roundIndex: i })
    } else if (shape.lastCentralOnly && i === maxRounds) {
      groups.push({ label: vueltaLabel(i), span: 1, sub: ['CENTRAL'], roundIndex: i })
    } else {
      groups.push({
        label: vueltaLabel(i),
        span: 2,
        sub: ['CENTRAL', destinationName],
        roundIndex: i,
      })
    }
  }
  return groups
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
