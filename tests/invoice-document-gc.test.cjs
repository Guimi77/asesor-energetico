'use strict';
// Entirely synthetic. No real invoice documents or credentials used.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const fakePath='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/'+('a'.repeat(64))+'.pdf';
const fakePath2='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/'+('b'.repeat(64))+'.pdf';

function harness({role='admin',paths=[fakePath],deleteError=null,stillExists=false,rpcError=null}={}){
  const events={removed:[],ack:[],failures:[]};
  const db={
    rpc:async(name,args)=>{
      if(name==='admin_pending_invoice_file_deletions')return {data:paths.map(object_path=>({object_path})),error:rpcError};
      if(name==='admin_confirm_invoice_file_deletion'){
        events.ack.push(args.p_object_path);
        return {data:stillExists?{ok:false,reason:'object_still_present'}:{ok:true},error:null};
      }
      if(name==='admin_note_invoice_file_deletion_failure'){
        events.failures.push(args);
        return {data:{ok:true},error:null};
      }
      throw Error('Unexpected RPC '+name);
    },
    storage:{from(bucket){
      assert.equal(bucket,'invoice-originals');
      return {remove:async(keys)=>{
        events.removed.push(...keys);
        return {data:deleteError?null:keys,error:deleteError};
      }};
    }}
  };
  const window={ibtCurrentProfile:{role},ibtSupabase:db,addEventListener(){}};
  const document={readyState:'loading',addEventListener(){},querySelector(){return null}};
  const source=fs.readFileSync(path.join(__dirname,'..','invoice-documents.js'),'utf8');
  vm.runInNewContext(source,{window,document,console,setTimeout,URL,Blob,TextDecoder,crypto:require('node:crypto').webcrypto,alert(){}});
  return {api:window.IBTInvoiceDocuments,events};
}
test('non-admin users cannot invoke private deletion cleanup',async()=>{
  const {api,events}=harness({role:'client'});
  const r=await api.cleanupPending();
  assert.equal(r.status,'skipped');
  assert.equal(events.removed.length,0);
});
test('admin only deletes exact outbox paths through Storage API and acknowledges',async()=>{
  const {api,events}=harness({paths:[fakePath,fakePath2]});
  const r=await api.cleanupPending();
  assert.equal(r.status,'complete');
  assert.equal(r.removed,2);
  assert.deepEqual(events.removed,[fakePath,fakePath2]);
  assert.deepEqual(events.ack,[fakePath,fakePath2]);
  assert.equal(events.failures.length,0);
});
test('Storage deletion errors keep retryable outbox jobs',async()=>{
  const {api,events}=harness({deleteError:{message:'network unavailable'}});
  const r=await api.cleanupPending();
  assert.equal(r.status,'pending');
  assert.equal(r.failed,1);
  assert.equal(events.ack.length,0);
  assert.equal(events.failures.length,1);
});
test('DB acknowledgement failure never claims completed removal',async()=>{
  const {api,events}=harness({stillExists:true});
  const r=await api.cleanupPending();
  assert.equal(r.status,'pending');
  assert.equal(r.removed,0);
  assert.equal(events.failures.length,1);
});
test('invalid path in outbox is never passed to Storage.remove',async()=>{
  const {api,events}=harness({paths:['../unexpected-file.pdf']});
  const r=await api.cleanupPending();
  assert.equal(r.status,'pending');
  assert.equal(events.removed.length,0);
  assert.equal(events.ack.length,0);
});
test('missing backend migration does not block existing administrative purge',async()=>{
  const {api}=harness({rpcError:{code:'PGRST202',message:'RPC unavailable'}});
  const r=await api.cleanupPending();
  assert.equal(r.status,'not_installed');
});
