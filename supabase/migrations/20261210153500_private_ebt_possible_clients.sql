-- A "possible client" is a private commercial state, not public.record_status.
-- Never downgrade existing operational clients. All mutations are explicit and transactional.
alter table private.ebt_simulations
  add column if not exists client_id uuid references public.clients(id) on delete set null;

create table if not exists private.ebt_possible_clients (
  client_id uuid primary key references public.clients(id) on delete cascade,
  source_simulation_id uuid not null references private.ebt_simulations(id),
  status text not null default 'possible' check (status in ('possible','converted')),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id)
);
alter table private.ebt_possible_clients enable row level security;
revoke all on private.ebt_possible_clients from public,anon,authenticated;

-- Resolve only exact, unambiguous legal identities. No guessed matches.
create or replace function private.resolve_ebt_client_identity(
 p_name text,p_tax text
) returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
declare
 v_name text := nullif(btrim(coalesce(p_name,'')),'');
 v_tax text := upper(regexp_replace(coalesce(p_tax,''),'[^A-Za-z0-9]','','g'));
 v_name_count bigint; v_tax_count bigint;
 v_by_name uuid; v_by_tax uuid;
 v_found public.clients%rowtype;
begin
 if v_name is null or length(v_name)>200 then
   return jsonb_build_object('ok',false,'reason','client_name_required');
 end if;
 select count(*),(array_agg(id))[1] into v_name_count,v_by_name
 from public.clients where lower(btrim(name))=lower(v_name);
 if v_name_count>1 then
   return jsonb_build_object('ok',false,'reason','ambiguous_client_name');
 end if;
 if v_tax<>'' then
   select count(*),(array_agg(id))[1] into v_tax_count,v_by_tax
   from public.clients
   where upper(regexp_replace(coalesce(tax_id,''),'[^A-Za-z0-9]','','g'))=v_tax;
   if v_tax_count>1 then
     return jsonb_build_object('ok',false,'reason','ambiguous_client_tax');
   end if;
 end if;
 if v_by_tax is not null and v_by_name is not null and v_by_tax<>v_by_name then
   return jsonb_build_object('ok',false,'reason','contradictory_client_identity');
 end if;
 if v_by_tax is not null then
   select * into v_found from public.clients where id=v_by_tax;
   if lower(btrim(v_found.name))<>lower(v_name) then
     return jsonb_build_object('ok',false,'reason','client_name_tax_conflict');
   end if;
 elsif v_by_name is not null then
   select * into v_found from public.clients where id=v_by_name;
   if v_tax<>'' and nullif(btrim(coalesce(v_found.tax_id,'')),'') is not null
     and upper(regexp_replace(v_found.tax_id,'[^A-Za-z0-9]','','g'))<>v_tax
   then return jsonb_build_object('ok',false,'reason','client_name_tax_conflict'); end if;
 end if;
 return jsonb_build_object('ok',true,'client_id',coalesce(v_by_tax,v_by_name));
end;
$fn$;
revoke all on function private.resolve_ebt_client_identity(text,text) from public,anon,authenticated;

create or replace function public.preview_ebt_possible_client(
 p_client_name text,p_client_tax_id text,p_cups text
) returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
declare
 v_result jsonb; v_cups text:=upper(regexp_replace(coalesce(p_cups,''),'[^A-Za-z0-9]','','g'));
 v_supply_id uuid; v_client_id uuid;
begin
 if (select auth.uid()) is null or not exists(
   select 1 from public.profiles where id=(select auth.uid())
   and active=true and role::text in ('admin','staff')
 ) then raise exception 'not_authorized' using errcode='42501'; end if;
 v_result:=private.resolve_ebt_client_identity(p_client_name,p_client_tax_id);
 if v_result->>'ok'<>'true' then return v_result; end if;
 if v_cups<>'' then
   if length(v_cups) not in (20,22) or left(v_cups,2)<>'ES' then
     return jsonb_build_object('ok',false,'reason','invalid_cups');
   end if;
   select s.id,h.client_id into v_supply_id,v_client_id
   from public.supplies s join public.holders h on h.id=s.holder_id
   where left(s.cups_key,20)=left(v_cups,20) limit 1;
   if v_supply_id is not null then
     if (v_result->>'client_id') is not null and
       (v_result->>'client_id')::uuid<>v_client_id then
       return jsonb_build_object('ok',false,'reason','cups_belongs_to_other_client');
     end if;
     if (v_result->>'client_id') is null then
       return jsonb_build_object('ok',false,'reason','cups_identity_requires_review');
     end if;
     return jsonb_build_object('ok',true,'action','link_existing_supply',
       'client_id',v_client_id,'supply_id',v_supply_id);
   end if;
 end if;
 return jsonb_build_object('ok',true,
   'action',case when v_cups='' then 'link_or_create_client_only' else 'create_supply' end,
   'client_id',v_result->'client_id',
   'new_client',v_result->>'client_id' is null);
