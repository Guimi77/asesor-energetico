-- An internal acceptance is independent of the simulation, invoice, and contract.
-- No historical simulation is accepted automatically.
create table private.ebt_simulation_acceptances (
 supply_id uuid primary key references public.supplies(id) on delete cascade,
 sea_id uuid unique references private.ebt_simulations(id) on delete cascade,
 fenie_id uuid unique references private.fenie_simulations(id) on delete cascade,
 decision_id uuid not null default gen_random_uuid(),
 accepted_at timestamptz not null default clock_timestamp(),
 accepted_by uuid references auth.users(id) on delete set null,
 check (num_nonnulls(sea_id,fenie_id)=1)
);
alter table private.ebt_simulation_acceptances enable row level security;
revoke all on private.ebt_simulation_acceptances from public,anon,authenticated;

create function public.set_ebt_simulation_acceptance(
 p_supply_id uuid,p_id uuid,p_provider text,p_accept boolean,p_expected_decision uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
 actor uuid := (select auth.uid());
 actor_role text;
 author uuid;
 previous_author uuid;
 previous private.ebt_simulation_acceptances%rowtype;
begin
 select role::text into actor_role from public.profiles where id=actor and active=true;
 if actor_role is null or actor_role not in ('admin','staff') then
   raise exception 'not_authorized' using errcode='42501';
 end if;
 if p_supply_id is null or p_id is null or p_accept is null or p_provider is null
    or p_provider not in ('SEA','FENIE') then
   return jsonb_build_object('ok',false,'reason','not_available');
 end if;
 -- Serialize decisions for both suppliers and don't link an unregistered CUPS.
 perform 1 from public.supplies where id=p_supply_id for no key update;
 if not found then return jsonb_build_object('ok',false,'reason','not_available'); end if;
 if p_provider='SEA' then
   select created_by into author from private.ebt_simulations
    where id=p_id and supply_id=p_supply_id and archived_at is null for update;
 else
   select created_by into author from private.fenie_simulations
    where id=p_id and supply_id=p_supply_id and archived_at is null for update;
 end if;
 if author is null or (actor_role<>'admin' and author<>actor) then
   return jsonb_build_object('ok',false,'reason','not_available');
 end if;
 select * into previous from private.ebt_simulation_acceptances where supply_id=p_supply_id;
 if previous.decision_id is distinct from p_expected_decision then
   return jsonb_build_object('ok',false,'reason','stale_decision');
 end if;
 if previous.decision_id is not null then
   if previous.sea_id is not null then
     select created_by into previous_author from private.ebt_simulations where id=previous.sea_id;
   else
     select created_by into previous_author from private.fenie_simulations where id=previous.fenie_id;
   end if;
   if actor_role<>'admin' and previous_author is distinct from actor then
     return jsonb_build_object('ok',false,'reason','not_available');
   end if;
 end if;
 if p_accept then
   if (p_provider='SEA' and previous.sea_id=p_id) or (p_provider='FENIE' and previous.fenie_id=p_id) then
     return jsonb_build_object('ok',true);
   end if;
   insert into private.ebt_simulation_acceptances(supply_id,sea_id,fenie_id,accepted_by)
   values(p_supply_id,case when p_provider='SEA' then p_id end,case when p_provider='FENIE' then p_id end,actor)
   on conflict(supply_id) do update set sea_id=excluded.sea_id,fenie_id=excluded.fenie_id,
     decision_id=excluded.decision_id,accepted_at=excluded.accepted_at,accepted_by=actor;
 elsif (p_provider='SEA' and previous.sea_id=p_id) or (p_provider='FENIE' and previous.fenie_id=p_id) then
   delete from private.ebt_simulation_acceptances where supply_id=p_supply_id;
 else
   return jsonb_build_object('ok',false,'reason','not_available');
 end if;
 return jsonb_build_object('ok',true);
end;
$fn$;
revoke all on function public.set_ebt_simulation_acceptance(uuid,uuid,text,boolean,uuid) from public,anon,authenticated;
grant execute on function public.set_ebt_simulation_acceptance(uuid,uuid,text,boolean,uuid) to authenticated;

-- The accepted offer must be unmarked before archive, including from old clients.
create function private.ebt_guard_accepted_simulation_archive()
returns trigger language plpgsql security invoker set search_path = ''
as $fn$
begin
 if exists(select 1 from private.ebt_simulation_acceptances a
   where a.supply_id=old.supply_id and
     ((tg_table_name='ebt_simulations' and a.sea_id=old.id) or
      (tg_table_name='fenie_simulations' and a.fenie_id=old.id))) then
   raise exception 'accepted_simulation_must_be_unmarked' using errcode='23514';
 end if;
 return new;
end;
$fn$;
create trigger ebt_guard_accepted_archive before update of archived_at on private.ebt_simulations
 for each row when (old.archived_at is null and new.archived_at is not null)
 execute function private.ebt_guard_accepted_simulation_archive();
create trigger fenie_guard_accepted_archive before update of archived_at on private.fenie_simulations
 for each row when (old.archived_at is null and new.archived_at is not null)
 execute function private.ebt_guard_accepted_simulation_archive();

-- A direct lookup cannot drop the accepted snapshot after 100 newer saves.
create function public.get_ebt_accepted_simulation(p_supply_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
declare
 actor uuid := (select auth.uid());
begin
 if actor is null or not exists(select 1 from public.profiles where id=actor and active=true and role::text in ('admin','staff')) then
   raise exception 'not_authorized' using errcode='42501';
 end if;
 return (
   select jsonb_build_object('id',coalesce(s.id,f.id),'supply_id',a.supply_id,
     'provider',case when a.sea_id is not null then 'SEA' else 'FENIE' end,
     'accepted_at',a.accepted_at,'input_snapshot',coalesce(s.input_snapshot,f.input_snapshot),
     'result_snapshot',coalesce(s.result_snapshot,f.result_snapshot),'tariff_snapshot',coalesce(s.tariff_snapshot,f.tariff_snapshot))
   from private.ebt_simulation_acceptances a
   left join private.ebt_simulations s on s.id=a.sea_id and s.supply_id=a.supply_id and s.archived_at is null
   left join private.fenie_simulations f on f.id=a.fenie_id and f.supply_id=a.supply_id and f.archived_at is null
   where a.supply_id=p_supply_id and coalesce(s.id,f.id) is not null
 );
end;
$fn$;
revoke all on function public.get_ebt_accepted_simulation(uuid) from public,anon,authenticated;
grant execute on function public.get_ebt_accepted_simulation(uuid) to authenticated;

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
   select jsonb_agg(snapshot order by is_accepted desc,created_at desc,id desc)
   from (
    (select s.id,s.created_at,(p_supply_id is not null and (a.sea_id=s.id) is true) as is_accepted,jsonb_build_object(
      'id',s.id,'supply_id',s.supply_id,'cups_hint',s.cups_hint,'tariff_snapshot',s.tariff_snapshot,
      'input_snapshot',s.input_snapshot,'result_snapshot',s.result_snapshot,
      'validation_state',s.validation_state,'created_at',s.created_at, 'can_archive',(actor_role='admin' or s.created_by=actor),
      'accepted',(a.sea_id=s.id) is true,
      'acceptance_decision',a.decision_id,'can_accept',s.supply_id is not null and
         (actor_role='admin' or (s.created_by=actor and (a.decision_id is null or coalesce(old_sea.created_by,old_fenie.created_by)=actor)))) snapshot
     from private.ebt_simulations s
     left join private.ebt_simulation_acceptances a on a.supply_id=s.supply_id
     left join private.ebt_simulations old_sea on old_sea.id=a.sea_id
     left join private.fenie_simulations old_fenie on old_fenie.id=a.fenie_id
     where s.archived_at is null and (p_supply_id is null or s.supply_id=p_supply_id)
     order by is_accepted desc,s.created_at desc,s.id desc limit 100)
    union all
    (select s.id,s.created_at,(p_supply_id is not null and (a.fenie_id=s.id) is true) as is_accepted,jsonb_build_object(
      'id',s.id,'supply_id',s.supply_id,'cups_hint',s.cups_hint,'tariff_snapshot',s.tariff_snapshot,'provider','FENIE',
      'input_snapshot',s.input_snapshot,'result_snapshot',s.result_snapshot,
      'validation_state','pending_review','created_at',s.created_at, 'can_archive',(actor_role='admin' or s.created_by=actor),
      'accepted',(a.fenie_id=s.id) is true,
      'acceptance_decision',a.decision_id,'can_accept',s.supply_id is not null and
         (actor_role='admin' or (s.created_by=actor and (a.decision_id is null or coalesce(old_sea.created_by,old_fenie.created_by)=actor)))) snapshot
     from private.fenie_simulations s
     left join private.ebt_simulation_acceptances a on a.supply_id=s.supply_id
     left join private.ebt_simulations old_sea on old_sea.id=a.sea_id
     left join private.fenie_simulations old_fenie on old_fenie.id=a.fenie_id
     where s.archived_at is null and (p_supply_id is null or s.supply_id=p_supply_id)
     order by is_accepted desc,s.created_at desc,s.id desc limit 100)
    order by is_accepted desc,created_at desc,id desc limit 100
   ) sims
 ),'[]'::jsonb);
end;
$fn$;

notify pgrst, 'reload schema';
