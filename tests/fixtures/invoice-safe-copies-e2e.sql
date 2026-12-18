-- Add the production historical fields required by phase 2; phase 1 is unchanged.
alter table public.invoices
  add column issue_date date, add column billing_days integer, add column tariff text,
  add column consumption_kwh numeric, add column total_eur numeric,
  add column energy_cost_eur numeric, add column power_cost_eur numeric,
  add column excess_cost_eur numeric, add column reactive_cost_eur numeric,
  add column compensation_eur numeric, add column social_bonus_eur numeric,
  add column meter_rental_eur numeric, add column distributor_charges_eur numeric,
  add column other_cost_eur numeric, add column electricity_tax_eur numeric,
  add column vat_eur numeric, add column igic_eur numeric;
alter table public.invoice_energy_periods
  add column period smallint, add column unit_price_eur_kwh numeric, add column energy_cost_eur numeric;
alter table public.invoice_power_periods
  add column period smallint, add column contracted_kw numeric, add column unit_price_eur_kw_day numeric,
  add column billed_power_eur numeric;
