-- Checador Ruta | Migración 0001: tablas de control de ruta
--
-- Cómo aplicar: en el panel de Supabase abre el Editor SQL, crea una consulta
-- nueva, pega todo este archivo y pulsa Run. No borra ningún dato existente:
-- solo crea tablas nuevas en el mismo proyecto del POS y MIS FINANZAS.
--
-- Modelo fiel a la hoja real de Cesar ("TRABAJO CENTRAL", Google Sheets,
-- una pestaña por día, ej. "SADADO 05/DICIEMBRE") y a sus reglas de
-- checadas (dichas por Cesar 2026-12-05 ~19:47 CST) y de roles (pedido de
-- Cesar 2026-12-05 ~19:54 CST: el rol viene PRECARGADO y se EDITA):
-- * 4 rutas: CUAUTEPEC, PEDREGAL, RINCONES, JALTEPEC. Todas salen de la
--   base CENTRAL; el otro extremo es el destino de la ruta. Cada ruta tiene
--   2 bases (CENTRAL + destino).
-- * EL ROL CAMBIA CADA DÍA: rotan las unidades y los turnos (ej. Cuautepec:
--   viernes 18 unidades con turnos 5:00-7:15; sábado 16 con turnos 5:10-7:15).
--   Por eso el "precargado" NO es una plantilla fija: el rol de un día es
--   una instancia por día y ruta (`checador_roles`) que la app genera
--   COPIANDO el rol del día anterior para esa ruta, o una base guardada por
--   ruta (`checador_role_templates`), y el checador lo EDITA: cambia unidad,
--   cambia turno, ajusta horas, quita/pone vueltas, marca estados.
-- * Cada rol tiene sus RENGLONES (`checador_role_items`): un renglón por
--   unidad, con su TURNO (hora de inicio), su chofer, su orden en la tabla,
--   su nota libre y sus vueltas. Las unidades se identifican por número o
--   por nombre (JOSÉ, JUNIOR, MARIBEL, CAPIBARA): `unit_number` es texto
--   libre.
-- * Cada renglón tiene sus VUELTAS (`checador_role_rounds`): hasta 7-8
--   vueltas, cada una con sus horas esperadas de llegada a los extremos.
--   CUAUTEPEC y PEDREGAL: cada vuelta trae DOS horas (Central y destino);
--   la 7MA vuelta solo trae llegada a CENTRAL (el último viaje termina en
--   Central). RINCONES: la primera vuelta trae DOS horas y las vueltas 2-8
--   traen UNA sola hora cada una (por eso las dos horas son nulas
--   por separado). JALTEPEC no tiene vueltas: es una LISTA DE SALIDAS
--   (hora, unidad y marca "SD" en algunas horas); su renglón lleva la hora
--   de salida en `departure_time` y la marca en `mark`, sin vueltas.
-- * Las horas de las vueltas se derivan del turno con un patrón de la ruta
--   (aprox: primera llegada a Central ~65 min después del turno, luego
--   destino ~65-75 min después, y así), pero SIEMPRE editables: la app las
--   genera al crear el renglón y el checador las ajusta.
-- * En las celdas, en vez de una hora, puede haber un ESTADO ESPECIAL:
--   TALACHA, SE SALIÓ, PAGO, SANCION, NO SUBIO, NO LLEGO, TALLER o PERMISO
--   (campo `status` de la vuelta), o una NOTA LIBRE: el nombre de otra ruta
--   (ej. "PEDREGAL" en una celda de Cuautepec = esa vuelta la unidad cubrió
--   la ruta Pedregal), un rango ("6:02 - 7:11") o una anotación
--   ("NO BAJO FUE POR LA 31", "10:00 (20)") en el campo `note`.
-- * NOTAS: el rol del día lleva un campo `notes` (sustituciones al pie:
--   "27 TRABAJA POR 63 TURNO DE 5:30 RINCONES"; el aviso "SI NOTAN ALGÚN
--   ERROR, FAVOR DE AVISAR"; y las notas al margen por ruta/día: reglas de
--   frecuencia según unidades —"CON 23 A 20 UNIDADES CADA 5 MINUTOS"— y
--   apuntes de dinero —"16 $30 PARA 31"—). Cada renglón también tiene su
--   propia nota.
-- * Las CHECADAS son OTRA COSA y NO están en la hoja: puntos INTERMEDIOS
--   de control por ruta y sentido (salida/retorno). Reglas que dio Cesar:
--   salen de Central → checan en BRAVO; salen de CUAUTEPEC → checan en
--   PARAÍSO; salen de PEDREGAL → checan en PARAÍSO; salen de CENTRAL →
--   checan en CHURUBUSCO. Puede haber más checadas: el modelo permite
--   agregar checadas nuevas por ruta y sentido sin cambiar código.
-- * El tiempo esperado de una checada DEPENDE DEL HORARIO: varía según la
--   banda horaria (por el tráfico). NO es un número fijo: es una tabla por
--   banda horaria (`checador_checkpoint_times`: banda de inicio, banda de
--   fin, minutos esperados). Esos tiempos NO están en la hoja: están en la
--   cabeza/experiencia de Cesar, y la app tiene una pantalla para
--   capturarlos y editarlos por checada y por horario.
-- * El registro de una checada compara la hora real contra el tiempo
--   esperado de la banda que corresponde a la hora de salida de esa vuelta
--   (salida: la llegada a Central de la vuelta; retorno: la llegada al
--   destino de la vuelta), y calcula la diferencia en minutos. La checada
--   registrada queda ligada al RENGLÓN (unidad) que la hizo.
-- * Las horas se guardan en 24 h (la hoja las trae en 12 h sin AM/PM).
-- * NIVELES DE CUENTA (3): DUEÑO = Cesar, checador de CENTRAL (ve todo,
--   incluido el apartado oculto "Unidades y datos" donde se registran
--   TODAS las unidades y sus datos, y gestiona cuentas y rutas); JEFE =
--   supervisor (ve todos los roles y el tablero de todas las rutas, pero
--   NO el apartado oculto, NO gestiona cuentas ni rutas y NO edita nada);
--   CHECADOR = solo ve las rutas que se le asignaron. Aunque se asigne
--   OTRO checador en Central, ese checador NO ve el apartado oculto: es
--   solo del dueño. En la interfaz el apartado oculto simplemente NO
--   APARECE en el menú para nadie que no sea el dueño.
--
-- Qué hace:
-- 1. `checador_routes` y `checador_bases`: la ruta y sus 2 bases
--    (CENTRAL + destino). `format` distingue 'vueltas' (Cuautepec,
--    Pedregal, Rincones) de 'salidas' (Jaltepec: lista de salidas).
-- 2. `checador_checkpoints` y `checador_checkpoint_times`: las CHECADAS,
--    puntos INTERMEDIOS de control por ruta y sentido (salida/retorno),
--    con lat/lng y radio; y sus tiempos esperados POR BANDA HORARIA
--    (banda de inicio, banda de fin, minutos esperados), que el checador
--    captura y edita en la app porque no están en la hoja.
-- 3. `checador_units` y `checador_drivers`: unidades (número o nombre,
--    placas, chofer actual, estatus) y choferes.
-- 4. `checador_workshops` y `checador_permits`: talleres y permisos por unidad.
-- 5. `checador_role_templates`: la base guardada por ruta (unidades
--    habituales + turnos base + patrón de vueltas, en `items` jsonb) desde
--    la que se puede generar el rol de un día. Una por ruta.
-- 6. `checador_roles`, `checador_role_items` y `checador_role_rounds`:
--    el rol de un día y ruta (con sus notas del día), sus renglones
--    (unidad, TURNO, chofer, orden, marca SD, nota) y las vueltas de cada
--    renglón (horas esperadas a los extremos, estado especial, nota libre).
-- 7. `checador_checkins`: el paso registrado por cada checada de cada
--    vuelta de cada renglón (hora esperada según la banda horaria, hora
--    real, diferencia, estatus y fuente gps/manual). Único por
--    (rol, renglón, checada, vuelta).
-- 8. `checador_positions`: posiciones que reporta el celular del chofer con
--    el GPS del teléfono (la plataforma de GPS de las unidades,
--    movilidad.com, es PARTICULAR y NO se usa: la app no se conecta a ella).
-- 9. `checador_users` y `checador_route_access`: el nivel de cada
--    cuenta (dueno/jefe/checador) y qué rutas ve cada checador.
-- 10. RLS por nivel y por ruta: el dueño ve y controla todo; el jefe lee
--    todos los roles y el tablero; el checador solo sus rutas. Se cumple
--    en el servidor con las funciones `checador_my_level`,
--    `checador_is_owner`, `checador_is_boss`,
--    `checador_can_access_route`, `checador_can_edit_route`,
--    `checador_can_see_unit` y `checador_can_see_driver`, y con
--    `checador_bootstrap()` para el primer arranque.
--
-- PENDIENTE de aplicar (2026-12-05): al aplicar, verificar que existan las
-- 16 tablas y sus políticas, que un segundo `insert` en
-- `checador_checkins` con el mismo (rol, renglón, checada, vuelta) falle
-- por el único (no se duplica el registro), y que un usuario sin acceso a
-- una ruta no vea sus roles ni sus checadas (select vacío).

