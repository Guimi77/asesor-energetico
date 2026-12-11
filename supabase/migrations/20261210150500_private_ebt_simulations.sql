-- Private, independently versioned EBT commercial simulations.
-- Results from the browser are unverified snapshots, never invoice/history data.
create table if not exists private.ebt_simulations (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id),
  client_request_id uuid not null,
  supply_id uuid references public.supplies(id) on delete set null,
  cups_hint text,
  tariff_version_id uuid not null references private.sea_tariff_versions(id),
  tariff_snapshot jsonb not null,
  input_snapshot jsonb not null,
  result_snapshot jsonb not null,
  validation_state text not null default 'pending_review'
    check (validation_state in ('pending_review')),
  created_at timestamptz not null default now(),
  unique (created_by,client_request_id),
  check (jsonb_typeof(tariff_snapshot)='object'),
  check (jsonb_typeof(input_snapshot)='object'),
  check (jsonb_typeof(result_snapshot)='object')
);
comment on table private.ebt_simulations is 'Internal commercial simulations only. Browser calculations are not server-validated billing results.';
alter table private.ebt_simulations enable row level security;
revoke all on private.ebt_simulations from public, anon, authenticated;
create index if not exists ebt_simulations_supply_recent
  on private.ebt_simulations(supply_id,created_at desc);

create or replace function public.save_ebt_simulation(
 p_request_id uuid,p_supply_id uuid,p_cups text,p_tariff_id uuid,
 p_input jsonb,p_result jsonb
) returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
 v_actor uuid := (select auth.uid());
 v_tariff private.sea_tariff_versions%rowtype;
 v_supply record;
 v_id uuid;
 v_prev private.ebt_simulations%rowtype;
 v_cups text := upper(regexp_replace(coalesce(p_cups,''),'[^A-Za-z0-9]','','g'));
 v_power_count integer;
 v_energy_count integer;
 v_row jsonb;
 v_tariff_snapshot jsonb;
