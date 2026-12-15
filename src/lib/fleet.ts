// Lógica pura de los módulos Unidades y Choferes: semáforo de
// documentos por fecha de vigencia, alertas de una unidad (papeles de
// la unidad y de sus choferes), filtros, choferes y unidades por
// ruta, búsqueda sin acentos, teléfono de 10 dígitos y etiquetas de
// suplente e historial. Sin Supabase aquí, para poder probarlo.

import { daysUntil, todayLocal, type Driver, type DriverChange, type Unit, type UnitStatus } from './checador'

/** Semáforo de un documento según su vigencia. */
export type DocStatus = 'vigente' | 'por_vencer' | 'vencido' | 'sin_fecha'

/** Días de anticipación del amarillo "por vencer". */
export const DOC_WARN_DAYS = 30

export const DOC_STATUS_LABELS: Record<DocStatus, string> = {
  vigente: 'Vigente',
  por_vencer: 'Por vencer',
  vencido: 'Vencido',
  sin_fecha: 'Sin fecha',
}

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

/** Fecha corta con año: "12 mar 2027". Entrada YYYY-MM-DD. */
export function shortDateWithYear(dateStr: string): string {
  const [y, mo, da] = dateStr.split('-').map(Number)
  if (!y || !mo || !da) return dateStr
  return `${da} ${SHORT_MONTHS[mo - 1]} ${y}`
}

/** Día y mes cortos de un instante: "14 dic" (para el historial). */
export function dayMonthLabel(d: Date): string {
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`
}

/** Semáforo de una vigencia: sin fecha = gris; ya pasó = rojo; vence
 *  hoy o en los próximos 30 días = amarillo; más lejos = verde.
 *  Devuelve también los días restantes (negativo = vencido hace). */
export function docStatus(
  expiry: string | null | undefined,
  today = new Date(),
): { status: DocStatus; daysLeft: number | null } {
  if (!expiry) return { status: 'sin_fecha', daysLeft: null }
  const daysLeft = daysUntil(expiry, today)
  if (daysLeft < 0) return { status: 'vencido', daysLeft }
  if (daysLeft <= DOC_WARN_DAYS) return { status: 'por_vencer', daysLeft }
  return { status: 'vigente', daysLeft }
}

/** Texto de la vigencia con días: "vence 12 mar 2027 · en 45 días",
 *  "vence hoy", "vence mañana", "venció hace 3 días", "sin fecha". */
export function expiryLabel(expiry: string | null | undefined, today = new Date()): string {
  if (!expiry) return 'sin fecha'
  const { daysLeft } = docStatus(expiry, today)
  const fecha = shortDateWithYear(expiry)
  if (daysLeft === null) return 'sin fecha'
  if (daysLeft < 0) {
    const hace = -daysLeft
    return `venció el ${fecha} · hace ${hace} ${hace === 1 ? 'día' : 'días'}`
  }
  if (daysLeft === 0) return `vence hoy · ${fecha}`
  if (daysLeft === 1) return `vence mañana · ${fecha}`
  return `vence ${fecha} · en ${daysLeft} días`
}

// ---------- Búsqueda y teléfono ----------

/** Minúsculas sin acentos, para buscar como se escribe. */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

/** ¿La búsqueda aparece en alguno de los campos? (sin acentos). */
export function matchesSearch(
  query: string,
  fields: (string | null | undefined)[],
): boolean {
  const q = normalizeSearch(query)
  if (!q) return true
  return fields.some((f) => f != null && normalizeSearch(f).includes(q))
}

/** Los 10 dígitos del teléfono, o null si no es un número válido.
 *  Acepta espacios, guiones, paréntesis y el prefijo +52. */
export function phoneDigits(phone: string | null | undefined): string | null {
  if (!phone) return null
  let digits = phone.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('52')) digits = digits.slice(2)
  return digits.length === 10 ? digits : null
}

/** Teléfono válido para guardar: vacío (opcional) o 10 dígitos. */
export function isValidPhone(phone: string): boolean {
  if (!phone.trim()) return true
  return phoneDigits(phone) !== null
}

/** Enlace de llamada directa tel:+52… o null si no hay número válido. */
export function telHref(phone: string | null | undefined): string | null {
  const digits = phoneDigits(phone)
  return digits ? `tel:+52${digits}` : null
}

/** Teléfono para mostrar agrupado: "771 123 4567". Si no son 10
 *  dígitos se muestra tal cual viene. */
export function formatPhone(phone: string | null | undefined): string {
  const digits = phoneDigits(phone)
  if (!digits) return phone?.trim() ?? ''
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`
}

