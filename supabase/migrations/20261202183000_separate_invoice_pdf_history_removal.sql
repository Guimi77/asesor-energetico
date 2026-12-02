-- Legacy invoice DELETE policy formerly allowed any internal user to erase
-- rows directly, and ON DELETE CASCADE could silently remove linked PDFs.
-- All individual removals must pass the audited SECURITY DEFINER RPC below;
-- the existing privileged supply/client purge RPCs still work as their owner.
drop policy if exists invoices_internal_delete on public.invoices;
revoke delete on public.invoices from public, anon, authenticated;

-- Two independent administrative operations:
-- 1) Remove one original PDF ONLY. Structured energy history remains unchanged.
-- 2) Remove one invoice's historical energy rows ONLY if no PDFs or linked
--    business records can be lost. All removed energy rows are privately audited.
-- Never use SQL DELETE against storage.objects: use Storage API outbox processing.

create table if not exists private.invoice_removal_audit (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('pdf_only','history_only')),
  invoice_id uuid not null,
  document_id uuid,
  actor_id uuid not null,
  reason text not null check (length(btrim(reason)) between 8 and 500),
  performed_at timestamptz not null default now(),
  snapshot jsonb not null
);
alter table private.invoice_removal_audit enable row level security;
revoke all on private.invoice_removal_audit from public, anon, authenticated;
create index if not exists invoice_removal_audit_invoice_idx
  on private.invoice_removal_audit (invoice_id, performed_at desc);

-- A verified independent encrypted export is required before an original
-- can be irreversibly removed. Backups are external, so the trusted local
-- backup verifier registers each specific hash+size ONLY after decrypting
-- and re-hashing the archive on an authorized workstation.
create table if not exists private.invoice_backup_receipts (
  object_path text not null,
  archive_sha256 text not null check (archive_sha256 ~ '^[0-9a-f]{64}
-- After the Storage API confirms cleanup, the original may be uploaded again.
create or replace function private.block_relink_pending_invoice_pdf()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  if exists (
    select 1 from private.invoice_document_gc_jobs g
    where g.object_path = new.object_path and g.completed_at is null
  ) then
    raise exception 'document_awaiting_physical_deletion' using errcode = '42501';
  end if;
  return new;
end;
$separate_delete$;
revoke all on function private.block_relink_pending_invoice_pdf() from public, anon, authenticated;
create trigger a_invoice_documents_relink_guard
  before insert on public.invoice_documents for each row
  execute function private.block_relink_pending_invoice_pdf();

-- Keep existing supply/client purge safe if an orphaned PDF was re-uploaded
-- under a path whose previous GC cycle was already completed.
create or replace function private.enqueue_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs (object_path,invoice_id,requested_by)
  select path,old.id,(select auth.uid())
  from (
    select d.object_path as path from public.invoice_documents d
      where d.invoice_id=old.id
    union
    select o.name as path from storage.objects o
      where o.bucket_id='invoice-originals' and o.name like old.id::text || '/%'
  ) existing_paths
  on conflict (object_path) do update
  set queued_at=now(), requested_by=excluded.requested_by,
      completed_at=null, completed_by=null, attempts=0, last_error=null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_invoice_document_gc() from public, anon, authenticated;

-- A previously completed path may be queued again after a later re-upload.
-- This does not erase the append-only per-action audit in private.invoice_removal_audit.
create or replace function private.enqueue_deleted_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs
      (object_path, invoice_id, requested_by)
  values (old.object_path, old.invoice_id, (select auth.uid()))
  on conflict (object_path) do update
  set queued_at = now(),
      requested_by = excluded.requested_by,
      completed_at = null, completed_by = null,
      attempts = 0, last_error = null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_deleted_invoice_document_gc() from public, anon, authenticated;

-- PDF removal is a single-document, admin-only operation.
-- It does NOT touch invoices or their period/detail rows.
create or replace function public.admin_remove_invoice_pdf_only_v1(
  p_invoice_id uuid, p_document_id uuid,
  p_confirm_filename text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_doc public.invoice_documents%rowtype;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_doc from public.invoice_documents d
  where d.id = p_document_id and d.invoice_id = p_invoice_id for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','document_not_found');
  end if;
  if v_doc.original_filename is distinct from p_confirm_filename then
    return jsonb_build_object('ok',false,'reason','confirmation_mismatch');
  end if;
  -- Fail closed: no receipt for the exact ORIGINAL hash and size, no deletion.
  -- This cannot be bypassed by UI confirmations or another customer's account.
  if not exists (
    select 1 from private.invoice_backup_receipts b
    where b.object_path=v_doc.object_path and b.sha256=v_doc.sha256
      and b.size_bytes=v_doc.size_bytes
      and b.verified_at >= now() - interval '30 days'
  ) then
    return jsonb_build_object('ok',false,'reason','verified_external_backup_required');
  end if;
  insert into private.invoice_removal_audit
    (kind,invoice_id,document_id,actor_id,reason,snapshot)
  values ('pdf_only',p_invoice_id,p_document_id,(select auth.uid()),
          btrim(p_reason),to_jsonb(v_doc));
  delete from public.invoice_documents d where d.id = p_document_id;
  return jsonb_build_object('ok',true,'mode','pdf_unlinked_cleanup_pending',
    'invoice_id',p_invoice_id,'document_id',p_document_id);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  to authenticated;

-- Preview guards one historic invoice, not a supply or a whole billing period.
-- The PDF count and Storage object count are distinct checks: orphaned objects
-- also block energy-history deletion until physically cleaned.
create or replace function public.admin_preview_invoice_history_removal_v1(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_documents bigint;
  v_objects bigint;
  v_pending bigint;
  v_reviews bigint;
  v_rectifications bigint;
  v_incidents bigint;
  v_recommendations bigint;
  v_blocks text[] := array[]::text[];
  v_signature text;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  select count(*) into v_documents from public.invoice_documents where invoice_id=p_invoice_id;
  select count(*) into v_objects from storage.objects
    where bucket_id='invoice-originals' and name like p_invoice_id::text || '/%';
  select count(*) into v_pending from private.invoice_document_gc_jobs
    where invoice_id=p_invoice_id and completed_at is null;
  select count(*) into v_reviews from private.history_change_reviews
    where previous_invoice_id=p_invoice_id or current_invoice_id=p_invoice_id;
  select count(*) into v_rectifications from public.invoices
    where superseded_by=p_invoice_id;
  select count(*) into v_incidents from public.incidents where invoice_id=p_invoice_id;
  select count(*) into v_recommendations from public.recommendations where invoice_id=p_invoice_id;
  if v_documents>0 or v_objects>0 or v_pending>0 then
    v_blocks := array_append(v_blocks,'pdf_documents_or_cleanup_pending');
  end if;
  if v_reviews>0 then v_blocks := array_append(v_blocks,'history_reviews_linked'); end if;
  if v_invoice.superseded_by is not null or v_rectifications>0 then
    v_blocks := array_append(v_blocks,'rectification_chain_linked');
  end if;
  if v_incidents>0 then v_blocks := array_append(v_blocks,'incidents_linked'); end if;
  if v_recommendations>0 then v_blocks := array_append(v_blocks,'recommendations_linked'); end if;
  v_signature := md5(concat_ws('|',v_invoice.id::text,v_invoice.invoice_number,
    v_invoice.supply_id::text,v_invoice.billing_start::text,v_invoice.billing_end::text,
    v_invoice.updated_at::text,v_documents,v_objects,v_pending,v_reviews,
    v_rectifications,v_incidents,v_recommendations,
    coalesce(v_invoice.superseded_by::text,'')));
  return jsonb_build_object(
    'ok',true,'invoice_id',v_invoice.id,'invoice_number',v_invoice.invoice_number,
    'billing_start',v_invoice.billing_start,'billing_end',v_invoice.billing_end,
    'can_delete',cardinality(v_blocks)=0,'blockers',to_jsonb(v_blocks),
    'document_count',v_documents,'object_count',v_objects,
    'review_count',v_reviews,'incident_count',v_incidents,
    'recommendation_count',v_recommendations,'rectification_count',v_rectifications,
    'signature',v_signature
  );
end;
$separate_delete$;
revoke all on function public.admin_preview_invoice_history_removal_v1(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_preview_invoice_history_removal_v1(uuid)
  to authenticated;

-- Only an invoice that passes ALL preconditions can be removed. Its structural
-- snapshot and detailed period rows stay in a private, append-only audit record.
create or replace function public.admin_remove_invoice_history_only_v1(
  p_invoice_id uuid, p_confirm_number text,
  p_expected_signature text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_preview jsonb;
  v_detail jsonb;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  v_preview := public.admin_preview_invoice_history_removal_v1(p_invoice_id);
  if coalesce((v_preview->>'can_delete')::boolean,false) is not true then
    return jsonb_build_object('ok',false,'reason','linked_data_requires_review',
      'blockers',v_preview->'blockers');
  end if;
  if v_invoice.invoice_number is distinct from p_confirm_number or
     v_preview->>'signature' is distinct from p_expected_signature then
    return jsonb_build_object('ok',false,'reason','confirmation_or_preview_stale');
  end if;
  select jsonb_build_object(
    'invoice',to_jsonb(v_invoice),
    'invoice_energy_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_energy_periods t where t.invoice_id=p_invoice_id),
    'invoice_power_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_power_periods t where t.invoice_id=p_invoice_id),
    'invoice_maximeters',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_maximeters t where t.invoice_id=p_invoice_id),
    'invoice_excesses',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_excesses t where t.invoice_id=p_invoice_id),
    'invoice_reactive',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_reactive t where t.invoice_id=p_invoice_id),
    'invoice_compensation_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_compensation_periods t where t.invoice_id=p_invoice_id),
    'invoice_adjustments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_adjustments t where t.invoice_id=p_invoice_id),
    'invoice_distributor_rights',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_distributor_rights t where t.invoice_id=p_invoice_id),
    'invoice_tax_lines',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_tax_lines t where t.invoice_id=p_invoice_id),
    'invoice_pricing_assessments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_pricing_assessments t where t.invoice_id=p_invoice_id)
  ) into v_detail;
  insert into private.invoice_removal_audit
    (kind,invoice_id,actor_id,reason,snapshot)
  values ('history_only',p_invoice_id,(select auth.uid()),btrim(p_reason),v_detail);
  delete from public.invoices i where i.id=p_invoice_id;
  if not found then raise exception 'historic_invoice_deletion_not_committed'; end if;
  return jsonb_build_object('ok',true,'mode','historic_invoice_deleted',
    'invoice_id',p_invoice_id,'audited',true);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  to authenticated;
),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}
-- After the Storage API confirms cleanup, the original may be uploaded again.
create or replace function private.block_relink_pending_invoice_pdf()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  if exists (
    select 1 from private.invoice_document_gc_jobs g
    where g.object_path = new.object_path and g.completed_at is null
  ) then
    raise exception 'document_awaiting_physical_deletion' using errcode = '42501';
  end if;
  return new;
