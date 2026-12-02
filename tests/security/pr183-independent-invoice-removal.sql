-- Entirely synthetic, intentionally rolled back at end.
-- Tests PDF-only deletion never touches history, and history-only deletion
-- cannot silently delete a PDF, rectification, incident or linked review.
\set ON_ERROR_STOP on
begin;
create function public.pr183_assert(p_ok boolean,p_why text)
returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'PR183 failed: %',p_why; end if;
end;
$$;

select public.pr183_assert(
 not has_table_privilege('authenticated','public.invoices','DELETE'),
 'Authenticated role must have no direct DELETE grant for invoices');
select public.pr183_assert(
 not has_table_privilege('anon','public.invoices','DELETE'),
 'Anonymous role must have no direct DELETE grant for invoices');
select public.pr183_assert(
 (select count(*)=0 from pg_policies
  where schemaname='public' and tablename='invoices'
    and policyname='invoices_internal_delete'),
 'Legacy internal direct DELETE policy must be removed');

select public.pr183_assert(
 not has_function_privilege('authenticated',
   'public.admin_register_verified_invoice_backup_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('anon',
   'public.admin_register_verified_invoice_backup_v1(text,jsonb)','EXECUTE'),
 'A browser user must never forge a verified external PDF backup');
select public.pr183_assert(
 has_function_privilege('service_role',
   'public.admin_register_verified_invoice_backup_v1(text,jsonb)','EXECUTE'),
 'Authorized offline verifier must be able to register receipts');

-- Nonadmins may not preview or perform ANY destructive action.
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $no_client$
declare blocked boolean := false;
begin
  begin
    perform public.admin_preview_invoice_history_removal_v1('aaaaaaaa-0000-4000-8000-000000000003');
  exception when sqlstate '42501' then blocked := true; end;
  if not blocked then raise exception 'Client could preview destructive historic action'; end if;
  blocked := false;
  begin
    perform public.admin_remove_invoice_pdf_only_v1(
      'aaaaaaaa-0000-4000-8000-000000000003',gen_random_uuid(),'x.pdf','reason long enough');
  exception when sqlstate '42501' then blocked := true; end;
  if not blocked then raise exception 'Client could remove an arbitrary PDF'; end if;
end;
$no_client$;

-- A user may still upload its own PDF normally; deletion is admin only.
insert into storage.objects(bucket_id,name,owner,owner_id,metadata)
values ('invoice-originals','aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
'11111111-1111-4111-8111-111111111111',
'11111111-1111-4111-8111-111111111111',
'{"mimetype":"application/pdf","size":1024}'::jsonb);
insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
values ('aaaaaaaa-0000-4000-8000-000000000003',repeat('a',64),
'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
'only-a.pdf',1024,'11111111-1111-4111-8111-111111111111');

reset role;
insert into public.invoice_energy_periods(invoice_id,consumption_kwh)
values ('aaaaaaaa-0000-4000-8000-000000000003',123.456);

set role authenticated;
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',false);
select public.pr183_assert(
 (select (public.admin_preview_invoice_history_removal_v1('aaaaaaaa-0000-4000-8000-000000000003')->>'can_delete')::boolean = false),
 'Historical deletion must be blocked by any archived original PDF'
);
select public.pr183_assert(
 (public.admin_remove_invoice_pdf_only_v1(
 'aaaaaaaa-0000-4000-8000-000000000003',
 (select id from public.invoice_documents where original_filename='only-a.pdf'),
 'wrong filename','Administratively remove wrong file')->>'ok')::boolean=false,
 'Wrong filename confirmation should never delete PDF metadata'
);
select public.pr183_assert(
 (select count(*)=1 from public.invoice_documents where invoice_id='aaaaaaaa-0000-4000-8000-000000000003'),
 'PDF still exists after wrong confirmation'
);
-- Even an administrator cannot delete without a local encrypted proof.
select public.pr183_assert(
 (public.admin_remove_invoice_pdf_only_v1(
 'aaaaaaaa-0000-4000-8000-000000000003',
 (select id from public.invoice_documents where original_filename='only-a.pdf'),
 'only-a.pdf','Attempt unbacked synthetic PDF removal')->>'reason')
  = 'verified_external_backup_required',
 'Original PDF deletion must fail closed until the exact PDF is backed up'
);
select public.pr183_assert(
 (select count(*)=1 from public.invoice_documents
   where invoice_id='aaaaaaaa-0000-4000-8000-000000000003'),
 'Unbacked PDF must remain linked and downloadable');
reset role;
set role service_role;
select public.pr183_assert(
 (public.admin_register_verified_invoice_backup_v1(
   repeat('f',64),
   jsonb_build_array(jsonb_build_object(
     'object_path','aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
     'sha256',repeat('a',64),'size_bytes',1024
   )))->>'registered')::int=1,
 'Trusted local verifier could not register synthetic encrypted backup');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',false);

