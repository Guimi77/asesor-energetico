-- Supabase-local-only fixture. All accounts, CUPS and invoices are synthetic.
-- Run against an ephemeral Supabase CLI stack, NEVER production.
create schema if not exists private;

create table public.profiles (
  id uuid primary key references auth.users(id),
  role text not null check (role in ('admin','staff','client')),
  active boolean not null default true
);
create table public.clients (id uuid primary key, status text not null default 'active');
create table public.client_users (user_id uuid not null, client_id uuid not null);
create table public.holders (
  id uuid primary key, client_id uuid not null, tax_id text, status text not null default 'active'
);
create table public.supplies (
  id uuid primary key, holder_id uuid not null, status text not null default 'active'
);
create table public.invoices (
  id uuid primary key,
  supply_id uuid not null,
  invoice_number text not null,
  billing_start date not null,
  billing_end date not null,
  source_holder_tax_id text,
  superseded_by uuid,
  updated_at timestamptz not null default now()
);


-- Minimum synthetic dependency graph required by administrative one-invoice
-- deletion. Production already has these relations and retains richer fields.
create table private.history_change_reviews (
  id uuid primary key default gen_random_uuid(),
  previous_invoice_id uuid references public.invoices(id) on delete restrict,
  current_invoice_id uuid references public.invoices(id) on delete restrict
);
create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references public.invoices(id) on delete set null
);
create table public.recommendations (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references public.invoices(id) on delete set null
);
create table public.invoice_energy_periods (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references public.invoices(id) on delete cascade,
  consumption_kwh numeric not null default 0
);
create table public.invoice_power_periods (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);
create table public.invoice_maximeters (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);
create table public.invoice_excesses (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);
create table public.invoice_reactive (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);
create table public.invoice_compensation_periods (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);
create table public.invoice_adjustments (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);
create table public.invoice_distributor_rights (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);
create table public.invoice_tax_lines (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);
create table public.invoice_pricing_assessments (
  id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id) on delete cascade
);


create function private.current_role() returns text
language sql stable security definer set search_path = ''
as $local$
 select role from public.profiles
 where id=(select auth.uid()) and active is true
$local$;
create function private.is_internal_user() returns boolean
language sql stable security definer set search_path = ''
as $local$
 select coalesce(private.current_role() in ('admin','staff'), false)
$local$;
create function private.client_id_for_supply(target_supply uuid) returns uuid
language sql stable security definer set search_path = ''
as $local$
 select h.client_id
 from public.supplies s
 join public.holders h on h.id=s.holder_id
 join public.clients c on c.id=h.client_id
 where s.id=target_supply
 and (private.is_internal_user() or (
   s.status='active' and h.status='active' and c.status='active'
 ))
$local$;
create function private.can_access_client(target_client uuid) returns boolean
language sql stable security definer set search_path = ''
as $local$
 select private.is_internal_user() or exists (
   select 1 from public.client_users cu
   join public.profiles p on p.id=cu.user_id
   join public.clients c on c.id=cu.client_id
   where cu.user_id=(select auth.uid())
     and cu.client_id=target_client and p.active is true
     and p.role='client' and c.status='active'
 )
$local$;
revoke all on function private.current_role() from public, anon, authenticated;
revoke all on function private.is_internal_user() from public, anon, authenticated;
revoke all on function private.client_id_for_supply(uuid) from public, anon, authenticated;
revoke all on function private.can_access_client(uuid) from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.current_role() to authenticated;
grant execute on function private.is_internal_user() to authenticated;
grant execute on function private.client_id_for_supply(uuid) to authenticated;
grant execute on function private.can_access_client(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.client_users enable row level security;
alter table public.holders enable row level security;
alter table public.supplies enable row level security;
alter table public.invoices enable row level security;
create policy invoices_client_access on public.invoices
for select to authenticated using (
 private.can_access_client(private.client_id_for_supply(supply_id))
);
create policy invoices_current_only on public.invoices
as restrictive for select to authenticated using (superseded_by is null);

-- Reproduce the historical risky direct DELETE grant. The migration MUST
-- remove it before the tests exercise the guarded admin-only RPC.
create policy invoices_internal_delete on public.invoices
for delete to authenticated using (private.is_internal_user());
grant delete on public.invoices to anon, authenticated;
create policy supplies_client_access on public.supplies
for select to authenticated using (
 private.can_access_client(private.client_id_for_supply(id))
);
grant select on public.invoices, public.supplies to authenticated;
notify pgrst, 'reload schema';
