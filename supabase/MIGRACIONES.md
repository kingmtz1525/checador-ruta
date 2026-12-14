# Migraciones — Checador Ruta

Las migraciones se aplican a mano en el panel de Supabase (Editor SQL), con
aprobación de Cesar, igual que en el POS. Cada archivo es idempotente
(`create table if not exists`, `drop policy if exists`).

## 0001 — Tablas del checador (APLICADA 2026-12-05 ~20:43 CST)

Archivo: `supabase/migrations/0001_checador_tables.sql`

Modelo fiel a la hoja real de Cesar ("TRABAJO CENTRAL", Google Sheets, una
pestaña por día): 4 rutas (CUAUTEPEC, PEDREGAL, RINCONES, JALTEPEC), todas
salen de la base CENTRAL; el rol del día se arma por ruta (no por unidad):
cada renglón es una unidad con su TURNO y sus vueltas; cada vuelta trae sus
horas de llegada a los extremos (Central y destino). Jaltepec es una lista
de salidas (hora, unidad, marca "SD"). Las unidades se identifican por
número o por nombre (JOSÉ, JUNIOR, MARIBEL, CAPIBARA). Las horas se guardan
en 24 h (la hoja las trae en 12 h sin AM/PM). El rol cambia cada día: la
app lo genera copiando el del día anterior o una base guardada por ruta, y
el checador lo edita.

Crea 16 tablas con prefijo `checador_` en el mismo proyecto del POS
(sin tocar nada del POS ni de MIS FINANZAS):

| Tabla | Qué guarda |
| --- | --- |
| `checador_routes` | Rutas (nombre, descripción, `format`: 'vueltas' o 'salidas'; Jaltepec = 'salidas') |
| `checador_bases` | Las 2 bases por ruta (CENTRAL + destino, `side`), con lat/lng |
| `checador_checkpoints` | Las CHECADAS: puntos INTERMEDIOS por ruta y sentido (salida/retorno), con lat/lng y radio. Se agregan sin cambiar código |
| `checador_checkpoint_times` | Tiempos esperados de cada checada POR BANDA HORARIA (banda de inicio, banda de fin, minutos esperados). Los captura y edita el checador en la app, porque no están en la hoja |
| `checador_drivers` | Choferes (nombre, teléfono, licencia) |
| `checador_units` | Unidades (número o nombre, placas, chofer actual, estatus) |
| `checador_workshops` | Talleres por unidad |
| `checador_permits` | Permisos por unidad (con fecha de vencimiento) |
| `checador_role_templates` | Base guardada por ruta (renglones con vueltas en jsonb, una por ruta) |
| `checador_roles` | Rol de un día por ruta (fecha, notas del día, estado); único por día×ruta |
| `checador_role_items` | Cada renglón del rol: unidad, orden, TURNO (hora de salida), chofer, marca (ej. "SD"), nota |
| `checador_role_rounds` | Vueltas de cada renglón (central_at y destination_at, estado especial o nota libre) |
| `checador_checkins` | Paso registrado por checada de cada renglón y vuelta (esperada según la banda horaria de la salida, real, diferencia, estatus, fuente gps/manual, nota libre; único por rol+renglón+checada+vuelta). El estatus incluye los estados especiales de la hoja: TALACHA, SE SALIÓ, PAGO, SANCION, NO SUBIO, NO LLEGO, TALLER, PERMISO |
| `checador_positions` | Posiciones del GPS del celular del chofer |
| `checador_users` | Nivel de cada cuenta (`dueno`/`jefe`/`checador`, por `user_id`). El primer usuario que entra se vuelve DUEÑO (debe ser Cesar); los demás entran como checadores sin rutas hasta que el dueño les asigne |
| `checador_route_access` | Qué rutas ve cada checador (user_id, route_id, quién la dio y cuándo) |

**Niveles de cuenta (regla de Cesar, 2026-12-05 ~20:02 CST):**
- DUEÑO (Cesar): ve todo + apartado oculto ("Unidades y datos") + gestiona cuentas y asigna rutas.
- JEFE: ve todos los roles y el tablero de todas las rutas, pero NO ve el apartado oculto y NO gestiona cuentas ni asigna rutas. Solo lee (no edita roles ni registra checadas).
- CHECADOR: solo ve las rutas que se le asignaron.

