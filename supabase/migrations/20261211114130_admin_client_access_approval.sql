-- Admin-only access management. Preserve existing read policies and assignments.
create policy client_users_admin_insert_guard on public.client_users
  as restrictive for insert to authenticated
  with check (coalesce(private.current_role() = 'admin', false));
create policy client_users_admin_update_guard on public.client_users
  as restrictive for update to authenticated
  using (coalesce(private.current_role() = 'admin', false))
  with check (coalesce(private.current_role() = 'admin', false));
create policy client_users_admin_delete_guard on public.client_users
  as restrictive for delete to authenticated
  using (coalesce(private.current_role() = 'admin', false));

-- Operation journal: no names, emails, tokens or passwords are copied here.
-- No foreign keys: later lifecycle deletion must not erase the audit record.
create table private.client_access_approvals (
  request_id uuid primary key,
  actor_id uuid not null,
  user_id uuid not null,
  client_id uuid not null,
  email_fingerprint text not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  link_created boolean,
  profile_activated boolean,
  check (actor_id <> user_id),
  check ((completed_at is null and link_created is null and profile_activated is null)
    or (completed_at is not null and link_created is not null and profile_activated is not null))
);
alter table private.client_access_approvals enable row level security;
revoke all on private.client_access_approvals from public, anon, authenticated;

create function private.require_access_approval_admin() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid;
begin
  select p.id into v_actor from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.active is true for share;
  if v_actor is null then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  return v_actor;
end;
$$;
revoke all on function private.require_access_approval_admin() from public, anon, authenticated;

