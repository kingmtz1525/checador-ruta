-- Migración 0004 — Línea de checada (PENDIENTE DE APLICAR)
--
-- La checada ya NO es un punto con radio amplio: es UNA LÍNEA de lado a
-- lado de la carretera, como una meta de carrera. La unidad marca su
-- paso cuando su trayectoria CORTA la línea (intersección de segmentos,
-- `src/lib/crossing.ts`), no cuando entra en un círculo de 100 m.
--
-- Esta migración agrega a `checador_checkpoints`:
--   bearing_deg numeric    — orientación de la línea en grados desde el
--                             norte (NULL = 40°, perpendicular al
--                             corredor Tulancingo–Cuautepec, que va a
--                             ~130° desde el norte).
--   line_length_m numeric  — largo de la línea en metros (NULL = 30 m,
--                             ancho de carretera con margen).
-- `radius_m` NO se borra: queda en la tabla sin uso para el cruce
-- (las columnas nuevas son anulables, así que las filas viejas siguen
-- válidas y el código usa los valores por defecto cuando son NULL).
-- Es idempotente (se puede correr más de una vez sin error).

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'checador_checkpoints'
      and column_name = 'bearing_deg'
  ) then
    alter table public.checador_checkpoints
      add column bearing_deg numeric;
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'checador_checkpoints'
      and column_name = 'line_length_m'
  ) then
    alter table public.checador_checkpoints
      add column line_length_m numeric;
  end if;
end $$;
