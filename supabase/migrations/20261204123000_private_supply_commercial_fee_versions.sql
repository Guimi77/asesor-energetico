-- FEE comercial privado por suministro y fecha de vigencia.
-- Nunca se incorpora a public.supplies ni a las vistas/exportaciones de clientes.
create table if not exists private.supply_commercial_fee_versions (
  id uuid primary key default gen_random_uuid(),
  supply_id uuid not null references public.supplies(id) on delete cascade,
  effective_from date not null,
  energy_fee_eur_kwh jsonb not null default '{}'::jsonb,
  power_fee_eur_kw_day jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  unique (supply_id, effective_from),
  constraint fee_energy_object check (jsonb_typeof(energy_fee_eur_kwh) = 'object'),
  constraint fee_power_object check (jsonb_typeof(power_fee_eur_kw_day) = 'object')
);

-- Append-only history of edits, including replacement on the same effective date.
create table if not exists private.supply_commercial_fee_audit (
  id bigint generated always as identity primary key,
  fee_version_id uuid not null,
  supply_id uuid not null,
  effective_from date not null,
  old_energy jsonb,
  old_power jsonb,
  new_energy jsonb not null,
  new_power jsonb not null,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
alter table private.supply_commercial_fee_audit enable row level security;
revoke all on private.supply_commercial_fee_audit from public, anon, authenticated;

create or replace function private.audit_supply_commercial_fee()
returns trigger language plpgsql set search_path = ''
as $audit$
begin
  insert into private.supply_commercial_fee_audit (
    fee_version_id,supply_id,effective_from,old_energy,old_power,new_energy,new_power,changed_by
  ) values (
    new.id,new.supply_id,new.effective_from,
    case when tg_op='UPDATE' then old.energy_fee_eur_kwh else null end,
    case when tg_op='UPDATE' then old.power_fee_eur_kw_day else null end,
    new.energy_fee_eur_kwh,new.power_fee_eur_kw_day,new.updated_by
  );
  return new;
end;
$audit$;
drop trigger if exists audit_supply_commercial_fee on private.supply_commercial_fee_versions;
create trigger audit_supply_commercial_fee
after insert or update on private.supply_commercial_fee_versions
for each row execute function private.audit_supply_commercial_fee();

alter table private.supply_commercial_fee_versions enable row level security;

revoke all on private.supply_commercial_fee_versions from public, anon, authenticated;
-- No direct SELECT policy: internal access only through audited, role-checked RPCs.

create or replace function public.get_internal_supply_commercial_fee(p_supply_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
  v_fee private.supply_commercial_fee_versions%rowtype;
begin
  if auth.uid() is null or not private.is_internal_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.supplies where id=p_supply_id) then
    return jsonb_build_object('ok',false,'reason','supply_not_found');
  end if;
  select * into v_fee from private.supply_commercial_fee_versions
  where supply_id=p_supply_id and effective_from <= current_date
  order by effective_from desc limit 1;
  return jsonb_build_object('ok',true,
    'effective_from',v_fee.effective_from,
    'energy',coalesce(v_fee.energy_fee_eur_kwh,'{}'::jsonb),
    'power',coalesce(v_fee.power_fee_eur_kw_day,'{}'::jsonb));
end;
$fn$;

create or replace function public.set_internal_supply_commercial_fee(
  p_supply_id uuid, p_effective_from date, p_energy jsonb, p_power jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
  v_actor uuid := auth.uid();
  v_kind text;
  v_payload jsonb;
  v_key text;
  v_value jsonb;
  v_id uuid;
begin
  if v_actor is null or not private.is_internal_user() then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if p_supply_id is null or not exists(select 1 from public.supplies where id=p_supply_id) then
    return jsonb_build_object('ok',false,'reason','supply_not_found');
  end if;
  if p_effective_from is null then
    return jsonb_build_object('ok',false,'reason','date_required');
  end if;
  if p_effective_from > current_date then
    return jsonb_build_object('ok',false,'reason','future_date_not_supported');
  end if;
  if jsonb_typeof(p_energy) <> 'object' or jsonb_typeof(p_power) <> 'object' then
    return jsonb_build_object('ok',false,'reason','invalid_fee');
  end if;
  for v_kind,v_payload in select 'energy',p_energy union all select 'power',p_power
  loop
    for v_key,v_value in select key,value from jsonb_each(v_payload)
    loop
      if v_key !~ '^P[1-6]$' or jsonb_typeof(v_value) <> 'number'
        or (v_value::text)::numeric < 0
        or (v_value::text)::numeric > 9999
        or scale((v_value::text)::numeric) > 8 then
        return jsonb_build_object('ok',false,'reason','invalid_fee');
      end if;
    end loop;
  end loop;

  -- Same day+same values is idempotent. Updates retain a trace in audit_log.
  insert into private.supply_commercial_fee_versions (
    supply_id,effective_from,energy_fee_eur_kwh,power_fee_eur_kw_day,updated_by
  ) values (p_supply_id,p_effective_from,p_energy,p_power,v_actor)
  on conflict (supply_id,effective_from) do update
    set energy_fee_eur_kwh=excluded.energy_fee_eur_kwh,
        power_fee_eur_kw_day=excluded.power_fee_eur_kw_day,
        updated_by=excluded.updated_by,updated_at=now()
    where private.supply_commercial_fee_versions.energy_fee_eur_kwh is distinct from excluded.energy_fee_eur_kwh
       or private.supply_commercial_fee_versions.power_fee_eur_kw_day is distinct from excluded.power_fee_eur_kw_day
  returning id into v_id;

  if v_id is not null then
    insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
    values (v_actor,'supply_commercial_fee_saved','supply',p_supply_id,
      jsonb_build_object('effective_from',p_effective_from,'fee_version_id',v_id));
  end if;
  return jsonb_build_object('ok',true,'changed',v_id is not null);
end;
$fn$;

revoke all on function public.get_internal_supply_commercial_fee(uuid) from public,anon,authenticated;
revoke all on function public.set_internal_supply_commercial_fee(uuid,date,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.get_internal_supply_commercial_fee(uuid) to authenticated;
grant execute on function public.set_internal_supply_commercial_fee(uuid,date,jsonb,jsonb) to authenticated;
