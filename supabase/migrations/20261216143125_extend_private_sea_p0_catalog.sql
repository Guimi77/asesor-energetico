-- Version-specific limits and SEA P0 offers. No commercial values or PDFs.
alter table private.sea_tariff_versions add column annual_kwh_max integer
  check (annual_kwh_max between 1 and 1000000);

create or replace function private.sea_tariff_prices_valid(
  p_access text, p_offer text, p_power jsonb, p_energy jsonb, p_complete boolean
) returns boolean language plpgsql immutable set search_path = ''
as $fn$
declare
  power_count int := case when p_access='2.0TD' then 2 else 6 end;
  energy_count int := case when p_access='2.0TD' then 3 else 6 end;
  part jsonb;
begin
  if jsonb_typeof(p_power) is distinct from 'array' or jsonb_typeof(p_energy) is distinct from 'array'
    or jsonb_array_length(p_power) <> power_count or jsonb_array_length(p_energy) <> energy_count then
    return false;
  end if;
  for part in select value from jsonb_array_elements(p_power)
    union all select value from jsonb_array_elements(p_energy)
  loop
    if jsonb_typeof(part) = 'null' and not p_complete then continue; end if;
    if jsonb_typeof(part) is distinct from 'number' then return false; end if;
    if (part::text)::numeric < 0 or (part::text)::numeric > 10000
      or scale((part::text)::numeric) > 8 then return false; end if;
  end loop;
  if p_complete and p_offer like 'ABF 1P %' and
    exists(select from jsonb_array_elements(p_energy) as v(item) where v.item is distinct from p_energy->0) then return false; end if;
  return true;
end;
$fn$;

create or replace function public.get_sea_tariff_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
begin
  if (select auth.uid()) is null or not exists (
    select 1 from public.profiles
      where id=(select auth.uid()) and active is true and role::text in ('admin','staff')
  ) then raise exception 'not_authorized' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',t.id,'access',t.access_tariff,'offer',t.offer,'version',t.version_label,
      'from',t.effective_from,'until',t.effective_until,
      'verified',t.state='active','active',t.state='active',
      'powerUnit','EUR_KW_DAY','energyUnit','EUR_KWH',
      'power',t.power_prices,'energy',t.energy_prices,
      'indexed',t.tariff_kind='indexed','state',t.state,
      'annualKwhMax',t.annual_kwh_max,'source_label',t.source_label,'source_document_date',t.source_document_date,
      'created_at',t.created_at,'activated_at',t.activated_at
    ) order by t.access_tariff,t.offer,t.effective_from desc,t.created_at desc)
    from private.sea_tariff_versions t
  ),'[]'::jsonb);
end;
$fn$;

create or replace function private.guard_sea_tariff_immutable()
returns trigger language plpgsql set search_path = ''
as $fn$
begin
 if old.state='active' or new.id<>old.id or new.access_tariff<>old.access_tariff
   or new.offer<>old.offer or new.version_label<>old.version_label
   or new.effective_from<>old.effective_from
   or new.effective_until is distinct from old.effective_until
   or new.source_label<>old.source_label
   or new.source_document_date is distinct from old.source_document_date
   or new.power_prices<>old.power_prices or new.energy_prices<>old.energy_prices
   or new.annual_kwh_max is distinct from old.annual_kwh_max
   or new.tariff_kind<>old.tariff_kind or new.created_at<>old.created_at
   or new.created_by is distinct from old.created_by or old.state<>'draft'
   or new.state<>'active'
 then raise exception 'immutable_tariff_version' using errcode='23514'; end if;
 return new;
end;
$fn$;

create or replace function public.create_sea_tariff_draft_with_limit(
  p_access text, p_offer text, p_version text, p_from date, p_until date,
  p_source text, p_document_date date, p_power jsonb, p_energy jsonb, p_annual_kwh_max integer
) returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
 v_id uuid;
 v_kind text := case when p_offer = 'ABI' then 'indexed' else 'fixed' end;
 v_actor uuid := (select auth.uid());
