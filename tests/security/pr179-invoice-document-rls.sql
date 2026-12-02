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
\echo 'PR179 RLS ISOLATION: ALL SYNTHETIC SCENARIOS PASSED'
