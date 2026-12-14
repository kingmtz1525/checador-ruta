// Lógica pura del Checador Ruta: tiempos de checada, clasificación por
// tolerancia y distancia geográfica. Sin Supabase aquí, para que se pueda
// probar sin base de datos.
//
// Modelo fiel a la hoja real de Cesar ("TRABAJO CENTRAL", una pestaña por
// día): 4 rutas (CUAUTEPEC, PEDREGAL, RINCONES, JALTEPEC), todas salen de la
// base CENTRAL; el rol CAMBIA cada día (rotan unidades y turnos). Un rol es
// una instancia por día y ruta, con sus RENGLONES (uno por unidad, con su
// TURNO y sus vueltas); el rol se precarga copiando el día anterior o una
// base guardada por ruta, y se edita. JALTEPEC no tiene vueltas: es una
// lista de salidas (hora, unidad, marca "SD"). Las unidades se identifican
// por número o por nombre (JOSÉ, JUNIOR, MARIBEL, CAPIBARA).
//
// Las CHECADAS son puntos INTERMEDIOS (BRAVO, PARAÍSO, CHURUBUSCO) con
// tiempo esperado por banda horaria, no los extremos de la vuelta.
//
// La plataforma de GPS de las unidades (movilidad.com) es PARTICULAR y NO se
// usa: el registro automático se hace con el GPS del celular del chofer.

export type UnitStatus = 'activa' | 'taller' | 'fuera'
export type DriverStatus = 'activo' | 'inactivo'
export type WorkshopStatus = 'programado' | 'en_taller' | 'terminado'
export type RoleStatus = 'programado' | 'en_curso' | 'terminado'

/** Niveles de cuenta (3): 'dueno' = Cesar, checador de CENTRAL (ve todo,
 *  incluido el apartado oculto "Unidades y datos", y gestiona cuentas y
 *  rutas); 'jefe' = supervisor (ve todos los roles y el tablero de todas
 *  las rutas, pero NO el apartado oculto, NO gestiona cuentas ni rutas y
 *  NO edita nada); 'checador' = solo ve las rutas que se le asignaron. */
export type UserLevel = 'dueno' | 'jefe' | 'checador'

export const LEVEL_LABELS: Record<UserLevel, string> = {
  dueno: 'Dueño',
  jefe: 'Jefe',
  checador: 'Checador',
}

/** Una cuenta del sistema: su nivel y su nombre para mostrar. */
export interface ChecadorUser {
  user_id: string
  level: UserLevel
  name: string
  created_at: string
}

/** Una ruta asignada a un checador. */
export interface RouteAccess {
  user_id: string
  route_id: string
  granted_by: string | null
  granted_at: string
}

/** Formato del rol de una ruta: 'vueltas' (Cuautepec, Pedregal, Rincones)
 *  o 'salidas' (Jaltepec: lista de salidas HORARIO/UNIDAD). */
export type RouteFormat = 'vueltas' | 'salidas'

/** Extremo de la ruta: la base CENTRAL o el destino. */
export type BaseSide = 'central' | 'destino'

/** Sentido de una checada: la ida (sale de Central al destino) o el
 *  retorno (sale del destino a Central). */
export type CheckpointDirection = 'salida' | 'retorno'

/** Estatus de una checada: por hora (a tiempo/tarde/temprano) o uno de los
 *  estados especiales que aparecen en la hoja en vez de una hora. */
export type CheckinStatus =
  | 'a_tiempo'
  | 'tarde'
  | 'temprano'
  | 'talacha'
  | 'se_salio'
  | 'pago'
  | 'sancion'
  | 'no_subio'
  | 'no_llego'
  | 'taller'
  | 'permiso'
  | 'mantenimiento'
  | 'sin_chofer'
  | 'enfermo'
  | 'no_trabajo'
  | 'doctor'
  | 'no_hubo'
  | 'no_saco'
  | 'descompuesta'
  | 'no_arranco'
  | 'servicio'
  | 'ponchado'
  | 'vacio'
  | 'personal'
  | 'familiar'
  | 'motor'
  | 'puerta'
  | 'muelle'

