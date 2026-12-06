-- Migración 0005 — Salidas reales desde las bases (PENDIENTE DE APLICAR)
--
-- Cesar quiere anotar las bases para de ahí contar el tiempo de salida
-- de las unidades: la salida REAL (cuándo salió de verdad la unidad de
-- la base) para contar desde ahí los minutos hasta la checada. Hoy solo
-- existe el TURNO (la salida programada del rol).
--
-- Tabla nueva `public.checador_departures`: una salida real por vuelta
-- de un renglón. Único por (item_id, round_index): una salida por
-- vuelta, la del tramo que se está haciendo (salida = desde CENTRAL,
-- retorno = desde el destino). `user_id` es quien la registra (el dueño
-- o el checador de la ruta), como en `checador_report_entries`; el
-- acceso lo decide `route_id` (RLS), no esta columna.
--
-- `base_name` es una foto del nombre de la base al registrar la salida:
-- si la base se borra después, `base_id` queda en NULL (ON DELETE SET
-- NULL) pero la salida sigue diciendo de dónde salió ("Salió de
-- CENTRAL 6:02"). Sin esa foto, borrar una base dejaría las salidas
-- viejas sin nombre.
--
-- Nada referencia hoy a `checador_bases`, así que borrar una base es
-- directo: sus salidas quedan con el nombre guardado.
--
-- RLS como `checador_checkins`: la leen el dueño, el jefe y el checador
-- con acceso a la ruta; la escriben el dueño y el checador con acceso
-- (el jefe solo lee).
--
-- Es idempotente (se puede correr más de una vez sin error).

create table if not exists public.checador_departures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  route_id uuid not null references public.checador_routes(id) on delete cascade,
  item_id uuid not null references public.checador_role_items(id) on delete cascade,
  round_index int not null,
  base_id uuid references public.checador_bases(id) on delete set null,
  base_name text not null default '',
  unit_id uuid references public.checador_units(id) on delete set null,
  departed_at timestamptz not null,
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  constraint checador_departures_unique unique (item_id, round_index),
  constraint checador_departures_round_check check (round_index >= 1),
  constraint checador_departures_source_check check (source in ('manual', 'gps')),
  constraint checador_departures_base_name_check check (length(base_name) <= 80)
);

create index if not exists checador_departures_item_idx
  on public.checador_departures (item_id);

alter table public.checador_departures enable row level security;

revoke all on table public.checador_departures from public, anon;
grant select, insert, update, delete on table public.checador_departures to authenticated;

drop policy if exists checador_departures_read on public.checador_departures;
create policy checador_departures_read on public.checador_departures
  for select to authenticated using (public.checador_can_access_route(route_id));
drop policy if exists checador_departures_write on public.checador_departures;
create policy checador_departures_write on public.checador_departures
  for all to authenticated using (public.checador_can_edit_route(route_id))
  with check (public.checador_can_edit_route(route_id));
