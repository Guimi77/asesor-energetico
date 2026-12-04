-- Energía BT is the commercial brand used for invoices issued by
-- Servicios Energéticos Avanzados, S.L. Preserve invoices.retailer verbatim.
-- Only this specific, exact legal name (with optional legal suffix) is aliased.
create or replace function private.commercial_retailer_name(p_name text)
returns text language sql immutable
set search_path = pg_catalog, pg_temp
as $$
  select case when btrim(regexp_replace(
    trim(translate(upper(coalesce(p_name,'')),
      'ÁÉÍÓÚÜÀÈÌÒÙÄËÏÖÜÑ', 'AEIOUUAEIOUAEIOUN')),
    '[^A-Z0-9]+',' ','g')) ~ '^SERVICIOS ENERGETICOS AVANZADOS(( S L| SL)( U)?)?$'
  then 'ENERGIA BT' else p_name end
$$;

create or replace function private.refresh_supply_retailer_from_invoice()
returns trigger language plpgsql
set search_path = public, private, pg_temp
as $$
declare
  v_supply public.supplies%rowtype;
  v_latest public.invoices%rowtype;
  v_brand text;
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

  if not found then return new; end if;
  v_brand := private.commercial_retailer_name(v_latest.retailer);
  if v_supply.current_retailer is not distinct from v_brand then
    return new;
  end if;

  update public.supplies set current_retailer=v_brand,updated_at=now()
  where id=v_supply.id and manual_retailer is null;

  insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
  values(auth.uid(),'supply_retailer_from_validated_invoice','supply',v_supply.id,
    jsonb_build_object('previous_retailer',v_supply.current_retailer,
      'retailer',v_brand,'source_retailer',v_latest.retailer,
      'invoice_id',v_latest.id,'billing_end',v_latest.billing_end,
      'triggering_invoice_id',new.id));
  return new;
end;
$$;

-- Conservative one-time reconciliation: only supplies with no manual lock
-- and no current retailer, using their LATEST valid non-superseded invoice.
-- A later invoice from a different retailer never gets overridden.
with newest as (
  select distinct on (i.supply_id) i.supply_id,i.id,i.retailer,i.billing_end
  from public.invoices i
  where i.validation_status='valid'
    and i.superseded_by is null
    and nullif(btrim(coalesce(i.retailer,'')),'') is not null
    and i.billing_end is not null
  order by i.supply_id, i.billing_end desc, i.issue_date desc nulls last,
           i.created_at desc,i.id desc
), changed as (
  update public.supplies s
    set current_retailer='ENERGIA BT',updated_at=now()
  from newest i
  where s.id=i.supply_id
    and s.current_retailer is null and s.manual_retailer is null
    and s.status <> 'archived'
    and private.commercial_retailer_name(i.retailer)='ENERGIA BT'
    and i.retailer <> 'ENERGIA BT'
  returning s.id,i.id as invoice_id,i.retailer as source_retailer,i.billing_end
)
insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
select null,'supply_retailer_brand_reconciled','supply',c.id,
  jsonb_build_object('retailer','ENERGIA BT',
    'source_retailer',c.source_retailer,
    'invoice_id',c.invoice_id,'billing_end',c.billing_end,
    'origin','brand_alias_migration')
from changed c;
