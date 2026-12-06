-- Checador Ruta | Migración 0006: recorrido de cada ruta (polilínea)
--
-- Cómo aplicar: en el panel de Supabase abre el Editor SQL, crea una consulta
-- nueva, pega todo este archivo y pulsa Run. No borra ningún dato existente:
-- solo crea una tabla nueva en el mismo proyecto del POS.
--
-- Qué hace:
-- `checador_route_paths`: el RECORRIDO que deben tomar las unidades de una
-- ruta, según a dónde les toque. Son los puntos de paso (waypoints) que
-- Cesar marca tocando el mapa en el Tablero (modo "Marcar recorrido"): la
-- polilínea se dibuja en el mapa y el simulador —la unidad de prueba y las
-- unidades del rol del día— la sigue cuando existe; si la ruta no tiene
-- recorrido marcado, el simulador sigue el corredor recto CENTRAL →
-- checadas → destino, como hoy.
-- Cada punto lleva la ruta, su orden en el recorrido (0, 1, 2…) y lat/lng.
-- Guardar un recorrido reemplaza los puntos de esa ruta (borra e inserta).
-- RLS: sigue el patrón de `checador_bases` y `checador_checkpoints` —
-- lectura con `checador_can_access_route(route_id)` (dueño, jefe y
-- checador con acceso a la ruta) y escritura SOLO el dueño
-- (`checador_is_owner()`): solo el dueño marca o edita recorridos.
--
-- PENDIENTE de aplicar (2026-12-06): al aplicar, verificar que exista la
-- tabla en public y sus 2 políticas, y que un checador sin acceso a una
-- ruta no vea su recorrido (select vacío).

create table if not exists public.checador_route_paths (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.checador_routes(id) on delete cascade,
  order_index int not null,
  lat double precision not null,
  lng double precision not null,
  created_at timestamptz not null default now(),
  constraint checador_route_paths_order_check check (order_index >= 0),
  constraint checador_route_paths_lat_check check (lat >= -90 and lat <= 90),
  constraint checador_route_paths_lng_check check (lng >= -180 and lng <= 180),
  constraint checador_route_paths_route_order_unique unique (route_id, order_index)
);

create index if not exists checador_route_paths_route_idx
  on public.checador_route_paths (route_id, order_index);

alter table public.checador_route_paths enable row level security;

revoke all on table public.checador_route_paths from public, anon;
grant select, insert, update, delete on table public.checador_route_paths to authenticated;

-- Recorridos: los leen el dueño, el jefe y el checador con acceso a la
-- ruta; solo el dueño los marca o edita.
drop policy if exists checador_route_paths_read on public.checador_route_paths;
create policy checador_route_paths_read on public.checador_route_paths
  for select to authenticated using (public.checador_can_access_route(route_id));
drop policy if exists checador_route_paths_owner on public.checador_route_paths;
create policy checador_route_paths_owner on public.checador_route_paths
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());