end;
$separate_delete$;
revoke all on function private.block_relink_pending_invoice_pdf() from public, anon, authenticated;
create trigger a_invoice_documents_relink_guard
  before insert on public.invoice_documents for each row
  execute function private.block_relink_pending_invoice_pdf();

-- Keep existing supply/client purge safe if an orphaned PDF was re-uploaded
-- under a path whose previous GC cycle was already completed.
create or replace function private.enqueue_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs (object_path,invoice_id,requested_by)
  select path,old.id,(select auth.uid())
  from (
    select d.object_path as path from public.invoice_documents d
      where d.invoice_id=old.id
    union
    select o.name as path from storage.objects o
      where o.bucket_id='invoice-originals' and o.name like old.id::text || '/%'
  ) existing_paths
  on conflict (object_path) do update
  set queued_at=now(), requested_by=excluded.requested_by,
      completed_at=null, completed_by=null, attempts=0, last_error=null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_invoice_document_gc() from public, anon, authenticated;

-- A previously completed path may be queued again after a later re-upload.
-- This does not erase the append-only per-action audit in private.invoice_removal_audit.
create or replace function private.enqueue_deleted_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs
      (object_path, invoice_id, requested_by)
  values (old.object_path, old.invoice_id, (select auth.uid()))
  on conflict (object_path) do update
  set queued_at = now(),
      requested_by = excluded.requested_by,
      completed_at = null, completed_by = null,
      attempts = 0, last_error = null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_deleted_invoice_document_gc() from public, anon, authenticated;

-- PDF removal is a single-document, admin-only operation.
-- It does NOT touch invoices or their period/detail rows.
create or replace function public.admin_remove_invoice_pdf_only_v1(
  p_invoice_id uuid, p_document_id uuid,
  p_confirm_filename text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_doc public.invoice_documents%rowtype;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_doc from public.invoice_documents d
  where d.id = p_document_id and d.invoice_id = p_invoice_id for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','document_not_found');
  end if;
  if v_doc.original_filename is distinct from p_confirm_filename then
    return jsonb_build_object('ok',false,'reason','confirmation_mismatch');
  end if;
  insert into private.invoice_removal_audit
    (kind,invoice_id,document_id,actor_id,reason,snapshot)
  values ('pdf_only',p_invoice_id,p_document_id,(select auth.uid()),
          btrim(p_reason),to_jsonb(v_doc));
  delete from public.invoice_documents d where d.id = p_document_id;
  return jsonb_build_object('ok',true,'mode','pdf_unlinked_cleanup_pending',
    'invoice_id',p_invoice_id,'document_id',p_document_id);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  to authenticated;

-- Preview guards one historic invoice, not a supply or a whole billing period.
-- The PDF count and Storage object count are distinct checks: orphaned objects
-- also block energy-history deletion until physically cleaned.
create or replace function public.admin_preview_invoice_history_removal_v1(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_documents bigint;
  v_objects bigint;
  v_pending bigint;
  v_reviews bigint;
  v_rectifications bigint;
  v_incidents bigint;
  v_recommendations bigint;
  v_blocks text[] := array[]::text[];
  v_signature text;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  select count(*) into v_documents from public.invoice_documents where invoice_id=p_invoice_id;
  select count(*) into v_objects from storage.objects
    where bucket_id='invoice-originals' and name like p_invoice_id::text || '/%';
  select count(*) into v_pending from private.invoice_document_gc_jobs
    where invoice_id=p_invoice_id and completed_at is null;
  select count(*) into v_reviews from private.history_change_reviews
    where previous_invoice_id=p_invoice_id or current_invoice_id=p_invoice_id;
  select count(*) into v_rectifications from public.invoices
    where superseded_by=p_invoice_id;
  select count(*) into v_incidents from public.incidents where invoice_id=p_invoice_id;
  select count(*) into v_recommendations from public.recommendations where invoice_id=p_invoice_id;
  if v_documents>0 or v_objects>0 or v_pending>0 then
    v_blocks := array_append(v_blocks,'pdf_documents_or_cleanup_pending');
  end if;
  if v_reviews>0 then v_blocks := array_append(v_blocks,'history_reviews_linked'); end if;
  if v_invoice.superseded_by is not null or v_rectifications>0 then
    v_blocks := array_append(v_blocks,'rectification_chain_linked');
  end if;
  if v_incidents>0 then v_blocks := array_append(v_blocks,'incidents_linked'); end if;
  if v_recommendations>0 then v_blocks := array_append(v_blocks,'recommendations_linked'); end if;
  v_signature := md5(concat_ws('|',v_invoice.id::text,v_invoice.invoice_number,
    v_invoice.supply_id::text,v_invoice.billing_start::text,v_invoice.billing_end::text,
    v_invoice.updated_at::text,v_documents,v_objects,v_pending,v_reviews,
    v_rectifications,v_incidents,v_recommendations,
    coalesce(v_invoice.superseded_by::text,'')));
  return jsonb_build_object(
    'ok',true,'invoice_id',v_invoice.id,'invoice_number',v_invoice.invoice_number,
    'billing_start',v_invoice.billing_start,'billing_end',v_invoice.billing_end,
    'can_delete',cardinality(v_blocks)=0,'blockers',to_jsonb(v_blocks),
    'document_count',v_documents,'object_count',v_objects,
    'review_count',v_reviews,'incident_count',v_incidents,
    'recommendation_count',v_recommendations,'rectification_count',v_rectifications,
    'signature',v_signature
  );
end;
$separate_delete$;
revoke all on function public.admin_preview_invoice_history_removal_v1(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_preview_invoice_history_removal_v1(uuid)
  to authenticated;

-- Only an invoice that passes ALL preconditions can be removed. Its structural
-- snapshot and detailed period rows stay in a private, append-only audit record.
create or replace function public.admin_remove_invoice_history_only_v1(
  p_invoice_id uuid, p_confirm_number text,
  p_expected_signature text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_preview jsonb;
  v_detail jsonb;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  v_preview := public.admin_preview_invoice_history_removal_v1(p_invoice_id);
  if coalesce((v_preview->>'can_delete')::boolean,false) is not true then
    return jsonb_build_object('ok',false,'reason','linked_data_requires_review',
      'blockers',v_preview->'blockers');
  end if;
  if v_invoice.invoice_number is distinct from p_confirm_number or
     v_preview->>'signature' is distinct from p_expected_signature then
    return jsonb_build_object('ok',false,'reason','confirmation_or_preview_stale');
  end if;
  select jsonb_build_object(
    'invoice',to_jsonb(v_invoice),
    'invoice_energy_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_energy_periods t where t.invoice_id=p_invoice_id),
    'invoice_power_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_power_periods t where t.invoice_id=p_invoice_id),
    'invoice_maximeters',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_maximeters t where t.invoice_id=p_invoice_id),
    'invoice_excesses',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_excesses t where t.invoice_id=p_invoice_id),
    'invoice_reactive',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_reactive t where t.invoice_id=p_invoice_id),
    'invoice_compensation_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_compensation_periods t where t.invoice_id=p_invoice_id),
    'invoice_adjustments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_adjustments t where t.invoice_id=p_invoice_id),
    'invoice_distributor_rights',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_distributor_rights t where t.invoice_id=p_invoice_id),
    'invoice_tax_lines',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_tax_lines t where t.invoice_id=p_invoice_id),
    'invoice_pricing_assessments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_pricing_assessments t where t.invoice_id=p_invoice_id)
  ) into v_detail;
  insert into private.invoice_removal_audit
    (kind,invoice_id,actor_id,reason,snapshot)
  values ('history_only',p_invoice_id,(select auth.uid()),btrim(p_reason),v_detail);
  delete from public.invoices i where i.id=p_invoice_id;
  if not found then raise exception 'historic_invoice_deletion_not_committed'; end if;
  return jsonb_build_object('ok',true,'mode','historic_invoice_deleted',
    'invoice_id',p_invoice_id,'audited',true);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  to authenticated;
),
  size_bytes bigint not null check (size_bytes > 0),
  verified_at timestamptz not null default now(),
  primary key (object_path,archive_sha256)
);
alter table private.invoice_backup_receipts enable row level security;
revoke all on private.invoice_backup_receipts from public, anon, authenticated;
create index if not exists invoice_backup_receipts_pdf_idx
  on private.invoice_backup_receipts (object_path, sha256, size_bytes, verified_at desc);

