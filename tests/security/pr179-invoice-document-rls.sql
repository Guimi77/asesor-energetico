\set ON_ERROR_STOP on
-- Runs ONLY against the synthetic PostgreSQL fixture, never against production.
create function public.pr179_assert(p_ok boolean, p_message text)
returns void language plpgsql as $$
begin
  if p_ok is distinct from true then
    raise exception 'PR179 FAIL: %', p_message;
  end if;
end;
$$;
select public.pr179_assert(
  (select public is false from storage.buckets where id='invoice-originals'),
  'invoice bucket must remain private'
);

-- Client A can archive a PDF for its own currently active invoice.
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
insert into storage.objects(bucket_id,name,owner,owner_id,metadata) values (
  'invoice-originals',
  'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
  '11111111-1111-4111-8111-111111111111',
  '11111111-1111-4111-8111-111111111111',
  '{"mimetype":"application/pdf","size":2048}'::jsonb
);
insert into public.invoice_documents(
  invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by
) values (
  'aaaaaaaa-0000-4000-8000-000000000003',repeat('a',64),
  'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
  'test-a.pdf',2048,'11111111-1111-4111-8111-111111111111'
);
select public.pr179_assert((select count(*)=1 from public.invoice_documents), 'A must see own document');
select public.pr179_assert(
 (select count(*)=1 from storage.objects where bucket_id='invoice-originals'),
 'A must access own archived object'
);

-- Client B cannot read or link any of A's documents.
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
select public.pr179_assert((select count(*)=0 from public.invoice_documents),'B must not see A metadata');
select public.pr179_assert(
 (select count(*)=0 from storage.objects where bucket_id='invoice-originals'),
 'B must not see A PDF object'
);
do $$
declare rejected boolean := false; sqlstate_seen text;
begin
  begin
    insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
    values ('aaaaaaaa-0000-4000-8000-000000000003',repeat('a',64),
     'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
     'stolen.pdf',2048,'22222222-2222-4222-8222-222222222222');
  exception when others then
    get stacked diagnostics sqlstate_seen = RETURNED_SQLSTATE;
    rejected := sqlstate_seen in ('42501','23505');
  end;
  if not rejected then raise exception 'B forged metadata for client A or unexpected error: %',sqlstate_seen; end if;
end;
$$;

do $$
declare rejected boolean := false; sqlstate_seen text;
begin
  begin
    insert into storage.objects(bucket_id,name,owner,owner_id,metadata) values (
      'invoice-originals',
      'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('b',64)||'.pdf',
      '22222222-2222-4222-8222-222222222222',
      '22222222-2222-4222-8222-222222222222',
      '{"mimetype":"application/pdf","size":1024}'::jsonb
    );
  exception when others then
    get stacked diagnostics sqlstate_seen = RETURNED_SQLSTATE;
    rejected := (sqlstate_seen = '42501');
  end;
  if not rejected then raise exception 'B uploaded into A path or unexpected error: %',sqlstate_seen; end if;
end;
$$;

-- An unauthenticated caller cannot list metadata.
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$
declare rejected boolean := false; sqlstate_seen text; n bigint;
begin
  begin
    select count(*) into n from public.invoice_documents;
  exception when others then
    get stacked diagnostics sqlstate_seen = RETURNED_SQLSTATE;
    rejected := sqlstate_seen = '42501';
  end;
  if not rejected then raise exception 'Anon could query private metadata'; end if;
end;
$$;

-- Client A cannot register a missing file, or adopt an upload owned by B.
reset role;
insert into storage.objects(bucket_id,name,owner,owner_id,metadata) values (
  'invoice-originals',
  'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('c',64)||'.pdf',
  '22222222-2222-4222-8222-222222222222',
  '22222222-2222-4222-8222-222222222222',
  '{"mimetype":"application/pdf","size":1024}'::jsonb
);
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$
declare rejected boolean := false; sqlstate_seen text;
begin
  begin
    insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
    values ('aaaaaaaa-0000-4000-8000-000000000003',repeat('d',64),
     'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('d',64)||'.pdf',
     'does-not-exist.pdf',1024,'11111111-1111-4111-8111-111111111111');
  exception when others then
    get stacked diagnostics sqlstate_seen = RETURNED_SQLSTATE;
    rejected := sqlstate_seen = '42501';
  end;
  if not rejected then raise exception 'Missing object was attached or unexpected error: %',sqlstate_seen; end if;
end;
$$;
do $$
declare rejected boolean := false; sqlstate_seen text;
begin
  begin
    insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
    values ('aaaaaaaa-0000-4000-8000-000000000003',repeat('c',64),
     'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('c',64)||'.pdf',
     'foreign-owner.pdf',1024,'11111111-1111-4111-8111-111111111111');
  exception when others then
    get stacked diagnostics sqlstate_seen = RETURNED_SQLSTATE;
    rejected := sqlstate_seen = '42501';
  end;
  if not rejected then raise exception 'Foreign-owned object was attached or unexpected error: %',sqlstate_seen; end if;
end;
$$;
do $$
declare rejected boolean := false; sqlstate_seen text;
begin
  begin
    insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
    values ('aaaaaaaa-0000-4000-8000-000000000003',repeat('a',64),
     'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
     'duplicate.pdf',2048,'11111111-1111-4111-8111-111111111111');
  exception when others then
    get stacked diagnostics sqlstate_seen = RETURNED_SQLSTATE;
    rejected := sqlstate_seen = '23505';
  end;
  if not rejected then raise exception 'Duplicate document was accepted or unexpected error: %',sqlstate_seen; end if;
