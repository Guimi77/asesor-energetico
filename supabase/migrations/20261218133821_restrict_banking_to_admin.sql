-- Complete IBAN values stay in the database for every non-admin session.
-- Keep the existing contact APIs and ordinary contact editing for staff.

create or replace function public.get_internal_client_contacts()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_can_bank boolean := coalesce(private.current_role() = 'admin', false);
  v_contacts jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not private.is_internal_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_object_agg(
      d.client_id::text,
      jsonb_build_object('email', d.email, 'phone', d.phone, 'bank_account', case when v_can_bank then d.bank_account else null end)
    ),
    '{}'::jsonb
  )
  into v_contacts
  from private.client_contact_details d;

  return v_contacts;
end;
$function$;

create or replace function public.get_internal_billing_profiles()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_can_bank boolean := coalesce(private.current_role() = 'admin', false);
  v_holders jsonb := '{}'::jsonb;
  v_supplies jsonb := '{}'::jsonb;
  v_legacy_clients jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not private.is_internal_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_object_agg(
      d.holder_id::text,
      jsonb_build_object('email', d.email, 'phone', d.phone, 'bank_account', case when v_can_bank then d.bank_account else null end)
    ),
    '{}'::jsonb
  )
  into v_holders
  from private.holder_contact_details d;

  select coalesce(
    jsonb_object_agg(
      d.supply_id::text,
      jsonb_build_object('email', d.email, 'phone', d.phone, 'bank_account', case when v_can_bank then d.bank_account else null end)
    ),
    '{}'::jsonb
  )
  into v_supplies
  from private.supply_contact_overrides d;

  select coalesce(
    jsonb_object_agg(
      d.client_id::text,
      jsonb_build_object('email', d.email, 'phone', d.phone, 'bank_account', case when v_can_bank then d.bank_account else null end)
    ),
    '{}'::jsonb
  )
  into v_legacy_clients
  from private.client_contact_details d;

  return jsonb_build_object(
    'holders', v_holders,
    'supplies', v_supplies,
    'legacy_clients', v_legacy_clients
  );
end;
$function$;

create or replace function public.set_internal_client_contacts(
  p_client_id uuid,
  p_email text,
  p_phone text,
  p_bank_account text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_can_bank boolean := coalesce(private.current_role() = 'admin', false);
  v_email text := nullif(trim(coalesce(p_email, '')), '');
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_bank text := nullif(trim(coalesce(p_bank_account, '')), '');
  v_exists boolean := false;
begin
  if auth.uid() is null or not private.is_internal_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if not v_can_bank and v_bank is not null then
    raise exception 'banking_admin_required' using errcode = '42501';
  end if;

  if p_client_id is null then
    return jsonb_build_object('ok', false, 'reason', 'client_id_required');
  end if;

  select exists(select 1 from public.clients c where c.id = p_client_id) into v_exists;
  if not v_exists then
    return jsonb_build_object('ok', false, 'reason', 'client_not_found');
  end if;

  if v_email is not null and (
    char_length(v_email) > 320 or position('@' in v_email) <= 1 or v_email ~ '[[:space:]]'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_email');
  end if;
  if v_phone is not null and char_length(v_phone) > 64 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_phone');
  end if;
  if v_bank is not null and char_length(v_bank) > 64 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_bank_account');
  end if;

  if v_can_bank and v_email is null and v_phone is null and v_bank is null then
    delete from private.client_contact_details where client_id = p_client_id;
  else
    insert into private.client_contact_details(client_id,email,phone,bank_account,updated_at,updated_by)
    values (p_client_id,v_email,v_phone,v_bank,now(),auth.uid())
    on conflict (client_id) do update
    set email=excluded.email,
        phone=excluded.phone,
        bank_account=case when v_can_bank then excluded.bank_account else client_contact_details.bank_account end,
        updated_at=now(),
        updated_by=auth.uid();
  end if;

  insert into public.audit_log(actor_user_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    'client_contact_details_updated',
    'client',
    p_client_id,
    jsonb_build_object(
      'has_email', v_email is not null,
      'has_phone', v_phone is not null,
      'has_bank_account', v_bank is not null,
      'source', 'client_editor'
    )
  );

  return jsonb_build_object('ok', true, 'client_id', p_client_id);
end;
$function$;

create or replace function public.set_internal_supply_contact_overrides(
  p_supply_id uuid,
  p_email text,
  p_phone text,
  p_bank_account text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_can_bank boolean := coalesce(private.current_role() = 'admin', false);
  v_user uuid := auth.uid();
  v_email text := nullif(trim(coalesce(p_email,'')), '');
  v_phone text := nullif(trim(coalesce(p_phone,'')), '');
  v_bank text := nullif(trim(coalesce(p_bank_account,'')), '');
begin
  if v_user is null or not private.is_internal_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if not v_can_bank and v_bank is not null then
    raise exception 'banking_admin_required' using errcode = '42501';
  end if;

  if p_supply_id is null or not exists (
    select 1 from public.supplies where id=p_supply_id
  ) then
    return jsonb_build_object('ok', false, 'reason', 'supply_not_found');
  end if;

  if v_email is not null and (
    char_length(v_email) > 320
    or position('@' in v_email) <= 1
    or v_email ~ '[[:space:]]'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_email');
  end if;
  if v_phone is not null and char_length(v_phone) > 64 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_phone');
  end if;
  if v_bank is not null and char_length(v_bank) > 64 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_bank_account');
  end if;

  if v_can_bank and v_email is null and v_phone is null and v_bank is null then
    delete from private.supply_contact_overrides where supply_id=p_supply_id;
  else
    insert into private.supply_contact_overrides(
      supply_id,email,phone,bank_account,updated_at,updated_by
    )
    values (
      p_supply_id,v_email,v_phone,v_bank,now(),v_user
    )
    on conflict(supply_id) do update
    set email=excluded.email,
        phone=excluded.phone,
        bank_account=case when v_can_bank then excluded.bank_account else supply_contact_overrides.bank_account end,
        updated_at=now(),
        updated_by=v_user;
  end if;

  insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
  values (
    v_user,
    'supply_contact_overrides_updated',
    'supply',
    p_supply_id,
    jsonb_build_object(
      'has_email_override', v_email is not null,
      'has_phone_override', v_phone is not null,
      'has_bank_account_override', v_bank is not null,
      'source', 'supply_editor'
    )
  );

  return jsonb_build_object(
    'ok', true,
    'supply_id', p_supply_id,
    'has_email_override', v_email is not null,
    'has_phone_override', v_phone is not null,
    'has_bank_account_override', v_bank is not null
  );
end;
$function$;

notify pgrst, 'reload schema';