-- Privileged registration. This RPC is NOT available to any browser role,
-- including administrators. Its service-role caller must run only from an
-- explicitly authorized LOCAL machine after encrypted backup verification.
create or replace function public.admin_register_verified_invoice_backup_v1(
  p_archive_sha256 text, p_documents jsonb
)
returns jsonb language plpgsql security definer set search_path=''
as $backup_receipts$
declare
  item jsonb;
  v_doc public.invoice_documents%rowtype;
  v_path text;
  v_sha text;
  v_size bigint;
  v_count int := 0;
begin
  if p_archive_sha256 is null or p_archive_sha256 !~ '^[0-9a-f]{64}
-- After the Storage API confirms cleanup, the original may be uploaded again.
create or replace function private.block_relink_pending_invoice_pdf()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  if exists (
    select 1 from private.invoice_document_gc_jobs g
    where g.object_path = new.object_path and g.completed_at is null
  ) then
    raise exception 'document_awaiting_physical_deletion' using errcode = '42501';
  end if;
  return new;
end;
$separate_delete$;
revoke all on function private.block_relink_pending_invoice_pdf() from public, anon, authenticated;
create trigger a_invoice_documents_relink_guard
  before insert on public.invoice_documents for each row
  execute function private.block_relink_pending_invoice_pdf();

-- Keep existing supply/client purge safe if an orphaned PDF was re-uploaded
-- under a path whose previous GC cycle was already completed.
create or replace function private.enqueue_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs (object_path,invoice_id,requested_by)
  select path,old.id,(select auth.uid())
  from (
    select d.object_path as path from public.invoice_documents d
      where d.invoice_id=old.id
    union
    select o.name as path from storage.objects o
      where o.bucket_id='invoice-originals' and o.name like old.id::text || '/%'
  ) existing_paths
  on conflict (object_path) do update
  set queued_at=now(), requested_by=excluded.requested_by,
      completed_at=null, completed_by=null, attempts=0, last_error=null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_invoice_document_gc() from public, anon, authenticated;

-- A previously completed path may be queued again after a later re-upload.
-- This does not erase the append-only per-action audit in private.invoice_removal_audit.
create or replace function private.enqueue_deleted_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs
      (object_path, invoice_id, requested_by)
  values (old.object_path, old.invoice_id, (select auth.uid()))
  on conflict (object_path) do update
  set queued_at = now(),
      requested_by = excluded.requested_by,
      completed_at = null, completed_by = null,
      attempts = 0, last_error = null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_deleted_invoice_document_gc() from public, anon, authenticated;

