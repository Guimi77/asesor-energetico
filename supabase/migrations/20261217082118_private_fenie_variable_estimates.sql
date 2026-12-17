-- Private evidence metadata. No prices or commission figures are seeded here.
create table public.fenie_variable_commission_estimates (
  product text not null check (length(product) between 1 and 150),
  valid_from date not null,
  valid_until date not null check (valid_until >= valid_from),
  rate_min numeric(15,8) not null check (rate_min between 0 and 10000),
  rate_max numeric(15,8) not null check (rate_max between rate_min and 10000),
  evidence_kind text not null check (evidence_kind in ('product', 'product_range', 'family_range')),
  source_label text not null check (length(source_label) between 1 and 160),
  primary key (product, valid_from),
  check (evidence_kind <> 'product' or rate_min = rate_max)
);
alter table public.fenie_variable_commission_estimates enable row level security;
revoke all on public.fenie_variable_commission_estimates from public, anon, authenticated;
grant select on public.fenie_variable_commission_estimates to authenticated;
create policy fenie_variable_estimate_internal on public.fenie_variable_commission_estimates
  for select to authenticated using ((select private.current_role()) in ('admin','staff'));