// ---------- Alertas de documentos ----------

/** Una alerta de documento por vencer o vencido, lista para mostrar. */
export interface DocAlert {
  /** Texto corto: "Seguro por vencer", "Licencia vencida". */
  label: string
  status: 'por_vencer' | 'vencido'
  daysLeft: number
}

interface DocEntry {
  /** Nombre del documento: "Seguro", "Licencia del suplente"… */
  name: string
  /** Sufijo de vencido según género: "vencido" / "vencida". */
  expiredWord: 'vencido' | 'vencida'
  expiry: string | null | undefined
}

function driverDocs(driver: Driver, who: 'planta' | 'suplente'): DocEntry[] {
  const suffix = who === 'suplente' ? ' del suplente' : ''
  const docs: DocEntry[] = [
    { name: `Licencia${suffix}`, expiredWord: 'vencida', expiry: driver.license_expiry },
  ]
  if (driver.has_tarjeton) {
    docs.push({
      name: `Tarjetón${suffix}`,
      expiredWord: 'vencido',
      expiry: driver.tarjeton_expiry,
    })
  }
  return docs
}

/** Alertas de una unidad: papeles de la unidad (concesión, seguro,
 *  tarjeta de circulación) y de sus choferes (licencia y tarjetón del
 *  de planta y del suplente). Solo por vencer (≤30 días) o vencidos,
 *  ordenadas por urgencia: primero el más vencido, luego el que vence
 *  más pronto. */
export function unitDocAlerts(
  unit: Unit,
  planta: Driver | null,
  suplente: Driver | null,
  today = new Date(),
): DocAlert[] {
  const docs: DocEntry[] = [
    { name: 'Concesión', expiredWord: 'vencida', expiry: unit.concession_expiry },
    { name: 'Seguro', expiredWord: 'vencido', expiry: unit.insurance_expiry },
    {
      name: 'Tarjeta de circulación',
      expiredWord: 'vencida',
      expiry: unit.circulation_expiry,
    },
  ]
  if (planta) docs.push(...driverDocs(planta, 'planta'))
  if (suplente) docs.push(...driverDocs(suplente, 'suplente'))

  const alerts: DocAlert[] = []
  for (const doc of docs) {
    const { status, daysLeft } = docStatus(doc.expiry, today)
    if ((status === 'por_vencer' || status === 'vencido') && daysLeft !== null) {
      alerts.push({
        label:
          status === 'vencido' ? `${doc.name} ${doc.expiredWord}` : `${doc.name} por vencer`,
        status,
        daysLeft,
      })
    }
  }
  return alerts.sort((a, b) => a.daysLeft - b.daysLeft)
}

/** Resumen de alertas para la tarjeta: la más urgente y cuántas más
 *  hay ("Seguro por vencer · +2 más"). Null si no hay alertas. */
export function alertSummary(alerts: DocAlert[]): string | null {
  if (alerts.length === 0) return null
  const first = alerts[0].label
  return alerts.length > 1 ? `${first} · +${alerts.length - 1} más` : first
}

// ---------- Unidades: filtros, estado y suplente ----------

export type UnitFilter = 'todas' | 'activas' | 'taller' | 'documentos'

