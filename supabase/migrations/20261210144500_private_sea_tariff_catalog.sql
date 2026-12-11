-- SEA commercial tariffs: private and append-only price versions.
-- This migration contains no real prices, documents, customer identifiers or secrets.
create table if not exists private.sea_tariff_versions (
  id uuid primary key default gen_random_uuid(),
  access_tariff text not null check (access_tariff in ('2.0TD','3.0TD','6.1TD')),
  offer text not null,
  version_label text not null,
  effective_from date not null,
  effective_until date,
  source_label text not null,
  source_document_date date,
  power_prices jsonb not null default '[]'::jsonb,
  energy_prices jsonb not null default '[]'::jsonb,
  tariff_kind text not null default 'fixed' check (tariff_kind in ('fixed','indexed')),
  state text not null default 'draft' check (state in ('draft','active')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  activated_at timestamptz,
  activated_by uuid references auth.users(id),
  unique (access_tariff,offer,version_label),
  check (effective_until is null or effective_until >= effective_from)
);
comment on table private.sea_tariff_versions is 'SEA tariff versions. Real base prices are private; no direct API grants.';
alter table private.sea_tariff_versions enable row level security;
revoke all on private.sea_tariff_versions from public, anon, authenticated;
-- Enforce the one-active-version-per-start-date invariant under concurrent RPCs.
-- Row locks on different drafts alone cannot protect this cross-row condition.
create unique index if not exists sea_tariff_active_start_unique
  on private.sea_tariff_versions(access_tariff,offer,effective_from)
  where state='active';

create table if not exists private.sea_tariff_events (
  id bigint generated always as identity primary key,
  tariff_id uuid not null references private.sea_tariff_versions(id),
  action text not null check (action in ('draft_created','activated')),
  actor uuid not null references auth.users(id),
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
alter table private.sea_tariff_events enable row level security;
revoke all on private.sea_tariff_events from public, anon, authenticated;
revoke all on sequence private.sea_tariff_events_id_seq from public, anon, authenticated;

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
    (p_energy->0 <> p_energy->1 or p_energy->1 <> p_energy->2) then return false; end if;
  return true;
end;
$fn$;
revoke all on function private.sea_tariff_prices_valid(text,text,jsonb,jsonb,boolean)
  from public,anon,authenticated;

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
      'source_label',t.source_label,'source_document_date',t.source_document_date,
      'created_at',t.created_at,'activated_at',t.activated_at
    ) order by t.access_tariff,t.offer,t.effective_from desc,t.created_at desc)
    from private.sea_tariff_versions t
  ),'[]'::jsonb);
end;
$fn$;

create or replace function public.create_sea_tariff_draft(
  p_access text, p_offer text, p_version text, p_from date, p_until date,
  p_source text, p_document_date date, p_power jsonb, p_energy jsonb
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
   or (p_access='3.0TD' and p_offer in ('ABF 6P','ABI'))
   or (p_access='6.1TD' and p_offer='ABI')
 ) then return jsonb_build_object('ok',false,'reason','offer_not_supported'); end if;
 if p_from is null or (p_until is not null and p_until < p_from)
   or length(btrim(coalesce(p_version,''))) not between 2 and 100
   or length(btrim(coalesce(p_source,''))) not between 3 and 200
   or not private.sea_tariff_prices_valid(p_access,p_offer,p_power,p_energy,false)
 then return jsonb_build_object('ok',false,'reason','invalid_draft'); end if;
 insert into private.sea_tariff_versions
 (access_tariff,offer,version_label,effective_from,effective_until,source_label,
  source_document_date,power_prices,energy_prices,tariff_kind,created_by)
 values
 (p_access,p_offer,btrim(p_version),p_from,p_until,btrim(p_source),
  p_document_date,p_power,p_energy,v_kind,v_actor)
 returning id into v_id;
 insert into private.sea_tariff_events(tariff_id,action,actor)
 values(v_id,'draft_created',v_actor);
 return jsonb_build_object('ok',true,'id',v_id,'state','draft');
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','duplicate_version');
end;
$fn$;

create or replace function public.activate_sea_tariff(p_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
 t private.sea_tariff_versions%rowtype;
 v_actor uuid := (select auth.uid());
begin
 if v_actor is null or not exists (
   select 1 from public.profiles where id=v_actor and active=true and role::text='admin'
 ) then raise exception 'not_authorized' using errcode='42501'; end if;
 select * into t from private.sea_tariff_versions where id=p_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','tariff_not_found'); end if;
 if t.state='active' then return jsonb_build_object('ok',true,'changed',false); end if;
 -- The indexed market formula and all underlying components must be validated first.
 if t.tariff_kind='indexed' then
   return jsonb_build_object('ok',false,'reason','indexed_formula_unverified');
 end if;
 if not private.sea_tariff_prices_valid(t.access_tariff,t.offer,t.power_prices,t.energy_prices,true)
 then return jsonb_build_object('ok',false,'reason','incomplete_or_invalid_prices'); end if;
 if exists (
   select 1 from private.sea_tariff_versions x where
    x.id<>t.id and x.access_tariff=t.access_tariff and x.offer=t.offer
    and x.effective_from=t.effective_from and x.state='active'
 ) then return jsonb_build_object('ok',false,'reason','active_date_conflict'); end if;
 update private.sea_tariff_versions set state='active',activated_at=now(),activated_by=v_actor
 where id=t.id and state='draft';
 insert into private.sea_tariff_events(tariff_id,action,actor)
 values(t.id,'activated',v_actor);
 return jsonb_build_object('ok',true,'changed',true);
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','active_date_conflict');
end;
$fn$;

-- Prevent direct mutation of tariff definition after insertion, even by privileged code.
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
   or new.tariff_kind<>old.tariff_kind or new.created_at<>old.created_at
   or new.created_by is distinct from old.created_by or old.state<>'draft'
   or new.state<>'active'
 then raise exception 'immutable_tariff_version' using errcode='23514'; end if;
 return new;
end;
$fn$;
drop trigger if exists sea_tariff_immutability on private.sea_tariff_versions;
create trigger sea_tariff_immutability before update on private.sea_tariff_versions
for each row execute function private.guard_sea_tariff_immutable();
revoke all on function private.guard_sea_tariff_immutable() from public,anon,authenticated;

-- Data API surface: only explicit, role-checked RPCs. No table access.
revoke all on function public.get_sea_tariff_catalog() from public,anon,authenticated;
revoke all on function public.create_sea_tariff_draft(text,text,text,date,date,text,date,jsonb,jsonb)
  from public,anon,authenticated;
revoke all on function public.activate_sea_tariff(uuid) from public,anon,authenticated;
grant execute on function public.get_sea_tariff_catalog() to authenticated;
grant execute on function public.create_sea_tariff_draft(text,text,text,date,date,text,date,jsonb,jsonb)
  to authenticated;
grant execute on function public.activate_sea_tariff(uuid) to authenticated;