-- PDF removal is a single-document, admin-only operation.
-- It does NOT touch invoices or their period/detail rows.
create or replace function public.admin_remove_invoice_pdf_only_v1(
  p_invoice_id uuid, p_document_id uuid,
  p_confirm_filename text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_doc public.invoice_documents%rowtype;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_doc from public.invoice_documents d
  where d.id = p_document_id and d.invoice_id = p_invoice_id for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','document_not_found');
  end if;
  if v_doc.original_filename is distinct from p_confirm_filename then
    return jsonb_build_object('ok',false,'reason','confirmation_mismatch');
  end if;
  insert into private.invoice_removal_audit
    (kind,invoice_id,document_id,actor_id,reason,snapshot)
  values ('pdf_only',p_invoice_id,p_document_id,(select auth.uid()),
          btrim(p_reason),to_jsonb(v_doc));
  delete from public.invoice_documents d where d.id = p_document_id;
  return jsonb_build_object('ok',true,'mode','pdf_unlinked_cleanup_pending',
    'invoice_id',p_invoice_id,'document_id',p_document_id);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  to authenticated;

-- Preview guards one historic invoice, not a supply or a whole billing period.
-- The PDF count and Storage object count are distinct checks: orphaned objects
-- also block energy-history deletion until physically cleaned.
create or replace function public.admin_preview_invoice_history_removal_v1(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_documents bigint;
  v_objects bigint;
  v_pending bigint;
  v_reviews bigint;
  v_rectifications bigint;
  v_incidents bigint;
  v_recommendations bigint;
  v_blocks text[] := array[]::text[];
  v_signature text;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  select count(*) into v_documents from public.invoice_documents where invoice_id=p_invoice_id;
  select count(*) into v_objects from storage.objects
    where bucket_id='invoice-originals' and name like p_invoice_id::text || '/%';
  select count(*) into v_pending from private.invoice_document_gc_jobs
    where invoice_id=p_invoice_id and completed_at is null;
  select count(*) into v_reviews from private.history_change_reviews
    where previous_invoice_id=p_invoice_id or current_invoice_id=p_invoice_id;
  select count(*) into v_rectifications from public.invoices
    where superseded_by=p_invoice_id;
  select count(*) into v_incidents from public.incidents where invoice_id=p_invoice_id;
  select count(*) into v_recommendations from public.recommendations where invoice_id=p_invoice_id;
  if v_documents>0 or v_objects>0 or v_pending>0 then
    v_blocks := array_append(v_blocks,'pdf_documents_or_cleanup_pending');
  end if;
  if v_reviews>0 then v_blocks := array_append(v_blocks,'history_reviews_linked'); end if;
  if v_invoice.superseded_by is not null or v_rectifications>0 then
    v_blocks := array_append(v_blocks,'rectification_chain_linked');
  end if;
  if v_incidents>0 then v_blocks := array_append(v_blocks,'incidents_linked'); end if;
  if v_recommendations>0 then v_blocks := array_append(v_blocks,'recommendations_linked'); end if;
  v_signature := md5(concat_ws('|',v_invoice.id::text,v_invoice.invoice_number,
    v_invoice.supply_id::text,v_invoice.billing_start::text,v_invoice.billing_end::text,
    v_invoice.updated_at::text,v_documents,v_objects,v_pending,v_reviews,
    v_rectifications,v_incidents,v_recommendations,
    coalesce(v_invoice.superseded_by::text,'')));
  return jsonb_build_object(
    'ok',true,'invoice_id',v_invoice.id,'invoice_number',v_invoice.invoice_number,
    'billing_start',v_invoice.billing_start,'billing_end',v_invoice.billing_end,
    'can_delete',cardinality(v_blocks)=0,'blockers',to_jsonb(v_blocks),
    'document_count',v_documents,'object_count',v_objects,
    'review_count',v_reviews,'incident_count',v_incidents,
    'recommendation_count',v_recommendations,'rectification_count',v_rectifications,
    'signature',v_signature
  );
end;
$separate_delete$;
revoke all on function public.admin_preview_invoice_history_removal_v1(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_preview_invoice_history_removal_v1(uuid)
  to authenticated;

-- Only an invoice that passes ALL preconditions can be removed. Its structural
-- snapshot and detailed period rows stay in a private, append-only audit record.
create or replace function public.admin_remove_invoice_history_only_v1(
  p_invoice_id uuid, p_confirm_number text,
  p_expected_signature text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_preview jsonb;
  v_detail jsonb;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  v_preview := public.admin_preview_invoice_history_removal_v1(p_invoice_id);
  if coalesce((v_preview->>'can_delete')::boolean,false) is not true then
    return jsonb_build_object('ok',false,'reason','linked_data_requires_review',
      'blockers',v_preview->'blockers');
  end if;
  if v_invoice.invoice_number is distinct from p_confirm_number or
     v_preview->>'signature' is distinct from p_expected_signature then
    return jsonb_build_object('ok',false,'reason','confirmation_or_preview_stale');
  end if;
  select jsonb_build_object(
    'invoice',to_jsonb(v_invoice),
    'invoice_energy_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_energy_periods t where t.invoice_id=p_invoice_id),
    'invoice_power_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_power_periods t where t.invoice_id=p_invoice_id),
    'invoice_maximeters',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_maximeters t where t.invoice_id=p_invoice_id),
    'invoice_excesses',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_excesses t where t.invoice_id=p_invoice_id),
    'invoice_reactive',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_reactive t where t.invoice_id=p_invoice_id),
    'invoice_compensation_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_compensation_periods t where t.invoice_id=p_invoice_id),
    'invoice_adjustments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_adjustments t where t.invoice_id=p_invoice_id),
    'invoice_distributor_rights',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_distributor_rights t where t.invoice_id=p_invoice_id),
    'invoice_tax_lines',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_tax_lines t where t.invoice_id=p_invoice_id),
    'invoice_pricing_assessments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_pricing_assessments t where t.invoice_id=p_invoice_id)
  ) into v_detail;
  insert into private.invoice_removal_audit
    (kind,invoice_id,actor_id,reason,snapshot)
  values ('history_only',p_invoice_id,(select auth.uid()),btrim(p_reason),v_detail);
  delete from public.invoices i where i.id=p_invoice_id;
  if not found then raise exception 'historic_invoice_deletion_not_committed'; end if;
  return jsonb_build_object('ok',true,'mode','historic_invoice_deleted',
    'invoice_id',p_invoice_id,'audited',true);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  to authenticated;

    or jsonb_typeof(p_documents) is distinct from 'array'
    or jsonb_array_length(p_documents) not between 1 and 200 then
    raise exception 'invalid_backup_receipt_batch' using errcode='22023';
  end if;
  for item in select value from jsonb_array_elements(p_documents)
  loop
    v_path := item->>'object_path';
    v_sha := item->>'sha256';
    if coalesce(v_path,'') !~ '^[0-9a-f-]{36}/[0-9a-f]{64}[.]pdf
-- After the Storage API confirms cleanup, the original may be uploaded again.
create or replace function private.block_relink_pending_invoice_pdf()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  if exists (
    select 1 from private.invoice_document_gc_jobs g
    where g.object_path = new.object_path and g.completed_at is null
  ) then
    raise exception 'document_awaiting_physical_deletion' using errcode = '42501';
  end if;
  return new;
end;
$separate_delete$;
revoke all on function private.block_relink_pending_invoice_pdf() from public, anon, authenticated;
create trigger a_invoice_documents_relink_guard
  before insert on public.invoice_documents for each row
  execute function private.block_relink_pending_invoice_pdf();

-- Keep existing supply/client purge safe if an orphaned PDF was re-uploaded
-- under a path whose previous GC cycle was already completed.
create or replace function private.enqueue_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs (object_path,invoice_id,requested_by)
  select path,old.id,(select auth.uid())
  from (
    select d.object_path as path from public.invoice_documents d
      where d.invoice_id=old.id
    union
    select o.name as path from storage.objects o
      where o.bucket_id='invoice-originals' and o.name like old.id::text || '/%'
  ) existing_paths
  on conflict (object_path) do update
  set queued_at=now(), requested_by=excluded.requested_by,
      completed_at=null, completed_by=null, attempts=0, last_error=null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_invoice_document_gc() from public, anon, authenticated;

-- A previously completed path may be queued again after a later re-upload.
-- This does not erase the append-only per-action audit in private.invoice_removal_audit.
create or replace function private.enqueue_deleted_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs
      (object_path, invoice_id, requested_by)
  values (old.object_path, old.invoice_id, (select auth.uid()))
  on conflict (object_path) do update
  set queued_at = now(),
      requested_by = excluded.requested_by,
      completed_at = null, completed_by = null,
      attempts = 0, last_error = null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_deleted_invoice_document_gc() from public, anon, authenticated;