export const UNIT_FILTERS: { value: UnitFilter; label: string }[] = [
  { value: 'todas', label: 'Todas' },
  { value: 'activas', label: 'Activas' },
  { value: 'taller', label: 'Taller' },
  { value: 'documentos', label: 'Documentos por vencer' },
]

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  activa: 'Activa',
  taller: 'En taller',
  fuera: 'Baja',
}

/** Filtra unidades por ruta asignada (null = todas), chip de estado y
 *  búsqueda (número económico, placas, chofer de planta o suplente).
 *  "Documentos por vencer" deja las que tienen alguna alerta de
 *  documento. Las unidades sin ruta solo salen con routeId null. */
export function filterUnits(
  units: Unit[],
  driversById: Map<string, Driver>,
  filter: UnitFilter,
  query: string,
  routeId: string | null = null,
  today = new Date(),
): Unit[] {
  return units.filter((unit) => {
    if (routeId !== null && unit.route_id !== routeId) return false
    if (filter === 'activas' && unit.status !== 'activa') return false
    if (filter === 'taller' && unit.status !== 'taller') return false
    const planta = unit.driver_id ? (driversById.get(unit.driver_id) ?? null) : null
    const suplente = unit.substitute_driver_id
      ? (driversById.get(unit.substitute_driver_id) ?? null)
      : null
    if (filter === 'documentos' && unitDocAlerts(unit, planta, suplente, today).length === 0) {
      return false
    }
    return matchesSearch(query, [
      unit.unit_number,
      unit.plates,
      planta?.name,
      suplente?.name,
    ])
  })
}

/** Etiqueta naranja del suplente: "Suplente hoy: Juan" si entró hoy,
 *  "Suplente: Juan" si lleva más días. Null si no hay suplente. */
export function substituteLabel(
  unit: Unit,
  substituteName: string | null | undefined,
  today = new Date(),
): string | null {
  if (!unit.substitute_driver_id || !substituteName) return null
  return unit.substitute_since === todayLocal(today)
    ? `Suplente hoy: ${substituteName}`
    : `Suplente: ${substituteName}`
}

// ---------- Choferes y unidades por ruta ----------
//
// Los choferes no tienen ruta directa: un chofer es de una ruta por la
// unidad donde es de planta o suplente (la unidad sí tiene route_id).
// Puede aparecer en dos rutas (planta en una, suplente en otra) y si
// no tiene unidad queda "sin asignar". Una unidad sin ruta no mete a
// su chofer en ninguna ruta.

/** Una unidad donde trabaja un chofer, con su papel en ella. */
export interface DriverUnitContext {
  unit: Unit
  role: 'planta' | 'suplente'
}

/** Unidades donde un chofer es de planta o suplente, en el orden en
 *  que vienen las unidades. */
export function driverUnits(driverId: string, units: Unit[]): DriverUnitContext[] {
  const contexts: DriverUnitContext[] = []
  for (const unit of units) {
    if (unit.driver_id === driverId) contexts.push({ unit, role: 'planta' })
    if (unit.substitute_driver_id === driverId) {
      contexts.push({ unit, role: 'suplente' })
    }
  }
  return contexts
}

/** Rutas de un chofer según sus unidades (route_id no nulo, sin
 *  repetir, en orden de aparición). Vacío = sin asignar a ruta. */
export function driverRouteIds(driverId: string, units: Unit[]): string[] {
  const ids: string[] = []
  for (const { unit } of driverUnits(driverId, units)) {
    if (unit.route_id && !ids.includes(unit.route_id)) ids.push(unit.route_id)
  }
  return ids
}

/** Chofer con su contexto dentro de una ruta: las unidades de esa
 *  ruta donde es de planta o suplente. */
export interface RouteDriver {
  driver: Driver
  contexts: DriverUnitContext[]
}