El apartado oculto ("Unidades y datos": unidades, choferes, talleres,
permisos) NO APARECE en el menú para nadie que no sea el dueño, y la RLS
del servidor también lo niega: las tablas de datos maestros (units,
drivers, workshops, permits) solo las ve/edita todo el dueño; el jefe solo
lee unidades/choferes/permisos (para que los roles se lean bien) y nada de
talleres; el checador solo lo de sus rutas asignadas. Roles y checadas:
el dueño y el checador con acceso a la ruta escriben; el jefe solo lee.
El acceso se hace cumplir en el servidor con funciones SECURITY DEFINER
(`checador_my_level`, `checador_is_owner`, `checador_is_boss`,
`checador_can_access_route`, `checador_can_edit_route`,
`checador_can_see_unit`, `checador_can_see_driver`, `checador_bootstrap`),
no solo en la interfaz.

**Checadas que dio Cesar (tramos ORIGEN → PUNTO, 2026-12-05 ~19:49 CST):**
CENTRAL → BRAVO, CENTRAL → CHURUBUSCO, CUAUTEPEC → PARAÍSO,
PEDREGAL → PARAÍSO. Las salidas de Central se controlan en Bravo o en
Churubusco según la ruta; las de Cuautepec y Pedregal, en Paraíso. Puede
haber más; el modelo las acepta por ruta y sentido sin cambiar código.

**Precarga en la app:** la migración NO trae datos (las rutas llevan
`user_id` y no se conoce en el SQL). La app trae un botón en la pantalla
"Tiempos de checada" que crea las 4 rutas con sus 2 bases (CENTRAL +
destino) y los 4 tramos (`seedDefaultRoutes` en `src/lib/data.ts`,
idempotente: lo que ya existe no se duplica). La asignación de ruta de
los dos tramos de salida es la que se deduce del orden en que Cesar los
dio (BRAVO en Cuautepec, CHURUBUSCO en Pedregal); si no fuera así, se
corrige en la configuración borrando el tramo y agregándolo en la ruta
que sea. Los minutos por banda horaria NO se precargan: los captura el
checador en la configuración, porque están en su experiencia.

**Cuentas:** se crean en el panel de Supabase (Authentication → Add user)
o desde la pantalla "Checadores" (solo dueño) con la Edge Function
`supabase/functions/checador-users` (hay que desplegarla con
`supabase functions deploy checador-users`; valida que quien llama sea
dueño y crea el usuario con `email_confirm: true` + su fila en
`checador_users` + sus rutas en `checador_route_access`).

**Verificado al aplicar (2026-12-05 ~20:43 CST):** las 16 tablas existen en `public` (consulta `information_schema` con 16 filas: bases, checkins, checkpoint_times, checkpoints, drivers, permits, positions, role_items, role_rounds, role_templates, roles, route_access, routes, units, users, workshops); REST confirma que existen (42501 permission denied para anon, como corresponde al revoke). Pendiente de verificar en la app: que un segundo `insert` en `checador_checkins` con el mismo (rol, renglón, checada, vuelta) falle por el único, y que `checador_bootstrap()` cree la fila del primer usuario como 'dueno'.

**Nota de GPS:** la plataforma de las unidades (movilidad.com) es PARTICULAR
y NO se usa. Las posiciones las reporta el celular del chofer desde la app
(modo chofer, GPS en primer plano); la ubicación en segundo plano queda para
una fase posterior (necesita app nativa/Capacitor).

## 0002 — Registros manuales del reporte del día (APLICADA 2026-12-05 ~22:50 CST)

Archivo: `supabase/migrations/0002_report_entries.sql`

Crea `checador_report_entries`: REGISTROS A MANO de lo que pasa durante el día, organizados por día y ruta. NO es un resumen automático de checadas: el checador anota lo que sucede (ej. "la unidad 20 se sale al taller", "la unidad 31 se sale con permiso"). Cada registro lleva ruta, día, número de unidad (texto libre, puede ir vacío si el suceso no es de una unidad), tipo ('taller', 'permiso', 'se_salio', 'sancion', 'otro') y nota libre. En esta v1 solo se agrega y se ve; sin editar ni borrar. RLS con el patrón de `checador_roles`: lectura con `checador_can_access_route(route_id)`, escritura con `checador_can_edit_route(route_id)` (dueño y checador con acceso escriben; jefe solo lee).

