-- PRIVATE ARCHIVE OF ORIGINAL INVOICES. Do not expose this bucket publicly.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('invoice-originals', 'invoice-originals', false, 20971520, array['application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = 20971520,
    allowed_mime_types = array['application/pdf'];

create table if not exists public.invoice_documents (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  object_path text not null unique,
  original_filename text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  content_type text not null default 'application/pdf'
    check (content_type = 'application/pdf'),
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (invoice_id, sha256),
  check (object_path = invoice_id::text || '/' || sha256 || '.pdf'),
  check (length(original_filename) between 1 and 255)
);
create index if not exists invoice_documents_invoice_idx
  on public.invoice_documents (invoice_id, created_at desc);

alter table public.invoice_documents enable row level security;
revoke all on public.invoice_documents from anon, authenticated;
grant select, insert on public.invoice_documents to authenticated;

-- Security-definer is required here ONLY to preserve access to a document
-- after its invoice has been superseded (invoices RLS hides old invoice rows).
-- It still verifies actual client entitlement from auth.uid() on every call.
create or replace function private.can_access_invoice_document(p_invoice_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $pr179$
  select (select auth.uid()) is not null and exists (
    select 1 from public.invoices i
    where i.id = p_invoice_id
      and private.can_access_client(private.client_id_for_supply(i.supply_id))
  )
$pr179$;
revoke all on function private.can_access_invoice_document(uuid) from public, anon, authenticated;
grant execute on function private.can_access_invoice_document(uuid) to authenticated;

-- A client may never forge document metadata. The binary must already exist
-- and the authenticated user must actually own the Storage upload.
create or replace function private.assert_invoice_document_uploaded()
returns trigger language plpgsql security definer set search_path = ''
as $pr179$
begin
  if (select auth.uid()) is null or new.uploaded_by is distinct from (select auth.uid()) then
    raise exception 'document uploader not authorized' using errcode = '42501';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'invoice-originals'
      and o.name = new.object_path
      and (o.owner = (select auth.uid()) or o.owner_id = (select auth.uid())::text)
      and (o.metadata->>'mimetype') = new.content_type
      and (o.metadata->>'size') ~ '^[0-9]+$'
      and (o.metadata->>'size')::bigint = new.size_bytes
  ) then
    raise exception 'PDF missing or not owned by uploader' using errcode = '42501';
  end if;
  return new;
end;
$pr179$;
revoke all on function private.assert_invoice_document_uploaded() from public, anon, authenticated;
create trigger invoice_documents_upload_verification
  before insert on public.invoice_documents
  for each row execute function private.assert_invoice_document_uploaded();

create policy invoice_documents_access_select on public.invoice_documents
for select to authenticated using (
  private.can_access_invoice_document(invoice_id)
);

create policy invoice_documents_access_insert on public.invoice_documents
for insert to authenticated with check (
  uploaded_by = (select auth.uid())
  and exists (
    select 1 from public.invoices i
    where i.id = invoice_id and i.superseded_by is null
      and private.can_access_client(private.client_id_for_supply(i.supply_id))
  )
);

-- No UPDATE or DELETE policies. No public object URL.
create policy invoice_originals_insert on storage.objects
for insert to authenticated with check (
  bucket_id = 'invoice-originals'
  and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{64}\.pdf$'
  and exists (
    select 1 from public.invoices i
    where i.id = split_part(name, '/', 1)::uuid
      and i.superseded_by is null
      and private.can_access_client(private.client_id_for_supply(i.supply_id))
  )
);

create policy invoice_originals_select on storage.objects
for select to authenticated using (
  bucket_id = 'invoice-originals'
  and exists (
    select 1 from public.invoice_documents d
    where d.object_path = name
      and private.can_access_invoice_document(d.invoice_id)
  )
);