begin
 if v_actor is null or not exists (
   select 1 from public.profiles where id=v_actor and active=true and role::text='admin'
 ) then raise exception 'not_authorized' using errcode='42501'; end if;
 if not (
   (p_access='2.0TD' and p_offer in ('ABF 1P 15','ABF 1P 10','ABF 1P 4','ABF 3P 15','ABF 3P 10','ABF 3P 4','ABI'))
   or (p_access='3.0TD' and p_offer in ('ABF 6P','ABF 1P P0','ABF 6P P0','ABI'))
   or (p_access='6.1TD' and p_offer in ('ABF 6P P0','ABI'))
 ) then return jsonb_build_object('ok',false,'reason','offer_not_supported'); end if;
 if p_annual_kwh_max is null or p_annual_kwh_max not between 1 and 1000000 or p_from is null or (p_until is not null and p_until < p_from)
   or length(btrim(coalesce(p_version,''))) not between 2 and 100
   or length(btrim(coalesce(p_source,''))) not between 3 and 200
   or not private.sea_tariff_prices_valid(p_access,p_offer,p_power,p_energy,false)
 then return jsonb_build_object('ok',false,'reason','invalid_draft'); end if;
 insert into private.sea_tariff_versions
 (access_tariff,offer,version_label,effective_from,effective_until,source_label,
  source_document_date,power_prices,energy_prices,tariff_kind,created_by,annual_kwh_max)
 values
 (p_access,p_offer,btrim(p_version),p_from,p_until,btrim(p_source),
  p_document_date,p_power,p_energy,v_kind,v_actor,p_annual_kwh_max)
 returning id into v_id;
 insert into private.sea_tariff_events(tariff_id,action,actor)
 values(v_id,'draft_created',v_actor);
 return jsonb_build_object('ok',true,'id',v_id,'state','draft');
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','duplicate_version');
end;
$fn$;

revoke all on function public.create_sea_tariff_draft_with_limit(text,text,text,date,date,text,date,jsonb,jsonb,integer) from public,anon,authenticated;
grant execute on function public.create_sea_tariff_draft_with_limit(text,text,text,date,date,text,date,jsonb,jsonb,integer) to authenticated;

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
 if v_tariff.offer like 'ABF 1P %' and exists(
   select from jsonb_array_elements(p_input->'energy') as v(item)
   where (v.item->'fee') is distinct from (p_input->'energy'->0->'fee')
 ) then return jsonb_build_object('ok',false,'reason','fee_1p_not_linked'); end if;
 if exists (
   select 1 from private.sea_tariff_versions latest
   where latest.access_tariff=v_tariff.access_tariff and latest.state='active' and latest.annual_kwh_max is not null
     and latest.effective_from<= (p_input->>'date')::date and latest.effective_from>v_tariff.effective_from
     and (latest.offer=v_tariff.offer or (v_tariff.access_tariff='3.0TD' and v_tariff.offer='ABF 6P' and latest.offer='ABF 6P P0'))
 ) then return jsonb_build_object('ok',false,'reason','tariff_superseded'); end if;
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
   'from',v_tariff.effective_from,'until',v_tariff.effective_until,'annualKwhMax',v_tariff.annual_kwh_max,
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

-- Maintenance import is private and caller-privileged (not SECURITY DEFINER).
-- Record the actual database principal and tariff identifiers, not a forged app identity.
create table private.sea_catalog_maintenance_imports (
 id uuid primary key default gen_random_uuid(),
 actual_principal name not null default current_user,
 source_label text not null,
 version_label text not null,
 effective_from date not null,
 effective_until date not null,
 annual_kwh_max integer not null,
 tariff_ids uuid[] not null,
 recorded_at timestamptz not null default now(),
 unique (version_label,effective_from)
);
alter table private.sea_catalog_maintenance_imports enable row level security;
revoke all on private.sea_catalog_maintenance_imports from public,anon,authenticated;

