-- Archivo privado e inmutable de facturas originales. Nunca publicar este bucket.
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

-- Compartir las mismas autorizaciones del suministro; no confiar en un CUPS de la UI.
create policy invoice_documents_access_select on public.invoice_documents
for select to authenticated using (
  exists (
    select 1 from public.invoices i
    where i.id = invoice_id
      and private.can_access_client(private.client_id_for_supply(i.supply_id))
  )
);

-- Los metadatos los escribe el usuario real, nunca se permite modificar su propietario.
create policy invoice_documents_access_insert on public.invoice_documents
for insert to authenticated with check (
  uploaded_by = (select auth.uid())
  and exists (
    select 1 from public.invoices i
    where i.id = invoice_id and i.superseded_by is null
      and private.can_access_client(private.client_id_for_supply(i.supply_id))
  )
);

-- Subida inicial únicamente. No UPSERT, UPDATE ni DELETE desde el navegador.
-- El primer segmento de la ruta es el UUID de factura.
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
-- Un objeto solo puede descargarse si ya está asociado a un registro autorizado.
create policy invoice_originals_select on storage.objects
for select to authenticated using (
  bucket_id = 'invoice-originals'
  and exists (
    select 1 from public.invoice_documents d
    join public.invoices i on i.id = d.invoice_id
    where d.object_path = name
      and private.can_access_client(private.client_id_for_supply(i.supply_id))
  )
);