end;
$$;

-- Even if invoices RLS hides a superseded invoice, its existing document
-- must remain visible to the authorized customer, not to another customer.
reset role;
update public.invoices
  set superseded_by='aaaaaaaa-0000-4000-8000-000000000004'
  where id='aaaaaaaa-0000-4000-8000-000000000003';
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.pr179_assert(
 (select count(*)=0 from public.invoices where id='aaaaaaaa-0000-4000-8000-000000000003'),
 'Superseded invoice itself must remain filtered'
);
select public.pr179_assert(
 (select count(*)=1 from public.invoice_documents),
 'Authorized user must retain original document of superseded invoice'
);
select public.pr179_assert(
 (select count(*)=1 from storage.objects where bucket_id='invoice-originals'
  and name='aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf'),
 'Authorized user must still download superseded document'
);

-- Revoking access to client A must also revoke document and object access.
reset role;
delete from public.client_users where user_id='11111111-1111-4111-8111-111111111111';
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.pr179_assert((select count(*)=0 from public.invoice_documents), 'Revoked user can see documents');
select public.pr179_assert((select count(*)=0 from storage.objects where bucket_id='invoice-originals'), 'Revoked user can see objects');

-- Internal staff remains able to inspect historical originals after revocation.
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',false);
select public.pr179_assert((select count(*)=1 from public.invoice_documents), 'Admin must access archived document');
select public.pr179_assert(
 (select count(*)=1 from storage.objects where bucket_id='invoice-originals'
  and name='aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf'),
 'Admin must access archived object'
);

-- Changing the current client assignment MUST NOT silently give the
-- replacement client access to the former client's original PDFs.
reset role;
insert into public.client_users(user_id,client_id) values
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
update public.holders set client_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
 where id='aaaaaaaa-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.pr179_assert(
 (select count(*)=1 from public.invoice_documents),
 'Former customer must retain access to its historical original'
);
select public.pr179_assert(
 (select count(*)=1 from storage.objects where bucket_id='invoice-originals'
  and name='aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf'),
 'Former customer must be able to read its own historical original'
);
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.pr179_assert(
 (select count(*)=0 from public.invoice_documents),
 'New supply customer must not see previous customer PDF'
);
select public.pr179_assert(
 (select count(*)=0 from storage.objects where bucket_id='invoice-originals'),
 'New supply customer must not download previous customer PDF'
);
reset role;
update public.holders set client_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
 where id='aaaaaaaa-0000-4000-8000-000000000001';

-- A purge must never leave inaccessible permanent files without an audit trail.
-- The synthetic fixture directly deletes a fake storage.objects row below to
-- emulate the Storage API only. Production MUST use storage.remove().
reset role;
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',false);
-- This old purge scenario now requires an independent encrypted-backup
-- receipt for the LINKED PDF. The orphan remains covered by the GC queue.
insert into private.invoice_backup_receipts(object_path,sha256,size_bytes,archive_sha256)
select d.object_path,d.sha256,d.size_bytes,repeat('e',64)
from public.invoice_documents d
where d.invoice_id='aaaaaaaa-0000-4000-8000-000000000003';
delete from public.invoices where id='aaaaaaaa-0000-4000-8000-000000000003';
select public.pr179_assert(
 (select count(*)=0 from public.invoice_documents),
 'Document metadata must cascade when administrative purge deletes invoice'
);
select public.pr179_assert(
 (select count(*)=2 from private.invoice_document_gc_jobs g where g.completed_at is null),
 'Both the linked document and the previously orphaned PDF must be queued'
);
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
do $gc_regression$
declare rejected boolean := false;
begin
  begin
    perform 1 from public.admin_pending_invoice_file_deletions(50);
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Client B obtained the admin deletion queue'; end if;
end;
$gc_regression$;
select public.pr179_assert(
 (select count(*)=0 from storage.objects where bucket_id='invoice-originals'),
 'Client B must not see pending-deletion objects'
);
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',false);
select public.pr179_assert(
 (select count(*)=2 from public.admin_pending_invoice_file_deletions(50)),
 'Admin must list pending deletion work for retries'
);
select public.pr179_assert(
 (public.admin_confirm_invoice_file_deletion(
 'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf')->>'ok')::boolean = false,
 'Must not acknowledge before the physical Storage object is removed'
);
-- Emulate Storage API DELETE on synthetic fixture only.
delete from storage.objects where bucket_id='invoice-originals'
  and name in ('aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
               'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('c',64)||'.pdf');
select public.pr179_assert(
 (public.admin_confirm_invoice_file_deletion(
 'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf')->>'ok')::boolean,
 'Admin must acknowledge deleted original PDF'
);
select public.pr179_assert(
 (public.admin_confirm_invoice_file_deletion(
 'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('c',64)||'.pdf')->>'ok')::boolean,
 'Admin must acknowledge cleaned orphan PDF'
);
reset role;
select public.pr179_assert(
 (select count(*)=0 from private.invoice_document_gc_jobs where completed_at is null),
 'Outbox must be empty after successful Storage API removal'
);
select public.pr179_assert(
 (select count(*)=2 from private.invoice_document_gc_jobs where completed_at is not null),
 'Completed deletion jobs must preserve an audit trail'
);

\echo 'PR179 RLS ISOLATION: ALL SYNTHETIC SCENARIOS PASSED'