**Verificado al aplicar (2026-12-05 ~22:50 CST):** la tabla existe en `public` y sus 2 políticas (`checador_report_entries_read`, `checador_report_entries_write`); REST confirma que existe (42501 = existe sin permiso anon, como corresponde al revoke). Pendiente de verificar en la app: que un checador sin acceso a una ruta no vea sus registros (select vacío).

**Nota de despliegue (2026-12-05 ~23:04 CST):** el push con el menú lateral no disparó despliegue porque la app de GitHub "Cloudflare Workers and Pages" (instalación 182806701) solo tenía acceso al repo modas-sophie-pos; se agregó checador-ruta a los repositorios seleccionados y se reconectó. Cada repo nuevo debe agregarse ahí o sus pushes no despliegan.

## 0003 — Más estados de la hoja (APLICADA Y VERIFICADA 2026-12-06 ~11:47 CST)

Archivo: `supabase/migrations/0003_mas_estados.sql`

Amplía el CHECK de `status` en `checador_role_rounds` y en `checador_checkins` de los 8 estados de la v0 a los 25 que usa la hoja real (conteo del archivo "TRABAJO CENTRAL": TALLER, MANTENIMIENTO, SIN CHOFER, PERMISO, ENFERMO, NO TRABAJO, DOCTOR, NO HUBO, NO SACO, DESCOMPUESTA, NO ARRANCÓ, SERVICIO, PONCHADO, VACÍO, PERSONAL, FAMILIAR, MOTOR, PUERTA, MUELLE, más TALACHA, SE SALIÓ, PAGO, SANCION, NO SUBIO, NO LLEGO). El CHECK de checkins conserva además 'a_tiempo', 'tarde' y 'temprano'. La app ya los trae en `SPECIAL_STATUSES` (`src/lib/checador.ts`) y en los alias de `detectStatusWord` (`src/lib/roleGrid.ts`: MANTTO, NO TRABAJA, PONCHADA, MÉDICO, P. PERSONAL, P. FAMILIAR, SALIO). Idempotente (DO block con `if exists`).

**Verificado al aplicar (2026-12-06 ~11:47 CST):** "Success. No rows returned" y la consulta de verificación devolvió las 2 restricciones (`checador_role_rounds_status_check`, `checador_checkins_status_check`). El seed del rol de hoy (`supabase/seed_roles_2026-12-06.sql`, 323 INSERTs) ya puede aplicarse cuando Cesar entre primero a la app.

## 0004 — Línea de checada (APLICADA Y VERIFICADA 2026-12-06 ~12:57 CST)

Archivo: `supabase/migrations/0004_linea_de_checada.sql`

Agrega a `checador_checkpoints` dos columnas anulables: `bearing_deg` (orientación de la línea en grados desde el norte) y `line_length_m` (largo de la línea en metros). La checada ya no es un punto con radio: es UNA LÍNEA de lado a lado de la carretera y el cruce se detecta por intersección de segmentos (`src/lib/crossing.ts`), con la hora interpolada entre las dos posiciones. `radius_m` NO se borra: queda en la tabla sin uso para el cruce. Valores por defecto cuando son NULL (en `checkpointLine`): bearing 40° (perpendicular al corredor Tulancingo–Cuautepec, que va a ~130°) y largo 30 m. El mapa dibuja la línea (ya no el círculo) y se ajusta arrastrando el centro (mueve toda la línea) o un extremo (gira/alarga, guarda bearing y largo con `updateCheckpointLine`). Idempotente (DO block con `if not exists` sobre `information_schema.columns`).

**Verificado al aplicar (2026-12-06 ~12:57 CST):** "Success. No rows returned" y la consulta de verificación devolvió las 2 columnas (`bearing_deg`, `line_length_m`). El código de la línea (commit afae65de) ya está en vivo, así que mover las líneas en el mapa ya se puede guardar.

## 0005 — Salidas reales desde las bases (ESCRITA 2026-12-06, PENDIENTE DE APLICAR)

Archivo: `supabase/migrations/0005_salidas_de_base.sql`

Tabla nueva `public.checador_departures`: la salida REAL de una unidad desde una base (cuándo salió de verdad), para contar desde ahí los minutos hasta la checada — hoy solo existe el TURNO (salida programada). Una salida por vuelta: único (item_id, round_index). Columnas: user_id (quien la registra), route_id, item_id, round_index, base_id (ON DELETE SET NULL), base_name (foto del nombre al registrar, para que la salida siga diciendo de dónde salió aunque la base se borre después), unit_id (anulable), departed_at, source ('manual'/'gps'), created_at. RLS como `checador_checkins`: lectura por acceso a la ruta, escritura por quien puede editar el rol (el jefe solo lee). Nada referencia hoy a `checador_bases`, así que borrar una base es directo.

