-- Original files may contain IBAN, images, annotations, attachments or banking metadata.
-- Non-admin views receive only the separately allowlisted historical data below.
create policy invoice_originals_admin_download_only on storage.objects
as restrictive for select to authenticated using (
  bucket_id is distinct from 'invoice-originals' or
  (select private.current_role()) = 'admin'
);
-- Existing upload, metadata verification and duplicate-recovery grants remain intact.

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
  if (select auth.uid()) is null or (select private.current_role()) is distinct from 'admin' then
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

-- No original bytes, file names, raw parser data, fiscal ID or bank fields leave this function.
create function public.list_invoice_period_safe_copies(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $safe_invoice$
declare
  target public.invoices%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select * into target from public.invoices where id=p_invoice_id and superseded_by is null;
  if target.id is null or target.billing_start is null or target.billing_end is null or
     not coalesce(private.can_access_client(private.client_id_for_supply(target.supply_id)),false) then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'number',case when i.invoice_number ~ '^[A-Za-z0-9][A-Za-z0-9./-]{0,17}$'
         and length(regexp_replace(i.invoice_number,'[^0-9]','','g'))<=16 then i.invoice_number end,
      'from',i.billing_start,'until',i.billing_end,'issued',i.issue_date,'days',i.billing_days,
      'tariff',case when i.tariff in ('2.0TD','3.0TD','3.0TDVE','6.1TD','6.2TD','6.3TD','6.4TD') then i.tariff end,
      'consumption',i.consumption_kwh,'total',i.total_eur,'rectified',i.superseded_by is not null,
      'energy',i.energy_cost_eur,'power',i.power_cost_eur,'excess',i.excess_cost_eur,
      'reactive',i.reactive_cost_eur,'compensation',i.compensation_eur,'social',i.social_bonus_eur,
      'rental',i.meter_rental_eur,'rights',i.distributor_charges_eur,'other',i.other_cost_eur,
      'electricityTax',i.electricity_tax_eur,'vat',i.vat_eur,'igic',i.igic_eur,
      'energyPeriods',coalesce((select jsonb_agg(jsonb_build_array(e.period,e.consumption_kwh,e.unit_price_eur_kwh,e.energy_cost_eur) order by e.period)
        from public.invoice_energy_periods e where e.invoice_id=i.id and e.period between 1 and 6),'[]'::jsonb),
      'powerPeriods',coalesce((select jsonb_agg(jsonb_build_array(p.period,p.contracted_kw,p.unit_price_eur_kw_day,p.billed_power_eur) order by p.period)
        from public.invoice_power_periods p where p.invoice_id=i.id and p.period between 1 and 6),'[]'::jsonb)
    ) order by (i.id<>target.id),i.issue_date,i.id)
    from public.invoices i
    where i.supply_id=target.supply_id and i.billing_start=target.billing_start and i.billing_end=target.billing_end
      and (
        exists(select 1 from public.invoice_documents d where d.invoice_id=i.id and private.can_access_client(d.client_id))
        or (i.id=target.id and not exists(select 1 from public.invoice_documents d where d.invoice_id=i.id))
      )
  ),'[]'::jsonb);
end;
$safe_invoice$;
revoke all on function public.list_invoice_period_safe_copies(uuid) from public,anon,authenticated;
grant execute on function public.list_invoice_period_safe_copies(uuid) to authenticated;
notify pgrst, 'reload schema';
