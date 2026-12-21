begin;
do $$
declare
 cid uuid := '20000000-0000-4000-8000-000000000001';
 hid uuid := '30000000-0000-4000-8000-000000000001';
 sid uuid := '40000000-0000-4000-8000-000000000001';
 profiles jsonb;
 denied_role text;
begin
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
 perform public.set_internal_client_contacts(cid,'client@example.org','123','SYNTHETIC-CLIENT-ONLY');
 perform public.set_internal_supply_contact_overrides(sid,'supply@example.org','456','SYNTHETIC-SUPPLY-ONLY');
 insert into private.holder_contact_details(holder_id,bank_account) values(hid,'SYNTHETIC-HOLDER-ONLY') on conflict(holder_id) do update set bank_account=excluded.bank_account;
 set local role authenticated;
 profiles:=public.get_internal_billing_profiles();
 if profiles->'holders'->(hid::text)->>'bank_account' is distinct from 'SYNTHETIC-HOLDER-ONLY' or
    profiles->'supplies'->(sid::text)->>'bank_account' is distinct from 'SYNTHETIC-SUPPLY-ONLY' or
    public.get_internal_client_contacts()->(cid::text)->>'bank_account' is distinct from 'SYNTHETIC-CLIENT-ONLY'
 then raise exception 'admin must retain billing access'; end if;

 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
 profiles:=public.get_internal_billing_profiles();
 if profiles::text like '%SYNTHETIC-%' or
    public.get_internal_client_contacts()::text like '%SYNTHETIC-%' or
    profiles->'supplies'->(sid::text)->>'email' is distinct from 'supply@example.org'
 then raise exception 'staff banking restricted and email preserved'; end if;
 begin
   perform public.set_internal_supply_contact_overrides(sid,null,null,'SYNTHETIC-DISALLOWED');
   raise exception 'staff could modify banking';
 exception when insufficient_privilege then null;end;
 begin
   perform public.set_internal_client_contacts(cid,null,null,'SYNTHETIC-DISALLOWED');
   raise exception 'staff could modify legacy banking';
 exception when insufficient_privilege then null;end;
 perform public.set_internal_client_contacts(cid,'edited@example.org',null,null);
 perform public.set_internal_supply_contact_overrides(sid,null,null,null);

 foreach denied_role in array array['10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004',''] loop
   perform set_config('request.jwt.claim.sub',denied_role,true);
   begin
     perform public.get_internal_billing_profiles();
     raise exception 'noninternal user could read banking';
   exception when insufficient_privilege then null;end;
 end loop;
 reset role;
 if not exists(select 1 from private.client_contact_details where client_id=cid and email='edited@example.org' and bank_account='SYNTHETIC-CLIENT-ONLY')
 or not exists(select 1 from private.supply_contact_overrides where supply_id=sid and email is null and phone is null and bank_account='SYNTHETIC-SUPPLY-ONLY')
 then raise exception 'staff contact edits inadvertently changed banking';end if;
 if has_function_privilege('anon','public.get_internal_billing_profiles()','EXECUTE')
    or has_table_privilege('authenticated','private.supply_contact_overrides','SELECT')
 then raise exception 'private billing access grants regression';end if;
end $$;
rollback;
