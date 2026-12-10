-- Run on a STAGING database AFTER applying the three EBT simulator migrations.
-- Read-only security smoke. Uses no real user, CUPS, invoice or tariff data.
-- Fail closed: raises if an anonymous/public grant or sessionless execution appears.
DO $smoke$
DECLARE
 v_table text;
BEGIN
 FOREACH v_table IN ARRAY ARRAY[
  'private.sea_tariff_versions',
  'private.sea_tariff_events',
  'private.ebt_simulations',
  'private.ebt_possible_clients'
 ] LOOP
  IF to_regclass(v_table) IS NULL THEN
   RAISE EXCEPTION 'Missing simulator private table %', v_table;
  END IF;
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid=to_regclass(v_table)) THEN
   RAISE EXCEPTION 'RLS missing for %', v_table;
  END IF;
  IF has_table_privilege('anon',v_table,'SELECT') OR
     has_table_privilege('authenticated',v_table,'SELECT') OR
     has_table_privilege('authenticated',v_table,'INSERT') OR
     has_table_privilege('authenticated',v_table,'UPDATE') OR
     has_table_privilege('authenticated',v_table,'DELETE') THEN
   RAISE EXCEPTION 'Direct application grants found on %', v_table;
  END IF;
 END LOOP;
 IF has_function_privilege('anon','public.get_sea_tariff_catalog()','EXECUTE')
    OR has_function_privilege('anon','public.get_ebt_simulations(uuid)','EXECUTE')
    OR has_function_privilege('anon','public.save_ebt_simulation(uuid,uuid,text,uuid,jsonb,jsonb)','EXECUTE')
    OR has_function_privilege('anon','public.create_sea_tariff_draft(text,text,text,date,date,text,date,jsonb,jsonb)','EXECUTE')
    OR has_function_privilege('anon','public.activate_sea_tariff(uuid)','EXECUTE')
    OR has_function_privilege('anon','public.preview_ebt_possible_client(text,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.register_ebt_possible_client(uuid,text,text,text,text,text,text,text)','EXECUTE') THEN
   RAISE EXCEPTION 'Anonymous role has a simulator RPC grant';
 END IF;
 PERFORM set_config('request.jwt.claim.sub','',true);
 BEGIN
  PERFORM public.get_sea_tariff_catalog();
  RAISE EXCEPTION 'Catalog allowed sessionless request';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  PERFORM public.get_ebt_simulations(null);
  RAISE EXCEPTION 'History allowed sessionless request';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  PERFORM public.preview_ebt_possible_client('Prueba','',null);
  RAISE EXCEPTION 'Possible client preview allowed sessionless request';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 -- An authenticated JWT without an active internal profile also must be denied.
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 BEGIN
  PERFORM public.get_sea_tariff_catalog();
  RAISE EXCEPTION 'Catalog allowed user with no authorized profile';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  PERFORM public.get_ebt_simulations(null);
  RAISE EXCEPTION 'History allowed user with no authorized profile';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  PERFORM public.preview_ebt_possible_client('Prueba','',null);
  RAISE EXCEPTION 'Lead preview allowed user with no authorized profile';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END;
$smoke$;