export type CheckinSource = 'gps' | 'manual'

/** Estados especiales de la hoja, con su etiqueta tal como se escribe.
 *  Los 8 primeros son los de la v0; los demás salen del conteo real del
 *  archivo "TRABAJO CENTRAL" (migración 0003). */
export const SPECIAL_STATUSES: { value: CheckinStatus; label: string }[] = [
  { value: 'talacha', label: 'TALACHA' },
  { value: 'se_salio', label: 'SE SALIÓ' },
  { value: 'pago', label: 'PAGO' },
  { value: 'sancion', label: 'SANCION' },
  { value: 'no_subio', label: 'NO SUBIO' },
  { value: 'no_llego', label: 'NO LLEGO' },
  { value: 'taller', label: 'TALLER' },
  { value: 'permiso', label: 'PERMISO' },
  { value: 'mantenimiento', label: 'MANTENIMIENTO' },
  { value: 'sin_chofer', label: 'SIN CHOFER' },
  { value: 'enfermo', label: 'ENFERMO' },
  { value: 'no_trabajo', label: 'NO TRABAJO' },
  { value: 'doctor', label: 'DOCTOR' },
  { value: 'no_hubo', label: 'NO HUBO' },
  { value: 'no_saco', label: 'NO SACO' },
  { value: 'descompuesta', label: 'DESCOMPUESTA' },
  { value: 'no_arranco', label: 'NO ARRANCÓ' },
  { value: 'servicio', label: 'SERVICIO' },
  { value: 'ponchado', label: 'PONCHADO' },
  { value: 'vacio', label: 'VACÍO' },
  { value: 'personal', label: 'PERSONAL' },
  { value: 'familiar', label: 'FAMILIAR' },
  { value: 'motor', label: 'MOTOR' },
  { value: 'puerta', label: 'PUERTA' },
  { value: 'muelle', label: 'MUELLE' },
]

/** ¿El estatus es uno de los especiales (sin hora real)? */
export function isSpecialStatus(status: CheckinStatus): boolean {
  return SPECIAL_STATUSES.some((s) => s.value === status)
}

export function specialLabel(status: CheckinStatus): string {
  return SPECIAL_STATUSES.find((s) => s.value === status)?.label ?? status
}

export interface Route {
  id: string
  user_id: string
  name: string
  description: string
  format: RouteFormat
  created_at: string
}

export interface Base {
  id: string
  route_id: string
  name: string
  side: BaseSide
  lat: number | null
  lng: number | null
  /** Radio de geocerca en metros: dentro de él la unidad "está en la
   *  base" y al salir se detecta la salida por GPS. Columna de la
   *  migración 0007 (default 100); antes de aplicarla llega undefined
   *  y se usa 100. */
  radius_m?: number
  created_at: string
}

/** Checada: punto INTERMEDIO de control por ruta y sentido. NO es un
 *  extremo de la vuelta: las llegadas a los extremos van en las vueltas
 *  del rol. El tiempo esperado depende del horario: está en
 *  `checador_checkpoint_times`, por banda horaria. */
export interface Checkpoint {
  id: string
  route_id: string
  name: string
  order_index: number
  direction: CheckpointDirection
  lat: number | null
  lng: number | null
  /** Radio en metros (legado): el cruce ya NO lo usa; la checada es una
   *  línea de lado a lado de la carretera (ver `bearing_deg` y
   *  `line_length_m`). Se conserva en la base sin borrarlo. */
  radius_m: number
  /** Orientación de la línea de checada, en grados desde el norte;
   *  NULL = 40° (perpendicular al corredor Tulancingo–Cuautepec).
   *  Columna de la migración 0004; antes de aplicarla llega undefined
   *  y `checkpointLine` usa el valor por defecto. */
  bearing_deg: number | null
  /** Largo de la línea de checada en metros; NULL = 30 m. Igual que
   *  `bearing_deg`: columna de la migración 0004. */
  line_length_m: number | null
  /** Tolerancia de "a tiempo" de ESTE punto, en minutos (±). Columna
   *  de la migración 0007 (default 3); antes de aplicarla llega
   *  undefined y se usa la tolerancia por defecto (±3). */
  tolerance_min?: number
  created_at: string
}