-- PDF removal is a single-document, admin-only operation.
-- It does NOT touch invoices or their period/detail rows.
create or replace function public.admin_remove_invoice_pdf_only_v1(
  p_invoice_id uuid, p_document_id uuid,
  p_confirm_filename text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_doc public.invoice_documents%rowtype;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_doc from public.invoice_documents d
  where d.id = p_document_id and d.invoice_id = p_invoice_id for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','document_not_found');
  end if;
  if v_doc.original_filename is distinct from p_confirm_filename then
    return jsonb_build_object('ok',false,'reason','confirmation_mismatch');
  end if;
  insert into private.invoice_removal_audit
    (kind,invoice_id,document_id,actor_id,reason,snapshot)
  values ('pdf_only',p_invoice_id,p_document_id,(select auth.uid()),
          btrim(p_reason),to_jsonb(v_doc));
  delete from public.invoice_documents d where d.id = p_document_id;
  return jsonb_build_object('ok',true,'mode','pdf_unlinked_cleanup_pending',
    'invoice_id',p_invoice_id,'document_id',p_document_id);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  to authenticated;

-- Preview guards one historic invoice, not a supply or a whole billing period.
-- The PDF count and Storage object count are distinct checks: orphaned objects
-- also block energy-history deletion until physically cleaned.
create or replace function public.admin_preview_invoice_history_removal_v1(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_documents bigint;
  v_objects bigint;
  v_pending bigint;
  v_reviews bigint;
  v_rectifications bigint;
  v_incidents bigint;
  v_recommendations bigint;
  v_blocks text[] := array[]::text[];
  v_signature text;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  select count(*) into v_documents from public.invoice_documents where invoice_id=p_invoice_id;
  select count(*) into v_objects from storage.objects
    where bucket_id='invoice-originals' and name like p_invoice_id::text || '/%';
  select count(*) into v_pending from private.invoice_document_gc_jobs
    where invoice_id=p_invoice_id and completed_at is null;
  select count(*) into v_reviews from private.history_change_reviews
    where previous_invoice_id=p_invoice_id or current_invoice_id=p_invoice_id;
  select count(*) into v_rectifications from public.invoices
    where superseded_by=p_invoice_id;
  select count(*) into v_incidents from public.incidents where invoice_id=p_invoice_id;
  select count(*) into v_recommendations from public.recommendations where invoice_id=p_invoice_id;
  if v_documents>0 or v_objects>0 or v_pending>0 then
    v_blocks := array_append(v_blocks,'pdf_documents_or_cleanup_pending');
  end if;
  if v_reviews>0 then v_blocks := array_append(v_blocks,'history_reviews_linked'); end if;
  if v_invoice.superseded_by is not null or v_rectifications>0 then
    v_blocks := array_append(v_blocks,'rectification_chain_linked');
  end if;
  if v_incidents>0 then v_blocks := array_append(v_blocks,'incidents_linked'); end if;
  if v_recommendations>0 then v_blocks := array_append(v_blocks,'recommendations_linked'); end if;
  v_signature := md5(concat_ws('|',v_invoice.id::text,v_invoice.invoice_number,
    v_invoice.supply_id::text,v_invoice.billing_start::text,v_invoice.billing_end::text,
    v_invoice.updated_at::text,v_documents,v_objects,v_pending,v_reviews,
    v_rectifications,v_incidents,v_recommendations,
    coalesce(v_invoice.superseded_by::text,'')));
  return jsonb_build_object(
    'ok',true,'invoice_id',v_invoice.id,'invoice_number',v_invoice.invoice_number,
    'billing_start',v_invoice.billing_start,'billing_end',v_invoice.billing_end,
    'can_delete',cardinality(v_blocks)=0,'blockers',to_jsonb(v_blocks),
    'document_count',v_documents,'object_count',v_objects,
    'review_count',v_reviews,'incident_count',v_incidents,
    'recommendation_count',v_recommendations,'rectification_count',v_rectifications,
    'signature',v_signature
  );
end;
$separate_delete$;
revoke all on function public.admin_preview_invoice_history_removal_v1(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_preview_invoice_history_removal_v1(uuid)
  to authenticated;

-- Only an invoice that passes ALL preconditions can be removed. Its structural
-- snapshot and detailed period rows stay in a private, append-only audit record.
create or replace function public.admin_remove_invoice_history_only_v1(
  p_invoice_id uuid, p_confirm_number text,
  p_expected_signature text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_preview jsonb;
  v_detail jsonb;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  v_preview := public.admin_preview_invoice_history_removal_v1(p_invoice_id);
  if coalesce((v_preview->>'can_delete')::boolean,false) is not true then
    return jsonb_build_object('ok',false,'reason','linked_data_requires_review',
      'blockers',v_preview->'blockers');
  end if;
  if v_invoice.invoice_number is distinct from p_confirm_number or
     v_preview->>'signature' is distinct from p_expected_signature then
    return jsonb_build_object('ok',false,'reason','confirmation_or_preview_stale');
  end if;
  select jsonb_build_object(
    'invoice',to_jsonb(v_invoice),
    'invoice_energy_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_energy_periods t where t.invoice_id=p_invoice_id),
    'invoice_power_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_power_periods t where t.invoice_id=p_invoice_id),
    'invoice_maximeters',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_maximeters t where t.invoice_id=p_invoice_id),
    'invoice_excesses',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_excesses t where t.invoice_id=p_invoice_id),
    'invoice_reactive',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_reactive t where t.invoice_id=p_invoice_id),
    'invoice_compensation_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_compensation_periods t where t.invoice_id=p_invoice_id),
    'invoice_adjustments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_adjustments t where t.invoice_id=p_invoice_id),
    'invoice_distributor_rights',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_distributor_rights t where t.invoice_id=p_invoice_id),
    'invoice_tax_lines',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_tax_lines t where t.invoice_id=p_invoice_id),
    'invoice_pricing_assessments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_pricing_assessments t where t.invoice_id=p_invoice_id)
  ) into v_detail;
  insert into private.invoice_removal_audit
    (kind,invoice_id,actor_id,reason,snapshot)
  values ('history_only',p_invoice_id,(select auth.uid()),btrim(p_reason),v_detail);
  delete from public.invoices i where i.id=p_invoice_id;
  if not found then raise exception 'historic_invoice_deletion_not_committed'; end if;
  return jsonb_build_object('ok',true,'mode','historic_invoice_deleted',
    'invoice_id',p_invoice_id,'audited',true);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  to authenticated;

       or coalesce(v_sha,'') !~ '^[0-9a-f]{64}
-- After the Storage API confirms cleanup, the original may be uploaded again.
create or replace function private.block_relink_pending_invoice_pdf()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  if exists (
    select 1 from private.invoice_document_gc_jobs g
    where g.object_path = new.object_path and g.completed_at is null
  ) then
    raise exception 'document_awaiting_physical_deletion' using errcode = '42501';
  end if;
  return new;
end;
$separate_delete$;
revoke all on function private.block_relink_pending_invoice_pdf() from public, anon, authenticated;
create trigger a_invoice_documents_relink_guard
  before insert on public.invoice_documents for each row
  execute function private.block_relink_pending_invoice_pdf();

-- Keep existing supply/client purge safe if an orphaned PDF was re-uploaded
-- under a path whose previous GC cycle was already completed.
create or replace function private.enqueue_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs (object_path,invoice_id,requested_by)
  select path,old.id,(select auth.uid())
  from (
    select d.object_path as path from public.invoice_documents d
      where d.invoice_id=old.id
    union
    select o.name as path from storage.objects o
      where o.bucket_id='invoice-originals' and o.name like old.id::text || '/%'
  ) existing_paths
  on conflict (object_path) do update
  set queued_at=now(), requested_by=excluded.requested_by,
      completed_at=null, completed_by=null, attempts=0, last_error=null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_invoice_document_gc() from public, anon, authenticated;

-- A previously completed path may be queued again after a later re-upload.
-- This does not erase the append-only per-action audit in private.invoice_removal_audit.
create or replace function private.enqueue_deleted_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs
      (object_path, invoice_id, requested_by)
  values (old.object_path, old.invoice_id, (select auth.uid()))
  on conflict (object_path) do update
  set queued_at = now(),
      requested_by = excluded.requested_by,
      completed_at = null, completed_by = null,
      attempts = 0, last_error = null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_deleted_invoice_document_gc() from public, anon, authenticated;