select public.pr183_assert(
 (public.admin_remove_invoice_pdf_only_v1(
 'aaaaaaaa-0000-4000-8000-000000000003',
 (select id from public.invoice_documents where original_filename='only-a.pdf'),
 'only-a.pdf','Delete synthetic original PDF only')->>'ok')::boolean=true,
 'Admin should remove only PDF metadata'
);
select public.pr183_assert(
 (select count(*)=0 from public.invoice_documents where invoice_id='aaaaaaaa-0000-4000-8000-000000000003'),
 'PDF metadata must be removed'
);
select public.pr183_assert(
 (select count(*)=1 from public.invoices where id='aaaaaaaa-0000-4000-8000-000000000003'),
 'PDF deletion must never delete historical invoice'
);
reset role;
select public.pr183_assert(
 (select consumption_kwh=123.456 from public.invoice_energy_periods
 where invoice_id='aaaaaaaa-0000-4000-8000-000000000003'),
 'PDF deletion must preserve period consumption'
);
select public.pr183_assert(
 (select count(*)=1 from private.invoice_removal_audit where kind='pdf_only'),
 'PDF removal audit missing'
);
select public.pr183_assert(
 (select count(*)=1 from private.invoice_document_gc_jobs where completed_at is null),
 'Physical PDF removal must be queued'
);
set role authenticated;
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',false);
select public.pr183_assert(
 (select (public.admin_preview_invoice_history_removal_v1('aaaaaaaa-0000-4000-8000-000000000003')->>'can_delete')::boolean = false),
 'History deletion must stay blocked until Storage API physically removes the PDF'
);
-- The old object cannot be relinked while the GC job is pending.
do $relink_block$
declare denied boolean := false;
begin
 begin
   insert into public.invoice_documents(invoice_id,sha256,object_path,original_filename,size_bytes,uploaded_by)
   values ('aaaaaaaa-0000-4000-8000-000000000003',repeat('a',64),
     'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf',
     'relink.pdf',1024,'99999999-9999-4999-8999-999999999999');
 exception when sqlstate '42501' then denied := true;
 end;
 if not denied then raise exception 'Pending delete object was relinked'; end if;
end;
$relink_block$;

-- Simulate Storage API physical deletion ONLY in this disposable PostgreSQL fixture.
delete from storage.objects where bucket_id='invoice-originals'
  and name='aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf';
select public.pr183_assert(
 (public.admin_confirm_invoice_file_deletion(
 'aaaaaaaa-0000-4000-8000-000000000003/'||repeat('a',64)||'.pdf')->>'ok')::boolean,
 'GC confirmation failed after physical deletion'
);
select public.pr183_assert(
 (select (public.admin_preview_invoice_history_removal_v1('aaaaaaaa-0000-4000-8000-000000000003')->>'can_delete')::boolean),
 'History preview should allow isolated invoice after the PDF is independently removed'
);

select public.pr183_assert(
 (public.admin_remove_invoice_history_only_v1(
 'aaaaaaaa-0000-4000-8000-000000000003','INCORRECT', 'wrong signature',
 'Delete invoice historical data only')->>'ok')::boolean=false,
 'Wrong invoice confirmation must not delete any data'
);
select public.pr183_assert(
 (select count(*)=1 from public.invoices where id='aaaaaaaa-0000-4000-8000-000000000003'),
 'Invoice must survive failed confirmation'
);
select public.pr183_assert(
 (public.admin_remove_invoice_history_only_v1(
 'aaaaaaaa-0000-4000-8000-000000000003','TEST-A-1',
 public.admin_preview_invoice_history_removal_v1('aaaaaaaa-0000-4000-8000-000000000003')->>'signature',
 'Remove synthetic historical invoice data')->>'ok')::boolean=true,
 'History delete should remove one fully isolated invoice'
);
select public.pr183_assert(
 (select count(*)=0 from public.invoices where id='aaaaaaaa-0000-4000-8000-000000000003'),
 'Deleted invoice still in historical data'
);
reset role;
select public.pr183_assert(
 (select count(*)=0 from public.invoice_energy_periods where invoice_id='aaaaaaaa-0000-4000-8000-000000000003'),
 'Deleted invoice still contributes period consumption'
);
select public.pr183_assert(
 (select count(*)=1 from public.invoices where id='aaaaaaaa-0000-4000-8000-000000000004'),
 'History deletion wrongly affected a different invoice from the same supply'
);
select public.pr183_assert(
 (select snapshot->'invoice'->>'invoice_number'='TEST-A-1' and
   jsonb_array_length(snapshot->'invoice_energy_periods')=1
  from private.invoice_removal_audit where kind='history_only'),
 'Private historic audit did not capture invoice and period detail'
);

-- Rectification chain and linked reviews block deletion.
reset role;
insert into public.invoices(id,supply_id,invoice_number,superseded_by)
values ('aaaaaaaa-0000-4000-8000-000000000006',
 'aaaaaaaa-0000-4000-8000-000000000002','RECTIFIED-A',
 'aaaaaaaa-0000-4000-8000-000000000004');
set role authenticated;
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',false);
select public.pr183_assert(
 (select (public.admin_preview_invoice_history_removal_v1('aaaaaaaa-0000-4000-8000-000000000004')->>'can_delete')::boolean=false),
 'Rectification chain must prevent silent historical deletion'
);
reset role;
insert into private.history_change_reviews(previous_invoice_id,current_invoice_id)
values ('aaaaaaaa-0000-4000-8000-000000000004','aaaaaaaa-0000-4000-8000-000000000006');
set role authenticated;
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',false);
select public.pr183_assert(
 (select (public.admin_preview_invoice_history_removal_v1('aaaaaaaa-0000-4000-8000-000000000004')->>'can_delete')::boolean=false),
 'Linked review must prevent history data deletion'
);
reset role;
rollback;
\echo 'PR183 separated PDF / history deletion security: ALL synthetic cases passed'