**APLICADA Y VERIFICADA 2026-12-06 ~14:05 CST:** "Success. No rows returned"; verificación: la tabla existe (1 fila) y tiene las 2 políticas (`checador_departures_read`, `checador_departures_write`). Confirmado además por REST independiente (42501 = existe, sin permiso anon).

## 0006 — Recorridos de cada ruta (ESCRITA 2026-12-06, PENDIENTE DE APLICAR)

Archivo: `supabase/migrations/0006_recorridos_de_ruta.sql`

Tabla nueva `public.checador_route_paths`: el recorrido que deben tomar las unidades de una ruta — puntos de paso (waypoints) marcados tocando el mapa en el Tablero (modo "Marcar recorrido"), en orden (order_index 0, 1, 2…), con lat/lng. Guardar un recorrido reemplaza los puntos de esa ruta. El simulador (unidad de prueba y unidades del rol) sigue el recorrido guardado cuando existe; si no, el corredor recto como hoy. RLS como `checador_bases`/`checador_checkpoints`: lectura por acceso a la ruta, escritura SOLO el dueño (solo él marca o edita recorridos).

**APLICADA Y VERIFICADA 2026-12-06 ~14:07 CST:** "Success. No rows returned"; verificación: la tabla existe (1 fila) y tiene las 2 políticas (`checador_route_paths_owner`, `checador_route_paths_read`). Confirmado además por REST independiente (42501 = existe, sin permiso anon).

## 0007 — Tolerancia por checada y radio por base (APLICADA Y VERIFICADA 2026-12-14 ~12:29 CST)

Archivo: `supabase/migrations/0007_tolerancia_y_radio.sql`

Agrega `tolerance_min` a `checador_checkpoints` (tolerancia de "a tiempo" de cada punto, en minutos ±; default 3, el criterio de siempre) y `radius_m` a `checador_bases` (radio de geocerca de cada base en metros; default 100, el de siempre). Además numera las checadas existentes 1..n por ruta y sentido en `order_index` (el número que se ve en el círculo del mapa del Tablero compacto). La clasificación a tiempo/tarde/temprano usa la tolerancia del punto y la salida por GPS usa el radio de cada base. Idempotente (`add column if not exists`; la renumeración se puede repetir).

**Verificado al aplicar (2026-12-14 ~12:29 CST):** en el Editor SQL existen `checador_bases.radius_m` (integer, default 100), `checador_checkpoints.tolerance_min` (integer, default 3) y `order_index`; las checadas quedaron numeradas (CUAUTEPEC retorno PARAÍSO #1, CUAUTEPEC salida BRAVO #1, RINCONES salida CHURUBUSCO #1).

## 0008 — Módulos Unidades y Choferes (APLICADA 2026-12-14)

Archivo: `supabase/migrations/0008_unidades_choferes.sql`

Los módulos "Unidades" y "Choferes" salen del apartado oculto al menú lateral (solo dueño) con documentos y semáforos de vigencia. Agrega a `checador_drivers`: `license_type` (tipo de licencia), `license_expiry` (vigencia), `has_tarjeton`, `tarjeton_folio` y `tarjeton_expiry` (la columna vieja `license` de texto libre no se toca). Agrega a `checador_units`: `route_id` (ruta asignada, ON DELETE SET NULL), `model`, `substitute_driver_id` + `substitute_since` (suplente temporal sin perder al chofer de planta), y la documentación de la unidad: `concession_number`/`concession_expiry`, `insurance_policy`/`insurance_expiry` y `circulation_expiry`. Tabla nueva `checador_driver_changes`: historial de cambios de chofer por unidad (kind 'suplente'/'definitivo'/'regreso', de quién a quién), solo dueño por RLS (`checador_is_owner()`, patrón del apartado oculto). El semáforo de documentos (vigente / por vencer a ≤30 días / vencido / sin fecha) se calcula en la app (`src/lib/fleet.ts`). Idempotente (`add column if not exists`, `create table if not exists`, `drop policy if exists`).
