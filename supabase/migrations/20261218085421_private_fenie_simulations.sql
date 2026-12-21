-- Feníe and SEA keep their own version references. Neither changes contracted fees or invoices.
create table private.fenie_simulations (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id),
  client_request_id uuid not null,
  supply_id uuid references public.supplies(id) on delete cascade,
  cups_hint text,
  tariff_version_id uuid not null references public.fenie_fixed_tariff_versions(id),
  tariff_snapshot jsonb not null,
  input_snapshot jsonb not null,
  result_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  unique (created_by,client_request_id)
);
alter table private.fenie_simulations enable row level security;
revoke all on private.fenie_simulations from public, anon, authenticated;
create index fenie_simulations_supply_recent on private.fenie_simulations(supply_id,created_at desc);

create function public.save_fenie_simulation(p_request_id uuid,p_supply_id uuid,p_cups text,
 p_tariff_id uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
 actor uuid := (select auth.uid());
 contract_version public.fenie_fixed_tariff_versions%rowtype;
 reference public.fenie_variable_commission_estimates%rowtype;
 v_product text; access_tariff text; quote_date date; days integer; np integer; ne integer;
 entry jsonb; value jsonb; field text; tariff jsonb; result jsonb; gain jsonb;
 v_cups text := upper(regexp_replace(coalesce(p_cups,''),'[[:space:]]','','g'));
 linked_cups text; previous private.fenie_simulations%rowtype; saved_id uuid;
 quantity numeric; period_kwh numeric:=0; max_power numeric:=0;
 power_cost numeric:=0; energy_cost numeric:=0; current_cost numeric;
 annual_kwh numeric; eligible_kwh numeric; p3_share numeric; rate numeric; annual_basis text;
begin
 if actor is null or not exists(select 1 from public.profiles
   where id=actor and active=true and role::text in ('admin','staff'))
 then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_request_id is null or p_tariff_id is null or jsonb_typeof(p_input) is distinct from 'object'
    or octet_length(p_input::text)>8192 then
   return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 if exists(select from jsonb_object_keys(p_input) k where k not in
   ('product','date','days','power','energy','current','commissionRate','annualKwh','annualBasis',
    'eligibleAnnualKwh','p3Share','publicCharging','commercialBreakdownVerified')) then
   return jsonb_build_object('ok',false,'reason','invalid_request');
 end if;
 v_product:=p_input->>'product';
 access_tariff:=split_part(v_product,':',1);
 if coalesce(p_input->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or
    jsonb_typeof(p_input->'days') is distinct from 'number' or
    coalesce(p_input->>'days','') !~ '^[0-9]{1,4}$' then
   return jsonb_build_object('ok',false,'reason','invalid_period');
 end if;
 quote_date:=(p_input->>'date')::date;
 days:=(p_input->>'days')::integer;
 if days not between 1 and 1096 then return jsonb_build_object('ok',false,'reason','invalid_period'); end if;
 if v_cups<>'' and v_cups !~ '^ES[A-Z0-9]{18}([A-Z0-9]{2})?$' then
   return jsonb_build_object('ok',false,'reason','invalid_cups_hint');
 end if;
 if p_supply_id is not null then
   select coalesce(nullif(left(cups_key,20),''),left(upper(s.cups),20)) into linked_cups
     from public.supplies s where s.id=p_supply_id;
   if linked_cups is null or v_cups='' or linked_cups is distinct from left(v_cups,20) then
     return jsonb_build_object('ok',false,'reason','cups_supply_mismatch');
   end if;
   v_cups:=linked_cups;
 elsif v_cups<>'' and exists(select from public.supplies where left(cups_key,20)=left(v_cups,20)) then
   return jsonb_build_object('ok',false,'reason','cups_already_exists_link_supply');
 end if;
 v_cups:=nullif(v_cups,'');

 -- A retry returns exactly the original snapshot, even after catalog turnover.
 select * into previous from private.fenie_simulations where created_by=actor and client_request_id=p_request_id;
 if found then
   if previous.supply_id is distinct from p_supply_id or previous.cups_hint is distinct from v_cups
       or previous.tariff_version_id<>p_tariff_id or previous.input_snapshot<>p_input then
     return jsonb_build_object('ok',false,'reason','idempotency_conflict');
   end if;
   return jsonb_build_object('ok',true,'id',previous.id,'created',false);
 end if;
 select * into contract_version from public.fenie_fixed_tariff_versions
   where state='active' and effective_from<=quote_date order by effective_from desc limit 1;
 if contract_version.id is distinct from p_tariff_id then
   return jsonb_build_object('ok',false,'reason','tariff_changed');
 end if;
 select o into entry from jsonb_array_elements(contract_version.offers) o where o->>'offer'=v_product;
 if entry is null or (entry->>'until')::date<quote_date then
   return jsonb_build_object('ok',false,'reason','tariff_not_in_force');
 end if;
 np:=jsonb_array_length(entry->'power');ne:=jsonb_array_length(entry->'energy');
 if jsonb_typeof(p_input->'power') is distinct from 'array' or jsonb_typeof(p_input->'energy') is distinct from 'array'
 then return jsonb_build_object('ok',false,'reason','incomplete_periods'); end if;
 if jsonb_array_length(p_input->'power')<>np or jsonb_array_length(p_input->'energy')<>ne then
   return jsonb_build_object('ok',false,'reason','incomplete_periods');
 end if;
 for value in select jsonb_array_elements(p_input->'power') union all select jsonb_array_elements(p_input->'energy') loop
   if jsonb_typeof(value) is distinct from 'number' or (value::text)::numeric not between 0 and 1000000000 then
     return jsonb_build_object('ok',false,'reason','invalid_quantity');
   end if;
 end loop;
 foreach field in array array['current','commissionRate','annualKwh','eligibleAnnualKwh','p3Share'] loop
   value:=p_input->field;
   if value is null or value='null'::jsonb then continue; end if;
   if jsonb_typeof(value) is distinct from 'number' or (value::text)::numeric not between 0 and
      (case field when 'commissionRate' then 10000 when 'p3Share' then 1 else 6000000000 end) then
     return jsonb_build_object('ok',false,'reason','invalid_numeric_input');
   end if;
 end loop;
 if coalesce(jsonb_typeof(p_input->'publicCharging'),'')<>'boolean' or
    coalesce(jsonb_typeof(p_input->'commercialBreakdownVerified'),'')<>'boolean'
 then return jsonb_build_object('ok',false,'reason','invalid_flags'); end if;
 for i in 0..np-1 loop
   quantity:=(p_input->'power'->>i)::numeric;
   max_power:=greatest(max_power,quantity);
   power_cost:=power_cost+quantity*(entry->'power'->>i)::numeric*days;
 end loop;
 for i in 0..ne-1 loop
   quantity:=(p_input->'energy'->>i)::numeric;
   period_kwh:=period_kwh+quantity;
   energy_cost:=energy_cost+quantity*(entry->'energy'->>i)::numeric;
 end loop;
 annual_kwh:=(p_input->>'annualKwh')::numeric;
 annual_basis:=p_input->>'annualBasis';
 eligible_kwh:=(p_input->>'eligibleAnnualKwh')::numeric;
 p3_share:=(p_input->>'p3Share')::numeric;
 if (annual_kwh is null)<>(annual_basis is null) or
    (annual_basis is not null and annual_basis not in ('manual','declared','accredited','supplement','bands')) or
    (annual_basis in ('declared','accredited','bands') and (days not in (365,366) or abs(annual_kwh-period_kwh)>0.01))
 then return jsonb_build_object('ok',false,'reason','invalid_annual_basis'); end if;
 if (access_tariff='2.0TD' and max_power>15) or (access_tariff<>'2.0TD' and max_power<=15)
    or (access_tariff='3.0TDVE' and not (p_input->>'publicCharging')::boolean)
    or (ne=2 and not (p_input->>'commercialBreakdownVerified')::boolean)
    or (v_product='2.0TD:Fijo Energético 1P' and (eligible_kwh is null or eligible_kwh>10000))
    or (v_product='2.0TD:Fijo Energético 3P' and (eligible_kwh is null or eligible_kwh>=10000))
    or (v_product='2.0TD:Fijo Uniprecio' and (eligible_kwh is null or eligible_kwh not between 1000 and 25000 or p3_share is null or p3_share<0.30))
    or (v_product='2.0TD:Fijo 3P' and (eligible_kwh is null or eligible_kwh<=1000 or eligible_kwh>=25000))
    or (v_product in ('3.0TD:Energético Comercial','3.0TD:Energético Descanso','3.0TD:Energético Estable')
      and (eligible_kwh is null or eligible_kwh>=50000))
 then return jsonb_build_object('ok',false,'reason','offer_not_applicable'); end if;

 rate:=(p_input->>'commissionRate')::numeric;
 current_cost:=(p_input->>'current')::numeric;
 if rate is not null then energy_cost:=energy_cost+period_kwh*rate/1000; end if;
 if annual_kwh is not null and rate is not null then
   gain:=jsonb_build_object('kind','entered_rate','min',annual_kwh*rate/1000,'max',annual_kwh*rate/1000);
 elsif annual_kwh is not null then
   select * into reference from public.fenie_variable_commission_estimates
    where fenie_variable_commission_estimates.product=v_product
      and valid_from<=quote_date and valid_until>=quote_date order by valid_from desc limit 1;
   if found then
     gain:=jsonb_build_object('kind','reference','min',annual_kwh*reference.rate_min/1000,
       'max',annual_kwh*reference.rate_max/1000,'referenceKind',reference.evidence_kind,
       'validUntil',reference.valid_until,'source',reference.source_label);
   end if;
 end if;
 tariff:=entry||jsonb_build_object('id',p_tariff_id,'access',access_tariff,'from',contract_version.effective_from,
   'version','Feníe · '||contract_version.effective_from::text,'powerUnit','EUR_KW_DAY','energyUnit','EUR_KWH');
 result:=jsonb_build_object('powerCost',power_cost,'energyCost',energy_cost,'proposed',power_cost+energy_cost,
   'current',current_cost,'difference',current_cost-power_cost-energy_cost,'annualGain',gain);
 insert into private.fenie_simulations (created_by,client_request_id,supply_id,cups_hint,tariff_version_id,
   tariff_snapshot,input_snapshot,result_snapshot)
 values(actor,p_request_id,p_supply_id,v_cups,p_tariff_id,tariff,p_input,result) returning id into saved_id;
 return jsonb_build_object('ok',true,'id',saved_id,'created',true);
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','concurrent_duplicate_retry');
when datetime_field_overflow or invalid_datetime_format then
 return jsonb_build_object('ok',false,'reason','invalid_period');
end;
$fn$;
revoke all on function public.save_fenie_simulation(uuid,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.save_fenie_simulation(uuid,uuid,text,uuid,jsonb) to authenticated;

-- Keep the existing SEA result shape and limit, also returning Feníe snapshots in chronological order.
create or replace function public.get_ebt_simulations(p_supply_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
begin
 if (select auth.uid()) is null or not exists(
   select 1 from public.profiles where id=(select auth.uid()) and active=true and role::text in ('admin','staff')
 ) then raise exception 'not_authorized' using errcode='42501'; end if;
 return coalesce((
   select jsonb_agg(snapshot order by created_at desc,id desc)
   from (
    (select id,created_at,jsonb_build_object(
      'id',id,'supply_id',supply_id,'cups_hint',cups_hint,'tariff_snapshot',tariff_snapshot,
      'input_snapshot',input_snapshot,'result_snapshot',result_snapshot,
      'validation_state',validation_state,'created_at',created_at) snapshot
     from private.ebt_simulations where p_supply_id is null or supply_id=p_supply_id
     order by created_at desc,id desc limit 100)
    union all
    (select id,created_at,jsonb_build_object(
      'id',id,'supply_id',supply_id,'cups_hint',cups_hint,'tariff_snapshot',tariff_snapshot,'provider','FENIE',
      'input_snapshot',input_snapshot,'result_snapshot',result_snapshot,
      'validation_state','pending_review','created_at',created_at) snapshot
     from private.fenie_simulations where p_supply_id is null or supply_id=p_supply_id
     order by created_at desc,id desc limit 100)
    order by created_at desc,id desc limit 100
   ) sims
 ),'[]'::jsonb);
end;
$fn$;