/** Motivo por el que NO se puede quitar un punto de checada: ya tiene
 *  checadas registradas y borrar el punto las borraría en cascada
 *  (`checador_checkins.checkpoint_id` es ON DELETE CASCADE), así que la
 *  historia no se borra. Null = se puede quitar: sus tiempos por banda
 *  (`checkpoint_times`) sí se borran con él, porque son configuración y
 *  se vuelven a capturar. */
export function checkpointDeleteBlockReason(
  checkinCount: number,
  name: string,
): string | null {
  if (checkinCount <= 0) return null
  return (
    `No se puede quitar ${name}: ya tiene ${checkinCount} checada` +
    `${checkinCount === 1 ? '' : 's'} registrada${checkinCount === 1 ? '' : 's'} ` +
    `y borrar el punto las borraría.`
  )
}

/** Tiempo esperado de una checada para una banda horaria: de `band_start`
 *  a `band_end` (hora del día), el paso tarda `expected_minutes` desde la
 *  salida. Los tiempos NO están en la hoja: los captura el checador en la
 *  app, desde su experiencia (varían por el tráfico según la hora). */
export interface CheckpointTime {
  id: string
  checkpoint_id: string
  band_start: string
  band_end: string
  expected_minutes: number
  created_at: string
}

export interface Driver {
  id: string
  user_id: string
  name: string
  phone: string
  /** Licencia en texto libre (v0). El módulo Choferes usa license_type
   *  y license_expiry (migración 0008); esta columna no se toca. */
  license: string
  status: DriverStatus
  /** Tipo de licencia: 'Transporte Público / Mercantil', 'Tipo A',
   *  'Tipo B', 'Otra' o '' sin especificar (migración 0008). */
  license_type?: string
  /** Vigencia de la licencia (YYYY-MM-DD) o null sin fecha. */
  license_expiry?: string | null
  /** ¿Cuenta con tarjetón? (migración 0008). */
  has_tarjeton?: boolean
  tarjeton_folio?: string
  /** Vigencia del tarjetón (YYYY-MM-DD) o null sin fecha. */
  tarjeton_expiry?: string | null
  created_at: string
}

export interface Unit {
  id: string
  user_id: string
  unit_number: string
  plates: string
  brand: string
  model_year: number | null
  status: UnitStatus
  /** Chofer de planta. */
  driver_id: string | null
  notes: string
  /** Ruta asignada (migración 0008); null = sin ruta. */
  route_id?: string | null
  /** Modelo (ej. "Urvan"); la marca va en `brand`. */
  model?: string
  /** Suplente temporal: releva al de planta sin perderlo. */
  substitute_driver_id?: string | null
  /** Desde cuándo está el suplente (YYYY-MM-DD). */
  substitute_since?: string | null
  concession_number?: string
  concession_expiry?: string | null
  insurance_policy?: string
  insurance_expiry?: string | null
  circulation_expiry?: string | null
  created_at: string
}

/** Tipo de cambio de chofer en una unidad: suplente temporal (el de
 *  planta se conserva), cambio definitivo de planta, o el regreso del
 *  de planta cuando termina la suplencia. */
export type DriverChangeKind = 'suplente' | 'definitivo' | 'regreso'

/** Registro del historial de cambios de chofer (migración 0008). */
export interface DriverChange {
  id: string
  user_id: string
  unit_id: string
  from_driver_id: string | null
  to_driver_id: string | null
  kind: DriverChangeKind
  created_at: string
}

