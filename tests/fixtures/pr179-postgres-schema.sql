-- Synthetic PostgreSQL compatibility schema for zero-cost RLS integration checks.
-- This fixture has NO customer data and is NOT a copy of production.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;

create schema if not exists auth;
create schema if not exists private;
create schema if not exists storage;

create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable set search_path = ''
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table public.profiles (
  id uuid primary key references auth.users(id),
  role text not null,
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
  id uuid primary key, supply_id uuid not null, invoice_number text not null,
  source_holder_tax_id text,
  billing_start date not null default '2026-10-01',
  billing_end date not null default '2026-10-31',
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


create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text, name text,
  owner uuid, owner_id text, metadata jsonb,
  unique (bucket_id, name)
);

create function private.current_role() returns text
language sql stable security definer set search_path = ''
as $$
  select role from public.profiles
  where id = (select auth.uid()) and active is true
$$;

create function private.is_internal_user() returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.current_role() in ('admin','staff'), false) $$;

create function private.client_id_for_supply(target_supply uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select h.client_id
  from public.supplies s
  join public.holders h on h.id = s.holder_id
  join public.clients c on c.id = h.client_id
  where s.id = target_supply
    and (private.is_internal_user() or (
      s.status = 'active' and h.status = 'active' and c.status = 'active'
    ))
$$;

create function private.can_access_client(target_client uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_internal_user() or exists (
    select 1 from public.client_users cu
    join public.profiles p on p.id = cu.user_id
    join public.clients c on c.id = cu.client_id
    where cu.user_id = (select auth.uid())
      and cu.client_id = target_client
      and p.active is true and p.role = 'client'
      and c.status = 'active'
  )
$$;

alter table public.invoices enable row level security;
create policy invoices_client_access on public.invoices
for select to authenticated using (private.can_access_client(private.client_id_for_supply(supply_id)));
create policy invoices_current_only on public.invoices
as restrictive for select to authenticated using (superseded_by is null);

-- Reproduce the historical risky direct DELETE grant. The migration MUST
-- remove it before the tests exercise the guarded admin-only RPC.
create policy invoices_internal_delete on public.invoices
for delete to authenticated using (private.is_internal_user());
grant delete on public.invoices to anon, authenticated;
alter table storage.objects enable row level security;
grant usage on schema public, auth, private, storage to authenticated;
grant usage on schema public, auth, storage to anon;
grant usage on schema public to service_role;
grant select on public.invoices to authenticated;
grant select, insert, delete on storage.objects to authenticated; -- emulates the Storage API role grants

-- Synthetic fixtures for two isolated customer organizations and one internal admin.
insert into auth.users(id) values
 ('11111111-1111-4111-8111-111111111111'),
 ('22222222-2222-4222-8222-222222222222'),
 ('99999999-9999-4999-8999-999999999999');
insert into public.profiles(id,role) values
 ('11111111-1111-4111-8111-111111111111','client'),
 ('22222222-2222-4222-8222-222222222222','client'),
 ('99999999-9999-4999-8999-999999999999','admin');
insert into public.clients(id) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.client_users(user_id,client_id) values
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('22222222-2222-4222-8222-222222222222','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.holders(id,client_id) values
 ('aaaaaaaa-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('bbbbbbbb-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.supplies(id,holder_id) values
 ('aaaaaaaa-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001'),
 ('bbbbbbbb-0000-4000-8000-000000000002','bbbbbbbb-0000-4000-8000-000000000001');
insert into public.invoices(id,supply_id,invoice_number) values
 ('aaaaaaaa-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-000000000002','TEST-A-1'),
 ('aaaaaaaa-0000-4000-8000-000000000004','aaaaaaaa-0000-4000-8000-000000000002','TEST-A-2'),
 ('bbbbbbbb-0000-4000-8000-000000000003','bbbbbbbb-0000-4000-8000-000000000002','TEST-B-1');