begin
 if v_actor is null or not exists(
   select 1 from public.profiles
   where id=v_actor and active=true and role::text in ('admin','staff')
 ) then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_request_id is null or p_tariff_id is null or jsonb_typeof(p_input) is distinct from 'object'
    or jsonb_typeof(p_result) is distinct from 'object' then
   return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 select * into v_tariff from private.sea_tariff_versions where id=p_tariff_id;
 if not found or v_tariff.state<>'active' or v_tariff.tariff_kind<>'fixed' then
   return jsonb_build_object('ok',false,'reason','tariff_not_activated');
 end if;
 if p_input->>'access' is distinct from v_tariff.access_tariff
    or p_input->>'offer' is distinct from v_tariff.offer
    or p_result->>'version' is distinct from v_tariff.version_label
    or coalesce(p_input->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
   return jsonb_build_object('ok',false,'reason','tariff_snapshot_mismatch');
 end if;
 if (p_input->>'date')::date < v_tariff.effective_from or
    (v_tariff.effective_until is not null and (p_input->>'date')::date > v_tariff.effective_until) then
   return jsonb_build_object('ok',false,'reason','tariff_not_in_force');
 end if;
 if coalesce(p_input->>'days','') !~ '^[0-9]{1,4}$' or
    (p_input->>'days')::integer not between 1 and 1096 then
   return jsonb_build_object('ok',false,'reason','invalid_billing_days');
 end if;
 v_power_count:=case when v_tariff.access_tariff='2.0TD' then 2 else 6 end;
 v_energy_count:=case when v_tariff.access_tariff='2.0TD' then 3 else 6 end;
 if jsonb_typeof(p_input->'power') is distinct from 'array' or
    jsonb_typeof(p_input->'energy') is distinct from 'array' or
    jsonb_array_length(p_input->'power')<>v_power_count or
    jsonb_array_length(p_input->'energy')<>v_energy_count then
   return jsonb_build_object('ok',false,'reason','incomplete_periods');
 end if;
 for v_row in
   select value from jsonb_array_elements(p_input->'power')
   union all select value from jsonb_array_elements(p_input->'energy')
 loop
   if jsonb_typeof(v_row->'quantity') is distinct from 'number' or
      jsonb_typeof(v_row->'fee') is distinct from 'number' or
      (v_row->>'quantity')::numeric < 0 or (v_row->>'fee')::numeric < 0 or
      (v_row->>'quantity')::numeric > 1000000000 or (v_row->>'fee')::numeric > 10000
   then return jsonb_build_object('ok',false,'reason','invalid_period_values'); end if;
   if coalesce((p_input->>'newSupply')::boolean,false) is false and
      (jsonb_typeof(v_row->'currentCost') is distinct from 'number' or (v_row->>'currentCost')::numeric < 0)
   then return jsonb_build_object('ok',false,'reason','invalid_current_cost'); end if;
 end loop;
 if v_tariff.offer like 'ABF 1P %' and
   ((p_input->'energy'->0->'fee')<>(p_input->'energy'->1->'fee') or
    (p_input->'energy'->1->'fee')<>(p_input->'energy'->2->'fee')) then
    return jsonb_build_object('ok',false,'reason','fee_1p_not_linked');
 end if;
 if p_supply_id is not null then
   select id,cups_key,cups into v_supply from public.supplies where id=p_supply_id;
   if not found then return jsonb_build_object('ok',false,'reason','supply_not_found'); end if;
   if v_cups<>'' and left(v_cups,20) is distinct from coalesce(left(v_supply.cups_key,20),left(upper(v_supply.cups),20))
   then return jsonb_build_object('ok',false,'reason','cups_supply_mismatch'); end if;
   v_cups:=coalesce(left(v_supply.cups_key,20),left(upper(v_supply.cups),20));
 else
   if v_cups<>'' and exists(select 1 from public.supplies
     where left(cups_key,20)=left(v_cups,20)) then
     return jsonb_build_object('ok',false,'reason','cups_already_exists_link_supply');
   end if;
 end if;
 if v_cups<>'' and (left(v_cups,2)<>'ES' or length(v_cups) not in (20,22)) then
   return jsonb_build_object('ok',false,'reason','invalid_cups_hint'); end if;

 -- Freeze current catalog prices. Never trust a client-supplied tariff snapshot.
 v_tariff_snapshot:=jsonb_build_object(
   'id',v_tariff.id,'access',v_tariff.access_tariff,
   'offer',v_tariff.offer,'version',v_tariff.version_label,
   'from',v_tariff.effective_from,'until',v_tariff.effective_until,
   'powerUnit','EUR_KW_DAY','energyUnit','EUR_KWH',
   'power',v_tariff.power_prices,'energy',v_tariff.energy_prices);
 select * into v_prev from private.ebt_simulations
   where created_by=v_actor and client_request_id=p_request_id for update;
 if found then
   if v_prev.supply_id is distinct from p_supply_id
      or left(v_prev.cups_hint,20) is distinct from nullif(left(v_cups,20),'')
      or v_prev.tariff_version_id<>p_tariff_id
      or v_prev.input_snapshot<>p_input or v_prev.result_snapshot<>p_result
   then return jsonb_build_object('ok',false,'reason','idempotency_conflict'); end if;
   return jsonb_build_object('ok',true,'id',v_prev.id,
     'created',false,'validation_state',v_prev.validation_state);
 end if;
 insert into private.ebt_simulations
 (created_by,client_request_id,supply_id,cups_hint,tariff_version_id,
  tariff_snapshot,input_snapshot,result_snapshot)
 values(v_actor,p_request_id,p_supply_id,nullif(v_cups,''),p_tariff_id,
   v_tariff_snapshot,p_input,p_result)
 returning id into v_id;
 return jsonb_build_object('ok',true,'id',v_id,'created',true,
   'validation_state','pending_review');
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','concurrent_duplicate_retry');
end;
$fn$;

create or replace function public.get_ebt_simulations(p_supply_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
begin
 if (select auth.uid()) is null or not exists(
   select 1 from public.profiles where id=(select auth.uid())
     and active=true and role::text in ('admin','staff')
 ) then raise exception 'not_authorized' using errcode='42501'; end if;
 return coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',s.id,'supply_id',s.supply_id,'cups_hint',s.cups_hint,
    'tariff_snapshot',s.tariff_snapshot,'input_snapshot',s.input_snapshot,
    'result_snapshot',s.result_snapshot,'validation_state',s.validation_state,
    'created_at',s.created_at) order by s.created_at desc)
   from (select * from private.ebt_simulations
      where p_supply_id is null or supply_id=p_supply_id
      order by created_at desc limit 100) s
 ),'[]'::jsonb);
end;
$fn$;

revoke all on function public.save_ebt_simulation(uuid,uuid,text,uuid,jsonb,jsonb)
  from public,anon,authenticated;
revoke all on function public.get_ebt_simulations(uuid)
  from public,anon,authenticated;
grant execute on function public.save_ebt_simulation(uuid,uuid,text,uuid,jsonb,jsonb)
 to authenticated;
grant execute on function public.get_ebt_simulations(uuid) to authenticated;
