-- Remove an independent simulation from active history without deleting its original snapshot.
-- No invoice, supply, customer, pricing, or commission row is written here.
alter table private.ebt_simulations
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users(id) on delete set null;
alter table private.fenie_simulations
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users(id) on delete set null;

create function public.archive_ebt_simulation(p_id uuid,p_provider text,p_supply_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
 actor uuid := (select auth.uid());
 actor_role text;
 changed uuid;
begin
 select role::text into actor_role from public.profiles where id=actor and active=true;
 if actor_role is null or actor_role not in ('admin','staff') then
   raise exception 'not_authorized' using errcode='42501';
 end if;
 if p_provider='SEA' then
   update private.ebt_simulations
      set archived_at=now(),archived_by=actor
    where id=p_id and supply_id is not distinct from p_supply_id
      and archived_at is null and (actor_role='admin' or created_by=actor)
   returning id into changed;
 elsif p_provider='FENIE' then
   update private.fenie_simulations
      set archived_at=now(),archived_by=actor
    where id=p_id and supply_id is not distinct from p_supply_id
      and archived_at is null and (actor_role='admin' or created_by=actor)
   returning id into changed;
 end if;
 if changed is null then
   return jsonb_build_object('ok',false,'reason','not_available');
 end if;
 return jsonb_build_object('ok',true);
end;
$fn$;
revoke all on function public.archive_ebt_simulation(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.archive_ebt_simulation(uuid,text,uuid) to authenticated;

create or replace function public.get_ebt_simulations(p_supply_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
declare
 actor uuid := (select auth.uid());
 actor_role text;
begin
 select role::text into actor_role from public.profiles where id=actor and active=true;
 if actor_role is null or actor_role not in ('admin','staff') then
   raise exception 'not_authorized' using errcode='42501';
 end if;
 return coalesce((
   select jsonb_agg(snapshot order by created_at desc,id desc)
   from (
    (select id,created_at,jsonb_build_object(
      'id',id,'supply_id',supply_id,'cups_hint',cups_hint,'tariff_snapshot',tariff_snapshot,
      'input_snapshot',input_snapshot,'result_snapshot',result_snapshot,
      'validation_state',validation_state,'created_at',created_at,'can_archive',(actor_role='admin' or created_by=actor)) snapshot
     from private.ebt_simulations where archived_at is null and (p_supply_id is null or supply_id=p_supply_id)
     order by created_at desc,id desc limit 100)
    union all
    (select id,created_at,jsonb_build_object(
      'id',id,'supply_id',supply_id,'cups_hint',cups_hint,'tariff_snapshot',tariff_snapshot,'provider','FENIE',
      'input_snapshot',input_snapshot,'result_snapshot',result_snapshot,
      'validation_state','pending_review','created_at',created_at,'can_archive',(actor_role='admin' or created_by=actor)) snapshot
     from private.fenie_simulations where archived_at is null and (p_supply_id is null or supply_id=p_supply_id)
     order by created_at desc,id desc limit 100)
    order by created_at desc,id desc limit 100
   ) sims
 ),'[]'::jsonb);
end;
$fn$;

notify pgrst, 'reload schema';