create table if not exists public.checador_routes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  name text not null,
  description text not null default '',
  format text not null default 'vueltas',
  created_at timestamptz not null default now(),
  constraint checador_routes_name_check check (length(name) between 1 and 80),
  constraint checador_routes_description_check check (length(description) <= 300),
  constraint checador_routes_format_check check (format in ('vueltas', 'salidas'))
);

create table if not exists public.checador_bases (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.checador_routes(id) on delete cascade,
  name text not null,
  side text not null default 'central',
  lat numeric(9,6),
  lng numeric(9,6),
  created_at timestamptz not null default now(),
  constraint checador_bases_name_check check (length(name) between 1 and 80),
  constraint checador_bases_side_check check (side in ('central', 'destino')),
  constraint checador_bases_lat_check check (lat is null or (lat between -90 and 90)),
  constraint checador_bases_lng_check check (lng is null or (lng between -180 and 180))
);

create table if not exists public.checador_checkpoints (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.checador_routes(id) on delete cascade,
  name text not null,
  order_index int not null default 0,
  direction text not null default 'salida',
  lat numeric(9,6),
  lng numeric(9,6),
  radius_m int not null default 100,
  created_at timestamptz not null default now(),
  constraint checador_checkpoints_name_check check (length(name) between 1 and 80),
  constraint checador_checkpoints_direction_check check (direction in ('salida', 'retorno')),
  constraint checador_checkpoints_lat_check check (lat is null or (lat between -90 and 90)),
  constraint checador_checkpoints_lng_check check (lng is null or (lng between -180 and 180)),
  constraint checador_checkpoints_radius_check check (radius_m between 10 and 5000)
);