-- PDF removal is a single-document, admin-only operation.
-- It does NOT touch invoices or their period/detail rows.
create or replace function public.admin_remove_invoice_pdf_only_v1(
  p_invoice_id uuid, p_document_id uuid,
  p_confirm_filename text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_doc public.invoice_documents%rowtype;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_doc from public.invoice_documents d
  where d.id = p_document_id and d.invoice_id = p_invoice_id for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','document_not_found');
  end if;
  if v_doc.original_filename is distinct from p_confirm_filename then
    return jsonb_build_object('ok',false,'reason','confirmation_mismatch');
  end if;
  insert into private.invoice_removal_audit
    (kind,invoice_id,document_id,actor_id,reason,snapshot)
  values ('pdf_only',p_invoice_id,p_document_id,(select auth.uid()),
          btrim(p_reason),to_jsonb(v_doc));
  delete from public.invoice_documents d where d.id = p_document_id;
  return jsonb_build_object('ok',true,'mode','pdf_unlinked_cleanup_pending',
    'invoice_id',p_invoice_id,'document_id',p_document_id);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  to authenticated;

-- Preview guards one historic invoice, not a supply or a whole billing period.
-- The PDF count and Storage object count are distinct checks: orphaned objects
-- also block energy-history deletion until physically cleaned.
create or replace function public.admin_preview_invoice_history_removal_v1(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_documents bigint;
  v_objects bigint;
  v_pending bigint;
  v_reviews bigint;
  v_rectifications bigint;
  v_incidents bigint;
  v_recommendations bigint;
  v_blocks text[] := array[]::text[];
  v_signature text;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  select count(*) into v_documents from public.invoice_documents where invoice_id=p_invoice_id;
  select count(*) into v_objects from storage.objects
    where bucket_id='invoice-originals' and name like p_invoice_id::text || '/%';
  select count(*) into v_pending from private.invoice_document_gc_jobs
    where invoice_id=p_invoice_id and completed_at is null;
  select count(*) into v_reviews from private.history_change_reviews
    where previous_invoice_id=p_invoice_id or current_invoice_id=p_invoice_id;
  select count(*) into v_rectifications from public.invoices
    where superseded_by=p_invoice_id;
  select count(*) into v_incidents from public.incidents where invoice_id=p_invoice_id;
  select count(*) into v_recommendations from public.recommendations where invoice_id=p_invoice_id;
  if v_documents>0 or v_objects>0 or v_pending>0 then
    v_blocks := array_append(v_blocks,'pdf_documents_or_cleanup_pending');
  end if;
  if v_reviews>0 then v_blocks := array_append(v_blocks,'history_reviews_linked'); end if;
  if v_invoice.superseded_by is not null or v_rectifications>0 then
    v_blocks := array_append(v_blocks,'rectification_chain_linked');
  end if;
  if v_incidents>0 then v_blocks := array_append(v_blocks,'incidents_linked'); end if;
  if v_recommendations>0 then v_blocks := array_append(v_blocks,'recommendations_linked'); end if;
  v_signature := md5(concat_ws('|',v_invoice.id::text,v_invoice.invoice_number,
    v_invoice.supply_id::text,v_invoice.billing_start::text,v_invoice.billing_end::text,
    v_invoice.updated_at::text,v_documents,v_objects,v_pending,v_reviews,
    v_rectifications,v_incidents,v_recommendations,
    coalesce(v_invoice.superseded_by::text,'')));
  return jsonb_build_object(
    'ok',true,'invoice_id',v_invoice.id,'invoice_number',v_invoice.invoice_number,
    'billing_start',v_invoice.billing_start,'billing_end',v_invoice.billing_end,
    'can_delete',cardinality(v_blocks)=0,'blockers',to_jsonb(v_blocks),
    'document_count',v_documents,'object_count',v_objects,
    'review_count',v_reviews,'incident_count',v_incidents,
    'recommendation_count',v_recommendations,'rectification_count',v_rectifications,
    'signature',v_signature
  );
end;
$separate_delete$;
revoke all on function public.admin_preview_invoice_history_removal_v1(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_preview_invoice_history_removal_v1(uuid)
  to authenticated;

-- Only an invoice that passes ALL preconditions can be removed. Its structural
-- snapshot and detailed period rows stay in a private, append-only audit record.
create or replace function public.admin_remove_invoice_history_only_v1(
  p_invoice_id uuid, p_confirm_number text,
  p_expected_signature text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_preview jsonb;
  v_detail jsonb;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  v_preview := public.admin_preview_invoice_history_removal_v1(p_invoice_id);
  if coalesce((v_preview->>'can_delete')::boolean,false) is not true then
    return jsonb_build_object('ok',false,'reason','linked_data_requires_review',
      'blockers',v_preview->'blockers');
  end if;
  if v_invoice.invoice_number is distinct from p_confirm_number or
     v_preview->>'signature' is distinct from p_expected_signature then
    return jsonb_build_object('ok',false,'reason','confirmation_or_preview_stale');
  end if;
  select jsonb_build_object(
    'invoice',to_jsonb(v_invoice),
    'invoice_energy_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_energy_periods t where t.invoice_id=p_invoice_id),
    'invoice_power_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_power_periods t where t.invoice_id=p_invoice_id),
    'invoice_maximeters',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_maximeters t where t.invoice_id=p_invoice_id),
    'invoice_excesses',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_excesses t where t.invoice_id=p_invoice_id),
    'invoice_reactive',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_reactive t where t.invoice_id=p_invoice_id),
    'invoice_compensation_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_compensation_periods t where t.invoice_id=p_invoice_id),
    'invoice_adjustments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_adjustments t where t.invoice_id=p_invoice_id),
    'invoice_distributor_rights',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_distributor_rights t where t.invoice_id=p_invoice_id),
    'invoice_tax_lines',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_tax_lines t where t.invoice_id=p_invoice_id),
    'invoice_pricing_assessments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_pricing_assessments t where t.invoice_id=p_invoice_id)
  ) into v_detail;
  insert into private.invoice_removal_audit
    (kind,invoice_id,actor_id,reason,snapshot)
  values ('history_only',p_invoice_id,(select auth.uid()),btrim(p_reason),v_detail);
  delete from public.invoices i where i.id=p_invoice_id;
  if not found then raise exception 'historic_invoice_deletion_not_committed'; end if;
  return jsonb_build_object('ok',true,'mode','historic_invoice_deleted',
    'invoice_id',p_invoice_id,'audited',true);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  to authenticated;

       or item->>'size_bytes' !~ '^[0-9]{1,14}
-- After the Storage API confirms cleanup, the original may be uploaded again.
create or replace function private.block_relink_pending_invoice_pdf()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  if exists (
    select 1 from private.invoice_document_gc_jobs g
    where g.object_path = new.object_path and g.completed_at is null
  ) then
    raise exception 'document_awaiting_physical_deletion' using errcode = '42501';
  end if;
  return new;
end;
$separate_delete$;
revoke all on function private.block_relink_pending_invoice_pdf() from public, anon, authenticated;
create trigger a_invoice_documents_relink_guard
  before insert on public.invoice_documents for each row
  execute function private.block_relink_pending_invoice_pdf();

-- Keep existing supply/client purge safe if an orphaned PDF was re-uploaded
-- under a path whose previous GC cycle was already completed.
create or replace function private.enqueue_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs (object_path,invoice_id,requested_by)
  select path,old.id,(select auth.uid())
  from (
    select d.object_path as path from public.invoice_documents d
      where d.invoice_id=old.id
    union
    select o.name as path from storage.objects o
      where o.bucket_id='invoice-originals' and o.name like old.id::text || '/%'
  ) existing_paths
  on conflict (object_path) do update
  set queued_at=now(), requested_by=excluded.requested_by,
      completed_at=null, completed_by=null, attempts=0, last_error=null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_invoice_document_gc() from public, anon, authenticated;

-- A previously completed path may be queued again after a later re-upload.
-- This does not erase the append-only per-action audit in private.invoice_removal_audit.
create or replace function private.enqueue_deleted_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs
      (object_path, invoice_id, requested_by)
  values (old.object_path, old.invoice_id, (select auth.uid()))
  on conflict (object_path) do update
  set queued_at = now(),
      requested_by = excluded.requested_by,
      completed_at = null, completed_by = null,
      attempts = 0, last_error = null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_deleted_invoice_document_gc() from public, anon, authenticated;

