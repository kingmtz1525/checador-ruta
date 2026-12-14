-- 0008: módulos Unidades y Choferes (documentos, ruta asignada, suplente e historial).
alter table public.checador_drivers
  add column if not exists license_type text not null default '',
  add column if not exists license_expiry date,
  add column if not exists has_tarjeton boolean not null default false,
  add column if not exists tarjeton_folio text not null default '',
  add column if not exists tarjeton_expiry date;

alter table public.checador_units
  add column if not exists route_id uuid references public.checador_routes(id) on delete set null,
  add column if not exists model text not null default '',
  add column if not exists substitute_driver_id uuid references public.checador_drivers(id) on delete set null,
  add column if not exists substitute_since date,
  add column if not exists concession_number text not null default '',
  add column if not exists concession_expiry date,
  add column if not exists insurance_policy text not null default '',
  add column if not exists insurance_expiry date,
  add column if not exists circulation_expiry date;

create table if not exists public.checador_driver_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  unit_id uuid not null references public.checador_units(id) on delete cascade,
  from_driver_id uuid references public.checador_drivers(id) on delete set null,
  to_driver_id uuid references public.checador_drivers(id) on delete set null,
  kind text not null check (kind in ('suplente', 'definitivo', 'regreso')),
  created_at timestamptz not null default now()
);

alter table public.checador_driver_changes enable row level security;
revoke all on table public.checador_driver_changes from public, anon;
drop policy if exists checador_driver_changes_owner on public.checador_driver_changes;
create policy checador_driver_changes_owner on public.checador_driver_changes
  for all to authenticated using (public.checador_is_owner())
  with check (public.checador_is_owner());
