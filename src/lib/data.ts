// Acceso a datos del Checador Ruta. Las tablas checador_* son propias de
// esta app (migración 0001, pendiente de aplicar). No se toca nada del POS
// ni de MIS FINANZAS, y NO se consulta la plataforma de GPS de las unidades
// (movilidad.com, particular): las posiciones las reporta el celular del
// chofer con el GPS del teléfono.
//
// Acceso: 3 niveles (dueno/jefe/checador). Lo que cada usuario ve lo
// decide RLS en el servidor (migración 0001): aquí NO se filtran las
// consultas por usuario, salvo donde la propia consulta lo pide (por
// fecha, por ruta, por unidad). El dueño ve todo; el jefe lee todos los
// roles y el tablero; el checador solo sus rutas asignadas.
//
// Modelo fiel a la hoja real ("TRABAJO CENTRAL"): un rol es una instancia
// por día y ruta, con sus renglones (uno por unidad, con su TURNO y sus
// vueltas); el rol se precarga copiando el día anterior o una base
// guardada por ruta, y se edita. Jaltepec es lista de salidas.
import { supabase } from './supabase'
import {
  checkpointDeleteBlockReason,
  clampToleranceMin,
  classifyCheckin,
  deltaMinutes,
  deriveRounds,
  expectedCheckinsForItem,
  todayLocal,
} from './checador'
import { findPendingCrossing } from './crossing'
import { fromPathRows, toPathRows } from './routePaths'
import type { LatLng } from './gps'
import type {
  Base,
  BaseSide,
  Checkin,
  CheckinSource,
  CheckinStatus,
  Checkpoint,
  CheckpointDirection,
  CheckpointTime,
  ChecadorUser,
  Departure,
  DepartureSource,
  Driver,
  DriverChange,
  DriverChangeKind,
  DriverStatus,
  Permit,
  Position,
  ReportEntry,
  ReportEntryType,
  Role,
  RoleItem,
  RoleRound,
  RoleStatus,
  RoleTemplate,
  RoundDeparture,
  Route,
  RouteAccess,
  RouteFormat,
  TemplateItem,
  Unit,
  UnitStatus,
  UserLevel,
  Workshop,
  WorkshopStatus,
} from './checador'

function err(e: unknown): Error {
  return e instanceof Error ? e : new Error('Error de conexión')
}

function clean(s: string): string {
  return s.trim()
}

function numOrNull(s: string): number | null {
  const t = s.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

// ---------- Acceso: niveles, arranque y cuentas ----------

/** Arranque: crea la fila del usuario si no existe (el primero queda
 *  como DUEÑO) y devuelve su nivel. Se llama una vez al entrar. */
export async function bootstrapLevel(): Promise<UserLevel> {
  const { data, error } = await supabase.rpc('checador_bootstrap')
  if (error) throw err(error)
  return (data as UserLevel) ?? 'checador'
}

/** Filas de acceso del usuario actual (sus rutas asignadas). */
export async function fetchMyAccess(userId: string): Promise<RouteAccess[]> {
  const { data, error } = await supabase
    .from('checador_route_access')
    .select('*')
    .eq('user_id', userId)
  if (error) throw err(error)
  return (data ?? []) as RouteAccess[]
}

/** Todas las cuentas (solo el dueño las ve; RLS). */
export async function fetchAllUsers(): Promise<ChecadorUser[]> {
  const { data, error } = await supabase
    .from('checador_users')
    .select('*')
    .order('created_at')
  if (error) throw err(error)
  return (data ?? []) as ChecadorUser[]
}

/** Todas las asignaciones de ruta (solo el dueño las ve; RLS). */
export async function fetchAllAccess(): Promise<RouteAccess[]> {
  const { data, error } = await supabase
    .from('checador_route_access')
    .select('*')
  if (error) throw err(error)
  return (data ?? []) as RouteAccess[]
}

/** Cambia el nivel de una cuenta (solo el dueño). */
export async function setUserLevel(userId: string, level: UserLevel) {
  const { error } = await supabase
    .from('checador_users')
    .update({ level })
    .eq('user_id', userId)
  if (error) throw err(error)
}

/** Cambia el nombre para mostrar de una cuenta (solo el dueño). */
export async function setUserName(userId: string, name: string) {
  const { error } = await supabase
    .from('checador_users')
    .update({ name: clean(name) })
    .eq('user_id', userId)
  if (error) throw err(error)
}

/** Asigna una ruta a un checador (solo el dueño). */
export async function grantRouteAccess(userId: string, routeId: string) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const { error } = await supabase.from('checador_route_access').insert({
    user_id: userId,
    route_id: routeId,
    granted_by: user?.id ?? null,
  })
  if (error) throw err(error)
}

/** Quita una ruta a un checador (solo el dueño). */
export async function revokeRouteAccess(userId: string, routeId: string) {
  const { error } = await supabase
    .from('checador_route_access')
    .delete()
    .eq('user_id', userId)
    .eq('route_id', routeId)
  if (error) throw err(error)
}

/** Crea una cuenta (correo + contraseña) de uno de los 3 niveles, con
 *  sus rutas si es checador. Usa la Edge Function `checador-users` (hay
 *  que desplegarla: `supabase functions deploy checador-users`); si no
 *  está desplegada, lanza un error claro y la cuenta se crea en el panel
 *  de Supabase (Authentication -> Add user). */
export async function createAccount(input: {
  email: string
  password: string
  name: string
  level: UserLevel
  routeIds: string[]
}): Promise<ChecadorUser> {
  const { data, error } = await supabase.functions.invoke('checador-users', {
    body: {
      action: 'create',
      email: input.email,
      password: input.password,
      name: input.name,
      level: input.level,
      route_ids: input.routeIds,
    },
  })
  if (error) {
    throw new Error(
      'No se pudo crear la cuenta desde la app (la función checador-users no está desplegada). Créala en el panel de Supabase → Authentication → Add user y luego asígnale nivel y rutas aquí.',
    )
  }
  const body = data as { ok?: boolean; message?: string; user_id?: string }
  if (!body?.ok || !body.user_id) {
    throw new Error(body?.message ?? 'No se pudo crear la cuenta')
  }
  return {
    user_id: body.user_id,
    level: input.level,
    name: input.name,
    created_at: new Date().toISOString(),
  }
}

// ---------- Rutas, bases y checadas ----------

/** Rutas que el usuario puede ver (RLS: el dueño y el jefe todas; el
 *  checador solo las asignadas). */
export async function fetchRoutes(): Promise<Route[]> {
  const { data, error } = await supabase.from('checador_routes').select('*').order('name')
  if (error) throw err(error)
  return (data ?? []) as Route[]
}

export async function addRoute(
  userId: string,
  name: string,
  description: string,
  format: RouteFormat = 'vueltas',
): Promise<Route> {
  const { data, error } = await supabase
    .from('checador_routes')
    .insert({ user_id: userId, name: clean(name), description: clean(description), format })
    .select()
    .single()
  if (error) throw err(error)
  return data as Route
}

export async function fetchBases(routeId: string): Promise<Base[]> {
  const { data, error } = await supabase
    .from('checador_bases')
    .select('*')
    .eq('route_id', routeId)
    .order('created_at')
  if (error) throw err(error)
  return (data ?? []) as Base[]
}

