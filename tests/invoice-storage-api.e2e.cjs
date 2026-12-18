'use strict';
// Live Auth + Storage API checks on a throwaway LOCAL Supabase CLI stack only.
// Never point this script at a connected/production Supabase project.
const assert=require('node:assert/strict');
const { execFileSync }=require('node:child_process');
const { createHash }=require('node:crypto');
const { createClient }=require('@supabase/supabase-js');

const output=execFileSync('supabase',['status','-o','env'],{
  cwd:'.pr179-local-storage',encoding:'utf8',stdio:['ignore','pipe','pipe']
});
const vars=Object.fromEntries(output.split('\n').map(line=>{
  const match=line.match(/^([A-Z_]+)=(.*)$/);
  return match?[match[1],match[2].replace(/^["']|["']$/g,'')]:[];
}).filter(x=>x.length===2));
const url=vars.API_URL;
const anonKey=vars.ANON_KEY;
const serviceKey=vars.SERVICE_ROLE_KEY;
if(!url?.startsWith('http://127.0.0.1:')&&!url?.startsWith('http://localhost:'))
  throw Error('Refusing to test non-local Supabase API URL');
if(!anonKey||!serviceKey)throw Error('Local Supabase credentials not available');

const makeClient=(key)=>createClient(url,key,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
});
const service=makeClient(serviceKey);
const idA='aaaaaaaa-0000-4000-8000-000000000003';
const idA2='aaaaaaaa-0000-4000-8000-000000000004';
const idB='bbbbbbbb-0000-4000-8000-000000000003';
const supplyA='aaaaaaaa-0000-4000-8000-000000000002';
const supplyB='bbbbbbbb-0000-4000-8000-000000000002';
const clientA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const clientB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const holderA='aaaaaaaa-0000-4000-8000-000000000001';
const holderB='bbbbbbbb-0000-4000-8000-000000000001';
const BUCKET='invoice-originals';
const pdf=Buffer.from('%PDF-1.4\n% synthetic fixture, no real people, no real CUPS\n');
const sha=createHash('sha256').update(pdf).digest('hex');
const pathA=idA+'/'+sha+'.pdf';
const pdf2=Buffer.from('%PDF-1.4\n% second synthetic invoice, same billing period\n');
const sha2=createHash('sha256').update(pdf2).digest('hex');
const pathA2=idA2+'/'+sha2+'.pdf';
const recorded=[];
function pass(msg){recorded.push(msg);process.stdout.write('PASS: '+msg+'\n');}
function check(error,desc){if(error)throw Error(desc+': '+String(error.message||error));}
async function newUser(name,role){
  const email='pr179-'+name+'@example.invalid';
  const password='Synthetic-Only-Pass-2026-'+name;
  const {data,error}=await service.auth.admin.createUser({
    email,password,email_confirm:true
  });
  check(error,'Create synthetic local account '+name);
  assert.ok(data?.user?.id);
  const api=makeClient(anonKey);
  const result=await api.auth.signInWithPassword({email,password});
  check(result.error,'Authenticate synthetic '+name);
  assert.ok(result.data?.session?.access_token);
  return {id:data.user.id,role,api};
}
async function add(table,rows){
  const {error}=await service.from(table).insert(rows);
  check(error,'Seed synthetic '+table);
}
async function run(){
  const [a,b,admin]=await Promise.all([
    newUser('client-a','client'),
    newUser('client-b','client'),
    newUser('admin','admin')
  ]);
  await add('profiles',[a,b,admin].map(x=>({id:x.id,role:x.role,active:true})));
  await add('clients',[{id:clientA,status:'active'},{id:clientB,status:'active'}]);
  await add('client_users',[{user_id:a.id,client_id:clientA},{user_id:b.id,client_id:clientB}]);
  await add('holders',[{id:holderA,client_id:clientA,tax_id:'B12345678'},{id:holderB,client_id:clientB,tax_id:'B87654321'}]);
  await add('supplies',[{id:supplyA,holder_id:holderA},{id:supplyB,holder_id:holderB}]);
  await add('invoices',[
    {id:idA,supply_id:supplyA,invoice_number:'SYN-A-1',billing_start:'2026-10-01',billing_end:'2026-10-31',source_holder_tax_id:'ESB12345678'},
    {id:idA2,supply_id:supplyA,invoice_number:'SYN-A-2',billing_start:'2026-10-01',billing_end:'2026-10-31',source_holder_tax_id:'ESB12345678'},
    {id:idB,supply_id:supplyB,invoice_number:'SYN-B-1',billing_start:'2026-10-01',billing_end:'2026-10-31',source_holder_tax_id:'B87654321'}
  ]);
  pass('Local Auth issued three real client/admin sessions against synthetic records');

  const anonymous=makeClient(anonKey);
  const deniedAnonymous=await anonymous.storage.from(BUCKET).download(pathA);
  assert.ok(deniedAnonymous.error,'anonymous attempted download must be rejected');
  pass('Anonymous authenticated-object download denied');

  const invalidB=await b.api.storage.from(BUCKET).upload(pathA,
    new Blob([pdf],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false});
  assert.ok(invalidB.error,'client B may not upload into A invoice path');
  pass('Client B cannot upload to Client A invoice path');

  const uploaded=await a.api.storage.from(BUCKET).upload(pathA,
    new Blob([pdf],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false,cacheControl:'0'});
  check(uploaded.error,'Client A Storage API upload');
  assert.equal(uploaded.data?.path,pathA);
  pass('Client A uploaded a synthetic private PDF through real Storage API');

  const {data:meta,error:metaError}=await a.api.from('invoice_documents').insert({
    invoice_id:idA,sha256:sha,object_path:pathA,original_filename:'synthetic-a.pdf',
    size_bytes:pdf.byteLength,content_type:'application/pdf',uploaded_by:a.id
  }).select('id').single();
  check(metaError,'Client A metadata insert with ownership trigger');
  assert.ok(meta?.id);
  pass('Document metadata linked to validated invoice and verified Storage owner');
  pass('Optional ES prefix on Spanish holder fiscal ID is accepted without changing documentary ownership');

  // Same real Storage API, second invoice in the same billing period.
  const second=await a.api.storage.from(BUCKET).upload(pathA2,
    new Blob([pdf2],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false,cacheControl:'0'});
  check(second.error,'Client A upload second invoice of the same billing period');
  const secondMeta=await a.api.from('invoice_documents').insert({
    invoice_id:idA2,sha256:sha2,object_path:pathA2,original_filename:'synthetic-a2.pdf',
    size_bytes:pdf2.byteLength,content_type:'application/pdf',uploaded_by:a.id
  });
  check(secondMeta.error,'Link second invoice original');
  const periodDocs=await a.api.rpc('list_invoice_period_documents',{p_invoice_id:idA});
  check(periodDocs.error,'List all originals from both invoices in same period');
  assert.equal(periodDocs.data.length,2);
  assert.deepEqual(new Set(periodDocs.data.map(x=>x.object_path)),new Set([pathA,pathA2]));
  const bPeriod=await b.api.rpc('list_invoice_period_documents',{p_invoice_id:idA});
  assert.ok(bPeriod.error,'Client B must not enumerate client A period');
  const anonPeriod=await anonymous.rpc('list_invoice_period_documents',{p_invoice_id:idA});
  assert.ok(anonPeriod.error,'Anonymous must not enumerate private invoice originals');
  pass('Real API lists every PDF of same billing period, denies other customers');

  const supersede=await service.from('invoices').update({superseded_by:idA}).eq('id',idA2);
  check(supersede.error,'Mark second synthetic invoice superseded');
  const originalDocs=await a.api.rpc('list_invoice_period_documents',{p_invoice_id:idA});
  check(originalDocs.error,'Query authorized rectified PDF originals');
  assert.equal(originalDocs.data.length,2);
  pass('Real API keeps rectified original in period without bypassing client ownership');

  const changedTax=await service.from('holders').update({tax_id:'B00000000'}).eq('id',holderA);
  check(changedTax.error,'Simulate mismatched historical holder fiscal identity');
  const mismatched=await a.api.from('invoice_documents').insert({
    invoice_id:idA,sha256:sha,object_path:pathA,original_filename:'synthetic-wrong-holder.pdf',
    size_bytes:pdf.byteLength,content_type:'application/pdf',uploaded_by:a.id
  });
  assert.ok(mismatched.error,'Changed tax identity must not grant original PDF association');
  const restoredTax=await service.from('holders').update({tax_id:'B12345678'}).eq('id',holderA);
  check(restoredTax.error,'Restore synthetic holder tax ID');
  pass('Historical holder identity mismatch is rejected for manual review');

  const duplicated=await a.api.storage.from(BUCKET).upload(pathA,
    new Blob([pdf],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false});
  assert.ok(duplicated.error,'Immutable PDF should reject identical re-upload');
  const repeated=await a.api.from('invoice_documents').insert({
    invoice_id:idA,sha256:sha,object_path:pathA,original_filename:'synthetic-a.pdf',
    size_bytes:pdf.byteLength,content_type:'application/pdf',uploaded_by:a.id
  });
  assert.ok(repeated.error,'Metadata duplicate should be rejected');
  pass('Storage refuses replacement and DB refuses duplicate metadata');

  const foreign=await b.api.from('invoice_documents')
    .select('id,invoice_id').eq('invoice_id',idA);
  assert.ok(foreign.error||foreign.data?.length===0,'B should not see A metadata');
  const foreignDownload=await b.api.storage.from(BUCKET).download(pathA);
  assert.ok(foreignDownload.error,'B should not download A PDF');
  pass('Client B cannot see or download Client A document');

  const allowed=await a.api.storage.from(BUCKET).download(pathA);
  check(allowed.error,'Client A authenticated download');
  assert.deepEqual(Buffer.from(await allowed.data.arrayBuffer()),pdf);
  const adminDownload=await admin.api.storage.from(BUCKET).download(pathA);
  check(adminDownload.error,'Admin authenticated download');
  assert.deepEqual(Buffer.from(await adminDownload.data.arrayBuffer()),pdf);
  pass('Client A and active administrator can download identical original bytes');

  // Change the current supply's client. Existing PDFs must stay confidential
  // to the client that owned them when originally archived.
  const transfer=await service.from('holders').update({client_id:clientB}).eq('id',holderA);
  check(transfer.error,'Synthetic change of current holder/client assignment');
  const formerOwner=await a.api.storage.from(BUCKET).download(pathA);
  check(formerOwner.error,'Original document owner retained access after transfer');
  assert.deepEqual(Buffer.from(await formerOwner.data.arrayBuffer()),pdf);
  const newHolder=await b.api.storage.from(BUCKET).download(pathA);
  assert.ok(newHolder.error,'New supply owner may not view old client PDF');
  pass('Later supply reassignment does not transfer historical PDF confidentiality');
  const restore=await service.from('holders').update({client_id:clientA}).eq('id',holderA);
  check(restore.error,'Restore isolated fixture after ownership transfer');

  const fakePublicUrl=service.storage.from(BUCKET).getPublicUrl(pathA).data.publicUrl;
  const publicResponse=await fetch(fakePublicUrl);
  assert.notEqual(publicResponse.status,200,'Private original must not be accessible via public URL');
  pass('Unauthenticated public URL access denied');

  const before=await admin.api.rpc('admin_pending_invoice_file_deletions',{p_limit:50});
  check(before.error,'Admin pending deletion RPC');
  assert.equal(before.data.length,0);
  // PostgREST operations use service role only for synthetic setup and
  // administrative fixture deletion, never to bypass Storage RLS checks.
  // Even the existing administrative invoice purge must not remove a LINKED
  // original until a verified encrypted backup receipt exists.
  const unbackedPurge=await service.from('invoices').delete().eq('id',idA);
  assert.ok(unbackedPurge.error,'Cascaded delete without PDF backup receipt must be denied');
  const verifiedInitial=await service.rpc('admin_register_verified_invoice_backup_v1',{
    p_archive_sha256:'e'.repeat(64),
    p_documents:[{object_path:pathA,sha256:sha,size_bytes:pdf.byteLength}]
  });
  check(verifiedInitial.error,'Trusted synthetic encrypted-backup receipt for original A');
  assert.equal(verifiedInitial.data?.registered,1);
  const deleteInvoice=await service.from('invoices').delete().eq('id',idA);
  check(deleteInvoice.error,'Simulate existing admin purge transaction');
  const pending=await admin.api.rpc('admin_pending_invoice_file_deletions',{p_limit:50});
  check(pending.error,'Read transactional GC outbox as admin');
  assert.ok(pending.data.some(x=>x.object_path===pathA));
  const cannotRead=await a.api.storage.from(BUCKET).download(pathA);
  assert.ok(cannotRead.error,'Deleted invoice must revoke client PDF access');
  const cannotList=await b.api.rpc('admin_pending_invoice_file_deletions',{p_limit:50});
  assert.ok(cannotList.error,'Non-admin must not read GC outbox');
  pass('Purging invoice revokes client access and queues physical PDF removal');

  const beforeAck=await admin.api.rpc('admin_confirm_invoice_file_deletion',{p_object_path:pathA});
  check(beforeAck.error,'Admin GC confirmation precondition call');
  assert.equal(beforeAck.data?.ok,false,'Cannot claim delete while Storage object exists');
  const removal=await admin.api.storage.from(BUCKET).remove([pathA]);
  check(removal.error,'Admin deletes queued PDF via real Storage API');
  const ack=await admin.api.rpc('admin_confirm_invoice_file_deletion',{p_object_path:pathA});
  check(ack.error,'Admin confirms physically deleted PDF');
  assert.equal(ack.data?.ok,true);
  const final=await admin.api.rpc('admin_pending_invoice_file_deletions',{p_limit:50});
  check(final.error,'Confirm empty GC outbox');
  assert.equal(final.data.length,0);
  pass('Storage API physically deletes queued PDF and audit outbox closes only after confirmation');

  // Prove the two destructive operations are separate under REAL HTTP Auth RLS.
  const secondId=await service.from('invoice_documents').select('id')
    .eq('invoice_id',idA2).single();
  check(secondId.error,'Find synthetic second invoice PDF document');
  const deniedDelete=await b.api.rpc('admin_remove_invoice_pdf_only_v1',{
    p_invoice_id:idA2,p_document_id:secondId.data.id,
    p_confirm_filename:'synthetic-a2.pdf',p_reason:'Synthetic client denial test'
  });
  assert.ok(deniedDelete.error,'Client must never call administrative PDF-only deletion');
  const unbacked=await admin.api.rpc('admin_remove_invoice_pdf_only_v1',{
    p_invoice_id:idA2,p_document_id:secondId.data.id,
    p_confirm_filename:'synthetic-a2.pdf',p_reason:'Test deletion without offline backup'
  });
  check(unbacked.error,'Unbacked PDF deletion should return controlled rejection');
  assert.equal(unbacked.data?.reason,'verified_external_backup_required');
  const forgedProof=await admin.api.rpc('admin_register_verified_invoice_backup_v1',{
    p_archive_sha256:'f'.repeat(64),p_documents:[{
      object_path:pathA2,sha256:sha2,size_bytes:pdf2.byteLength
    }]
  });
  assert.ok(forgedProof.error,'An admin browser must not be able to forge offline backup proof');
  const verified=await service.rpc('admin_register_verified_invoice_backup_v1',{
    p_archive_sha256:'f'.repeat(64),p_documents:[{
      object_path:pathA2,sha256:sha2,size_bytes:pdf2.byteLength
    }]
  });
  check(verified.error,'Synthetic trusted verifier receipt');
  assert.equal(verified.data?.registered,1);
  pass('Real API blocks irreversible PDF removal without a trusted encrypted-backup receipt');

  const pdfOnly=await admin.api.rpc('admin_remove_invoice_pdf_only_v1',{
    p_invoice_id:idA2,p_document_id:secondId.data.id,
    p_confirm_filename:'synthetic-a2.pdf',p_reason:'Synthetic admin PDF-only removal'
  });
  check(pdfOnly.error,'Admin PDF-only deletion');
  assert.equal(pdfOnly.data?.mode,'pdf_unlinked_cleanup_pending');
  const pdfGone=await a.api.storage.from(BUCKET).download(pathA2);
  assert.ok(pdfGone.error,'Customer download must be revoked immediately after PDF metadata removal');
  const stillInvoice=await service.from('invoices').select('id').eq('id',idA2).single();
  check(stillInvoice.error,'PDF-only deletion must retain invoice data');
  assert.equal(stillInvoice.data.id,idA2);
  pass('Real API PDF-only deletion unlinks one PDF without deleting its invoice');

  const pendingSecond=await admin.api.rpc('admin_pending_invoice_file_deletions',{p_limit:50});
  check(pendingSecond.error,'Queue physical removal for PDF-only delete');
  assert.ok(pendingSecond.data.some(x=>x.object_path===pathA2));
  const physicallyRemoved=await admin.api.storage.from(BUCKET).remove([pathA2]);
  check(physicallyRemoved.error,'Storage API delete selected PDF');
  const closed=await admin.api.rpc('admin_confirm_invoice_file_deletion',{p_object_path:pathA2});
  check(closed.error,'Finish queued physical deletion');
  assert.equal(closed.data?.ok,true);
  pass('Real Storage API physically removes only the explicitly selected PDF');

  const anonHistory=await anonymous.rpc('admin_preview_invoice_history_removal_v1',{p_invoice_id:idB});
  assert.ok(anonHistory.error,'Unauthenticated user may not preview history deletion');
  const clientHistory=await b.api.rpc('admin_preview_invoice_history_removal_v1',{p_invoice_id:idB});
  assert.ok(clientHistory.error,'Client may not preview administrative history deletion');
  const ready=await admin.api.rpc('admin_preview_invoice_history_removal_v1',{p_invoice_id:idB});
  check(ready.error,'Admin preview of independent B invoice without PDF');
  assert.equal(ready.data?.can_delete,true);
  const historyOnly=await admin.api.rpc('admin_remove_invoice_history_only_v1',{
    p_invoice_id:idB,p_confirm_number:'SYN-B-1',p_expected_signature:ready.data.signature,
    p_reason:'Synthetic historical invoice removal'
  });
  check(historyOnly.error,'Admin history-only deletion');
  assert.equal(historyOnly.data?.mode,'historic_invoice_deleted');
  const historyGone=await service.from('invoices').select('id').eq('id',idB);
  check(historyGone.error,'Confirm historical data gone');
  assert.equal(historyGone.data.length,0);
  const unrelated=await service.from('invoices').select('id').eq('id',idA2).single();
  check(unrelated.error,'Confirm other supply and period untouched');
  pass('Real API history-only removal deletes one isolated invoice and preserves others');

  // Phase 2 checks the intentionally approved transition. Phase 1 above
  // continues to assert every previously tested original/archive invariant.
  const cliEnv={...process.env,PGPASSWORD:'postgres'};
  const psql=['-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'];
  execFileSync('psql',[...psql,'-f','tests/fixtures/invoice-safe-copies-e2e.sql'],{env:cliEnv});
  execFileSync('psql',[...psql,'-f','supabase/migrations/20261218143905_invoice_bank_safe_copies.sql'],{env:cliEnv});
  const staff=await newUser('staff-copies','staff');
  await add('profiles',[{id:staff.id,role:'staff',active:true}]);
  const fresh='aaaaaaaa-0000-4000-8000-000000000005';
  const revised='aaaaaaaa-0000-4000-8000-000000000006';
  await add('invoices',[
    {id:fresh,supply_id:supplyA,invoice_number:'SYN-COPY-1',billing_start:'2026-11-01',billing_end:'2026-11-30',
      issue_date:'2026-12-01',source_holder_tax_id:'ESB12345678',total_eur:123.45,consumption_kwh:321,energy_cost_eur:55},
    {id:revised,supply_id:supplyA,invoice_number:'SYN-COPY-2',billing_start:'2026-11-01',billing_end:'2026-11-30',
      issue_date:'2026-12-01',source_holder_tax_id:'ESB12345678',total_eur:111,consumption_kwh:300}
  ]);
  await add('invoice_energy_periods',[{invoice_id:fresh,period:1,consumption_kwh:321,unit_price_eur_kwh:0.17,energy_cost_eur:55}]);
  for(const [id,digest,bytes] of [[fresh,sha,pdf],[revised,sha2,pdf2]]){
    const object=id+'/'+digest+'.pdf';
    const upload=await staff.api.storage.from(BUCKET).upload(object,new Blob([bytes],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false});
    check(upload.error,'Staff can still upload an original without read permission');
    const attach=await staff.api.from('invoice_documents').insert({
      invoice_id:id,sha256:digest,object_path:object,original_filename:'SYNTHETIC-BANKING-SENTINEL.pdf',
      size_bytes:bytes.byteLength,content_type:'application/pdf',uploaded_by:staff.id
    }).select('id').single();
    check(attach.error,'Staff can still attach the original and receive metadata ID');
    const existing=await staff.api.from('invoice_documents').select('id').eq('invoice_id',id).eq('sha256',digest);
    check(existing.error,'Staff can still locate duplicates without reading original bytes');
    assert.equal(existing.data[0]?.id,attach.data.id);
    const duplicate=await staff.api.storage.from(BUCKET).upload(object,new Blob([bytes],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false});
    assert.ok(duplicate.error,'Duplicate uploads remain rejected');
    for(const user of [staff,a,b]) {
      assert.ok((await user.api.storage.from(BUCKET).download(object)).error,'Original bytes should only be available to admin');
      assert.ok((await user.api.storage.from(BUCKET).createSignedUrl(object,60)).error,'Non-admin cannot generate a signed original URL');
    }
    const original=await admin.api.storage.from(BUCKET).download(object);
    check(original.error,'Admin download preserves the original bytes');
    assert.deepEqual(Buffer.from(await original.data.arrayBuffer()),bytes);
  }
  check((await service.from('invoices').update({superseded_by:fresh}).eq('id',revised)).error,'Retain rectification history');
  for(const user of [staff,a]){
    assert.ok((await user.api.rpc('list_invoice_period_documents',{p_invoice_id:fresh})).error,'Original period listing must be admin-only');
    const copies=await user.api.rpc('list_invoice_period_safe_copies',{p_invoice_id:fresh});
    check(copies.error,'Authorized fetch of historical copies');
    assert.deepEqual(copies.data.map(r=>r.total),[123.45,111]);
    assert.deepEqual(copies.data[0].energyPeriods,[[1,321,0.17,55]]);
    assert.equal(copies.data[1].rectified,true);
    assert.doesNotMatch(JSON.stringify(copies.data),/BANKING|object_path|original_filename|source_holder|superseded_by|tax_id/);
  }
  const adminPeriod=await admin.api.rpc('list_invoice_period_documents',{p_invoice_id:fresh});
  check(adminPeriod.error,'Admin can still get originals for the whole period');
  assert.equal(adminPeriod.data.length,2);
  assert.ok((await b.api.rpc('list_invoice_period_safe_copies',{p_invoice_id:fresh})).error);
  assert.ok((await anonymous.rpc('list_invoice_period_safe_copies',{p_invoice_id:fresh})).error);
  pass('Real Storage: admin gets exact originals; staff/client get scoped copies; upload and duplicate recovery preserved');

  process.stdout.write('PR179 REAL LOCAL STORAGE API: '+recorded.length+' scenarios passed\n');
}
run().catch(error=>{
  console.error('PR179 local Storage API test failed:',error.message);
  process.exitCode=1;
});