export interface Workshop {
  id: string
  unit_id: string
  work_date: string
  description: string
  cost: number
  status: WorkshopStatus
  created_at: string
}

export interface Permit {
  id: string
  unit_id: string
  name: string
  expires_at: string
  notes: string
  created_at: string
}

/** El rol de un día y ruta: la instancia que se precarga (copia del día
 *  anterior o de la base guardada) y se edita. `notes` son las notas del
 *  día: sustituciones, el aviso de errores y las notas al margen
 *  (frecuencia y dinero). */
export interface Role {
  id: string
  user_id: string
  route_id: string
  work_date: string
  notes: string
  status: RoleStatus
  created_at: string
}

/** Un renglón del rol: una unidad con su TURNO (hora de inicio). En
 *  Jaltepec el renglón es una SALIDA: `departure_time` es la hora de la
 *  salida y `mark` guarda el prefijo "SD" cuando lo lleva; no tiene
 *  vueltas. `note` es la nota libre del renglón. */
export interface RoleItem {
  id: string
  role_id: string
  unit_id: string | null
  order_index: number
  /** TURNO en rutas de vueltas; hora de la salida en Jaltepec (24 h). */
  departure_time: string
  driver_id: string | null
  /** Marca de texto de la salida (ej. "SD" en Jaltepec). */
  mark: string
  note: string
  created_at: string
}

/** Una vuelta de un renglón: las horas esperadas de llegada a los
 *  extremos. Cada hora es nula por separado: la 7MA de Cuautepec/Pedregal
 *  solo trae Central, y las vueltas 2-8 de Rincones traen una sola hora.
 *  `status` es un estado especial de la hoja en vez de una hora; `note`
 *  es nota libre (otra ruta, un rango, una anotación). */
export interface RoleRound {
  id: string
  item_id: string
  round_index: number
  central_at: string | null
  destination_at: string | null
  status: CheckinStatus | null
  note: string
  created_at: string
}

/** Una vuelta de una base guardada (jsonb en `checador_role_templates`). */
export interface TemplateRound {
  round_index: number
  central_at: string | null
  destination_at: string | null
  status: CheckinStatus | null
  note: string
}

/** Un renglón de una base guardada (jsonb en `checador_role_templates`). */
export interface TemplateItem {
  unit_id: string | null
  unit_number: string
  order_index: number
  departure_time: string
  driver_id: string | null
  mark: string
  note: string
  rounds: TemplateRound[]
}

/** Base guardada por ruta: unidades habituales + turnos base + patrón de
 *  vueltas. Una por ruta; la app la copia para generar el rol de un día. */
export interface RoleTemplate {
  id: string
  user_id: string
  route_id: string
  name: string
  notes: string
  items: TemplateItem[]
  updated_at: string
  created_at: string
}

export interface Checkin {
  id: string
  role_id: string
  item_id: string
  checkpoint_id: string
  round_index: number
  expected_at: string
  actual_at: string | null
  delta_minutes: number | null
  status: CheckinStatus | null
  source: CheckinSource | null
  note: string
  created_at: string
}

export interface Position {
  id: string
  unit_id: string
  role_id: string | null
  lat: number
  lng: number
  recorded_at: string
}

/** Fuente de una salida real: anotada a mano o detectada por GPS. */
export type DepartureSource = 'manual' | 'gps'

/** Salida REAL de una unidad desde una base: cuándo salió de verdad
 *  (no el TURNO programado). Una por vuelta: único (item_id,
 *  round_index), la del tramo que se está haciendo (salida = desde
 *  CENTRAL, retorno = desde el destino). `base_name` es una foto del
 *  nombre de la base al registrarla, para que la salida siga diciendo
 *  de dónde salió aunque la base se borre después (`base_id` queda en
 *  NULL). `user_id` es quien la registra. */
export interface Departure {
  id: string
  user_id: string
  route_id: string
  item_id: string
  round_index: number
  base_id: string | null
  base_name: string
  unit_id: string | null
  departed_at: string
  source: DepartureSource | null
  created_at: string
}

