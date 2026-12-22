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
 value jsonb; renewal jsonb;
begin
 if jsonb_typeof(p_offers) is distinct from 'array' or p_from is null then return false; end if;
 if jsonb_array_length(p_offers) <> cardinality(ids) then return false; end if;
 for offer in select jsonb_array_elements(p_offers) loop
  if jsonb_typeof(offer) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(offer)) <>
     (4+(case when offer ? 'pricingModel' then 1 else 0 end)+(case when offer ? 'renewal' then 1 else 0 end)) then return false; end if;
  if offer ? 'pricingModel' and
     (left(coalesce(offer->>'offer',''),6)<>'2.0TD:' or
      (offer->>'pricingModel') is distinct from 'fixed20_reference_350_v1')
  then return false; end if;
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
  if offer ? 'renewal' then
   renewal:=offer->'renewal';
   if np<>2 or (offer->>'pricingModel') is distinct from 'fixed20_reference_350_v1'
      or jsonb_typeof(renewal) is distinct from 'object' then return false; end if;
   if (select count(*) from jsonb_object_keys(renewal))<>4 or
      coalesce(renewal->>'from','') !~ '^\d{4}-\d{2}-\d{2}$' or
      coalesce(renewal->>'until','') !~ '^\d{4}-\d{2}-\d{2}$' or
      (renewal->>'from')::date < p_from or (renewal->>'until')::date > (offer->>'until')::date or
      (renewal->>'until')::date < (renewal->>'from')::date or
      jsonb_typeof(renewal->'power') is distinct from 'array' or jsonb_typeof(renewal->'energy') is distinct from 'array'
   then return false; end if;
   if jsonb_array_length(renewal->'power')<>2 or jsonb_array_length(renewal->'energy')<>3 then return false; end if;
   for value in select jsonb_array_elements(renewal->'power') union all select jsonb_array_elements(renewal->'energy') loop
     if jsonb_typeof(value) is distinct from 'number' then return false; end if;
     if (value::text)::numeric not between 0 and 10000 or scale((value::text)::numeric)>8 then return false; end if;
   end loop;
   if id in ('2.0TD:Fijo Energético 1P','2.0TD:Fijo Uniprecio') and
     exists(select from jsonb_array_elements(renewal->'energy') e where e is distinct from renewal->'energy'->0)
   then return false; end if;
  end if;
 end loop;
 return true;
exception when datetime_field_overflow or invalid_datetime_format then return false;
end;
$$;

