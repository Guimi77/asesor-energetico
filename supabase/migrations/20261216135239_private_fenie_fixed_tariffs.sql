-- Only reviewed, structured Feníe tariffs. No original document, identity data or price seeds.
create or replace function private.fenie_fixed_snapshot_valid(p_offers jsonb, p_from date)
returns boolean language plpgsql immutable set search_path = ''
as $$
declare
 offer jsonb;
 id text;
 seen text[] := '{}';
 ids constant text[] := array[
  '2.0TD:Fijo Energético 1P','2.0TD:Fijo Energético 3P','2.0TD:Fijo Uniprecio','2.0TD:Fijo 3P',
  '3.0TD:Megavatio','3.0TD:Plus','3.0TD:Premium','3.0TD:Energético Estable',
  '3.0TD:Energético Comercial','3.0TD:Energético Descanso','3.0TDVE:Premium'
 ];
 np int; ne int;
 value jsonb;
begin
 if jsonb_typeof(p_offers) is distinct from 'array' or p_from is null then return false; end if;
 if jsonb_array_length(p_offers) <> cardinality(ids) then return false; end if;
 for offer in select jsonb_array_elements(p_offers) loop
  if jsonb_typeof(offer) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(offer)) <> 4 then return false; end if;
  id := offer->>'offer';
  if id is null or not (id=any(ids)) or id=any(seen) then return false; end if;
  seen := array_append(seen,id);
  if coalesce(offer->>'until','') !~ '^\d{4}-\d{2}-\d{2}$' or (offer->>'until')::date < p_from then return false; end if;
  np := case when id like '2.0TD:%' then 2 else 6 end;
  ne := case when id in ('3.0TD:Energético Comercial','3.0TD:Energético Descanso') then 2 when np=2 then 3 else 6 end;
  if jsonb_typeof(offer->'power') is distinct from 'array' or jsonb_typeof(offer->'energy') is distinct from 'array' then return false; end if;
  if jsonb_array_length(offer->'power') <> np or jsonb_array_length(offer->'energy') <> ne then return false; end if;
  for value in select jsonb_array_elements(offer->'power') union all select jsonb_array_elements(offer->'energy') loop
   if jsonb_typeof(value) is distinct from 'number' then return false; end if;
   if (value::text)::numeric not between 0 and 10000 or scale((value::text)::numeric)>8 then return false; end if;
  end loop;
  if id in ('2.0TD:Fijo Energético 1P','2.0TD:Fijo Uniprecio','3.0TD:Energético Estable') and
     exists(select from jsonb_array_elements(offer->'energy') e where e is distinct from offer->'energy'->0)
  then return false; end if;
 end loop;
 return true;
exception when datetime_field_overflow or invalid_datetime_format then return false;
end;
$$;
revoke all on function private.fenie_fixed_snapshot_valid(jsonb,date) from public, anon, authenticated;
grant execute on function private.fenie_fixed_snapshot_valid(jsonb,date) to authenticated;

create table public.fenie_fixed_tariff_versions (
 id uuid primary key default gen_random_uuid(),
 effective_from date not null,
 offers jsonb not null check (private.fenie_fixed_snapshot_valid(offers,effective_from)),
 state text not null default 'draft' check (state in ('draft','active')),
 created_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id)
);
create unique index fenie_fixed_one_active_start on public.fenie_fixed_tariff_versions(effective_from) where state='active';
alter table public.fenie_fixed_tariff_versions enable row level security;
revoke all on public.fenie_fixed_tariff_versions from public, anon, authenticated;
grant select on public.fenie_fixed_tariff_versions to authenticated;
grant insert (effective_from,offers) on public.fenie_fixed_tariff_versions to authenticated;
grant update (state) on public.fenie_fixed_tariff_versions to authenticated;
create policy fenie_fixed_read on public.fenie_fixed_tariff_versions for select to authenticated
 using ((select private.current_role())='admin' or ((select private.current_role())='staff' and state='active'));
create policy fenie_fixed_draft on public.fenie_fixed_tariff_versions for insert to authenticated
 with check ((select private.current_role())='admin' and state='draft' and created_by=(select auth.uid()));
create policy fenie_fixed_activate on public.fenie_fixed_tariff_versions for update to authenticated
 using ((select private.current_role())='admin' and state='draft')
 with check ((select private.current_role())='admin' and state='active');
