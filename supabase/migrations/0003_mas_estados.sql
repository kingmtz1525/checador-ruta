-- Migración 0003 — Más estados de la hoja (PENDIENTE DE APLICAR)
--
-- La hoja real de Cesar ("TRABAJO CENTRAL") usa muchos más estados que los
-- 8 de la v0. Conteo del archivo completo: TALLER 1418, MANTENIMIENTO 265,
-- SIN CHOFER 340, PERMISO 232, ENFERMO 154, NO TRABAJO 127, NO TRABAJA 107,
-- SE SALIÓ 91, DOCTOR 87, NO HUBO 70, NO LLEGÓ 67, TALACHA 64, NO SACO 82,
-- SANCION 20, NO SUBIO 15, PAGO 10, MANTTO 28, DESCOMPUESTA 26,
-- NO ARRANCÓ 18, SERVICIO 14, PONCHADO/A 22, VACÍO 11, MÉDICO 13,
-- P. PERSONAL 74, P. FAMILIAR 12, PERSONAL 27, MOTOR 12, PUERTA 12,
-- MUELLE 15.
--
-- Esta migración amplía el CHECK de `status` en `checador_role_rounds` y
-- en `checador_checkins` a los 25 estados (los 8 de la v0 + 17 nuevos).
-- El CHECK de checkins conserva además 'a_tiempo', 'tarde' y 'temprano'.
-- Es idempotente (se puede correr más de una vez sin error).
--
-- NO APLICAR TODAVÍA: se aplica con aprobación de Cesar, antes del seed
-- del rol de hoy (supabase/seed_roles_2026-12-06.sql), porque ese seed usa
-- los estados nuevos (NO TRABAJO, SIN CHOFER) y el CHECK viejo lo
-- rechazaría.

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'checador_role_rounds_status_check'
  ) then
    alter table public.checador_role_rounds
      drop constraint checador_role_rounds_status_check;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'checador_role_rounds_status_check'
  ) then
    alter table public.checador_role_rounds
      add constraint checador_role_rounds_status_check
      check (status is null or status in (
        'talacha', 'se_salio', 'pago', 'sancion', 'no_subio', 'no_llego',
        'taller', 'permiso', 'mantenimiento', 'sin_chofer', 'enfermo',
        'no_trabajo', 'doctor', 'no_hubo', 'no_saco', 'descompuesta',
        'no_arranco', 'servicio', 'ponchado', 'vacio', 'personal',
        'familiar', 'motor', 'puerta', 'muelle'
      ));
  end if;

  if exists (
    select 1 from pg_constraint
    where conname = 'checador_checkins_status_check'
  ) then
    alter table public.checador_checkins
      drop constraint checador_checkins_status_check;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'checador_checkins_status_check'
  ) then
    alter table public.checador_checkins
      add constraint checador_checkins_status_check
      check (status is null or status in (
        'a_tiempo', 'tarde', 'temprano',
        'talacha', 'se_salio', 'pago', 'sancion', 'no_subio', 'no_llego',
        'taller', 'permiso', 'mantenimiento', 'sin_chofer', 'enfermo',
        'no_trabajo', 'doctor', 'no_hubo', 'no_saco', 'descompuesta',
        'no_arranco', 'servicio', 'ponchado', 'vacio', 'personal',
        'familiar', 'motor', 'puerta', 'muelle'
      ));
  end if;
end $$;