export async function addBase(
  routeId: string,
  name: string,
  side: BaseSide,
  lat: string,
  lng: string,
  radiusM?: number,
) {
  const { error } = await supabase.from('checador_bases').insert({
    route_id: routeId,
    name: clean(name),
    side,
    lat: numOrNull(lat),
    lng: numOrNull(lng),
    // Radio de geocerca (migración 0007); sin él, el default de la
    // tabla (100 m).
    ...(radiusM !== undefined ? { radius_m: radiusM } : {}),
  })
  if (error) throw err(error)
}

/** Bases de varias rutas a la vez (para el mapa del Tablero y las
 *  salidas). */
export async function fetchAllBases(routeIds: string[]): Promise<Base[]> {
  if (routeIds.length === 0) return []
  const { data, error } = await supabase
    .from('checador_bases')
    .select('*')
    .in('route_id', routeIds)
    .order('created_at')
  if (error) throw err(error)
  return (data ?? []) as Base[]
}

/** Edita una base: su nombre y sus coordenadas (el lado —central o
 *  destino— no se cambia: es lo que la hace ser CENTRAL o destino).
 *  Si se cambia el nombre, la fila deja de agruparse con las demás
 *  filas con el nombre viejo en el mapa: las bases con el mismo nombre
 *  son el mismo lugar. */
export async function updateBase(
  id: string,
  input: { name: string; lat: string; lng: string },
) {
  const { error } = await supabase
    .from('checador_bases')
    .update({ name: clean(input.name), lat: numOrNull(input.lat), lng: numOrNull(input.lng) })
    .eq('id', id)
  if (error) throw err(error)
}

/** Guarda el sheet "Editar base": nombre (renombra TODAS las filas del
 *  lugar, CENTRAL es compartida entre rutas), posición y radio en una
 *  sola actualización. El lado (central/destino) no se toca. Quien
 *  llama valida antes el renombre (validateBaseRename) para no
 *  fusionar el lugar con otra base que ya tenga ese nombre. */
export async function updateBaseGroup(
  ids: string[],
  input: { name: string; lat: number; lng: number; radiusM: number },
) {
  const { error } = await supabase
    .from('checador_bases')
    .update({
      name: clean(input.name),
      lat: input.lat,
      lng: input.lng,
      radius_m: input.radiusM,
    })
    .in('id', ids)
  if (error) throw err(error)
}

/** Quita una base. Nada la referencia salvo las salidas ya registradas
 *  (`checador_departures.base_id` es ON DELETE SET NULL y cada salida
 *  guarda además el nombre de la base), así que la historia de salidas
 *  sigue diciendo de dónde salió la unidad. */
export async function deleteBase(id: string) {
  const { error } = await supabase.from('checador_bases').delete().eq('id', id)
  if (error) throw err(error)
}

/** Elimina una base del mapa: borra TODAS las filas con ese nombre
 *  (CENTRAL vive en las 4 rutas y es el mismo lugar). El nombre se
 *  compara sin importar mayúsculas ni espacios, como el agrupado del
 *  mapa. Las salidas ya registradas conservan el nombre guardado
 *  (base_id es ON DELETE SET NULL). */
export async function deleteBaseGroup(name: string) {
  const key = name.trim().toUpperCase()
  if (!key) throw new Error('Escribe el nombre de la base')
  const { data, error } = await supabase.from('checador_bases').select('id, name')
  if (error) throw err(error)
  const ids = ((data ?? []) as { id: string; name: string }[])
    .filter((r) => r.name.trim().toUpperCase() === key)
    .map((r) => r.id)
  if (ids.length === 0) {
    throw new Error('Esa base aún no está guardada: créala primero con "+ Base".')
  }
  const { error: delError } = await supabase
    .from('checador_bases')
    .delete()
    .in('id', ids)
  if (delError) throw err(delError)
}

// ---------- Recorridos de ruta (polilíneas marcadas en el mapa) ----------

/** Recorrido guardado de una ruta, en orden (vacío si no hay). */
export async function fetchRoutePath(routeId: string): Promise<LatLng[]> {
  const { data, error } = await supabase
    .from('checador_route_paths')
    .select('order_index, lat, lng')
    .eq('route_id', routeId)
    .order('order_index')
  if (error) throw err(error)
  return fromPathRows((data ?? []) as { order_index: number; lat: number; lng: number }[])
}

/** Recorridos guardados de varias rutas a la vez (para el mapa). */
export async function fetchAllRoutePaths(routeIds: string[]): Promise<Map<string, LatLng[]>> {
  const out = new Map<string, LatLng[]>()
  if (routeIds.length === 0) return out
  const { data, error } = await supabase
    .from('checador_route_paths')
    .select('route_id, order_index, lat, lng')
    .in('route_id', routeIds)
    .order('order_index')
  if (error) throw err(error)
  for (const row of (data ?? []) as {
    route_id: string
    order_index: number
    lat: number
    lng: number
  }[]) {
    const list = out.get(row.route_id) ?? []
    list.push({ lat: row.lat, lng: row.lng })
    out.set(row.route_id, list)
  }
  return out
}

/** Guarda el recorrido de una ruta: reemplaza sus puntos (borra e
 *  inserta en orden). Con 0 puntos, borra el recorrido. Solo el dueño
 *  (RLS). */
export async function saveRoutePath(routeId: string, points: LatLng[]) {
  const { error: delError } = await supabase
    .from('checador_route_paths')
    .delete()
    .eq('route_id', routeId)
  if (delError) throw err(delError)
  if (points.length === 0) return
  const { error } = await supabase
    .from('checador_route_paths')
    .insert(toPathRows(routeId, points))
  if (error) throw err(error)
}

/** Borra el recorrido guardado de una ruta. Solo el dueño (RLS). */
export async function deleteRoutePath(routeId: string) {
  const { error } = await supabase.from('checador_route_paths').delete().eq('route_id', routeId)
  if (error) throw err(error)
}

export async function fetchCheckpoints(routeId: string): Promise<Checkpoint[]> {
  const { data, error } = await supabase
    .from('checador_checkpoints')
    .select('*')
    .eq('route_id', routeId)
    .order('order_index')
  if (error) throw err(error)
  return (data ?? []) as Checkpoint[]
}

/** Agrega un punto de checada a una ruta. El punto nace con su línea ya
 *  definida (coordenadas + orientación + largo): si se crea tocando el
 *  mapa, esos valores vienen del lugar tocado; si se crea por formulario
 *  sin coordenadas, quedan en NULL y el mapa lo dibuja en su posición
 *  aproximada. El radio ya no se usa (el cruce es por línea) y no se
 *  pide: la columna conserva su valor por defecto. Devuelve el punto
 *  creado. */
