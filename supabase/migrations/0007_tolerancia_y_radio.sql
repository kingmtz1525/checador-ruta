-- 0007: tolerancia por punto de checada y radio de geocerca por base.
alter table public.checador_checkpoints
  add column if not exists tolerance_min int not null default 3;
alter table public.checador_bases
  add column if not exists radius_m int not null default 100;

with numbered as (
  select id, row_number() over (partition by route_id, direction order by created_at, id) as rn
  from public.checador_checkpoints
)
update public.checador_checkpoints c
set order_index = n.rn
from numbered n
where c.id = n.id;
