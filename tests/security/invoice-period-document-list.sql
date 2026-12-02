-- Dedicated synthetic RLS regression for the period PDF download.
-- This transaction leaves the shared fixture unchanged for the older suite.
\set ON_ERROR_STOP on
begin;
create function public.assert_period_docs(p_ok boolean,p_why text)
returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'Period PDF: %',p_why; end if;
end;
$$;

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
insert into storage.objects(bucket_id,name,owner,owner_id,metadata)
select 'invoice-originals', z.invoice_id || '/' || repeat(z.hash,64) || '.pdf',
  '11111111-1111-4111-8111-111111111111'::uuid,
  '11111111-1111-4111-8111-111111111111',
  '{"mimetype":"application/pdf","size":1024}'::jsonb
from (values
 ('aaaaaaaa-0000-4000-8000-000000000003','a'),
 ('aaaaaaaa-0000-4000-8000-000000000003','b'),
 ('aaaaaaaa-0000-4000-8000-000000000004','c')
) as z(invoice_id,hash);
insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
select z.invoice_id::uuid,repeat(z.hash,64),z.invoice_id||'/'||repeat(z.hash,64)||'.pdf',
  'original_'||z.hash||'.pdf',1024,'11111111-1111-4111-8111-111111111111'::uuid
from (values
 ('aaaaaaaa-0000-4000-8000-000000000003','a'),
 ('aaaaaaaa-0000-4000-8000-000000000003','b'),
 ('aaaaaaaa-0000-4000-8000-000000000004','c')
) as z(invoice_id,hash);
select public.assert_period_docs(
 (select count(*)=3 from public.list_invoice_period_documents('aaaaaaaa-0000-4000-8000-000000000003')),
 'Client A must download every document of both invoices in same period');
select public.assert_period_docs(
 (select count(distinct invoice_id)=2 from public.list_invoice_period_documents('aaaaaaaa-0000-4000-8000-000000000003')),
 'Result must include both invoice identities');
reset role;

-- Rectified originals must stay available for the historically authorized client.
update public.invoices set superseded_by='aaaaaaaa-0000-4000-8000-000000000003'
where id='aaaaaaaa-0000-4000-8000-000000000004';
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.assert_period_docs(
 (select count(*)=3 from public.list_invoice_period_documents('aaaaaaaa-0000-4000-8000-000000000003')),
 'Authorized rectified PDF must remain in the period archive');
reset role;

-- A second billing period, even on the same supply, must not leak into this ZIP.
insert into public.invoices(id,supply_id,invoice_number,billing_start,billing_end)
values ('aaaaaaaa-0000-4000-8000-000000000005',
        'aaaaaaaa-0000-4000-8000-000000000002','TEST-A-NEXT',
        '2026-11-01','2026-11-30');
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
insert into storage.objects(bucket_id,name,owner,owner_id,metadata)
values ('invoice-originals','aaaaaaaa-0000-4000-8000-000000000005/'||repeat('d',64)||'.pdf',
  '11111111-1111-4111-8111-111111111111',
  '11111111-1111-4111-8111-111111111111','{"mimetype":"application/pdf","size":1024}');
insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
values ('aaaaaaaa-0000-4000-8000-000000000005',repeat('d',64),
        'aaaaaaaa-0000-4000-8000-000000000005/'||repeat('d',64)||'.pdf',
        'next-period.pdf',1024,'11111111-1111-4111-8111-111111111111');
select public.assert_period_docs(
 (select count(*)=3 from public.list_invoice_period_documents('aaaaaaaa-0000-4000-8000-000000000003')),
 'ZIP must exclude invoices from another billing period');
select public.assert_period_docs(
 (select count(*)=1 from public.list_invoice_period_documents('aaaaaaaa-0000-4000-8000-000000000005')),
 'Other period should return only its own archived invoice');
reset role;

-- B has a different supply with the same period; A must never obtain its PDF.
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
insert into storage.objects(bucket_id,name,owner,owner_id,metadata)
values ('invoice-originals','bbbbbbbb-0000-4000-8000-000000000003/'||repeat('e',64)||'.pdf',
  '22222222-2222-4222-8222-222222222222',
  '22222222-2222-4222-8222-222222222222','{"mimetype":"application/pdf","size":1024}');
insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
values ('bbbbbbbb-0000-4000-8000-000000000003',repeat('e',64),
        'bbbbbbbb-0000-4000-8000-000000000003/'||repeat('e',64)||'.pdf',
        'different-customer.pdf',1024,'22222222-2222-4222-8222-222222222222');
select public.assert_period_docs(
 (select count(*)=1 from public.list_invoice_period_documents('bbbbbbbb-0000-4000-8000-000000000003')),
 'Client B must only see its own PDF');
do $block$
declare blocked boolean := false;
begin
  begin
    perform 1 from public.list_invoice_period_documents('aaaaaaaa-0000-4000-8000-000000000003');
  exception when sqlstate '42501' then blocked := true;
  end;
  if not blocked then raise exception 'Client B accessed A period archive'; end if;
end;
$block$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.assert_period_docs(
 (select count(*)=3 from public.list_invoice_period_documents('aaaaaaaa-0000-4000-8000-000000000003')),
 'A period must exclude same dates of B supply');
reset role;

-- Anonymous sessions have neither EXECUTE privilege nor an auth.uid.
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $block$
declare blocked boolean := false;
begin
  begin
    perform 1 from public.list_invoice_period_documents('aaaaaaaa-0000-4000-8000-000000000003');
  exception when sqlstate '42501' then blocked := true;
  end;
  if not blocked then raise exception 'Anonymous period PDF lookup was permitted'; end if;
end;
$block$;
reset role;
rollback;
\echo 'PERIOD PDF RLS: synthetic all-documents and cross-client checks passed'