-- Tiempos esperados de una checada POR BANDA HORARIA: el tiempo desde la
-- salida depende de la hora del día (tráfico). La banda que aplica es la
-- que contiene la hora de salida de la vuelta (salida: la llegada a Central
-- de la vuelta; retorno: la llegada al destino de la vuelta).
create table if not exists public.checador_checkpoint_times (
  id uuid primary key default gen_random_uuid(),
  checkpoint_id uuid not null references public.checador_checkpoints(id) on delete cascade,
  band_start time not null,
  band_end time not null,
  expected_minutes int not null,
  created_at timestamptz not null default now(),
  constraint checador_checkpoint_times_unique unique (checkpoint_id, band_start),
  constraint checador_checkpoint_times_band_check check (band_end > band_start),
  constraint checador_checkpoint_times_expected_check check (expected_minutes >= 0)
);

create table if not exists public.checador_drivers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  name text not null,
  phone text not null default '',
  license text not null default '',
  status text not null default 'activo',
  created_at timestamptz not null default now(),
  constraint checador_drivers_name_check check (length(name) between 1 and 80),
  constraint checador_drivers_phone_check check (length(phone) <= 20),
  constraint checador_drivers_license_check check (length(license) <= 40),
  constraint checador_drivers_status_check check (status in ('activo', 'inactivo'))
);

create table if not exists public.checador_units (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  unit_number text not null,
  plates text not null default '',
  brand text not null default '',
  model_year int,
  status text not null default 'activa',
  driver_id uuid references public.checador_drivers(id) on delete set null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  constraint checador_units_number_check check (length(unit_number) between 1 and 20),
  constraint checador_units_number_unique unique (user_id, unit_number),
  constraint checador_units_plates_check check (length(plates) <= 20),
  constraint checador_units_brand_check check (length(brand) <= 60),
  constraint checador_units_year_check check (model_year is null or (model_year between 1980 and 2100)),
  constraint checador_units_status_check check (status in ('activa', 'taller', 'fuera')),
  constraint checador_units_notes_check check (length(notes) <= 300)
);

create table if not exists public.checador_workshops (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.checador_units(id) on delete cascade,
  work_date date not null,
  description text not null,
  cost numeric(12,2) not null default 0,
  status text not null default 'programado',
  created_at timestamptz not null default now(),
  constraint checador_workshops_description_check check (length(description) between 1 and 300),
  constraint checador_workshops_cost_check check (cost >= 0),
  constraint checador_workshops_status_check check (status in ('programado', 'en_taller', 'terminado'))
);

create table if not exists public.checador_permits (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.checador_units(id) on delete cascade,
  name text not null,
  expires_at date not null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  constraint checador_permits_name_check check (length(name) between 1 and 80),
  constraint checador_permits_notes_check check (length(notes) <= 300)
);