end;
$fn$;

create or replace function public.register_ebt_possible_client(
 p_simulation_id uuid,p_client_name text,p_client_tax_id text,p_holder_name text,
 p_holder_tax_id text,p_cups text,p_supply_address text,p_city text
) returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
 v_actor uuid := (select auth.uid());
 v_role text; v_sim private.ebt_simulations%rowtype;
 v_cups text:=upper(regexp_replace(coalesce(p_cups,''),'[^A-Za-z0-9]','','g'));
 v_preview jsonb; v_write jsonb;
 v_client_id uuid; v_supply_id uuid;
 v_created boolean:=false; v_name text:=btrim(coalesce(p_client_name,''));
 v_holder text:=coalesce(nullif(btrim(coalesce(p_holder_name,'')),''),v_name);
 v_tax text:=nullif(btrim(coalesce(p_client_tax_id,'')),'');
 v_holder_tax text:=nullif(btrim(coalesce(p_holder_tax_id,'')),'');
begin
 select role::text into v_role from public.profiles
 where id=v_actor and active=true;
 if v_actor is null or coalesce(v_role,'') not in ('admin','staff') then
   raise exception 'not_authorized' using errcode='42501'; end if;
 select * into v_sim from private.ebt_simulations
 where id=p_simulation_id for update;
 if not found or (v_sim.created_by<>v_actor and v_role<>'admin') then
   return jsonb_build_object('ok',false,'reason','simulation_not_found');
 end if;
 if v_sim.validation_state<>'pending_review' then
   return jsonb_build_object('ok',false,'reason','simulation_state_invalid');
 end if;
 if length(v_name) not between 2 and 200 or length(v_holder)>200
   or length(coalesce(v_tax,''))>60 or length(coalesce(v_holder_tax,''))>60
   or length(coalesce(p_supply_address,''))>240 or length(coalesce(p_city,''))>140 then
   return jsonb_build_object('ok',false,'reason','invalid_identity_fields');
 end if;
 if v_sim.cups_hint is not null and v_cups<>'' and
    left(v_sim.cups_hint,20)<>left(v_cups,20) then
   return jsonb_build_object('ok',false,'reason','simulation_cups_conflict'); end if;
 if v_sim.supply_id is not null and v_cups='' then
   select cups into v_cups from public.supplies where id=v_sim.supply_id;
 end if;
 if v_sim.supply_id is not null and v_cups<>'' and not exists(
   select 1 from public.supplies s
   where s.id=v_sim.supply_id and left(s.cups_key,20)=left(v_cups,20)
 ) then return jsonb_build_object('ok',false,'reason','simulation_supply_conflict'); end if;
 if v_cups<>'' and (length(v_cups) not in (20,22) or left(v_cups,2)<>'ES') then
   return jsonb_build_object('ok',false,'reason','invalid_cups'); end if;

 -- Protect concurrent registration of the same legal identity and supply.
 perform pg_advisory_xact_lock(hashtextextended('ebt-lead|'||lower(v_name),0));
 if v_cups<>'' then
   perform pg_advisory_xact_lock(hashtextextended('ebt-lead-cups|'||left(v_cups,20),0));
 end if;
 v_preview:=public.preview_ebt_possible_client(v_name,v_tax,v_cups);
 if v_preview->>'ok'<>'true' then return v_preview; end if;
 v_client_id:=nullif(v_preview->>'client_id','')::uuid;
 if v_sim.client_id is not null and v_client_id is distinct from v_sim.client_id then
   return jsonb_build_object('ok',false,'reason','simulation_client_conflict');
 end if;

 if v_preview->>'action'='link_existing_supply' then
   v_supply_id:=nullif(v_preview->>'supply_id','')::uuid;
 elsif v_cups<>'' then
   -- Reuse the canonical, audited master RPC. Roll back ALL side effects
   -- if its JSON status rejects the write.
   v_write:=public.save_master_supply_v2(jsonb_build_object(
     'mode','fill_only','client_name',v_name,'client_tax_id',v_tax,
     'holder_name',v_holder,'holder_tax_id',v_holder_tax,'cups',v_cups,
     'address',nullif(btrim(coalesce(p_supply_address,'')),''),
     'city',nullif(btrim(coalesce(p_city,'')),''),
     'tariff',v_sim.input_snapshot->>'access'
   ));
   if v_write->>'ok'<>'true' then
      raise exception 'candidate_master_write_rejected: %',coalesce(v_write->>'reason','unknown')
        using errcode='23514';
   end if;
   v_supply_id:=nullif(v_write->>'id','')::uuid;
   if v_supply_id is null or nullif(v_write->>'client_id','')::uuid is null then
      raise exception 'candidate_master_write_incomplete' using errcode='23514';
   end if;
   if v_client_id is not null and
      v_client_id<>nullif(v_write->>'client_id','')::uuid then
      raise exception 'candidate_master_identity_mismatch' using errcode='23514';
   end if;
   -- A lead is not an active supply contract. Only a genuinely new CUPS may
   -- enter this path; if a concurrent master write created it, roll back and
   -- require an explicit identity review rather than enriching it silently.
   if v_write->>'mode' is distinct from 'inserted' then
      raise exception 'candidate_supply_race_requires_review' using errcode='23514';
   end if;
   update public.supplies
     set status='inactive',
         notes='Posible suministro desde Simulador EBT; pendiente de contratación',
         updated_at=now()
     where id=v_supply_id and status='active';
   if not found then
      raise exception 'candidate_supply_not_marked_pending' using errcode='23514';
   end if;
   v_client_id:=nullif(v_write->>'client_id','')::uuid;
   v_created:=coalesce((v_write->>'client_created')::boolean,false);
 else
   if v_client_id is null then
     insert into public.clients(name,tax_id,status,client_type,notes,created_by)
     values(v_name,v_tax,'active','PENDIENTE','Posible cliente desde Simulador EBT',v_actor)
     returning id into v_client_id;
     v_created:=true;
   end if;
 end if;
 if v_created then
   update public.clients set client_type='PENDIENTE'
   where id=v_client_id;
   insert into private.ebt_possible_clients(client_id,source_simulation_id,created_by)
   values(v_client_id,p_simulation_id,v_actor)
   on conflict(client_id) do nothing;
 end if;
 update private.ebt_simulations set client_id=v_client_id,
    supply_id=coalesce(v_supply_id,supply_id),
    cups_hint=coalesce(nullif(v_cups,''),cups_hint)
 where id=v_sim.id;
 insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
 values(v_actor,'ebt_simulation_candidate_registered','client',v_client_id,
   jsonb_build_object('simulation_id',v_sim.id,'supply_id',v_supply_id,
      'client_created',v_created,'action',v_preview->>'action'));
 return jsonb_build_object('ok',true,'client_id',v_client_id,
   'supply_id',v_supply_id,'client_created',v_created,
   'action',v_preview->>'action');
end;
$fn$;

create or replace function public.list_ebt_possible_clients()
returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
begin
 if (select auth.uid()) is null or not exists(
   select 1 from public.profiles where id=(select auth.uid())
   and active=true and role::text in ('admin','staff')
 ) then raise exception 'not_authorized' using errcode='42501'; end if;
 return coalesce((
   select jsonb_agg(jsonb_build_object(
     'client_id',p.client_id,'name',c.name,'status',p.status,
     'created_at',p.created_at,'source_simulation_id',p.source_simulation_id
   ) order by p.created_at desc)
   from private.ebt_possible_clients p
   join public.clients c on c.id=p.client_id
 ),'[]'::jsonb);
end;
$fn$;

revoke all on function public.preview_ebt_possible_client(text,text,text) from public,anon,authenticated;
revoke all on function public.register_ebt_possible_client(uuid,text,text,text,text,text,text,text)
  from public,anon,authenticated;
revoke all on function public.list_ebt_possible_clients() from public,anon,authenticated;
grant execute on function public.preview_ebt_possible_client(text,text,text) to authenticated;
grant execute on function public.register_ebt_possible_client(uuid,text,text,text,text,text,text,text)
  to authenticated;
grant execute on function public.list_ebt_possible_clients() to authenticated;
