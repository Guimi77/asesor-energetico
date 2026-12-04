-- When a validated invoice is reimported, its header may remain unchanged
-- while completeness, source or detail metadata is updated.
-- Recompute the commercial retailer after ALL invoice updates, not only
-- updates to header columns. The shared function takes the latest validated,
-- non-superseded invoice and respects manually fixed retailers.
drop trigger if exists trg_invoices_refresh_supply_retailer on public.invoices;
create trigger trg_invoices_refresh_supply_retailer
after insert or update on public.invoices
for each row
execute function private.refresh_supply_retailer_from_invoice();

-- Repair only missing automatic retailer values, using the latest valid
-- invoice for each supply. Never touch manually fixed retailers, archived
-- supplies, other commercial brands or original legal invoice issuer.
with latest as (
  select distinct on (i.supply_id)
    i.supply_id,i.id as invoice_id,i.retailer,i.billing_end
  from public.invoices i
  where i.validation_status='valid'
    and i.superseded_by is null
    and nullif(btrim(coalesce(i.retailer,'')),'') is not null
    and i.billing_end is not null
  order by i.supply_id,i.billing_end desc,i.issue_date desc nulls last,
    i.created_at desc,i.id desc
), corrected as (
  update public.supplies s
    set current_retailer='ENERGIA BT',updated_at=now()
  from latest i
  where s.id=i.supply_id
    and s.current_retailer is null
    and s.manual_retailer is null
    and s.status <> 'archived'
    and private.commercial_retailer_name(i.retailer)='ENERGIA BT'
    and i.retailer<>'ENERGIA BT'
  returning s.id,i.invoice_id,i.retailer as original_issuer,i.billing_end
)
insert into public.audit_log(actor_user_id,action,entity_type,entity_id,details)
select null,'supply_retailer_ebt_reimport_reconciled','supply',c.id,
  jsonb_build_object('retailer','ENERGIA BT',
    'source_retailer',c.original_issuer,
    'invoice_id',c.invoice_id,
    'billing_end',c.billing_end,
    'origin','reimport_trigger_fix')
from corrected c;