export async function addCheckpoint(input: {
  routeId: string
  name: string
  orderIndex: number
  direction: CheckpointDirection
  lat: string
  lng: string
  bearingDeg?: number | null
  lineLengthM?: number | null
  /** Tolerancia de "a tiempo" del punto en minutos (migración 0007);
   *  sin ella, el default de la tabla (3). */
  toleranceMin?: number
}): Promise<Checkpoint> {
  const { data, error } = await supabase
    .from('checador_checkpoints')
    .insert({
      route_id: input.routeId,
      name: clean(input.name),
      order_index: input.orderIndex,
      direction: input.direction,
      lat: numOrNull(input.lat),
      lng: numOrNull(input.lng),
      bearing_deg: input.bearingDeg ?? null,
      line_length_m: input.lineLengthM ?? null,
      ...(input.toleranceMin !== undefined
        ? { tolerance_min: clampToleranceMin(input.toleranceMin) }
        : {}),
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as Checkpoint
}

/** Cuántas checadas registradas tiene un punto (para decidir si se puede
 *  quitar sin borrar historia). */
export async function countCheckpointCheckins(id: string): Promise<number> {
  const { count, error } = await supabase
    .from('checador_checkins')
    .select('id', { count: 'exact', head: true })
    .eq('checkpoint_id', id)
  if (error) throw err(error)
  return count ?? 0
}

/** Quita un punto de checada. Sus tiempos por banda se borran con él
 *  (son configuración y se vuelven a capturar), pero si ya tiene
 *  checadas registradas NO se quita: borrarlo las borraría en cascada y
 *  la historia no se borra. */
export async function deleteCheckpoint(id: string, name = 'el punto') {
  const checkins = await countCheckpointCheckins(id)
  const blocked = checkpointDeleteBlockReason(checkins, name)
  if (blocked) throw new Error(blocked)
  const { error } = await supabase.from('checador_checkpoints').delete().eq('id', id)
  if (error) throw err(error)
}

/** Mueve un punto de checada en el mapa: guarda su lat/lng (lo usa el
 *  arrastre de metas en el Tablero). */
export async function updateCheckpointPosition(id: string, lat: number, lng: number) {
  const { error } = await supabase
    .from('checador_checkpoints')
    .update({ lat, lng })
    .eq('id', id)
  if (error) throw err(error)
}

/** Gira/alarga la línea de un punto de checada: guarda su orientación
 *  (grados desde el norte) y su largo (metros). Lo usa el arrastre de
 *  los extremos de la línea en el Tablero. Columnas de la migración
 *  0004; si aún no está aplicada, la actualización falla y quien llama
 *  muestra el error. */
export async function updateCheckpointLine(id: string, bearingDeg: number, lineLengthM: number) {
  const { error } = await supabase
    .from('checador_checkpoints')
    .update({ bearing_deg: bearingDeg, line_length_m: lineLengthM })
    .eq('id', id)
  if (error) throw err(error)
}

/** Checadas de varias rutas a la vez (para el mapa del Tablero). */
export async function fetchAllCheckpoints(routeIds: string[]): Promise<Checkpoint[]> {
  if (routeIds.length === 0) return []
  const { data, error } = await supabase
    .from('checador_checkpoints')
    .select('*')
    .in('route_id', routeIds)
    .order('order_index')
  if (error) throw err(error)
  return (data ?? []) as Checkpoint[]
}

/** Edita un punto de checada desde su sheet: nombre y tolerancia
 *  (migración 0007). La posición y la línea se ajustan arrastrando en
 *  el mapa; el orden, con `updateCheckpointOrders`. */
export async function updateCheckpoint(
  id: string,
  input: { name: string; toleranceMin: number },
) {
  const { error } = await supabase
    .from('checador_checkpoints')
    .update({
      name: clean(input.name),
      tolerance_min: clampToleranceMin(input.toleranceMin),
    })
    .eq('id', id)
  if (error) throw err(error)
}

/** Renumera checadas: guarda el order_index de cada fila dada (las
 *  asignaciones las calcula `src/lib/checkpointOrder.ts`; quien llama
 *  pasa solo las que cambian). */
export async function updateCheckpointOrders(
  assignments: { id: string; orderIndex: number }[],
) {
  for (const a of assignments) {
    const { error } = await supabase
      .from('checador_checkpoints')
      .update({ order_index: a.orderIndex })
      .eq('id', a.id)
    if (error) throw err(error)
  }
}

// ---------- Tiempos por banda horaria ----------

export async function fetchCheckpointTimes(checkpointId: string): Promise<CheckpointTime[]> {
  const { data, error } = await supabase
    .from('checador_checkpoint_times')
    .select('*')
    .eq('checkpoint_id', checkpointId)
    .order('band_start')
  if (error) throw err(error)
  return (data ?? []) as CheckpointTime[]
}

export async function fetchAllCheckpointTimes(checkpointIds: string[]): Promise<CheckpointTime[]> {
  if (checkpointIds.length === 0) return []
  const { data, error } = await supabase
    .from('checador_checkpoint_times')
    .select('*')
    .in('checkpoint_id', checkpointIds)
    .order('band_start')
  if (error) throw err(error)
  return (data ?? []) as CheckpointTime[]
}

export async function addCheckpointTime(input: {
  checkpointId: string
  bandStart: string
  bandEnd: string
  expectedMinutes: number
}) {
  const { error } = await supabase.from('checador_checkpoint_times').insert({
    checkpoint_id: input.checkpointId,
    band_start: input.bandStart,
    band_end: input.bandEnd,
    expected_minutes: input.expectedMinutes,
  })
  if (error) throw err(error)
}

export async function updateCheckpointTime(
  id: string,
  input: { bandStart: string; bandEnd: string; expectedMinutes: number },
) {
  const { error } = await supabase
    .from('checador_checkpoint_times')
    .update({
      band_start: input.bandStart,
      band_end: input.bandEnd,
      expected_minutes: input.expectedMinutes,
    })
    .eq('id', id)
  if (error) throw err(error)
}

export async function deleteCheckpointTime(id: string) {
  const { error } = await supabase.from('checador_checkpoint_times').delete().eq('id', id)
  if (error) throw err(error)
}

/** Guarda el tiempo esperado de una checada como UNA banda de todo el
 *  día (00:00–23:59), reemplazando cualquier banda previa: es el
 *  "Minutos desde punto anterior" del sheet del Tablero. Con
 *  `minutes` null o 0 la checada queda SIN tiempo esperado (se borran
 *  sus bandas). Los tiempos finos por banda horaria se siguen
 *  capturando en "Tiempos de checada". */
export async function saveCheckpointAllDayTime(
  checkpointId: string,
  minutes: number | null,
) {
  const { error: delError } = await supabase
    .from('checador_checkpoint_times')
    .delete()
    .eq('checkpoint_id', checkpointId)
  if (delError) throw err(delError)
  if (minutes === null || minutes <= 0) return
  const { error } = await supabase.from('checador_checkpoint_times').insert({
    checkpoint_id: checkpointId,
    band_start: '00:00',
    band_end: '23:59',
    expected_minutes: Math.round(minutes),
  })
  if (error) throw err(error)
}

// ---------- Precarga: rutas, bases y los 4 tramos de Cesar ----------

/** Los 4 tramos ORIGEN → PUNTO DE CHECADA que dio Cesar (2026-12-05):
 *  CENTRAL → BRAVO, CENTRAL → CHURUBUSCO, CUAUTEPEC → PARAÍSO y
 *  PEDREGAL → PARAÍSO. Las salidas de Central se controlan en Bravo o en
 *  Churubusco según la ruta; las de Cuautepec y Pedregal, en Paraíso.
 *  La asignación de ruta de los dos tramos de salida es la que se deduce
 *  del orden en que los dio (BRAVO con Cuautepec, CHURUBUSCO con
 *  Pedregal): si no fuera así, se corrige en la pantalla de configuración
 *  borrando el tramo y agregándolo en la ruta que sea. */
export const DEFAULT_TRAMOS: {
  route: string
  destination: string
  checkpoint: string
  direction: CheckpointDirection
}[] = [
  { route: 'CUAUTEPEC', destination: 'Cuautepec', checkpoint: 'BRAVO', direction: 'salida' },
  { route: 'PEDREGAL', destination: 'Pedregal', checkpoint: 'CHURUBUSCO', direction: 'salida' },
  { route: 'CUAUTEPEC', destination: 'Cuautepec', checkpoint: 'PARAÍSO', direction: 'retorno' },
  { route: 'PEDREGAL', destination: 'Pedregal', checkpoint: 'PARAÍSO', direction: 'retorno' },
]

const DEFAULT_ROUTES: { name: string; format: RouteFormat }[] = [
  { name: 'CUAUTEPEC', format: 'vueltas' },
  { name: 'PEDREGAL', format: 'vueltas' },
  { name: 'RINCONES', format: 'vueltas' },
  { name: 'JALTEPEC', format: 'salidas' },
]

/** Crea las 4 rutas de la hoja (CUAUTEPEC, PEDREGAL, RINCONES, JALTEPEC;
 *  Jaltepec es lista de salidas) con sus 2 bases (CENTRAL + destino) y
 *  los 4 tramos de checada. Es idempotente: lo que ya existe (por nombre)
 *  no se vuelve a crear, así que se puede pulsar varias veces sin
 *  duplicar. Los tiempos por banda horaria NO se precargan: los captura
 *  el checador en la configuración. Solo el dueño. */
export async function seedDefaultRoutes(userId: string): Promise<void> {
  const existingRoutes = await fetchRoutes()
  const byName = new Map(existingRoutes.map((r) => [r.name.toUpperCase(), r]))
  for (const { name, format } of DEFAULT_ROUTES) {
    if (!byName.has(name)) {
      const created = await addRoute(userId, name, '', format)
      byName.set(name, created)
    }
  }
  for (const [name, route] of byName) {
    const bases = await fetchBases(route.id)
    const sides = new Set(bases.map((b) => b.side))
    if (!sides.has('central')) {
      await addBase(route.id, 'CENTRAL', 'central', '', '')
    }
    if (!sides.has('destino')) {
      const dest = DEFAULT_TRAMOS.find((t) => t.route === name)?.destination ?? name
      await addBase(route.id, dest.toUpperCase(), 'destino', '', '')
    }
  }
  for (const tramo of DEFAULT_TRAMOS) {
    const route = byName.get(tramo.route)
    if (!route) continue
    const checkpoints = await fetchCheckpoints(route.id)
    const exists = checkpoints.some(
      (c) => c.name.toUpperCase() === tramo.checkpoint && c.direction === tramo.direction,
    )
    if (!exists) {
      await addCheckpoint({
        routeId: route.id,
        name: tramo.checkpoint,
        orderIndex: checkpoints.length,
        direction: tramo.direction,
        lat: '',
        lng: '',
      })
    }
  }
}

// ---------- Choferes ----------

/** Choferes que el usuario puede ver (RLS). */
export async function fetchDrivers(): Promise<Driver[]> {
  const { data, error } = await supabase.from('checador_drivers').select('*').order('name')
  if (error) throw err(error)
  return (data ?? []) as Driver[]
}

export async function addDriver(input: {
  userId: string
  name: string
  phone: string
  license: string
}) {
  const { error } = await supabase.from('checador_drivers').insert({
    user_id: input.userId,
    name: clean(input.name),
    phone: clean(input.phone),
    license: clean(input.license),
    status: 'activo' as DriverStatus,
  })
  if (error) throw err(error)
}

export async function findOrCreateDriver(userId: string, name: string): Promise<Driver> {
  const cleanName = clean(name)
  const { data, error } = await supabase
    .from('checador_drivers')
    .select('*')
    .eq('name', cleanName)
    .limit(1)
  if (error) throw err(error)
  if (data && data.length > 0) return data[0] as Driver
  const { data: created, error: insertError } = await supabase
    .from('checador_drivers')
    .insert({ user_id: userId, name: cleanName, phone: '', license: '', status: 'activo' as DriverStatus })
    .select()
    .single()
  if (insertError) throw err(insertError)
  return created as Driver
}

export async function setDriverStatus(id: string, status: DriverStatus) {
  const { error } = await supabase.from('checador_drivers').update({ status }).eq('id', id)
  if (error) throw err(error)
}

// ---------- Unidades ----------

/** Unidades que el usuario puede ver (RLS: el dueño y el jefe todas; el
 *  checador solo las de sus rutas). */
export async function fetchUnits(): Promise<Unit[]> {
  const { data, error } = await supabase
    .from('checador_units')
    .select('*')
    .order('unit_number')
  if (error) throw err(error)
  return (data ?? []) as Unit[]
}

export async function addUnit(input: {
  userId: string
  unitNumber: string
  plates: string
  brand: string
  modelYear: string
  driverId: string | null
}) {
  const { error } = await supabase.from('checador_units').insert({
    user_id: input.userId,
    unit_number: clean(input.unitNumber),
    plates: clean(input.plates).toUpperCase(),
    brand: clean(input.brand),
    model_year: numOrNull(input.modelYear),
    status: 'activa' as UnitStatus,
    driver_id: input.driverId || null,
    notes: '',
  })
  if (error) throw err(error)
}

/** Busca la unidad por su número (o nombre) y la crea si no existe.
 *  Solo el dueño crea unidades (apartado oculto); si un checador copia
 *  un rol con una unidad que ya no existe, esto falla y se avisa. */
export async function findOrCreateUnit(userId: string, unitNumber: string): Promise<Unit> {
  const num = clean(unitNumber)
  const { data, error } = await supabase
    .from('checador_units')
    .select('*')
    .eq('unit_number', num)
    .limit(1)
  if (error) throw err(error)
  if (data && data.length > 0) return data[0] as Unit
  const { data: created, error: insertError } = await supabase
    .from('checador_units')
    .insert({
      user_id: userId,
      unit_number: num,
      plates: '',
      brand: '',
      model_year: null,
      status: 'activa' as UnitStatus,
      driver_id: null,
      notes: '',
    })
    .select()
    .single()
  if (insertError) {
    // Otro usuario la creó entre la búsqueda y el insert (o no se ve por
    // RLS): reintentar la búsqueda una vez.
    if ((insertError as { code?: string }).code === '23505') {
      const { data: again, error: againError } = await supabase
        .from('checador_units')
        .select('*')
        .eq('unit_number', num)
        .limit(1)
      if (againError) throw err(againError)
      if (again && again.length > 0) return again[0] as Unit
    }
    throw err(insertError)
  }
  return created as Unit
}

export async function setUnitDriver(id: string, driverId: string | null) {
  const { error } = await supabase
    .from('checador_units')
    .update({ driver_id: driverId })
    .eq('id', id)
  if (error) throw err(error)
}

export async function setUnitStatus(id: string, status: UnitStatus) {
  const { error } = await supabase.from('checador_units').update({ status }).eq('id', id)
  if (error) throw err(error)
}

// ---------- Módulos Unidades y Choferes (migración 0008) ----------

/** Crea o edita un chofer del catálogo (documentos incluidos). La
 *  columna vieja `license` no se toca; al crear nace vacía. */
export async function saveDriver(input: {
  id?: string
  userId: string
  name: string
  phone: string
  licenseType: string
  licenseExpiry: string | null
  hasTarjeton: boolean
  tarjetonFolio: string
  tarjetonExpiry: string | null
}) {
  const row = {
    name: clean(input.name),
    phone: clean(input.phone),
    license_type: clean(input.licenseType),
    license_expiry: input.licenseExpiry,
    has_tarjeton: input.hasTarjeton,
    tarjeton_folio: input.hasTarjeton ? clean(input.tarjetonFolio) : '',
    tarjeton_expiry: input.hasTarjeton ? input.tarjetonExpiry : null,
  }
  if (input.id) {
    const { error } = await supabase.from('checador_drivers').update(row).eq('id', input.id)
    if (error) throw err(error)
    return
  }
  const { error } = await supabase.from('checador_drivers').insert({
    user_id: input.userId,
    license: '',
    status: 'activo' as DriverStatus,
    ...row,
  })
  if (error) throw err(error)
}

/** Elimina un chofer del catálogo. Si era de planta o suplente en
 *  alguna unidad, la FK pone NULL sola y la unidad queda sin ese
 *  chofer; el historial de cambios conserva la fila sin su nombre. */
export async function deleteDriver(id: string) {
  const { error } = await supabase.from('checador_drivers').delete().eq('id', id)
  if (error) throw err(error)
}

/** Una unidad por id, o null si no existe (o RLS no la deja ver). */
export async function fetchUnit(id: string): Promise<Unit | null> {
  const { data, error } = await supabase
    .from('checador_units')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  if (error) throw err(error)
  return (data as Unit | null) ?? null
}

/** Crea o edita una unidad (datos generales, ruta, chofer de planta y
 *  documentación). El número económico es único por usuario: si ya
 *  existe otra con ese número, el error lo dice claro. */
export async function saveUnit(input: {
  id?: string
  userId: string
  unitNumber: string
  plates: string
  brand: string
  model: string
  modelYear: number | null
  routeId: string | null
  status: UnitStatus
  driverId: string | null
  concessionNumber: string
  concessionExpiry: string | null
  insurancePolicy: string
  insuranceExpiry: string | null
  circulationExpiry: string | null
}) {
  const row = {
    unit_number: clean(input.unitNumber),
    plates: clean(input.plates).toUpperCase(),
    brand: clean(input.brand),
    model: clean(input.model),
    model_year: input.modelYear,
    route_id: input.routeId,
    status: input.status,
    driver_id: input.driverId,
    concession_number: clean(input.concessionNumber),
    concession_expiry: input.concessionExpiry,
    insurance_policy: clean(input.insurancePolicy),
    insurance_expiry: input.insuranceExpiry,
    circulation_expiry: input.circulationExpiry,
  }
  const result = input.id
    ? await supabase.from('checador_units').update(row).eq('id', input.id)
    : await supabase
        .from('checador_units')
        .insert({ user_id: input.userId, notes: '', ...row })
  if (result.error) {
    if ((result.error as { code?: string }).code === '23505') {
      throw new Error('Ya existe una unidad con ese número')
    }
    throw err(result.error)
  }
}

/** Elimina una unidad. En cascada se borran su historial de cambios
 *  de chofer, sus talleres y sus permisos. */
export async function deleteUnit(id: string) {
  const { error } = await supabase.from('checador_units').delete().eq('id', id)
  if (error) throw err(error)
}

/** Cambia el chofer de una unidad y deja el registro en el historial:
 *  - 'suplente': relevo temporal; el de planta se conserva y el
 *    suplente entra hoy (substitute_since).
 *  - 'definitivo': nuevo chofer de planta; se limpia el suplente.
 *  - 'regreso': termina la suplencia y vuelve el de planta. */
export async function changeDriver(input: {
  userId: string
  unit: Unit
  kind: DriverChangeKind
  driverId: string | null
}) {
  const { unit, kind, driverId } = input
  let update: Record<string, unknown>
  let fromDriverId: string | null
  let toDriverId: string | null
  if (kind === 'suplente') {
    update = { substitute_driver_id: driverId, substitute_since: todayLocal() }
    fromDriverId = unit.driver_id
    toDriverId = driverId
  } else if (kind === 'definitivo') {
    update = { driver_id: driverId, substitute_driver_id: null, substitute_since: null }
    fromDriverId = unit.driver_id
    toDriverId = driverId
  } else {
    update = { substitute_driver_id: null, substitute_since: null }
    fromDriverId = unit.substitute_driver_id ?? null
    toDriverId = unit.driver_id
  }
  const { error } = await supabase.from('checador_units').update(update).eq('id', unit.id)
  if (error) throw err(error)
  const { error: historyError } = await supabase.from('checador_driver_changes').insert({
    user_id: input.userId,
    unit_id: unit.id,
    from_driver_id: fromDriverId,
    to_driver_id: toDriverId,
    kind,
  })
  if (historyError) throw err(historyError)
}

/** Historial reciente de cambios de chofer de una unidad. */
export async function fetchDriverChanges(
  unitId: string,
  limit = 10,
): Promise<DriverChange[]> {
  const { data, error } = await supabase
    .from('checador_driver_changes')
    .select('*')
    .eq('unit_id', unitId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw err(error)
  return (data ?? []) as DriverChange[]
}

/** Últimas checadas registradas de una unidad (vía los renglones del
 *  rol), con el nombre del punto. */
export async function fetchUnitCheckins(
  unitId: string,
  limit = 10,
): Promise<(Checkin & { checkpoint_name: string })[]> {
  const { data, error } = await supabase
    .from('checador_checkins')
    .select('*, checador_role_items!inner(unit_id), checador_checkpoints(name)')
    .eq('checador_role_items.unit_id', unitId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw err(error)
  return (
    (data ?? []) as (Checkin & {
      checador_checkpoints: { name: string } | null
    })[]
  ).map((c) => ({ ...c, checkpoint_name: c.checador_checkpoints?.name ?? 'Punto' }))
}

// ---------- Talleres y permisos ----------

export async function fetchWorkshops(unitId: string): Promise<Workshop[]> {
  const { data, error } = await supabase
    .from('checador_workshops')
    .select('*')
    .eq('unit_id', unitId)
    .order('work_date', { ascending: false })
  if (error) throw err(error)
  return (data ?? []) as Workshop[]
}

export async function addWorkshop(input: {
  unitId: string
  workDate: string
  description: string
  cost: number
  status: WorkshopStatus
}) {
  const { error } = await supabase.from('checador_workshops').insert({
    unit_id: input.unitId,
    work_date: input.workDate,
    description: clean(input.description),
    cost: input.cost,
    status: input.status,
  })
  if (error) throw err(error)
}

export async function fetchPermits(unitId: string): Promise<Permit[]> {
  const { data, error } = await supabase
    .from('checador_permits')
    .select('*')
    .eq('unit_id', unitId)
    .order('expires_at')
  if (error) throw err(error)
  return (data ?? []) as Permit[]
}

export async function addPermit(input: {
  unitId: string
  name: string
  expiresAt: string
  notes: string
}) {
  const { error } = await supabase.from('checador_permits').insert({
    unit_id: input.unitId,
    name: clean(input.name),
    expires_at: input.expiresAt,
    notes: clean(input.notes),
  })
  if (error) throw err(error)
}

/** Permisos de las unidades dadas que vencen en los próximos días
 *  (para el tablero). RLS: el jefe los ve todos; el checador solo los de
 *  sus unidades. */
export async function fetchPermitsExpiring(
  unitIds: string[],
  days: number,
): Promise<(Permit & { unit_number: string })[]> {
  if (unitIds.length === 0) return []
  const until = new Date()
  until.setDate(until.getDate() + days)
  const untilStr = until.toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('checador_permits')
    .select('*, checador_units!inner(unit_number)')
    .in('unit_id', unitIds)
    .lte('expires_at', untilStr)
    .order('expires_at')
  if (error) throw err(error)
  return ((data ?? []) as (Permit & { checador_units: { unit_number: string } })[]).map((p) => ({
    ...p,
    unit_number: p.checador_units.unit_number,
  }))
}

/** TODOS los permisos de todas las unidades (solo el dueño; RLS),
 *  ordenados por vencimiento. */
export async function fetchAllPermits(): Promise<(Permit & { unit_number: string })[]> {
  const { data, error } = await supabase
    .from('checador_permits')
    .select('*, checador_units!inner(unit_number)')
    .order('expires_at')
  if (error) throw err(error)
  return ((data ?? []) as (Permit & { checador_units: { unit_number: string } })[]).map((p) => ({
    ...p,
    unit_number: p.checador_units.unit_number,
  }))
}

/** TODOS los registros de taller de todas las unidades (solo el dueño;
 *  RLS), ordenados por fecha descendente. */
export async function fetchAllWorkshops(): Promise<(Workshop & { unit_number: string })[]> {
  const { data, error } = await supabase
    .from('checador_workshops')
    .select('*, checador_units!inner(unit_number)')
    .order('work_date', { ascending: false })
  if (error) throw err(error)
  return ((data ?? []) as (Workshop & { checador_units: { unit_number: string } })[]).map(
    (w) => ({
      ...w,
      unit_number: w.checador_units.unit_number,
    }),
  )
}

// ---------- Roles: instancia por día y ruta ----------

/** Roles del día que el usuario puede ver (RLS: el dueño y el jefe
 *  todos; el checador solo los de sus rutas). */
export async function fetchRolesByDate(workDate: string): Promise<Role[]> {
  const { data, error } = await supabase
    .from('checador_roles')
    .select('*')
    .eq('work_date', workDate)
    .order('route_id')
  if (error) throw err(error)
  return (data ?? []) as Role[]
}

/** El rol de una ruta en un día, o null si no existe. */
export async function fetchRole(routeId: string, workDate: string): Promise<Role | null> {
  const { data, error } = await supabase
    .from('checador_roles')
    .select('*')
    .eq('route_id', routeId)
    .eq('work_date', workDate)
    .maybeSingle()
  if (error) throw err(error)
  return data as Role | null
}

/** El rol más reciente de una ruta antes de un día (para precargar). */
export async function fetchLatestRoleBefore(
  routeId: string,
  workDate: string,
): Promise<Role | null> {
  const { data, error } = await supabase
    .from('checador_roles')
    .select('*')
    .eq('route_id', routeId)
    .lt('work_date', workDate)
    .order('work_date', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw err(error)
  return data as Role | null
}

export async function createRole(
  userId: string,
  routeId: string,
  workDate: string,
): Promise<Role> {
  const { data, error } = await supabase
    .from('checador_roles')
    .insert({
      user_id: userId,
      route_id: routeId,
      work_date: workDate,
      notes: '',
      status: 'programado' as RoleStatus,
    })
    .select('*')
    .single()
  if (error) throw err(error)
  return data as Role
}

export async function setRoleStatus(id: string, status: RoleStatus) {
  const { error } = await supabase.from('checador_roles').update({ status }).eq('id', id)
  if (error) throw err(error)
}

export async function updateRoleNotes(id: string, notes: string) {
  const { error } = await supabase
    .from('checador_roles')
    .update({ notes: clean(notes) })
    .eq('id', id)
  if (error) throw err(error)
}

// ---------- Renglones y vueltas ----------

export async function fetchRoleItems(roleId: string): Promise<RoleItem[]> {
  const { data, error } = await supabase
    .from('checador_role_items')
    .select('*')
    .eq('role_id', roleId)
    .order('order_index')
  if (error) throw err(error)
  return (data ?? []) as RoleItem[]
}

/** Renglones de un rol con sus vueltas (para el editor y las checadas). */
export async function fetchItemsWithRounds(
  roleId: string,
): Promise<(RoleItem & { rounds: RoleRound[] })[]> {
  const items = await fetchRoleItems(roleId)
  if (items.length === 0) return []
  const { data, error } = await supabase
    .from('checador_role_rounds')
    .select('*')
    .in('item_id', items.map((i) => i.id))
    .order('round_index')
  if (error) throw err(error)
  const rounds = (data ?? []) as RoleRound[]
  const byItem = new Map<string, RoleRound[]>()
  for (const r of rounds) {
    const list = byItem.get(r.item_id) ?? []
    list.push(r)
    byItem.set(r.item_id, list)
  }
  return items.map((i) => ({ ...i, rounds: byItem.get(i.id) ?? [] }))
}

export async function addRoleItem(input: {
  roleId: string
  unitId: string | null
  orderIndex: number
  departureTime: string
  driverId: string | null
  mark?: string
  note?: string
}): Promise<RoleItem> {
  const { data, error } = await supabase
    .from('checador_role_items')
    .insert({
      role_id: input.roleId,
      unit_id: input.unitId,
      order_index: input.orderIndex,
      departure_time: input.departureTime,
      driver_id: input.driverId,
      mark: clean(input.mark ?? ''),
      note: clean(input.note ?? ''),
    })
    .select('*')
    .single()
  if (error) throw err(error)
  return data as RoleItem
}

export async function updateRoleItem(
  id: string,
  patch: Partial<{
    unitId: string | null
    orderIndex: number
    departureTime: string
    driverId: string | null
    mark: string
    note: string
  }>,
) {
  const row: Record<string, unknown> = {}
  if (patch.unitId !== undefined) row.unit_id = patch.unitId
  if (patch.orderIndex !== undefined) row.order_index = patch.orderIndex
  if (patch.departureTime !== undefined) row.departure_time = patch.departureTime
  if (patch.driverId !== undefined) row.driver_id = patch.driverId
  if (patch.mark !== undefined) row.mark = clean(patch.mark)
  if (patch.note !== undefined) row.note = clean(patch.note)
  const { error } = await supabase.from('checador_role_items').update(row).eq('id', id)
  if (error) throw err(error)
}

export async function deleteRoleItem(id: string) {
  const { error } = await supabase.from('checador_role_items').delete().eq('id', id)
  if (error) throw err(error)
}

export async function fetchItemRounds(itemId: string): Promise<RoleRound[]> {
  const { data, error } = await supabase
    .from('checador_role_rounds')
    .select('*')
    .eq('item_id', itemId)
    .order('round_index')
  if (error) throw err(error)
  return (data ?? []) as RoleRound[]
}

export async function addItemRound(input: {
  itemId: string
  roundIndex: number
  centralAt: string | null
  destinationAt: string | null
  status?: CheckinStatus | null
  note?: string
}): Promise<RoleRound> {
  const { data, error } = await supabase
    .from('checador_role_rounds')
    .insert({
      item_id: input.itemId,
      round_index: input.roundIndex,
      central_at: input.centralAt,
      destination_at: input.destinationAt,
      status: input.status ?? null,
      note: clean(input.note ?? ''),
    })
    .select('*')
    .single()
  if (error) throw err(error)
  return data as RoleRound
}

export async function updateItemRound(
  id: string,
  patch: Partial<{
    centralAt: string | null
    destinationAt: string | null
    status: CheckinStatus | null
    note: string
  }>,
) {
  const row: Record<string, unknown> = {}
  if (patch.centralAt !== undefined) row.central_at = patch.centralAt
  if (patch.destinationAt !== undefined) row.destination_at = patch.destinationAt
  if (patch.status !== undefined) row.status = patch.status
  if (patch.note !== undefined) row.note = clean(patch.note)
  const { error } = await supabase.from('checador_role_rounds').update(row).eq('id', id)
  if (error) throw err(error)
}

export async function deleteItemRound(id: string) {
  const { error } = await supabase.from('checador_role_rounds').delete().eq('id', id)
  if (error) throw err(error)
}

/** Crea un renglón con sus vueltas generadas desde el TURNO con el
 *  patrón de la ruta (primera Central a los 65 min, luego cada tramo
 *  70 min). Las horas quedan editables. */
export async function addItemWithDerivedRounds(input: {
  roleId: string
  unitId: string | null
  orderIndex: number
  departureTime: string
  driverId: string | null
  roundCount: number
  lastCentralOnly?: boolean
  singleTimeAfterFirst?: boolean
}): Promise<RoleItem> {
  const item = await addRoleItem({
    roleId: input.roleId,
    unitId: input.unitId,
    orderIndex: input.orderIndex,
    departureTime: input.departureTime,
    driverId: input.driverId,
  })
  const derived = deriveRounds(input.departureTime, input.roundCount, {
    lastCentralOnly: input.lastCentralOnly,
    singleTimeAfterFirst: input.singleTimeAfterFirst,
  })
  for (const [i, r] of derived.entries()) {
    await addItemRound({
      itemId: item.id,
      roundIndex: i + 1,
      centralAt: r.centralAt,
      destinationAt: r.destinationAt,
    })
  }
  return item
}

// ---------- Bases guardadas por ruta (plantillas) ----------

export async function fetchTemplate(routeId: string): Promise<RoleTemplate | null> {
  const { data, error } = await supabase
    .from('checador_role_templates')
    .select('*')
    .eq('route_id', routeId)
    .maybeSingle()
  if (error) throw err(error)
  return data as RoleTemplate | null
}

/** Guarda el rol de un día como base de su ruta (sobrescribe la base
 *  anterior de esa ruta). La base guarda unidades habituales + turnos +
 *  patrón de vueltas. */
export async function saveTemplateFromRole(
  userId: string,
  routeId: string,
  roleId: string,
  name = 'Base',
): Promise<void> {
  const items = await fetchItemsWithRounds(roleId)
  const units = await fetchUnits()
  const unitById = new Map(units.map((u) => [u.id, u.unit_number]))
  const templateItems: TemplateItem[] = items.map((i) => ({
    unit_id: i.unit_id,
    unit_number: i.unit_id ? (unitById.get(i.unit_id) ?? '') : '',
    order_index: i.order_index,
    departure_time: i.departure_time,
    driver_id: i.driver_id,
    mark: i.mark,
    note: i.note,
    rounds: i.rounds.map((r) => ({
      round_index: r.round_index,
      central_at: r.central_at,
      destination_at: r.destination_at,
      status: r.status,
      note: r.note,
    })),
  }))
  const { error } = await supabase.from('checador_role_templates').upsert(
    {
      user_id: userId,
      route_id: routeId,
      name,
      notes: '',
      items: templateItems,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,route_id' },
  )
  if (error) throw err(error)
}

async function copyItemsIntoRole(
  userId: string,
  roleId: string,
  items: TemplateItem[],
): Promise<void> {
  const units = await fetchUnits()
  const unitByNumber = new Map(units.map((u) => [u.unit_number.toUpperCase(), u]))
  for (const t of items) {
    let unitId: string | null = t.unit_id
    // Resolver la unidad por número (la crea si no existe y quien copia
    // es el dueño; si es un checador y no existe, falla con aviso).
    if (!unitId && t.unit_number) {
      const found = unitByNumber.get(t.unit_number.toUpperCase())
      unitId = found ? found.id : (await findOrCreateUnit(userId, t.unit_number)).id
    }
    const item = await addRoleItem({
      roleId,
      unitId,
      orderIndex: t.order_index,
      departureTime: t.departure_time,
      driverId: t.driver_id,
      mark: t.mark,
      note: t.note,
    })
    for (const r of [...t.rounds].sort((a, b) => a.round_index - b.round_index)) {
      await addItemRound({
        itemId: item.id,
        roundIndex: r.round_index,
        centralAt: r.central_at,
        destinationAt: r.destination_at,
        status: r.status,
        note: r.note,
      })
    }
  }
}

/** Genera el rol de un día copiando el rol más reciente de esa ruta.
 *  Devuelve null si no hay ningún rol anterior que copiar. */
export async function copyRoleFromPrevious(
  userId: string,
  routeId: string,
  workDate: string,
): Promise<Role | null> {
  const prev = await fetchLatestRoleBefore(routeId, workDate)
  if (!prev) return null
  const items = await fetchItemsWithRounds(prev.id)
  const units = await fetchUnits()
  const unitById = new Map(units.map((u) => [u.id, u.unit_number]))
  const role = await createRole(userId, routeId, workDate)
  await updateRoleNotes(role.id, prev.notes)
  const templateItems: TemplateItem[] = items.map((i) => ({
    unit_id: i.unit_id,
    unit_number: i.unit_id ? (unitById.get(i.unit_id) ?? '') : '',
    order_index: i.order_index,
    departure_time: i.departure_time,
    driver_id: i.driver_id,
    mark: i.mark,
    note: i.note,
    rounds: i.rounds.map((r) => ({
      round_index: r.round_index,
      central_at: r.central_at,
      destination_at: r.destination_at,
      status: r.status,
      note: r.note,
    })),
  }))
  await copyItemsIntoRole(userId, role.id, templateItems)
  return role
}

/** Genera el rol de un día copiando la base guardada de esa ruta.
 *  Devuelve null si no hay base guardada. */
export async function copyRoleFromTemplate(
  userId: string,
  routeId: string,
  workDate: string,
): Promise<Role | null> {
  const template = await fetchTemplate(routeId)
  if (!template || template.items.length === 0) return null
  const role = await createRole(userId, routeId, workDate)
  await updateRoleNotes(role.id, template.notes)
  await copyItemsIntoRole(userId, role.id, template.items)
  return role
}

// ---------- Checadas ----------

export async function fetchCheckins(roleIds: string[]): Promise<Checkin[]> {
  if (roleIds.length === 0) return []
  const { data, error } = await supabase
    .from('checador_checkins')
    .select('*')
    .in('role_id', roleIds)
    .order('expected_at')
  if (error) throw err(error)
  return (data ?? []) as Checkin[]
}

/** Registra el paso por una checada de una vuelta de un renglón (manual
 *  o por GPS). No duplica: si ya existe una checada para ese rol, ese
 *  renglón, ese punto y esa vuelta, devuelve la existente. Con un estado
 *  especial (TALACHA, TALLER…) no hay hora real ni diferencia: solo el
 *  estado y la nota. */
export async function registerCheckin(input: {
  roleId: string
  itemId: string
  checkpointId: string
  roundIndex: number
  expected: Date
  actual: Date | null
  source: CheckinSource
  toleranceMin?: number
  specialStatus?: CheckinStatus | null
  note?: string
}): Promise<Checkin> {
  const { data: existing, error: readError } = await supabase
    .from('checador_checkins')
    .select('*')
    .eq('role_id', input.roleId)
    .eq('item_id', input.itemId)
    .eq('checkpoint_id', input.checkpointId)
    .eq('round_index', input.roundIndex)
    .limit(1)
  if (readError) throw err(readError)
  if (existing && existing.length > 0) return existing[0] as Checkin

  const delta = input.specialStatus || !input.actual ? null : deltaMinutes(input.expected, input.actual)
  const status: CheckinStatus | null = input.specialStatus
    ? input.specialStatus
    : delta === null
      ? null
      : classifyCheckin(delta, input.toleranceMin)
  const { data, error } = await supabase
    .from('checador_checkins')
    .insert({
      role_id: input.roleId,
      item_id: input.itemId,
      checkpoint_id: input.checkpointId,
      round_index: input.roundIndex,
      expected_at: input.expected.toISOString(),
      actual_at: input.actual ? input.actual.toISOString() : null,
      delta_minutes: delta,
      status,
      source: input.source,
      note: clean(input.note ?? ''),
    })
    .select('*')
    .single()
  if (error) throw err(error)
  return data as Checkin
}

// ---------- Salidas reales desde las bases ----------

/** Salidas registradas de unos renglones (para contar los tiempos
 *  desde la salida real). */
export async function fetchDeparturesByItems(itemIds: string[]): Promise<Departure[]> {
  if (itemIds.length === 0) return []
  const { data, error } = await supabase
    .from('checador_departures')
    .select('*')
    .in('item_id', itemIds)
    .order('round_index')
  if (error) throw err(error)
  return (data ?? []) as Departure[]
}

/** Registra la salida real de una unidad desde una base para una
 *  vuelta (a mano o por GPS). No duplica: si ya existe una salida para
 *  ese renglón y esa vuelta, devuelve la existente. Una vuelta solo
 *  lleva una salida: la del tramo que se está haciendo. */
export async function registerDeparture(input: {
  userId: string
  routeId: string
  itemId: string
  roundIndex: number
  baseId: string | null
  baseName: string
  unitId: string | null
  departedAt: Date
  source: DepartureSource
}): Promise<Departure> {
  const { data: existing, error: readError } = await supabase
    .from('checador_departures')
    .select('*')
    .eq('item_id', input.itemId)
    .eq('round_index', input.roundIndex)
    .limit(1)
  if (readError) throw err(readError)
  if (existing && existing.length > 0) return existing[0] as Departure

  const { data, error } = await supabase
    .from('checador_departures')
    .insert({
      user_id: input.userId,
      route_id: input.routeId,
      item_id: input.itemId,
      round_index: input.roundIndex,
      base_id: input.baseId,
      base_name: clean(input.baseName),
      unit_id: input.unitId,
      departed_at: input.departedAt.toISOString(),
      source: input.source,
    })
    .select('*')
    .single()
  if (error) throw err(error)
  return data as Departure
}

// ---------- Reportes: registros manuales del día ----------

/** Registros manuales del reporte de un día y ruta, en orden cronológico. */
export async function fetchReportEntries(
  routeId: string,
  workDate: string,
): Promise<ReportEntry[]> {
  const { data, error } = await supabase
    .from('checador_report_entries')
    .select('*')
    .eq('route_id', routeId)
    .eq('work_date', workDate)
    .order('created_at')
  if (error) throw err(error)
  return (data ?? []) as ReportEntry[]
}

/** Agrega un registro manual al reporte del día (taller, permiso, se
 *  salió, sanción u otro). El número de unidad es opcional: el suceso
 *  puede no ser de una unidad. */
export async function addReportEntry(input: {
  userId: string
  routeId: string
  workDate: string
  unitNumber: string
  entryType: ReportEntryType
  note: string
}): Promise<ReportEntry> {
  const { data, error } = await supabase
    .from('checador_report_entries')
    .insert({
      user_id: input.userId,
      route_id: input.routeId,
      work_date: input.workDate,
      unit_number: clean(input.unitNumber),
      entry_type: input.entryType,
      note: clean(input.note),
    })
    .select('*')
    .single()
  if (error) throw err(error)
  return data as ReportEntry
}

// ---------- Posiciones (GPS del celular del chofer) ----------

export async function addPosition(input: {
  unitId: string
  roleId: string | null
  lat: number
  lng: number
  recordedAt: Date
}) {
  const { error } = await supabase.from('checador_positions').insert({
    unit_id: input.unitId,
    role_id: input.roleId,
    lat: input.lat,
    lng: input.lng,
    recorded_at: input.recordedAt.toISOString(),
  })
  if (error) throw err(error)
}

/** Última posición registrada de cada unidad dada (para pintar el mapa
 *  al abrir el Tablero, antes de que llegue la siguiente posición). */
export async function fetchLatestPositions(unitIds: string[]): Promise<Map<string, Position>> {
  const out = new Map<string, Position>()
  if (unitIds.length === 0) return out
  const { data, error } = await supabase
    .from('checador_positions')
    .select('*')
    .in('unit_id', unitIds)
    .order('recorded_at', { ascending: false })
    .limit(500)
  if (error) throw err(error)
  for (const p of (data ?? []) as Position[]) {
    if (!out.has(p.unit_id)) out.set(p.unit_id, p)
  }
  return out
}

/** Revisa el segmento entre la posición anterior y la actual contra las
 *  checadas esperadas de un renglón (vueltas en orden, por cada punto
 *  intermedio): si la unidad CRUZÓ la línea de una checada aún sin
 *  registrar y esa checada tiene tiempo configurado para su banda
 *  horaria, la registra con fuente 'gps' y la hora interpolada del
 *  cruce. Devuelve la checada registrada, o null si ninguna aplica
 *  (pasar por un lado o detenerse antes de la línea no marca nada).
 *  Con `departures`, la hora esperada se cuenta desde la salida REAL
 *  de la vuelta cuando existe (si no, desde la hora programada). */
export async function autoCheckinFromPosition(input: {
  role: Role
  item: RoleItem
  rounds: RoleRound[]
  checkpoints: Checkpoint[]
  times: CheckpointTime[]
  prev: { lat: number; lng: number; at: Date } | null
  lat: number
  lng: number
  now: Date
  toleranceMin?: number
  departures?: Map<number, RoundDeparture>
}): Promise<Checkin | null> {
  const done = await fetchCheckins([input.role.id])
  const doneKeys = new Set(
    done.map((c) => `${c.item_id}:${c.checkpoint_id}:${c.round_index}`),
  )
  const expected = expectedCheckinsForItem(
    input.role,
    input.rounds,
    input.checkpoints,
    input.times,
    input.departures,
  )
  const pending = findPendingCrossing({
    prev: input.prev,
    lat: input.lat,
    lng: input.lng,
    at: input.now,
    itemId: input.item.id,
    expected,
    doneKeys,
  })
  if (pending === null || pending.expected.expectedAt === null) return null
  return registerCheckin({
    roleId: input.role.id,
    itemId: input.item.id,
    checkpointId: pending.expected.checkpoint.id,
    roundIndex: pending.expected.roundIndex,
    expected: pending.expected.expectedAt,
    actual: pending.crossedAt,
    source: 'gps',
    // La clasificación usa la tolerancia del punto (migración 0007);
    // `input.toleranceMin` solo respalda si el punto no la trae.
    toleranceMin: pending.expected.checkpoint.tolerance_min ?? input.toleranceMin,
  })
}

export type { Position }