-- PDF removal is a single-document, admin-only operation.
-- It does NOT touch invoices or their period/detail rows.
create or replace function public.admin_remove_invoice_pdf_only_v1(
  p_invoice_id uuid, p_document_id uuid,
  p_confirm_filename text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_doc public.invoice_documents%rowtype;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_doc from public.invoice_documents d
  where d.id = p_document_id and d.invoice_id = p_invoice_id for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','document_not_found');
  end if;
  if v_doc.original_filename is distinct from p_confirm_filename then
    return jsonb_build_object('ok',false,'reason','confirmation_mismatch');
  end if;
  insert into private.invoice_removal_audit
    (kind,invoice_id,document_id,actor_id,reason,snapshot)
  values ('pdf_only',p_invoice_id,p_document_id,(select auth.uid()),
          btrim(p_reason),to_jsonb(v_doc));
  delete from public.invoice_documents d where d.id = p_document_id;
  return jsonb_build_object('ok',true,'mode','pdf_unlinked_cleanup_pending',
    'invoice_id',p_invoice_id,'document_id',p_document_id);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  to authenticated;

-- Preview guards one historic invoice, not a supply or a whole billing period.
-- The PDF count and Storage object count are distinct checks: orphaned objects
-- also block energy-history deletion until physically cleaned.
create or replace function public.admin_preview_invoice_history_removal_v1(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_documents bigint;
  v_objects bigint;
  v_pending bigint;
  v_reviews bigint;
  v_rectifications bigint;
  v_incidents bigint;
  v_recommendations bigint;
  v_blocks text[] := array[]::text[];
  v_signature text;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  select count(*) into v_documents from public.invoice_documents where invoice_id=p_invoice_id;
  select count(*) into v_objects from storage.objects
    where bucket_id='invoice-originals' and name like p_invoice_id::text || '/%';
  select count(*) into v_pending from private.invoice_document_gc_jobs
    where invoice_id=p_invoice_id and completed_at is null;
  select count(*) into v_reviews from private.history_change_reviews
    where previous_invoice_id=p_invoice_id or current_invoice_id=p_invoice_id;
  select count(*) into v_rectifications from public.invoices
    where superseded_by=p_invoice_id;
  select count(*) into v_incidents from public.incidents where invoice_id=p_invoice_id;
  select count(*) into v_recommendations from public.recommendations where invoice_id=p_invoice_id;
  if v_documents>0 or v_objects>0 or v_pending>0 then
    v_blocks := array_append(v_blocks,'pdf_documents_or_cleanup_pending');
  end if;
  if v_reviews>0 then v_blocks := array_append(v_blocks,'history_reviews_linked'); end if;
  if v_invoice.superseded_by is not null or v_rectifications>0 then
    v_blocks := array_append(v_blocks,'rectification_chain_linked');
  end if;
  if v_incidents>0 then v_blocks := array_append(v_blocks,'incidents_linked'); end if;
  if v_recommendations>0 then v_blocks := array_append(v_blocks,'recommendations_linked'); end if;
  v_signature := md5(concat_ws('|',v_invoice.id::text,v_invoice.invoice_number,
    v_invoice.supply_id::text,v_invoice.billing_start::text,v_invoice.billing_end::text,
    v_invoice.updated_at::text,v_documents,v_objects,v_pending,v_reviews,
    v_rectifications,v_incidents,v_recommendations,
    coalesce(v_invoice.superseded_by::text,'')));
  return jsonb_build_object(
    'ok',true,'invoice_id',v_invoice.id,'invoice_number',v_invoice.invoice_number,
    'billing_start',v_invoice.billing_start,'billing_end',v_invoice.billing_end,
    'can_delete',cardinality(v_blocks)=0,'blockers',to_jsonb(v_blocks),
    'document_count',v_documents,'object_count',v_objects,
    'review_count',v_reviews,'incident_count',v_incidents,
    'recommendation_count',v_recommendations,'rectification_count',v_rectifications,
    'signature',v_signature
  );
end;
$separate_delete$;
revoke all on function public.admin_preview_invoice_history_removal_v1(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_preview_invoice_history_removal_v1(uuid)
  to authenticated;

-- Only an invoice that passes ALL preconditions can be removed. Its structural
-- snapshot and detailed period rows stay in a private, append-only audit record.
create or replace function public.admin_remove_invoice_history_only_v1(
  p_invoice_id uuid, p_confirm_number text,
  p_expected_signature text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_preview jsonb;
  v_detail jsonb;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  v_preview := public.admin_preview_invoice_history_removal_v1(p_invoice_id);
  if coalesce((v_preview->>'can_delete')::boolean,false) is not true then
    return jsonb_build_object('ok',false,'reason','linked_data_requires_review',
      'blockers',v_preview->'blockers');
  end if;
  if v_invoice.invoice_number is distinct from p_confirm_number or
     v_preview->>'signature' is distinct from p_expected_signature then
    return jsonb_build_object('ok',false,'reason','confirmation_or_preview_stale');
  end if;
  select jsonb_build_object(
    'invoice',to_jsonb(v_invoice),
    'invoice_energy_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_energy_periods t where t.invoice_id=p_invoice_id),
    'invoice_power_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_power_periods t where t.invoice_id=p_invoice_id),
    'invoice_maximeters',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_maximeters t where t.invoice_id=p_invoice_id),
    'invoice_excesses',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_excesses t where t.invoice_id=p_invoice_id),
    'invoice_reactive',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_reactive t where t.invoice_id=p_invoice_id),
    'invoice_compensation_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_compensation_periods t where t.invoice_id=p_invoice_id),
    'invoice_adjustments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_adjustments t where t.invoice_id=p_invoice_id),
    'invoice_distributor_rights',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_distributor_rights t where t.invoice_id=p_invoice_id),
    'invoice_tax_lines',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_tax_lines t where t.invoice_id=p_invoice_id),
    'invoice_pricing_assessments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_pricing_assessments t where t.invoice_id=p_invoice_id)
  ) into v_detail;
  insert into private.invoice_removal_audit
    (kind,invoice_id,actor_id,reason,snapshot)
  values ('history_only',p_invoice_id,(select auth.uid()),btrim(p_reason),v_detail);
  delete from public.invoices i where i.id=p_invoice_id;
  if not found then raise exception 'historic_invoice_deletion_not_committed'; end if;
  return jsonb_build_object('ok',true,'mode','historic_invoice_deleted',
    'invoice_id',p_invoice_id,'audited',true);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  to authenticated;
 then
      raise exception 'invalid_backup_receipt_document' using errcode='22023';
    end if;
    v_size := (item->>'size_bytes')::bigint;
    if v_size<=0 then raise exception 'invalid_backup_receipt_size' using errcode='22023'; end if;
    select * into v_doc from public.invoice_documents d
    where d.object_path=v_path and d.sha256=v_sha and d.size_bytes=v_size;
    if not found or not exists (
      select 1 from storage.objects o where o.bucket_id='invoice-originals' and o.name=v_path
    ) then
      raise exception 'backup_receipt_not_current' using errcode='22023';
    end if;
    insert into private.invoice_backup_receipts(object_path,sha256,size_bytes,archive_sha256)
    values (v_path,v_sha,v_size,p_archive_sha256)
    on conflict (object_path,archive_sha256) do update
      set verified_at=now()
    where private.invoice_backup_receipts.sha256=excluded.sha256
      and private.invoice_backup_receipts.size_bytes=excluded.size_bytes;
    v_count := v_count+1;
  end loop;
  return jsonb_build_object('ok',true,'registered',v_count);