/** Salida real de una vuelta, lista para calcular tiempos: hora, base y
 *  de qué lado sale (central = tramo de salida, destino = retorno). */
export interface RoundDeparture {
  at: Date
  baseName: string
  baseSide: BaseSide
  source: DepartureSource
}

/** Tipo de un registro manual del reporte del día. */
export type ReportEntryType = 'taller' | 'permiso' | 'se_salio' | 'sancion' | 'otro'

export const REPORT_ENTRY_TYPES: { value: ReportEntryType; label: string }[] = [
  { value: 'taller', label: 'Taller' },
  { value: 'permiso', label: 'Permiso' },
  { value: 'se_salio', label: 'Se salió' },
  { value: 'sancion', label: 'Sanción' },
  { value: 'otro', label: 'Otro' },
]

export function reportEntryLabel(type: ReportEntryType): string {
  return REPORT_ENTRY_TYPES.find((t) => t.value === type)?.label ?? type
}

/** Un registro manual del reporte del día: lo que pasó durante el día,
 *  anotado a mano por el checador (ej. "la unidad 20 se sale al taller").
 *  NO es un resumen automático de checadas. `unit_number` es texto libre
 *  y puede ir vacío cuando el suceso no es de una unidad. */
export interface ReportEntry {
  id: string
  user_id: string
  route_id: string
  work_date: string
  unit_number: string
  entry_type: ReportEntryType
  note: string
  created_at: string
}

/** Tolerancia de "a tiempo" en minutos, configurable en la app. */
export const DEFAULT_TOLERANCE_MIN = 3

/** Tolerancia válida de una checada: entero entre 0 y 30 minutos; lo
 *  que no sea un número cae a la tolerancia por defecto (±3). */
export function clampToleranceMin(value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return DEFAULT_TOLERANCE_MIN
  }
  return Math.min(30, Math.max(0, Math.round(value)))
}

/** Radio de la tierra en metros (para haversine). */
const EARTH_RADIUS_M = 6371000

/** Minutos de diferencia entre la hora real y la esperada (real − esperado).
 *  Positivo = tarde, negativo = temprano. */
export function deltaMinutes(expected: Date, actual: Date): number {
  return Math.round((actual.getTime() - expected.getTime()) / 60000)
}

/** Clasifica una checada por hora según su diferencia y la tolerancia. */
export function classifyCheckin(delta: number, toleranceMin = DEFAULT_TOLERANCE_MIN): CheckinStatus {
  if (delta > toleranceMin) return 'tarde'
  if (delta < -toleranceMin) return 'temprano'
  return 'a_tiempo'
}

/** Hora esperada de una checada: salida de la base + minutos esperados. */
export function expectedAt(departure: Date, expectedMinutes: number): Date {
  return new Date(departure.getTime() + expectedMinutes * 60000)
}

/** Etiqueta de una vuelta: 1 → "1ª vuelta". */
export function roundLabel(n: number): string {
  return `${n}ª vuelta`
}

/** Distancia en metros entre dos puntos (fórmula de haversine). */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a))
}

/** ¿La posición está dentro del radio (en metros) de la checada? */
export function withinRadius(
  lat: number,
  lng: number,
  checkpointLat: number,
  checkpointLng: number,
  radiusM: number,
): boolean {
  return haversineMeters(lat, lng, checkpointLat, checkpointLng) <= radiusM
}

/** Fecha local de hoy en formato YYYY-MM-DD (hora del teléfono). */
export function todayLocal(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const SHORT_WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const SHORT_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
]

/** Fecha corta en español para la cabecera: "Lun, 14 dic" (día corto
 *  con primera letra mayúscula, número y mes corto). */
export function shortDateLabel(d = new Date()): string {
  return `${SHORT_WEEKDAYS[d.getDay()]}, ${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`
}

/** Une fecha (YYYY-MM-DD) y hora (HH:MM) en un Date local. */
export function combineDateTime(date: string, time: string): Date {
  const [y, mo, da] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  return new Date(y, mo - 1, da, h, mi)
}