create or replace function public.save_fenie_simulation(p_request_id uuid,p_supply_id uuid,p_cups text,
 p_tariff_id uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
 actor uuid := (select auth.uid());
 contract_version public.fenie_fixed_tariff_versions%rowtype;
 reference public.fenie_variable_commission_estimates%rowtype;
 v_product text; access_tariff text; quote_date date; days integer; np integer; ne integer;
 entry jsonb; renewal jsonb; pricing_from date; value jsonb; field text; tariff jsonb; result jsonb; gain jsonb;
 v_cups text := upper(regexp_replace(coalesce(p_cups,''),'[[:space:]]','','g'));
 linked_cups text; previous private.fenie_simulations%rowtype; saved_id uuid;
 quantity numeric; fixed20_prices jsonb; fixed20_adjusted_rate numeric; fixed20_model boolean; period_kwh numeric:=0; max_power numeric:=0;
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
    'eligibleAnnualKwh','p3Share','publicCharging','commercialBreakdownVerified','pricingModel','tariffVariant')) then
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
       or previous.tariff_version_id<>p_tariff_id or (previous.input_snapshot<>p_input and not (
         access_tariff in ('3.0TD','3.0TDVE') and (previous.input_snapshot->'commissionRate') is not distinct from 'null'::jsonb
         and previous.input_snapshot=jsonb_set(p_input,'{commissionRate}','null'::jsonb)
       )) then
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
 pricing_from:=contract_version.effective_from;
 renewal:=entry->'renewal';
 entry:=entry-'renewal';
 if p_input ? 'tariffVariant' then
   if access_tariff<>'2.0TD' or (p_input->>'tariffVariant') is distinct from 'renewal' or
      (p_input->>'pricingModel') is distinct from 'fixed20_reference_350_v1'
   then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
   if renewal is null or quote_date not between (renewal->>'from')::date and (renewal->>'until')::date
   then return jsonb_build_object('ok',false,'reason','tariff_not_in_force'); end if;
   pricing_from:=(renewal->>'from')::date;
   entry:=entry||(renewal-'from')||jsonb_build_object('tariffVariant','renewal');
 end if;
 fixed20_model:=p_input ? 'pricingModel';
 if fixed20_model and (access_tariff<>'2.0TD' or
    (p_input->>'pricingModel') is distinct from 'fixed20_reference_350_v1' or
    (entry->>'pricingModel') is distinct from 'fixed20_reference_350_v1') then
   return jsonb_build_object('ok',false,'reason','tariff_changed');
 end if;
 if not fixed20_model then entry:=entry-'pricingModel'; end if;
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
    or (entry->>'tariffVariant'='renewal' and (eligible_kwh is null or
      (v_product in ('2.0TD:Fijo Energético 1P','2.0TD:Fijo Energético 3P') and eligible_kwh>=10000) or
      (v_product in ('2.0TD:Fijo Uniprecio','2.0TD:Fijo 3P') and (eligible_kwh<=1000 or eligible_kwh>=25000))))
    or (v_product='2.0TD:Fijo Energético 1P' and (eligible_kwh is null or eligible_kwh>10000))
    or (v_product='2.0TD:Fijo Energético 3P' and (eligible_kwh is null or eligible_kwh>=10000))
    or (v_product='2.0TD:Fijo Uniprecio' and (eligible_kwh is null or eligible_kwh not between 1000 and 25000 or p3_share is null or p3_share<0.30))
    or (v_product='2.0TD:Fijo 3P' and (eligible_kwh is null or eligible_kwh<=1000 or eligible_kwh>=25000))
    or (v_product in ('3.0TD:Energético Comercial','3.0TD:Energético Descanso','3.0TD:Energético Estable')
      and (eligible_kwh is null or eligible_kwh>=50000))
 then return jsonb_build_object('ok',false,'reason','offer_not_applicable'); end if;

 -- The fixed 3.0 catalog uses remuneration independent of price. Ignore
 -- obsolete positive trial rates from cached clients, and snapshot no surcharge.
 if access_tariff in ('3.0TD','3.0TDVE') then
   p_input:=jsonb_set(p_input,'{commissionRate}','null'::jsonb);
 end if;
 rate:=(p_input->>'commissionRate')::numeric;
 current_cost:=(p_input->>'current')::numeric;
 if fixed20_model then
   if rate is null or rate not between 0.2 and 8 or scale(rate)>8 then
     return jsonb_build_object('ok',false,'reason','invalid_numeric_input');
   end if;
   fixed20_prices:='[]'::jsonb;
   energy_cost:=0;
   for i in 0..ne-1 loop
     fixed20_adjusted_rate:=round((entry->'energy'->>i)::numeric+(rate-3.5)*0.0030457,6);
     if fixed20_adjusted_rate<0 then return jsonb_build_object('ok',false,'reason','invalid_numeric_input'); end if;
     fixed20_prices:=fixed20_prices||to_jsonb(fixed20_adjusted_rate);
     energy_cost:=energy_cost+(p_input->'energy'->>i)::numeric*fixed20_adjusted_rate;
   end loop;
   entry:=jsonb_set(entry,'{energy}',fixed20_prices);
 elsif rate is not null then
   energy_cost:=energy_cost+period_kwh*rate/1000;
 end if;
 if annual_kwh is not null and rate is not null then
   gain:=jsonb_build_object('kind','entered_rate','min',annual_kwh*rate/1000,'max',annual_kwh*rate/1000);
 elsif annual_kwh is not null then
   select * into reference from public.fenie_variable_commission_estimates
    where fenie_variable_commission_estimates.product=v_product
      and valid_from<=quote_date and valid_until>=quote_date order by valid_from desc limit 1;
   if access_tariff in ('3.0TD','3.0TDVE') then
     if found and reference.evidence_kind='product' and reference.monthly_contract_eur is not null then
       quantity:=12*reference.monthly_contract_eur+annual_kwh*reference.rate_min/1000;
       gain:=jsonb_build_object('kind','fixed_remuneration','min',quantity,'max',quantity,
         'monthly',reference.monthly_contract_eur,'rate',reference.rate_min,
         'validUntil',reference.valid_until,'source',reference.source_label);
     end if;
   elsif found then
     gain:=jsonb_build_object('kind','reference','min',annual_kwh*reference.rate_min/1000,
       'max',annual_kwh*reference.rate_max/1000,'referenceKind',reference.evidence_kind,
       'validUntil',reference.valid_until,'source',reference.source_label);
   end if;
 end if;
 tariff:=entry||jsonb_build_object('id',p_tariff_id,'access',access_tariff,'from',pricing_from,
   'version','Feníe · '||(case when entry->>'tariffVariant'='renewal' then 'Renovación · ' else '' end)||pricing_from::text,'powerUnit','EUR_KW_DAY','energyUnit','EUR_KWH');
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
