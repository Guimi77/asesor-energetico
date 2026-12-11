-- Synthetic, reversible simulator integration smoke.
-- Execute together with the three private simulator migrations inside BEGIN/ROLLBACK.
-- No customer identities, CUPS, real prices, PDF or persistent writes.
DO $simulator_e2e$
DECLARE
 v_admin uuid;
 v_client uuid;
 v_tariff uuid;
 v_request uuid := gen_random_uuid();
 v_result jsonb;
 v_input jsonb;
 v_calc jsonb;
BEGIN
 select id into v_admin from public.profiles
 where role::text='admin' and active=true limit 1;
 if v_admin is null then raise exception 'staging_admin_profile_missing'; end if;
 perform set_config('request.jwt.claim.sub',v_admin::text,true);
 v_result:=public.create_sea_tariff_draft(
   '2.0TD','ABF 3P 15','SIMULATOR-QA-SYNTHETIC','2026-12-01'::date,null,
   'Synthetic integration fixture','2026-12-01'::date,
   '[0.1,0.2]'::jsonb,'[0.11,0.12,0.13]'::jsonb
 );
 if v_result->>'ok' is distinct from 'true'
 then raise exception 'synthetic_draft_creation_failed: %',v_result; end if;
 v_tariff:=(v_result->>'id')::uuid;
 v_result:=public.activate_sea_tariff(v_tariff);
 if v_result->>'ok' is distinct from 'true'
 then raise exception 'synthetic_tariff_activation_failed: %',v_result; end if;
 if not exists(
   select 1 from jsonb_array_elements(public.get_sea_tariff_catalog()) x
   where x->>'id'=v_tariff::text and x->>'active'='true'
 ) then raise exception 'synthetic_active_tariff_not_visible_to_admin'; end if;
 v_input:=jsonb_build_object(
   'access','2.0TD','offer','ABF 3P 15','date','2026-12-10',
   'days',30,'newSupply',true,
   'power',jsonb_build_array(
     jsonb_build_object('quantity',4,'fee',36.5),
     jsonb_build_object('quantity',4,'fee',73)
   ),
   'energy',jsonb_build_array(
     jsonb_build_object('quantity',100,'fee',5),
     jsonb_build_object('quantity',200,'fee',5),
     jsonb_build_object('quantity',300,'fee',5)
   )
 );
 v_calc:=jsonb_build_object('version','SIMULATOR-QA-SYNTHETIC',
   'days',30,'proposed',123.45,'commission',10,'power','[]'::jsonb,'energy','[]'::jsonb);
 v_result:=public.save_ebt_simulation(v_request,null,null,v_tariff,v_input,v_calc);
 if v_result->>'ok' is distinct from 'true' or v_result->>'created' is distinct from 'true'
 then raise exception 'synthetic_simulation_save_failed: %',v_result; end if;
 v_result:=public.save_ebt_simulation(v_request,null,null,v_tariff,v_input,v_calc);
 if v_result->>'ok' is distinct from 'true' or v_result->>'created' is distinct from 'false'
 then raise exception 'synthetic_idempotency_failed: %',v_result; end if;
 v_result:=public.save_ebt_simulation(v_request,null,null,v_tariff,v_input,
   v_calc || '{"proposed":999}'::jsonb);
 if v_result->>'ok' is distinct from 'false' or v_result->>'reason' is distinct from 'idempotency_conflict'
 then raise exception 'synthetic_idempotency_conflict_not_detected: %',v_result; end if;
 if (select count(*) from private.ebt_simulations where created_by=v_admin)!=1
 then raise exception 'duplicate_simulation_snapshot'; end if;
 if not exists(select 1 from jsonb_array_elements(public.get_ebt_simulations(null)) x
   where x->>'validation_state'='pending_review')
 then raise exception 'saved_simulation_not_available_for_review'; end if;
 select id into v_client from public.profiles
 where role::text='client' and active=true limit 1;
 perform set_config('request.jwt.claim.sub',
   coalesce(v_client::text,'00000000-0000-0000-0000-000000000001'),true);
 begin
   perform public.get_sea_tariff_catalog();
   raise exception 'catalog_exposed_to_client';
 exception when insufficient_privilege then null;
 end;
 begin
   perform public.get_ebt_simulations(null);
   raise exception 'commercial_snapshot_exposed_to_client';
 exception when insufficient_privilege then null;
 end;
 begin
   perform public.save_ebt_simulation(gen_random_uuid(),null,null,v_tariff,v_input,v_calc);
   raise exception 'commercial_write_allowed_to_client';
 exception when insufficient_privilege then null;
 end;
END;
$simulator_e2e$;