-- Base guardada por ruta: unidades habituales + turnos base + patrón de
-- vueltas. `items` es un arreglo jsonb con la misma forma que los
-- renglones de un rol: { unit_id, unit_number, order_index,
-- departure_time, driver_id, mark, note, rounds: [{ round_index,
-- central_at, destination_at, status, note }] }. La app lo copia para
-- generar el rol de un día; si una unidad ya no existe, se busca o se crea
-- por su `unit_number`.
create table if not exists public.checador_role_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  route_id uuid not null references public.checador_routes(id) on delete cascade,
  name text not null default 'Base',
  notes text not null default '',
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint checador_role_templates_unique unique (user_id, route_id),
  constraint checador_role_templates_name_check check (length(name) between 1 and 80),
  constraint checador_role_templates_notes_check check (length(notes) <= 1000)
);

-- El rol de un día y ruta: la instancia que se precarga (copia del día
-- anterior o de la base) y se edita. `notes` guarda las notas del día:
-- sustituciones, el aviso de errores y las notas al margen (frecuencia y
-- dinero). Un solo rol por (usuario, ruta, día).
create table if not exists public.checador_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  route_id uuid not null references public.checador_routes(id) on delete cascade,
  work_date date not null,
  notes text not null default '',
  status text not null default 'programado',
  created_at timestamptz not null default now(),
  constraint checador_roles_unique unique (user_id, route_id, work_date),
  constraint checador_roles_notes_check check (length(notes) <= 2000),
  constraint checador_roles_status_check check (status in ('programado', 'en_curso', 'terminado'))
);

-- Un renglón del rol: una unidad con su TURNO. En Jaltepec (format
-- 'salidas') el renglón es una SALIDA: `departure_time` es la hora de la
-- salida y `mark` guarda el prefijo "SD" cuando lo lleva; no tiene vueltas.
create table if not exists public.checador_role_items (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.checador_roles(id) on delete cascade,
  unit_id uuid references public.checador_units(id) on delete set null,
  order_index int not null default 0,
  departure_time time not null,
  driver_id uuid references public.checador_drivers(id) on delete set null,
  mark text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint checador_role_items_mark_check check (length(mark) <= 10),
  constraint checador_role_items_note_check check (length(note) <= 300)
);

-- Una vuelta de un renglón: las dos horas esperadas de llegada a los
-- extremos. Cada hora es nula por separado: la 7MA vuelta de Cuautepec y
-- Pedregal solo trae Central, y las vueltas 2-8 de Rincones traen una sola
-- hora. `status` es un estado especial de la hoja en vez de una hora;
-- `note` es nota libre (otra ruta, un rango, una anotación).
create table if not exists public.checador_role_rounds (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.checador_role_items(id) on delete cascade,
  round_index int not null,
  central_at time,
  destination_at time,
  status text,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint checador_role_rounds_unique unique (item_id, round_index),
  constraint checador_role_rounds_index_check check (round_index >= 1),
  constraint checador_role_rounds_status_check check (status is null or status in ('talacha', 'se_salio', 'pago', 'sancion', 'no_subio', 'no_llego', 'taller', 'permiso')),
  constraint checador_role_rounds_note_check check (length(note) <= 300)
);

create table if not exists public.checador_checkins (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.checador_roles(id) on delete cascade,
  item_id uuid not null references public.checador_role_items(id) on delete cascade,
  checkpoint_id uuid not null references public.checador_checkpoints(id) on delete cascade,
  round_index int not null,
  expected_at timestamptz not null,
  actual_at timestamptz,
  delta_minutes int,
  status text,
  source text,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint checador_checkins_unique unique (role_id, item_id, checkpoint_id, round_index),
  constraint checador_checkins_round_check check (round_index >= 1),
  constraint checador_checkins_status_check check (status is null or status in ('a_tiempo', 'tarde', 'temprano', 'talacha', 'se_salio', 'pago', 'sancion', 'no_subio', 'no_llego', 'taller', 'permiso')),
  constraint checador_checkins_source_check check (source is null or source in ('gps', 'manual')),
  constraint checador_checkins_note_check check (length(note) <= 300)
);

create table if not exists public.checador_positions (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.checador_units(id) on delete cascade,
  role_id uuid references public.checador_roles(id) on delete set null,
  lat numeric(9,6) not null,
  lng numeric(9,6) not null,
  recorded_at timestamptz not null default now(),
  constraint checador_positions_lat_check check (lat between -90 and 90),
  constraint checador_positions_lng_check check (lng between -180 and 180)
);