create or replace function private.import_reviewed_sea_p0_snapshot(
 p_rows jsonb,p_version text,p_from date,p_until date,p_annual_kwh_max integer,p_source text
) returns jsonb language plpgsql set search_path = ''
as $import$
declare
 expected constant text[] := array[
  '2.0TD|ABF 1P 15','2.0TD|ABF 3P 15','2.0TD|ABF 1P 10','2.0TD|ABF 3P 10','2.0TD|ABF 1P 4','2.0TD|ABF 3P 4','2.0TD|ABI',
  '3.0TD|ABF 1P P0','3.0TD|ABF 6P P0','3.0TD|ABI','6.1TD|ABF 6P P0','6.1TD|ABI'
 ];
 v_entry jsonb;
 v_access text;
 v_offer text;
 v_key text;
 v_state text;
 v_kind text;
 v_seen text[] := '{}';
 v_ids uuid[] := '{}';
 v_existing private.sea_tariff_versions%rowtype;
 v_id uuid;
 v_inserted integer := 0;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)<>cardinality(expected)
    or coalesce(p_version,'') !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
    or p_from is null or p_until is null or p_until<p_from
    or p_annual_kwh_max is null or p_annual_kwh_max not between 1 and 1000000
    or length(btrim(coalesce(p_source,''))) not between 3 and 200
 then raise exception 'invalid_reviewed_sea_snapshot' using errcode='23514'; end if;

 for v_entry in select jsonb_array_elements(p_rows) loop
   if jsonb_typeof(v_entry) is distinct from 'object' then raise exception 'invalid_reviewed_sea_row' using errcode='23514'; end if;
   if (select count(*) from jsonb_object_keys(v_entry))<>4 then raise exception 'invalid_reviewed_sea_row' using errcode='23514'; end if;
   v_access:=v_entry->>'access';v_offer:=v_entry->>'offer';v_key:=v_access||'|'||v_offer;
   if v_key is null or not(v_key=any(expected)) or v_key=any(v_seen)
   then raise exception 'invalid_or_duplicate_sea_offer' using errcode='23514'; end if;
   v_seen:=array_append(v_seen,v_key);
   v_kind:=case when v_offer='ABI' then 'indexed' else 'fixed' end;
   v_state:=case when v_kind='indexed' then 'draft' else 'active' end;
   if not private.sea_tariff_prices_valid(v_access,v_offer,v_entry->'power',v_entry->'energy',v_kind='fixed')
     or exists(select from jsonb_array_elements(v_entry->'power') as v(item) where jsonb_typeof(v.item)<>'number')
     or (v_kind='indexed' and exists(select from jsonb_array_elements(v_entry->'energy') as v(item) where jsonb_typeof(v.item)<>'null'))
   then raise exception 'invalid_reviewed_sea_prices' using errcode='23514'; end if;

   select * into v_existing from private.sea_tariff_versions
     where access_tariff=v_access and offer=v_offer and version_label=p_version for update;
   if found then
     if v_existing.state is distinct from v_state or v_existing.tariff_kind is distinct from v_kind
       or v_existing.effective_from is distinct from p_from or v_existing.effective_until is distinct from p_until
       or v_existing.annual_kwh_max is distinct from p_annual_kwh_max or v_existing.source_label is distinct from p_source
       or v_existing.power_prices is distinct from v_entry->'power' or v_existing.energy_prices is distinct from v_entry->'energy'
     then raise exception 'different_sea_version_already_exists' using errcode='23505'; end if;
     v_id:=v_existing.id;
   else
     insert into private.sea_tariff_versions(access_tariff,offer,version_label,effective_from,effective_until,source_label,
          power_prices,energy_prices,tariff_kind,state,activated_at,annual_kwh_max)
       values(v_access,v_offer,p_version,p_from,p_until,p_source,v_entry->'power',v_entry->'energy',v_kind,v_state,
          case when v_state='active' then now() else null end,p_annual_kwh_max) returning id into v_id;
     v_inserted:=v_inserted+1;
   end if;
   v_ids:=array_append(v_ids,v_id);
 end loop;
 insert into private.sea_catalog_maintenance_imports(source_label,version_label,effective_from,effective_until,annual_kwh_max,tariff_ids)
 values(p_source,p_version,p_from,p_until,p_annual_kwh_max,v_ids)
 on conflict (version_label,effective_from) do nothing;
 return jsonb_build_object('ok',true,'fixed_active',9,'indexed_drafts',3,'inserted',v_inserted);
end;
$import$;
revoke all on function private.import_reviewed_sea_p0_snapshot(jsonb,text,date,date,integer,text) from public,anon,authenticated;