end;
$backup_receipts$;
revoke all on function public.admin_register_verified_invoice_backup_v1(text,jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_register_verified_invoice_backup_v1(text,jsonb)
  to service_role;

-- A document whose object is waiting for physical deletion cannot be re-linked.
-- After the Storage API confirms cleanup, the original may be uploaded again.
create or replace function private.block_relink_pending_invoice_pdf()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  if exists (
    select 1 from private.invoice_document_gc_jobs g
    where g.object_path = new.object_path and g.completed_at is null
  ) then
    raise exception 'document_awaiting_physical_deletion' using errcode = '42501';
  end if;
  return new;
end;
$separate_delete$;
revoke all on function private.block_relink_pending_invoice_pdf() from public, anon, authenticated;
create trigger a_invoice_documents_relink_guard
  before insert on public.invoice_documents for each row
  execute function private.block_relink_pending_invoice_pdf();

-- Keep existing supply/client purge safe if an orphaned PDF was re-uploaded
-- under a path whose previous GC cycle was already completed.
create or replace function private.enqueue_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs (object_path,invoice_id,requested_by)
  select path,old.id,(select auth.uid())
  from (
    select d.object_path as path from public.invoice_documents d
      where d.invoice_id=old.id
    union
    select o.name as path from storage.objects o
      where o.bucket_id='invoice-originals' and o.name like old.id::text || '/%'
  ) existing_paths
  on conflict (object_path) do update
  set queued_at=now(), requested_by=excluded.requested_by,
      completed_at=null, completed_by=null, attempts=0, last_error=null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_invoice_document_gc() from public, anon, authenticated;

-- A previously completed path may be queued again after a later re-upload.
-- This does not erase the append-only per-action audit in private.invoice_removal_audit.
create or replace function private.enqueue_deleted_invoice_document_gc()
returns trigger language plpgsql security definer set search_path = ''
as $separate_delete$
begin
  insert into private.invoice_document_gc_jobs
      (object_path, invoice_id, requested_by)
  values (old.object_path, old.invoice_id, (select auth.uid()))
  on conflict (object_path) do update
  set queued_at = now(),
      requested_by = excluded.requested_by,
      completed_at = null, completed_by = null,
      attempts = 0, last_error = null
  where private.invoice_document_gc_jobs.completed_at is not null;
  return old;
end;
$separate_delete$;
revoke all on function private.enqueue_deleted_invoice_document_gc() from public, anon, authenticated;

-- PDF removal is a single-document, admin-only operation.
-- It does NOT touch invoices or their period/detail rows.
create or replace function public.admin_remove_invoice_pdf_only_v1(
  p_invoice_id uuid, p_document_id uuid,
  p_confirm_filename text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_doc public.invoice_documents%rowtype;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_doc from public.invoice_documents d
  where d.id = p_document_id and d.invoice_id = p_invoice_id for update;
  if not found then
    return jsonb_build_object('ok',false,'reason','document_not_found');
  end if;
  if v_doc.original_filename is distinct from p_confirm_filename then
    return jsonb_build_object('ok',false,'reason','confirmation_mismatch');
  end if;
  insert into private.invoice_removal_audit
    (kind,invoice_id,document_id,actor_id,reason,snapshot)
  values ('pdf_only',p_invoice_id,p_document_id,(select auth.uid()),
          btrim(p_reason),to_jsonb(v_doc));
  delete from public.invoice_documents d where d.id = p_document_id;
  return jsonb_build_object('ok',true,'mode','pdf_unlinked_cleanup_pending',
    'invoice_id',p_invoice_id,'document_id',p_document_id);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_pdf_only_v1(uuid,uuid,text,text)
  to authenticated;

-- Preview guards one historic invoice, not a supply or a whole billing period.
-- The PDF count and Storage object count are distinct checks: orphaned objects
-- also block energy-history deletion until physically cleaned.
create or replace function public.admin_preview_invoice_history_removal_v1(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_documents bigint;
  v_objects bigint;
  v_pending bigint;
  v_reviews bigint;
  v_rectifications bigint;
  v_incidents bigint;
  v_recommendations bigint;
  v_blocks text[] := array[]::text[];
  v_signature text;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  select count(*) into v_documents from public.invoice_documents where invoice_id=p_invoice_id;
  select count(*) into v_objects from storage.objects
    where bucket_id='invoice-originals' and name like p_invoice_id::text || '/%';
  select count(*) into v_pending from private.invoice_document_gc_jobs
    where invoice_id=p_invoice_id and completed_at is null;
  select count(*) into v_reviews from private.history_change_reviews
    where previous_invoice_id=p_invoice_id or current_invoice_id=p_invoice_id;
  select count(*) into v_rectifications from public.invoices
    where superseded_by=p_invoice_id;
  select count(*) into v_incidents from public.incidents where invoice_id=p_invoice_id;
  select count(*) into v_recommendations from public.recommendations where invoice_id=p_invoice_id;
  if v_documents>0 or v_objects>0 or v_pending>0 then
    v_blocks := array_append(v_blocks,'pdf_documents_or_cleanup_pending');
  end if;
  if v_reviews>0 then v_blocks := array_append(v_blocks,'history_reviews_linked'); end if;
  if v_invoice.superseded_by is not null or v_rectifications>0 then
    v_blocks := array_append(v_blocks,'rectification_chain_linked');
  end if;
  if v_incidents>0 then v_blocks := array_append(v_blocks,'incidents_linked'); end if;
  if v_recommendations>0 then v_blocks := array_append(v_blocks,'recommendations_linked'); end if;
  v_signature := md5(concat_ws('|',v_invoice.id::text,v_invoice.invoice_number,
    v_invoice.supply_id::text,v_invoice.billing_start::text,v_invoice.billing_end::text,
    v_invoice.updated_at::text,v_documents,v_objects,v_pending,v_reviews,
    v_rectifications,v_incidents,v_recommendations,
    coalesce(v_invoice.superseded_by::text,'')));
  return jsonb_build_object(
    'ok',true,'invoice_id',v_invoice.id,'invoice_number',v_invoice.invoice_number,
    'billing_start',v_invoice.billing_start,'billing_end',v_invoice.billing_end,
    'can_delete',cardinality(v_blocks)=0,'blockers',to_jsonb(v_blocks),
    'document_count',v_documents,'object_count',v_objects,
    'review_count',v_reviews,'incident_count',v_incidents,
    'recommendation_count',v_recommendations,'rectification_count',v_rectifications,
    'signature',v_signature
  );
end;
$separate_delete$;
revoke all on function public.admin_preview_invoice_history_removal_v1(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_preview_invoice_history_removal_v1(uuid)
  to authenticated;

-- Only an invoice that passes ALL preconditions can be removed. Its structural
-- snapshot and detailed period rows stay in a private, append-only audit record.
create or replace function public.admin_remove_invoice_history_only_v1(
  p_invoice_id uuid, p_confirm_number text,
  p_expected_signature text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $separate_delete$
declare
  v_invoice public.invoices%rowtype;
  v_preview jsonb;
  v_detail jsonb;
begin
  if (select auth.uid()) is null or private.current_role() is distinct from 'admin' then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 8 and 500 then
    return jsonb_build_object('ok',false,'reason','reason_required');
  end if;
  select * into v_invoice from public.invoices i where i.id=p_invoice_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','invoice_not_found'); end if;
  v_preview := public.admin_preview_invoice_history_removal_v1(p_invoice_id);
  if coalesce((v_preview->>'can_delete')::boolean,false) is not true then
    return jsonb_build_object('ok',false,'reason','linked_data_requires_review',
      'blockers',v_preview->'blockers');
  end if;
  if v_invoice.invoice_number is distinct from p_confirm_number or
     v_preview->>'signature' is distinct from p_expected_signature then
    return jsonb_build_object('ok',false,'reason','confirmation_or_preview_stale');
  end if;
  select jsonb_build_object(
    'invoice',to_jsonb(v_invoice),
    'invoice_energy_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_energy_periods t where t.invoice_id=p_invoice_id),
    'invoice_power_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_power_periods t where t.invoice_id=p_invoice_id),
    'invoice_maximeters',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_maximeters t where t.invoice_id=p_invoice_id),
    'invoice_excesses',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_excesses t where t.invoice_id=p_invoice_id),
    'invoice_reactive',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_reactive t where t.invoice_id=p_invoice_id),
    'invoice_compensation_periods',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_compensation_periods t where t.invoice_id=p_invoice_id),
    'invoice_adjustments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_adjustments t where t.invoice_id=p_invoice_id),
    'invoice_distributor_rights',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_distributor_rights t where t.invoice_id=p_invoice_id),
    'invoice_tax_lines',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_tax_lines t where t.invoice_id=p_invoice_id),
    'invoice_pricing_assessments',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.invoice_pricing_assessments t where t.invoice_id=p_invoice_id)
  ) into v_detail;
  insert into private.invoice_removal_audit
    (kind,invoice_id,actor_id,reason,snapshot)
  values ('history_only',p_invoice_id,(select auth.uid()),btrim(p_reason),v_detail);
  delete from public.invoices i where i.id=p_invoice_id;
  if not found then raise exception 'historic_invoice_deletion_not_committed'; end if;
  return jsonb_build_object('ok',true,'mode','historic_invoice_deleted',
    'invoice_id',p_invoice_id,'audited',true);
end;
$separate_delete$;
revoke all on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.admin_remove_invoice_history_only_v1(uuid,text,text,text)
  to authenticated;