-- Quién es quién: cada checador tiene su propia cuenta (Supabase Auth).
-- `checador_users` marca el nivel de cada cuenta (dueno/jefe/checador):
-- el primer usuario que entra queda como DUEÑO (lo hace la función
-- `checador_bootstrap`); después el dueño cambia niveles en la pantalla
-- "Checadores". Las cuentas se crean en el panel de Supabase
-- (Authentication -> Add user) o con la función `checador-users`; aquí
-- solo se les asignan nivel y rutas.
-- Niveles de cuenta (3): 'dueno' = Cesar (checador de CENTRAL, ve todo,
-- incluido el apartado oculto "Unidades y datos", y gestiona cuentas y
-- rutas); 'jefe' = supervisor (ve todos los roles y el tablero de todas
-- las rutas, pero NO el apartado oculto y NO gestiona cuentas ni rutas);
-- 'checador' = solo ve las rutas que se le asignaron.
create table if not exists public.checador_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  level text not null default 'checador',
  name text not null default '',
  created_at timestamptz not null default now(),
  constraint checador_users_level_check check (level in ('dueno', 'jefe', 'checador')),
  constraint checador_users_name_check check (length(name) <= 120)
);

-- Acceso por ruta: un checador solo ve la ruta que se le indique (el de
-- Rincones solo Rincones, el de Cuautepec solo Cuautepec...). Si se le
-- autoriza otra ruta, también la ve. El admin ve todas.
create table if not exists public.checador_route_access (
  user_id uuid not null references auth.users(id) on delete cascade,
  route_id uuid not null references public.checador_routes(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  constraint checador_route_access_pk primary key (user_id, route_id)
);

-- ---------- Funciones auxiliares de acceso ----------
-- SECURITY DEFINER para que las políticas puedan leer las tablas de
-- acceso sin recursión. Solo las usa el servidor dentro de RLS y la app
-- para el arranque (bootstrap).

create or replace function public.checador_my_level()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select level from public.checador_users where user_id = auth.uid();
$$;

create or replace function public.checador_is_owner()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.checador_my_level() = 'dueno';
$$;

create or replace function public.checador_is_boss()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.checador_my_level() in ('dueno', 'jefe');
$$;

-- ¿Puede ver esta ruta? El dueño y el jefe ven todas; el checador solo
-- las que tiene en `checador_route_access`.
create or replace function public.checador_can_access_route(p_route_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.checador_is_boss() or exists (
    select 1 from public.checador_route_access
    where user_id = auth.uid() and route_id = p_route_id
  );
$$;

-- ¿Puede EDITAR esta ruta (su rol, sus checadas)? El dueño sí; el jefe
-- NO (solo lee); el checador solo si la tiene asignada.
create or replace function public.checador_can_edit_route(p_route_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.checador_is_owner() or (
    public.checador_my_level() = 'checador' and exists (
      select 1 from public.checador_route_access
      where user_id = auth.uid() and route_id = p_route_id
    )
  );
$$;

create or replace function public.checador_can_see_unit(p_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.checador_is_boss()
    or exists (
      select 1 from public.checador_units u
      where u.id = p_unit_id and u.user_id = auth.uid()
    )
    or exists (
      select 1 from public.checador_role_items i
      join public.checador_roles r on r.id = i.role_id
      where i.unit_id = p_unit_id and public.checador_can_access_route(r.route_id)
    );
$$;

create or replace function public.checador_can_see_driver(p_driver_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.checador_is_boss()
    or exists (
      select 1 from public.checador_drivers d
      where d.id = p_driver_id and d.user_id = auth.uid()
    )
    or exists (
      select 1 from public.checador_units u
      where u.driver_id = p_driver_id and public.checador_can_see_unit(u.id)
    )
    or exists (
      select 1 from public.checador_role_items i
      join public.checador_roles r on r.id = i.role_id
      where i.driver_id = p_driver_id and public.checador_can_access_route(r.route_id)
    );
$$;

-- Arranque: crea la fila del usuario en `checador_users` si no existe.
-- El primer usuario que entra queda como DUEÑO (Cesar, el checador de
-- CENTRAL, debe entrar primero); los demás quedan como CHECADOR sin rutas
-- hasta que el dueño les asigne nivel y rutas en "Checadores".
-- Idempotente: si la fila ya existe, devuelve su nivel. Devuelve el nivel.
create or replace function public.checador_bootstrap()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := coalesce((auth.jwt() ->> 'email'), '');
  v_level text;
  v_count int;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select level into v_level
  from public.checador_users where user_id = v_uid;
  if found then
    return v_level;
  end if;
  select count(*) into v_count from public.checador_users;
  insert into public.checador_users (user_id, level, name)
  values (v_uid, case when v_count = 0 then 'dueno' else 'checador' end, v_email);
  return case when v_count = 0 then 'dueno' else 'checador' end;
end;
$$;

revoke all on function public.checador_my_level() from public;
revoke all on function public.checador_is_owner() from public;
revoke all on function public.checador_is_boss() from public;
revoke all on function public.checador_can_access_route(uuid) from public;
revoke all on function public.checador_can_edit_route(uuid) from public;
revoke all on function public.checador_can_see_unit(uuid) from public;
revoke all on function public.checador_can_see_driver(uuid) from public;
revoke all on function public.checador_bootstrap() from public;
grant execute on function public.checador_my_level() to authenticated;
grant execute on function public.checador_is_owner() to authenticated;
grant execute on function public.checador_is_boss() to authenticated;
grant execute on function public.checador_can_access_route(uuid) to authenticated;
grant execute on function public.checador_can_edit_route(uuid) to authenticated;
grant execute on function public.checador_can_see_unit(uuid) to authenticated;
grant execute on function public.checador_can_see_driver(uuid) to authenticated;
grant execute on function public.checador_bootstrap() to authenticated;

-- ---------- RLS ----------
-- Modelo de acceso (3 niveles):
-- * DUEÑO (Cesar, checador de CENTRAL): ve y controla todo, incluido el
--   apartado oculto "Unidades y datos" (unidades, choferes, talleres,
--   permisos), y gestiona cuentas y rutas. Aunque se asigne OTRO checador
--   en Central, ese checador NO ve el apartado oculto: es solo del dueño.
-- * JEFE (supervisor): ve todos los roles y el tablero de todas las
--   rutas, pero NO el apartado oculto, NO gestiona cuentas ni asigna
--   rutas, y NO edita nada (solo lee roles/checadas; para leerlas ve los
--   números de unidad, los nombres de chofer y los permisos por vencer,
--   pero no los talleres).
-- * CHECADOR: solo ve las rutas que se le asignaron en
--   `checador_route_access`; gestiona el rol y las checadas de esas rutas.
-- Todo se cumple en el servidor, no solo en la interfaz: un select sin
-- acceso no devuelve filas, y un insert/update/delete sin acceso falla.

alter table public.checador_routes enable row level security;
alter table public.checador_bases enable row level security;
alter table public.checador_checkpoints enable row level security;
alter table public.checador_checkpoint_times enable row level security;
alter table public.checador_drivers enable row level security;
alter table public.checador_units enable row level security;
alter table public.checador_workshops enable row level security;
alter table public.checador_permits enable row level security;
alter table public.checador_role_templates enable row level security;
alter table public.checador_roles enable row level security;
alter table public.checador_role_items enable row level security;
alter table public.checador_role_rounds enable row level security;
alter table public.checador_checkins enable row level security;
alter table public.checador_positions enable row level security;
alter table public.checador_users enable row level security;
alter table public.checador_route_access enable row level security;

revoke all on table public.checador_routes from public, anon;
revoke all on table public.checador_bases from public, anon;
revoke all on table public.checador_checkpoints from public, anon;
revoke all on table public.checador_checkpoint_times from public, anon;
revoke all on table public.checador_drivers from public, anon;
revoke all on table public.checador_units from public, anon;
revoke all on table public.checador_workshops from public, anon;
revoke all on table public.checador_permits from public, anon;
revoke all on table public.checador_role_templates from public, anon;
revoke all on table public.checador_roles from public, anon;
revoke all on table public.checador_role_items from public, anon;
revoke all on table public.checador_role_rounds from public, anon;
revoke all on table public.checador_checkins from public, anon;
revoke all on table public.checador_positions from public, anon;
revoke all on table public.checador_users from public, anon;
revoke all on table public.checador_route_access from public, anon;

grant select, insert, update, delete on table public.checador_routes to authenticated;
grant select, insert, update, delete on table public.checador_bases to authenticated;
grant select, insert, update, delete on table public.checador_checkpoints to authenticated;
grant select, insert, update, delete on table public.checador_checkpoint_times to authenticated;
grant select, insert, update, delete on table public.checador_drivers to authenticated;
grant select, insert, update, delete on table public.checador_units to authenticated;
grant select, insert, update, delete on table public.checador_workshops to authenticated;
grant select, insert, update, delete on table public.checador_permits to authenticated;
grant select, insert, update, delete on table public.checador_role_templates to authenticated;
grant select, insert, update, delete on table public.checador_roles to authenticated;
grant select, insert, update, delete on table public.checador_role_items to authenticated;
grant select, insert, update, delete on table public.checador_role_rounds to authenticated;
grant select, insert, update, delete on table public.checador_checkins to authenticated;
grant select, insert, update, delete on table public.checador_positions to authenticated;
grant select, insert, update, delete on table public.checador_users to authenticated;
grant select, insert, update, delete on table public.checador_route_access to authenticated;

-- Rutas y su configuración (bases, checadas, tiempos): las ven el dueño,
-- el jefe y el checador con acceso; solo el dueño las crea o cambia.
drop policy if exists checador_routes_read on public.checador_routes;
create policy checador_routes_read on public.checador_routes
  for select to authenticated using (public.checador_can_access_route(id));
drop policy if exists checador_routes_owner on public.checador_routes;
create policy checador_routes_owner on public.checador_routes
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

drop policy if exists checador_bases_read on public.checador_bases;
create policy checador_bases_read on public.checador_bases
  for select to authenticated using (public.checador_can_access_route(route_id));
drop policy if exists checador_bases_owner on public.checador_bases;
create policy checador_bases_owner on public.checador_bases
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

drop policy if exists checador_checkpoints_read on public.checador_checkpoints;
create policy checador_checkpoints_read on public.checador_checkpoints
  for select to authenticated using (public.checador_can_access_route(route_id));
drop policy if exists checador_checkpoints_owner on public.checador_checkpoints;
create policy checador_checkpoints_owner on public.checador_checkpoints
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

drop policy if exists checador_checkpoint_times_read on public.checador_checkpoint_times;
create policy checador_checkpoint_times_read on public.checador_checkpoint_times
  for select to authenticated using (
    exists (
      select 1 from public.checador_checkpoints c
      where c.id = checkpoint_id and public.checador_can_access_route(c.route_id)
    )
  );
drop policy if exists checador_checkpoint_times_owner on public.checador_checkpoint_times;
create policy checador_checkpoint_times_owner on public.checador_checkpoint_times
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

-- Choferes y unidades (datos maestros): los ven el dueño y el jefe
-- (lectura) y el checador solo los de sus rutas; SOLO el dueño los crea,
-- cambia o borra (el apartado oculto "Unidades y datos" es solo del dueño).
drop policy if exists checador_drivers_read on public.checador_drivers;
create policy checador_drivers_read on public.checador_drivers
  for select to authenticated using (public.checador_can_see_driver(id));
drop policy if exists checador_drivers_owner on public.checador_drivers;
create policy checador_drivers_owner on public.checador_drivers
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

drop policy if exists checador_units_read on public.checador_units;
create policy checador_units_read on public.checador_units
  for select to authenticated using (public.checador_can_see_unit(id));
drop policy if exists checador_units_owner on public.checador_units;
create policy checador_units_owner on public.checador_units
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

-- Talleres: solo el dueño (no aparecen fuera del apartado oculto).
drop policy if exists checador_workshops_owner on public.checador_workshops;
create policy checador_workshops_owner on public.checador_workshops
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

-- Permisos: el dueño (todo) y el checador (solo los de sus unidades,
-- para el tablero); el jefe los lee para el tablero de todas las rutas.
drop policy if exists checador_permits_read on public.checador_permits;
create policy checador_permits_read on public.checador_permits
  for select to authenticated using (
    public.checador_is_boss() or public.checador_can_see_unit(unit_id)
  );
drop policy if exists checador_permits_owner on public.checador_permits;
create policy checador_permits_owner on public.checador_permits
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

-- Bases guardadas, roles, renglones, vueltas y checadas: los leen el
-- dueño, el jefe y el checador con acceso; los editan solo el dueño y el
-- checador con acceso (el jefe solo lee).
drop policy if exists checador_role_templates_read on public.checador_role_templates;
create policy checador_role_templates_read on public.checador_role_templates
  for select to authenticated using (public.checador_can_access_route(route_id));
drop policy if exists checador_role_templates_write on public.checador_role_templates;
create policy checador_role_templates_write on public.checador_role_templates
  for all to authenticated using (public.checador_can_edit_route(route_id))
  with check (public.checador_can_edit_route(route_id));

drop policy if exists checador_roles_read on public.checador_roles;
create policy checador_roles_read on public.checador_roles
  for select to authenticated using (public.checador_can_access_route(route_id));
drop policy if exists checador_roles_write on public.checador_roles;
create policy checador_roles_write on public.checador_roles
  for all to authenticated using (public.checador_can_edit_route(route_id))
  with check (public.checador_can_edit_route(route_id));

drop policy if exists checador_role_items_read on public.checador_role_items;
create policy checador_role_items_read on public.checador_role_items
  for select to authenticated using (
    exists (
      select 1 from public.checador_roles r
      where r.id = role_id and public.checador_can_access_route(r.route_id)
    )
  );
drop policy if exists checador_role_items_write on public.checador_role_items;
create policy checador_role_items_write on public.checador_role_items
  for all to authenticated using (
    exists (
      select 1 from public.checador_roles r
      where r.id = role_id and public.checador_can_edit_route(r.route_id)
    )
  ) with check (
    exists (
      select 1 from public.checador_roles r
      where r.id = role_id and public.checador_can_edit_route(r.route_id)
    )
  );

drop policy if exists checador_role_rounds_read on public.checador_role_rounds;
create policy checador_role_rounds_read on public.checador_role_rounds
  for select to authenticated using (
    exists (
      select 1 from public.checador_role_items i
      join public.checador_roles r on r.id = i.role_id
      where i.id = item_id and public.checador_can_access_route(r.route_id)
    )
  );
drop policy if exists checador_role_rounds_write on public.checador_role_rounds;
create policy checador_role_rounds_write on public.checador_role_rounds
  for all to authenticated using (
    exists (
      select 1 from public.checador_role_items i
      join public.checador_roles r on r.id = i.role_id
      where i.id = item_id and public.checador_can_edit_route(r.route_id)
    )
  ) with check (
    exists (
      select 1 from public.checador_role_items i
      join public.checador_roles r on r.id = i.role_id
      where i.id = item_id and public.checador_can_edit_route(r.route_id)
    )
  );

drop policy if exists checador_checkins_read on public.checador_checkins;
create policy checador_checkins_read on public.checador_checkins
  for select to authenticated using (
    exists (
      select 1 from public.checador_roles r
      where r.id = role_id and public.checador_can_access_route(r.route_id)
    )
  );
drop policy if exists checador_checkins_write on public.checador_checkins;
create policy checador_checkins_write on public.checador_checkins
  for all to authenticated using (
    exists (
      select 1 from public.checador_roles r
      where r.id = role_id and public.checador_can_edit_route(r.route_id)
    )
  ) with check (
    exists (
      select 1 from public.checador_roles r
      where r.id = role_id and public.checador_can_edit_route(r.route_id)
    )
  );

-- Posiciones del GPS: las leen el dueño, el jefe y el checador de la
-- unidad; las escriben el dueño y el checador (modo chofer).
drop policy if exists checador_positions_read on public.checador_positions;
create policy checador_positions_read on public.checador_positions
  for select to authenticated using (
    public.checador_is_boss() or public.checador_can_see_unit(unit_id)
  );
drop policy if exists checador_positions_write on public.checador_positions;
create policy checador_positions_write on public.checador_positions
  for all to authenticated using (
    public.checador_is_owner() or public.checador_can_see_unit(unit_id)
  ) with check (
    public.checador_is_owner() or public.checador_can_see_unit(unit_id)
  );

-- Usuarios y accesos: cada uno ve su propia fila; solo el dueño ve a
-- todos, cambia niveles y concede o quita rutas. La fila de un usuario se
-- crea con `checador_bootstrap()` al entrar por primera vez (o con la
-- función `checador-users` al crear la cuenta).
drop policy if exists checador_users_read on public.checador_users;
create policy checador_users_read on public.checador_users
  for select to authenticated using (public.checador_is_owner() or auth.uid() = user_id);
drop policy if exists checador_users_owner on public.checador_users;
create policy checador_users_owner on public.checador_users
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

drop policy if exists checador_route_access_read on public.checador_route_access;
create policy checador_route_access_read on public.checador_route_access
  for select to authenticated using (public.checador_is_owner() or auth.uid() = user_id);
drop policy if exists checador_route_access_owner on public.checador_route_access;
create policy checador_route_access_owner on public.checador_route_access
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());

-- ---------- Índices ----------

create index if not exists checador_bases_route_idx
  on public.checador_bases (route_id);
create index if not exists checador_checkpoints_route_idx
  on public.checador_checkpoints (route_id, order_index);
create index if not exists checador_checkpoint_times_checkpoint_idx
  on public.checador_checkpoint_times (checkpoint_id, band_start);
create index if not exists checador_units_user_idx
  on public.checador_units (user_id);
create index if not exists checador_units_driver_idx
  on public.checador_units (driver_id);
create index if not exists checador_workshops_unit_idx
  on public.checador_workshops (unit_id, work_date desc);
create index if not exists checador_permits_unit_idx
  on public.checador_permits (unit_id, expires_at);
create index if not exists checador_roles_user_date_idx
  on public.checador_roles (user_id, work_date);
create index if not exists checador_role_items_role_idx
  on public.checador_role_items (role_id, order_index);
create index if not exists checador_role_rounds_item_idx
  on public.checador_role_rounds (item_id, round_index);
create index if not exists checador_checkins_role_idx
  on public.checador_checkins (role_id, expected_at);
create index if not exists checador_checkins_item_idx
  on public.checador_checkins (item_id, round_index);
create index if not exists checador_positions_unit_idx
  on public.checador_positions (unit_id, recorded_at desc);
create index if not exists checador_route_access_route_idx
  on public.checador_route_access (route_id, user_id);
