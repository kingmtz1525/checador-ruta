-- Checador Ruta | Migración 0002: registros manuales del reporte del día
--
-- Cómo aplicar: en el panel de Supabase abre el Editor SQL, crea una consulta
-- nueva, pega todo este archivo y pulsa Run. No borra ningún dato existente:
-- solo crea una tabla nueva en el mismo proyecto del POS.
--
-- Qué hace:
-- `checador_report_entries`: REGISTROS A MANO de lo que pasa durante el día,
-- organizados por día y ruta. NO es un resumen automático de checadas: el
-- checador anota lo que sucede (ej. "la unidad 20 se sale al taller",
-- "la unidad 31 se sale con permiso"). Cada registro lleva la ruta, el
-- día, el número de unidad (texto libre; puede ir vacío si el suceso no
-- es de una unidad), el tipo (taller, permiso, se_salio, sancion, otro)
-- y una nota libre. En esta v1 solo se agrega y se ve; sin editar ni
-- borrar registros.
-- RLS: sigue el patrón de `checador_roles` — lectura con
-- `checador_can_access_route(route_id)` y escritura con
-- `checador_can_edit_route(route_id)` (el dueño y el checador con acceso
-- a la ruta escriben; el jefe solo lee).
--
-- PENDIENTE de aplicar (2026-12-05): al aplicar, verificar que exista la
-- tabla en public y sus 2 políticas, y que un checador sin acceso a una
-- ruta no vea sus registros (select vacío).

create table if not exists public.checador_report_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  route_id uuid not null references public.checador_routes(id) on delete cascade,
  work_date date not null,
  unit_number text not null default '',
  entry_type text not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint checador_report_entries_unit_check check (length(unit_number) <= 20),
  constraint checador_report_entries_type_check check (entry_type in ('taller', 'permiso', 'se_salio', 'sancion', 'otro')),
  constraint checador_report_entries_note_check check (length(note) <= 500)
);

create index if not exists checador_report_entries_route_date_idx
  on public.checador_report_entries (route_id, work_date);

alter table public.checador_report_entries enable row level security;

revoke all on table public.checador_report_entries from public, anon;
grant select, insert, update, delete on table public.checador_report_entries to authenticated;

-- Registros del reporte: los leen el dueño, el jefe y el checador con
-- acceso a la ruta; los escriben solo el dueño y el checador con acceso
-- (el jefe solo lee).
drop policy if exists checador_report_entries_read on public.checador_report_entries;
create policy checador_report_entries_read on public.checador_report_entries
  for select to authenticated using (public.checador_can_access_route(route_id));
drop policy if exists checador_report_entries_write on public.checador_report_entries;
create policy checador_report_entries_write on public.checador_report_entries
  for all to authenticated using (public.checador_can_edit_route(route_id))
  with check (public.checador_can_edit_route(route_id));
