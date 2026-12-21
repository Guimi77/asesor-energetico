-- Restore automatic retailer detection after an explicit editor clear.
-- Only this guarded RPC can release a manual lock. Existing invoice rows stay unchanged.
create or replace function private.enforce_manual_supply_retailer()
returns trigger language plpgsql
set search_path = public, private, pg_temp
as $$
begin
  if old.manual_retailer is not null and new.manual_retailer is null
     and coalesce(current_setting('ibt.allow_manual_retailer_clear', true), '') <> 'yes' then
    new.manual_retailer := old.manual_retailer;
  end if;
  if new.manual_retailer is not null then
    new.current_retailer := new.manual_retailer;
  end if;
  return new;
end;
$$;

create or replace function public.clear_supply_retailer_manual(p_cups text)
returns jsonb language plpgsql security definer
set search_path = public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_key text := left(upper(regexp_replace(coalesce(p_cups,''),'[^A-Za-z0-9]','','g')),20);
  v_supply public.supplies%rowtype;
  v_count int;
begin
  if v_user is null or not private.is_internal_user() then
    return jsonb_build_object('ok',false,'reason','not_authorized');
  end if;
  if length(v_key) <> 20 or left(v_key,2) <> 'ES' then
    return jsonb_build_object('ok',false,'reason','invalid_cups');
  end if;

  select count(*) into v_count from public.supplies
  where left(cups_key,20)=v_key and status <> 'archived';
  if v_count <> 1 then
    return jsonb_build_object('ok',false,'reason',case when v_count=0 then 'supply_not_found' else 'ambiguous_cups' end);
  end if;
  select * into v_supply from public.supplies
  where left(cups_key,20)=v_key and status <> 'archived'
  for update;

  if v_supply.manual_retailer is null and v_supply.current_retailer is null then
    return jsonb_build_object('ok',true,'mode','unchanged','cups',v_key);
  end if;

  perform set_config('ibt.allow_manual_retailer_clear','yes',true);
  update public.supplies
     set manual_retailer=null, current_retailer=null,
         manual_retailer_at=null, manual_retailer_by=null, updated_at=now()
   where id=v_supply.id;
  perform set_config('ibt.allow_manual_retailer_clear','no',true);

  insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
  values(v_user,'supply_retailer_auto_restored','supply',v_supply.id,
    jsonb_build_object('cups',v_key,
      'previous_current_retailer',v_supply.current_retailer,
      'previous_manual_retailer',v_supply.manual_retailer,
      'source','master_editor','next_source','new_validated_invoice'));
  return jsonb_build_object('ok',true,'mode','cleared','cups',v_key);
end;
$$;
revoke all on function public.clear_supply_retailer_manual(text) from public, anon;
grant execute on function public.clear_supply_retailer_manual(text) to authenticated;

-- The latest accepted, non-superseded invoice defines the automatic retailer
-- only after a NEW invoice write; old invoices are not rewritten or deleted.
create or replace function private.refresh_supply_retailer_from_invoice()
returns trigger language plpgsql
set search_path = public, private, pg_temp
as $$
declare
  v_supply public.supplies%rowtype;
  v_latest public.invoices%rowtype;
begin
  select * into v_supply from public.supplies
  where id=new.supply_id for update;
  if not found or v_supply.manual_retailer is not null
     or v_supply.status='archived' then
    return new;
  end if;

  select * into v_latest from public.invoices i
  where i.supply_id=new.supply_id
    and i.validation_status='valid'
    and i.superseded_by is null
    and nullif(btrim(coalesce(i.retailer,'')),'') is not null
    and i.billing_end is not null
  order by i.billing_end desc, i.issue_date desc nulls last,
           i.created_at desc, i.id desc
  limit 1;

  if not found or v_supply.current_retailer is not distinct from v_latest.retailer then
    return new;
  end if;

  update public.supplies set current_retailer=v_latest.retailer,updated_at=now()
  where id=v_supply.id and manual_retailer is null;

  insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
  values(auth.uid(),'supply_retailer_from_validated_invoice','supply',v_supply.id,
    jsonb_build_object('previous_retailer',v_supply.current_retailer,
      'retailer',v_latest.retailer,'invoice_id',v_latest.id,
      'billing_end',v_latest.billing_end,
      'triggering_invoice_id',new.id));
  return new;
end;
$$;

drop trigger if exists trg_invoices_refresh_supply_retailer on public.invoices;
create trigger trg_invoices_refresh_supply_retailer
after insert or update of retailer, validation_status, billing_end, issue_date, superseded_by
on public.invoices for each row
execute function private.refresh_supply_retailer_from_invoice();
