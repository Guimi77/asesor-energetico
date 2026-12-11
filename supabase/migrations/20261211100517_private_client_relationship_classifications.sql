-- Clasificacion comercial estrictamente interna, separada del maestro publico.
create table if not exists private.client_relationship_classifications (
  client_id uuid primary key references public.clients(id) on delete cascade,
  classification text not null check (classification in ('FAMILIAR','AMIGO','NEUTRAL','ENEMIGO')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
alter table private.client_relationship_classifications enable row level security;
revoke all on private.client_relationship_classifications from public, anon, authenticated;

create or replace function public.get_internal_client_classifications()
returns table(client_id uuid, classification text)
language plpgsql security definer set search_path = ''
as $fn$
begin
  if auth.uid() is null or not private.is_internal_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  -- Stable ordering is required by the paginated internal client.
  return query select c.client_id, c.classification
  from private.client_relationship_classifications c order by c.client_id;
end;
$fn$;

create or replace function public.set_internal_client_classification(p_client_id uuid, p_classification text)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
  v_actor uuid := auth.uid();
  v_new text := upper(trim(coalesce(p_classification,'')));
  v_previous text;
  v_changed boolean := false;
  v_rows bigint := 0;
begin
  if v_actor is null or not private.is_internal_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if v_new not in ('FAMILIAR','AMIGO','NEUTRAL','ENEMIGO') and v_new <> '' then
    return jsonb_build_object('ok',false,'reason','invalid_classification');
  end if;

  -- Lock the parent even when no classification exists yet. Concurrent first
  -- writes/deletes are serialized, preserving the true previous audit value.
  perform 1 from public.clients where id=p_client_id for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','client_not_found');
  end if;
  select classification into v_previous
    from private.client_relationship_classifications where client_id = p_client_id;

  if v_new = '' then
    delete from private.client_relationship_classifications where client_id=p_client_id;
    get diagnostics v_rows = row_count;
  else
    insert into private.client_relationship_classifications(client_id,classification,updated_by)
    values(p_client_id,v_new,v_actor)
    on conflict(client_id) do update
      set classification=excluded.classification,updated_at=now(),updated_by=excluded.updated_by
      where private.client_relationship_classifications.classification is distinct from excluded.classification;
    get diagnostics v_rows = row_count;
  end if;
  v_changed := v_rows > 0;

  -- audit_log itself is RLS protected for active admin/staff only.
  if v_changed then
    insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
    values(v_actor,'client_relationship_classification_updated','client',p_client_id,
      jsonb_build_object('old',v_previous,'new',nullif(v_new,'')));
  end if;
  return jsonb_build_object('ok',true,'changed',v_changed,'classification',nullif(v_new,''));
end;
$fn$;

revoke all on function public.get_internal_client_classifications() from public, anon, authenticated;
revoke all on function public.set_internal_client_classification(uuid,text) from public, anon, authenticated;
grant execute on function public.get_internal_client_classifications() to authenticated;
grant execute on function public.set_internal_client_classification(uuid,text) to authenticated;
