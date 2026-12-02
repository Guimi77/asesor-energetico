-- Return every original PDF attached to an invoice billing period, including
-- rectified invoices which the normal invoices SELECT policy intentionally hides.
-- Auth and immutable document ownership are always checked inside this function.
create or replace function public.list_invoice_period_documents(p_invoice_id uuid)
returns table (
  id uuid,
  invoice_id uuid,
  object_path text,
  original_filename text,
  invoice_number text,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $private_period_docs$
declare
  v_supply_id uuid;
  v_start date;
  v_end date;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select i.supply_id,i.billing_start,i.billing_end
    into v_supply_id,v_start,v_end
  from public.invoices i
  where i.id=p_invoice_id and i.superseded_by is null;
  -- Same authorization check as the history view. Never trust a CUPS, a name,
  -- a period string or a user-controlled account ID as the access credential.
  if v_supply_id is null or v_start is null or v_end is null or
     not coalesce(private.can_access_client(private.client_id_for_supply(v_supply_id)),false) then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  return query
    select d.id,d.invoice_id,d.object_path,d.original_filename,
           i.invoice_number,d.created_at
    from public.invoices i
    join public.invoice_documents d on d.invoice_id=i.id
    where i.supply_id=v_supply_id
      and i.billing_start=v_start
      and i.billing_end=v_end
      and private.can_access_client(d.client_id)
    order by i.invoice_number,d.created_at,d.id;
end;
$private_period_docs$;
revoke all on function public.list_invoice_period_documents(uuid)
  from public, anon, authenticated;
grant execute on function public.list_invoice_period_documents(uuid)
  to authenticated;