/** Choferes de una ruta, en el orden del catálogo, cada uno con sus
 *  unidades de esa ruta. Un chofer planta en una ruta y suplente en
 *  otra aparece en ambas, con el contexto de cada una. */
export function driversOfRoute(
  drivers: Driver[],
  units: Unit[],
  routeId: string,
): RouteDriver[] {
  const result: RouteDriver[] = []
  for (const driver of drivers) {
    const contexts = driverUnits(driver.id, units).filter(
      (c) => c.unit.route_id === routeId,
    )
    if (contexts.length > 0) result.push({ driver, contexts })
  }
  return result
}

/** Choferes sin unidad (ni de planta ni suplente): los "Sin asignar".
 *  Tener unidad sin ruta no cuenta aquí: ese chofer sí tiene unidad,
 *  solo que su unidad no está en ninguna ruta. */
export function unassignedDrivers(drivers: Driver[], units: Unit[]): Driver[] {
  return drivers.filter((d) => driverUnits(d.id, units).length === 0)
}

/** Unidades asignadas a una ruta, en el orden en que vienen. */
export function unitsOfRoute(units: Unit[], routeId: string): Unit[] {
  return units.filter((u) => u.route_id === routeId)
}

/** Línea de contexto del chofer en una ruta: "ECO-04 · de planta" o,
 *  con dos unidades, "ECO-04 · de planta, ECO-07 · suplente". */
export function driverContextsLabel(contexts: DriverUnitContext[]): string {
  return contexts
    .map((c) => `${c.unit.unit_number} · ${c.role === 'planta' ? 'de planta' : 'suplente'}`)
    .join(', ')
}

// ---------- Confirmaciones de borrado (editar unidad / chofer) ----------

/** Texto de confirmación al eliminar una unidad: avisa que su
 *  historial de cambios de chofer se borra con ella (cascada). */
export function unitDeleteConfirmText(unit: Unit): string {
  return `¿Eliminar la unidad ${unit.unit_number}? Se borra también su historial de cambios de chofer.`
}

/** Texto de confirmación al eliminar un chofer: si está asignado como
 *  planta o suplente en alguna unidad, avisa unidad por unidad que
 *  quedará sin ese chofer (la FK pone NULL sola). Sin asignaciones,
 *  confirmación simple. */
export function driverDeleteConfirmText(driver: Driver, units: Unit[]): string {
  const base = `¿Eliminar al chofer ${driver.name}?`
  const contexts = driverUnits(driver.id, units)
  if (contexts.length === 0) return `${base} Esta acción no se puede deshacer.`
  const warnings = contexts.map(
    (c) =>
      `Está asignado a ${c.unit.unit_number}; esa unidad quedará sin chofer ${
        c.role === 'planta' ? 'de planta' : 'suplente'
      }.`,
  )
  return [base, ...warnings].join(' ')
}

// ---------- Choferes e historial ----------

export const LICENSE_TYPES = [
  'Transporte Público / Mercantil',
  'Tipo A',
  'Tipo B',
  'Otra',
] as const

/** Texto de un cambio de chofer para el historial reciente. Los
 *  nombres se resuelven con el catálogo; si el chofer ya no existe se
 *  omite su nombre sin romper la frase. */
export function driverChangeLabel(
  change: DriverChange,
  namesById: Map<string, string>,
): string {
  const from = change.from_driver_id ? namesById.get(change.from_driver_id) : undefined
  const to = change.to_driver_id ? namesById.get(change.to_driver_id) : undefined
  if (change.kind === 'suplente') {
    if (to && from) return `Suplente: ${to} relevó a ${from}`
    if (to) return `Suplente: ${to}`
    return 'Suplente asignado'
  }
  if (change.kind === 'definitivo') {
    if (to) return `Cambio definitivo: ${to} es el nuevo chofer de planta`
    return 'Cambio definitivo: sin chofer de planta'
  }
  // regreso
  if (to) return `Regresó el de planta: ${to}`
  return 'Regresó el de planta'
}
