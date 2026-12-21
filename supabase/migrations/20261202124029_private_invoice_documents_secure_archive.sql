-- PRIVATE ARCHIVE OF ORIGINAL INVOICES. Do not expose this bucket publicly.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('invoice-originals', 'invoice-originals', false, 20971520, array['application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = 20971520,
    allowed_mime_types = array['application/pdf'];

create table if not exists public.invoice_documents (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete restrict,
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

-- Each PDF keeps the client entitlement as a snapshot at upload time.
-- Reassigning the CUPS/supply later MUST NOT grant the new customer access
-- to originals issued to a previous holder. RLS uses this frozen client_id.
-- A client may never forge document metadata. The binary must already exist
-- and the authenticated user must actually own the Storage upload.
create or replace function private.assert_invoice_document_uploaded()
returns trigger language plpgsql security definer set search_path = ''
as $pr179$
declare
  v_client_id uuid;
  v_source_tax text;
  v_holder_tax text;
begin
  select h.client_id,i.source_holder_tax_id,h.tax_id
    into v_client_id,v_source_tax,v_holder_tax
  from public.invoices i
  join public.supplies s on s.id=i.supply_id
  join public.holders h on h.id=s.holder_id
  where i.id=new.invoice_id and i.superseded_by is null;
  if v_client_id is null or not private.can_access_client(v_client_id) then
    raise exception 'document client identity not authorized' using errcode = '42501';
  end if;
  -- A historical invoice for a different named tax holder may not silently
  -- inherit the supply's CURRENT client entitlement.
  v_source_tax := regexp_replace(upper(coalesce(v_source_tax,'')),'[^A-Z0-9]','','g');
  v_holder_tax := regexp_replace(upper(coalesce(v_holder_tax,'')),'[^A-Z0-9]','','g');
  -- An optional ES prefix on Spanish NIF/CIF must not look like a holder change.
  if left(v_source_tax,2)='ES' and length(v_source_tax)=11 then
    v_source_tax := substring(v_source_tax from 3);
  end if;
  if left(v_holder_tax,2)='ES' and length(v_holder_tax)=11 then
    v_holder_tax := substring(v_holder_tax from 3);
  end if;
  if v_source_tax<>'' and v_holder_tax<>'' and v_source_tax<>v_holder_tax then
    raise exception 'invoice holder changed: review documentary access'
      using errcode = '42501';
  end if;
  if exists (select 1 from public.invoice_documents d
             where d.invoice_id=new.invoice_id and d.client_id<>v_client_id) then
    raise exception 'document owner cannot be transferred' using errcode = '42501';
  end if;
  -- Ignore any supplied client_id; it is assigned by the trusted server.
  new.client_id := v_client_id;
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
  private.can_access_client(client_id)
);

create policy invoice_documents_access_insert on public.invoice_documents
for insert to authenticated with check (
  uploaded_by = (select auth.uid())
  and private.can_access_client(client_id)
  and exists (
    select 1 from public.invoices i
    where i.id = invoice_id and i.superseded_by is null
      and client_id = private.client_id_for_supply(i.supply_id)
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
      and private.can_access_client(d.client_id)
  )
);


-- Transactional outbox: deletions from the existing administrative purge
-- can no longer be blocked by document FK restrictions or silently orphan PDFs.
-- NEVER DELETE storage.objects BY SQL IN PRODUCTION. Storage.remove() deletes
-- the physical object and its metadata; this queue permits safe retries.
create table if not exists private.invoice_document_gc_jobs (
  id bigint generated always as identity primary key,
  object_path text not null unique,
  invoice_id uuid not null,
  queued_at timestamptz not null default now(),
  requested_by uuid,
  completed_at timestamptz,
  completed_by uuid,
  attempts integer not null default 0,
  last_error text
);
create index if not exists invoice_document_gc_pending_idx
  on private.invoice_document_gc_jobs (queued_at, id) where completed_at is null;
alter table private.invoice_document_gc_jobs enable row level security;
revoke all on private.invoice_document_gc_jobs from public, anon, authenticated;

-- Capture all original files before an invoice is deleted, including any
-- upload whose document-metadata insert previously failed.
create or replace function private.enqueue_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $archive_gc$
begin
  insert into private.invoice_document_gc_jobs (object_path, invoice_id, requested_by)
  select path, old.id, (select auth.uid())
  from (
    select d.object_path as path from public.invoice_documents d where d.invoice_id = old.id
    union
    select o.name as path from storage.objects o
      where o.bucket_id = 'invoice-originals'
        and o.name like old.id::text || '/%'
  ) existing_paths
  on conflict (object_path) do nothing;
  return old;
end;
$archive_gc$;
revoke all on function private.enqueue_invoice_document_gc() from public, anon, authenticated;
create trigger archive_gc_before_invoice_delete
  before delete on public.invoices for each row
  execute function private.enqueue_invoice_document_gc();

-- Account for direct document deletion by a future privileged retention flow.
create or replace function private.enqueue_deleted_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $archive_gc$
begin
  insert into private.invoice_document_gc_jobs (object_path, invoice_id, requested_by)
  values (old.object_path, old.invoice_id, (select auth.uid()))
  on conflict (object_path) do nothing;
  return old;
end;
$archive_gc$;
revoke all on function private.enqueue_deleted_invoice_document_gc() from public, anon, authenticated;
create trigger archive_gc_before_document_delete
  before delete on public.invoice_documents for each row
  execute function private.enqueue_deleted_invoice_document_gc();

-- Only an active administrator can access an object queued for physical removal.
create or replace function private.can_cleanup_invoice_object(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $archive_gc$
  select (select auth.uid()) is not null
     and private.current_role() = 'admin'
     and exists (
       select 1 from private.invoice_document_gc_jobs g
       where g.object_path = p_path and g.completed_at is null
     )
$archive_gc$;
revoke all on function private.can_cleanup_invoice_object(text) from public, anon, authenticated;
grant execute on function private.can_cleanup_invoice_object(text) to authenticated;

-- No direct SELECT of the private queue, and no secret service-role key in the browser.
create or replace function public.admin_pending_invoice_file_deletions(p_limit integer default 50)
returns table(object_path text) language plpgsql security definer set search_path = ''
as $archive_gc$
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
    select g.object_path
    from private.invoice_document_gc_jobs g
    where g.completed_at is null
    order by g.queued_at, g.id
    limit least(greatest(coalesce(p_limit, 50),1), 100);
end;
$archive_gc$;
revoke all on function public.admin_pending_invoice_file_deletions(integer) from public, anon, authenticated;
grant execute on function public.admin_pending_invoice_file_deletions(integer) to authenticated;

-- Acknowledgement is only possible AFTER Storage API removed the object.
create or replace function public.admin_confirm_invoice_file_deletion(p_object_path text)
returns jsonb language plpgsql security definer set search_path = ''
as $archive_gc$
declare
  v_done bigint;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if exists (
    select 1 from storage.objects o
    where o.bucket_id = 'invoice-originals' and o.name = p_object_path
  ) then
    return jsonb_build_object('ok',false,'reason','object_still_present');
  end if;
  update private.invoice_document_gc_jobs g
    set completed_at = now(), completed_by = (select auth.uid()),
        attempts = attempts + 1, last_error = null
    where g.object_path = p_object_path and g.completed_at is null
    returning g.id into v_done;
  return jsonb_build_object('ok',true,'mode',case when v_done is null then 'already_done' else 'deleted' end);
end;
$archive_gc$;
revoke all on function public.admin_confirm_invoice_file_deletion(text) from public, anon, authenticated;
grant execute on function public.admin_confirm_invoice_file_deletion(text) to authenticated;

create or replace function public.admin_note_invoice_file_deletion_failure(
  p_object_path text, p_error text default 'storage_error')
returns jsonb language plpgsql security definer set search_path = ''
as $archive_gc$
declare
  v_count int;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  update private.invoice_document_gc_jobs g
     set attempts = attempts + 1,
         last_error = left(coalesce(p_error,'storage_error'), 240)
     where g.object_path = p_object_path and g.completed_at is null;
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok',true,'pending',v_count);
end;
$archive_gc$;
revoke all on function public.admin_note_invoice_file_deletion_failure(text,text) from public, anon, authenticated;
grant execute on function public.admin_note_invoice_file_deletion_failure(text,text) to authenticated;

-- SELECT is needed for some Storage API deletion flows. Allow only administrators
-- on queued objects. Unlinked objects are NEVER downloadable by ordinary clients.
create policy invoice_originals_gc_select on storage.objects
for select to authenticated using (
  bucket_id = 'invoice-originals' and private.can_cleanup_invoice_object(name)
);
create policy invoice_originals_gc_delete on storage.objects
for delete to authenticated using (
  bucket_id = 'invoice-originals' and private.can_cleanup_invoice_object(name)
);