-- Internal read model used by all three RPCs; never callable by the browser.
create function private.client_access_approval_outcome(p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v private.client_access_approvals%rowtype;
  v_active boolean; v_role text; v_name text; v_client_name text; v_client_status text;
  v_email text; v_confirmed boolean; v_link boolean; v_same_email boolean; v_state text;
begin
  select * into v from private.client_access_approvals where request_id = p_request_id;
  if not found then raise exception 'approval_not_found' using errcode = '22023'; end if;
  select p.active, p.role::text, p.display_name into v_active, v_role, v_name
    from public.profiles p where p.id = v.user_id;
  select c.name, c.status::text into v_client_name, v_client_status
    from public.clients c where c.id = v.client_id;
  select u.email, u.email_confirmed_at is not null into v_email, v_confirmed
    from auth.users u where u.id = v.user_id;
  v_same_email := coalesce(encode(sha256(convert_to(lower(v_email), 'UTF8')), 'hex') = v.email_fingerprint, false);
  v_confirmed := coalesce(v_confirmed and v_same_email, false);
  select exists(select 1 from public.client_users cu
    where cu.user_id = v.user_id and cu.client_id = v.client_id) into v_link;
  if v.completed_at is not null then
    v_state := case when v_active is true and v_role = 'client' and v_client_status = 'active'
      and v_link and v_confirmed then 'approved' else 'access_changed' end;
  elsif v_role is distinct from 'client' or v_client_status is distinct from 'active' or not v_same_email then
    v_state := 'review_required';
  elsif v_active is true and not v_confirmed and exists(
    select 1 from public.client_users cu where cu.user_id = v.user_id) then
    -- Do not enable login for a legacy active/unconfirmed account with existing grants.
    v_state := 'review_required';
  elsif v.created_at < now() - interval '24 hours' then
    v_state := 'expired';
  else
    v_state := case when v_confirmed then 'email_confirmed_access_pending' else 'awaiting_email_confirmation' end;
  end if;
  return jsonb_build_object('ok', true, 'request_id', v.request_id, 'state', v_state,
    'approved', v_state = 'approved', 'email_confirmed', v_confirmed,
    'completed_at', v.completed_at, 'link_present', v_link, 'profile_active', coalesce(v_active, false),
    'link_created', v.link_created, 'profile_activated', v.profile_activated,
    'user', jsonb_build_object('id', v.user_id, 'email', v_email, 'display_name', v_name),
    'client', jsonb_build_object('id', v.client_id, 'name', v_client_name));
end;
$$;
revoke all on function private.client_access_approval_outcome(uuid) from public, anon, authenticated;

create function public.prepare_client_access_approval(p_request_id uuid, p_user_id uuid, p_client_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := private.require_access_approval_admin();
  v private.client_access_approvals%rowtype; v_email text;
begin
  if p_request_id is null or p_user_id is null or p_client_id is null then
    raise exception 'invalid_approval_identifiers' using errcode = '22023';
  end if;
  if p_user_id = v_actor then raise exception 'cannot_approve_self' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  -- Completed requests are read, never re-applied after a later revocation.
  select * into v from private.client_access_approvals where request_id = p_request_id for update;
  if found then
    if v.actor_id <> v_actor or v.user_id <> p_user_id or v.client_id <> p_client_id then
      raise exception 'approval_request_conflict' using errcode = '22023';
    end if;
    return private.client_access_approval_outcome(p_request_id);
  end if;
  perform 1 from public.profiles where id = p_user_id and role = 'client' for share;
  if not found then raise exception 'target_not_client' using errcode = '22023'; end if;
  perform 1 from public.clients where id = p_client_id and status = 'active' for share;
  if not found then raise exception 'client_not_active' using errcode = '22023'; end if;
  select email into v_email from auth.users where id = p_user_id for share;
  if v_email is null or btrim(v_email) = '' then
    raise exception 'target_email_missing' using errcode = '22023';
  end if;
  insert into private.client_access_approvals(request_id, actor_id, user_id, client_id, email_fingerprint)
    values(p_request_id, v_actor, p_user_id, p_client_id,
      encode(sha256(convert_to(lower(v_email), 'UTF8')), 'hex')) on conflict(request_id) do nothing;
  select * into v from private.client_access_approvals where request_id = p_request_id for update;
  if v.actor_id <> v_actor or v.user_id <> p_user_id or v.client_id <> p_client_id then
    raise exception 'approval_request_conflict' using errcode = '22023';
  end if;
  return private.client_access_approval_outcome(p_request_id);
end;
$$;

create function public.get_client_access_approval(p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.require_access_approval_admin(); v_owner uuid;
begin
  select actor_id into v_owner from private.client_access_approvals where request_id = p_request_id;
  if v_owner is null then raise exception 'approval_not_found' using errcode = '22023'; end if;
  if v_owner <> v_actor then raise exception 'approval_owner_required' using errcode = '42501'; end if;
  return private.client_access_approval_outcome(p_request_id);
end;
$$;

create function public.complete_client_access_approval(p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := private.require_access_approval_admin();
  v private.client_access_approvals%rowtype; v_active boolean; v_role text;
  v_status text; v_email text; v_confirmed timestamptz; v_inserted integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v from private.client_access_approvals where request_id = p_request_id for update;
  if not found then raise exception 'approval_not_found' using errcode = '22023'; end if;
  if v.actor_id <> v_actor then raise exception 'approval_owner_required' using errcode = '42501'; end if;
  if v.completed_at is not null then return private.client_access_approval_outcome(p_request_id); end if;
  if v.created_at < now() - interval '24 hours' then
    raise exception 'approval_expired' using errcode = '22023';
  end if;
  -- Serialize grants for a target and lock every fact used for authorization.
  select p.active, p.role::text into v_active, v_role from public.profiles p
    where p.id = v.user_id for update;
  if v_role is distinct from 'client' then raise exception 'target_not_client' using errcode = '22023'; end if;
  select c.status::text into v_status from public.clients c where c.id = v.client_id for share;
  if v_status is distinct from 'active' then raise exception 'client_not_active' using errcode = '22023'; end if;
  select u.email, u.email_confirmed_at into v_email, v_confirmed from auth.users u
    where u.id = v.user_id for share;
  if v_email is null or encode(sha256(convert_to(lower(v_email), 'UTF8')), 'hex') <> v.email_fingerprint then
    raise exception 'approval_identity_changed' using errcode = '22023';
  end if;
  if v_confirmed is null then raise exception 'email_confirmation_required' using errcode = '22023'; end if;
  -- One SQL transaction. An exception in ANY statement rolls back ALL business writes.
  insert into public.client_users(user_id, client_id) values(v.user_id, v.client_id)
    on conflict(user_id, client_id) do nothing;
  get diagnostics v_inserted = row_count;
  update public.profiles set active = true where id = v.user_id;
  update private.client_access_approvals set completed_at = now(), link_created = (v_inserted = 1),
    profile_activated = (v_active is not true) where request_id = p_request_id;
  return private.client_access_approval_outcome(p_request_id);
end;
$$;

revoke all on function public.prepare_client_access_approval(uuid, uuid, uuid) from public, anon;
revoke all on function public.get_client_access_approval(uuid) from public, anon;
revoke all on function public.complete_client_access_approval(uuid) from public, anon;
grant execute on function public.prepare_client_access_approval(uuid, uuid, uuid) to authenticated;
grant execute on function public.get_client_access_approval(uuid) to authenticated;
grant execute on function public.complete_client_access_approval(uuid) to authenticated;