/** Días que faltan para que venza un permiso (negativo = ya vencido). */
export function daysUntil(dateStr: string, from = new Date()): number {
  const [y, mo, da] = dateStr.split('-').map(Number)
  const target = new Date(y, mo - 1, da)
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  return Math.round((target.getTime() - start.getTime()) / 86400000)
}

/** Estatus de un permiso según los días que faltan para vencer: por
 *  vencer cuando faltan 15 días o menos. */
export type PermitStatus = 'vigente' | 'por_vencer' | 'vencido'

export function permitStatus(daysLeft: number): PermitStatus {
  if (daysLeft < 0) return 'vencido'
  if (daysLeft <= 15) return 'por_vencer'
  return 'vigente'
}

/** Texto corto de la diferencia: "+5 min tarde", "a tiempo", "−4 min temprano". */
export function deltaLabel(delta: number, toleranceMin = DEFAULT_TOLERANCE_MIN): string {
  const status = classifyCheckin(delta, toleranceMin)
  if (status === 'a_tiempo') return 'a tiempo'
  if (status === 'tarde') return `+${delta} min tarde`
  return `${delta} min temprano`
}

/** Hora en formato HH:MM de un ISO/timestamptz (hora local). */
export function timeLabel(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Suma minutos a una hora HH:MM y devuelve HH:MM (da la vuelta a las
 *  24 h si pasa de medianoche, como la hoja que escribe 1:52 = 13:52). */
export function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number)
  const total = ((h * 60 + m + minutes) % 1440 + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** Horas de las vueltas derivadas del TURNO con el patrón de la ruta
 *  (aprox: primera llegada a Central ~65 min después del turno, luego
 *  cada tramo ~70 min, y así). SIEMPRE editables: es solo el punto de
 *  partida; el checador ajusta cada hora. `lastCentralOnly` = la última
 *  vuelta solo trae llegada a Central (Cuautepec/Pedregal, 8VA vuelta).
 *  `singleTimeAfterFirst` = de la 2ª vuelta en adelante, una sola hora
 *  (Rincones). */
export function deriveRounds(
  departureTime: string,
  count: number,
  opts: { lastCentralOnly?: boolean; singleTimeAfterFirst?: boolean } = {},
): { centralAt: string | null; destinationAt: string | null }[] {
  const out: { centralAt: string | null; destinationAt: string | null }[] = []
  let cursor = departureTime
  for (let i = 1; i <= count; i++) {
    const isLast = i === count
    const single = opts.singleTimeAfterFirst && i > 1
    cursor = addMinutesToTime(cursor, i === 1 ? 65 : 70)
    const centralAt = cursor
    if (single || (opts.lastCentralOnly && isLast)) {
      out.push({ centralAt, destinationAt: null })
      continue
    }
    cursor = addMinutesToTime(cursor, 70)
    out.push({ centralAt, destinationAt: cursor })
  }
  return out
}

/** Convierte una hora de la hoja (12 h SIN AM/PM, ej. "1:52" = 13:52) a
 *  24 h ("HH:MM"). La jornada corre de ~05:00 a ~22:00: las horas 1-4 son
 *  de la tarde (13-16), 5-11 de la mañana y 12 es mediodía. Devuelve null
 *  si el texto no es una hora válida. La app guarda todo en 24 h. */
export function sheetTimeTo24h(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h < 1 || h > 12 || min > 59) return null
  const h24 = h === 12 ? 12 : h <= 4 ? h + 12 : h
  return `${String(h24).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

export interface ExpectedCheckin {
  roundIndex: number
  checkpoint: Checkpoint
  /** Hora de salida de referencia de esa vuelta para la banda horaria:
   *  en salida es la llegada a Central de la vuelta; en retorno, la
   *  llegada al destino de la vuelta. Cuando hay salida real registrada
   *  desde la base de este tramo, es la hora de esa salida. */
  departureRef: string
  /** Hora esperada del paso; null si la checada no tiene tiempo
   *  configurado para esa banda horaria. */
  expectedAt: Date | null
  /** Salida real de esta vuelta cuando existe y es de la base de la
   *  que sale este tramo: la hora esperada se cuenta desde ella, no
   *  desde la hora programada de la vuelta. Null si no hay salida real
   *  o si es de la otra base (ese tramo sigue con la hora programada). */
  departure: RoundDeparture | null
}

/** Minutos esperados de una checada para una hora de salida (HH:MM):
 *  la banda que contiene esa hora. Null si no hay banda configurada. */
export function expectedMinutesFor(times: CheckpointTime[], departure: string): number | null {
  const t = times.find((b) => b.band_start <= departure && departure < b.band_end)
  return t ? t.expected_minutes : null
}

/** Checadas esperadas de UN RENGLÓN: por cada vuelta, cada checada
 *  intermedia de la ruta, con su hora esperada según la banda horaria que
 *  corresponde a la hora de salida de esa vuelta. Si una checada no tiene
 *  tiempo configurado para esa banda, se lista con expectedAt null para que
 *  el checador la configure. Si la vuelta no trae la hora de referencia
 *  (ej. 7MA vuelta solo Central, o vueltas 2-8 de Rincones con una sola
 *  hora), esa checada se omite. Con `departures` (salidas reales por
 *  vuelta), la hora esperada de un tramo se cuenta desde la salida REAL
 *  cuando existe y es de la base de la que sale ese tramo (salida =
 *  CENTRAL, retorno = destino); si no, como antes, desde la hora
 *  programada de la vuelta. */
export function expectedCheckinsForItem(
  role: Role,
  rounds: RoleRound[],
  checkpoints: Checkpoint[],
  times: CheckpointTime[],
  departures?: Map<number, RoundDeparture>,
): ExpectedCheckin[] {
  const out: ExpectedCheckin[] = []
  const byCheckpoint = new Map<string, CheckpointTime[]>()
  for (const t of times) {
    const list = byCheckpoint.get(t.checkpoint_id) ?? []
    list.push(t)
    byCheckpoint.set(t.checkpoint_id, list)
  }
  for (const round of [...rounds].sort((a, b) => a.round_index - b.round_index)) {
    for (const cp of [...checkpoints].sort((a, b) => a.order_index - b.order_index)) {
      // Salida real de esta vuelta para este tramo: solo vale si es de
      // la base de la que sale el tramo (CENTRAL en salida, destino en
      // retorno). Si es de la otra base, ese tramo sigue con la hora
      // programada (la salida real es del otro tramo de la vuelta).
      const dep = departures?.get(round.round_index) ?? null
      const depApplies =
        dep !== null &&
        ((cp.direction === 'salida' && dep.baseSide === 'central') ||
          (cp.direction === 'retorno' && dep.baseSide === 'destino'))
      if (depApplies && dep !== null) {
        const refHHMM = hhmm(dep.at)
        const minutes = expectedMinutesFor(byCheckpoint.get(cp.id) ?? [], refHHMM)
        out.push({
          roundIndex: round.round_index,
          checkpoint: cp,
          departureRef: refHHMM,
          expectedAt:
            minutes === null ? null : new Date(dep.at.getTime() + minutes * 60000),
          departure: dep,
        })
        continue
      }
      const departureRef = cp.direction === 'salida' ? round.central_at : round.destination_at
      if (departureRef === null) continue
      const minutes = expectedMinutesFor(byCheckpoint.get(cp.id) ?? [], departureRef)
      out.push({
        roundIndex: round.round_index,
        checkpoint: cp,
        departureRef,
        expectedAt:
          minutes === null
            ? null
            : new Date(combineDateTime(role.work_date, departureRef).getTime() + minutes * 60000),
        departure: null,
      })
    }
  }
  return out
}

/** Hora local HH:MM de un Date. */
export function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
