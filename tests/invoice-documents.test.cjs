'use strict';
// Synthetic-only tests. Never add customer invoices or identifying values to this suite.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const INVOICE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SUPPLY_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CUPS = 'ES0000000000000000AA';
const invoice = { id: INVOICE_ID, supply_id:SUPPLY_ID, invoice_number:'DEMO-001',
  billing_start:'2026-10-01',billing_end:'2026-10-31',superseded_by:null };
const parsed = { cups:CUPS, invoiceNumber:invoice.invoice_number,
  period:{start:invoice.billing_start,end:invoice.billing_end} };
const content = Buffer.from('%PDF-1.4\n% synthetic document without customer data\n');
const pdf = {name:'synthetic.pdf',size:content.byteLength,
  arrayBuffer: async()=>content.buffer.slice(content.byteOffset,content.byteOffset+content.byteLength)};

function setup({role='client',invoiceRows=[invoice],supplyRows=[{id:SUPPLY_ID,cups:CUPS,cups_key:CUPS}],uploadError=null,existingDocuments=[],metadataError=null}={}) {
  const saved=[...existingDocuments], uploads=[];
  const dataFor = table => {
    if (table==='supplies') return supplyRows;
    if (table==='invoices') return invoiceRows;
    if (table==='invoice_documents') return saved;
    throw Error('Unexpected query '+table);
  };
  function query(table) {
    const filters = [], result = {select(){return result},eq(field,value){filters.push([field,'eq',value]);return result},
      like(field,value){filters.push([field,'prefix',String(value).replace(/%$/, '')]);return result},
      is(field,value){filters.push([field,'is',value]);return result},
      limit(){return result},order(){return result},
      insert(row){this.inserting=row;return this},single(){if(metadataError)return Promise.resolve({data:null,error:metadataError});if(this.inserting)saved.push(this.inserting);return Promise.resolve({data:{id:'document-1'},error:null})},
      then(ok,fail) { const rows=dataFor(table).filter(row => filters.every(([key,op,value]) =>
        op==='is' ? row[key]===value : op==='prefix' ? String(row[key] || '').startsWith(value) : row[key]===value));
        if (this.inserting) saved.push(this.inserting);
        return Promise.resolve({data:rows,error:null}).then(ok,fail);
      }};
    return result;
  }
  const db = {from:query,auth:{getUser:async()=>({data:{user:{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}},error:null})},
    storage:{from(bucket){assert.equal(bucket,'invoice-originals');return {
      upload:async(objectPath,data,opts)=>{uploads.push({objectPath,data,opts});return {error:uploadError}},
      download:async()=>({data:new Blob([content],{type:'application/pdf'}),error:null}) };
    }}};
  const events={}, window={ibtSupabase:db,ibtCurrentProfile:role?{role}:null,
    addEventListener(name,fn){events[name]=fn}};
  const document={readyState:'loading',addEventListener(){},querySelector(){return null}};
  const source=fs.readFileSync(path.join(__dirname,'..','invoice-documents.js'),'utf8');
  vm.runInNewContext(source,{window,document,console,crypto:webcrypto,TextDecoder,Blob,
    setTimeout,URL,alert(){throw Error('Unexpected alert')}}, {filename:'invoice-documents.js'});
  return {api:window.IBTInvoiceDocuments, saved,uploads,db};
}

test('document archive refuses users without an authenticated role',async()=>{
  const {api,uploads}=setup({role:null});
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'error');
  assert.equal(uploads.length,0);
});
test('document archive rejects a mismatch with the persisted invoice before upload',async()=>{
  const {api,uploads}=setup({invoiceRows:[{...invoice,invoice_number:'DEMO-OTHER'}]});
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'error');
  assert.equal(uploads.length,0);
});
test('document archive uploads exactly once to invoice UUID/hash path',async()=>{
  const {api,uploads,saved}=setup();
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'stored');
  assert.equal(uploads.length,1);
  assert.match(uploads[0].objectPath,/^[a-f0-9-]{36}\/[a-f0-9]{64}\.pdf$/);
  assert.equal(saved.length,1);
  assert.equal(saved[0].invoice_id,INVOICE_ID);
  assert.equal(saved[0].object_path,uploads[0].objectPath);
  assert.equal(uploads[0].opts.upsert,false);
});
test('document archive rejects oversized and invalid PDF before upload',async()=>{
  const {api,uploads}=setup();
  const tooBig={...pdf,size:20*1024*1024+1};
  assert.equal((await api.archive(tooBig,parsed,{invoice_id:INVOICE_ID})).status,'error');
  const bad={...pdf,arrayBuffer:async()=>new TextEncoder().encode('NOT-A-PDF').buffer};
  assert.equal((await api.archive(bad,parsed,{invoice_id:INVOICE_ID})).status,'error');
  assert.equal(uploads.length,0);
});
test('failed storage uploads do not write document metadata',async()=>{
  const {api,uploads,saved}=setup({uploadError:{message:'Access denied'}});
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'error');
  assert.equal(uploads.length,1);
  assert.equal(saved.length,0);
});
test('document archive rejects missing invoice identity from the backend',async()=>{
  const {api,uploads}=setup({supplyRows:[]});
  assert.equal((await api.archive(pdf,parsed)).status,'error');
  assert.equal(uploads.length,0);
});

test('already archived hash is idempotent and skips upload',async()=>{
  const digest = Buffer.from(await webcrypto.subtle.digest('SHA-256',content)).toString('hex');
  const {api,uploads,saved}=setup({existingDocuments:[{id:'existing-1',invoice_id:INVOICE_ID,sha256:digest}]});
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'existing');
  assert.equal(result.id,'existing-1');
  assert.equal(uploads.length,0);
  assert.equal(saved.length,1);
});

test('interrupted metadata write reports error, not success',async()=>{
  const {api,uploads,saved}=setup({metadataError:{message:'database write failed'}});
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'error');
  assert.equal(uploads.length,1);
  assert.equal(saved.length,0);
});
test('existing orphan can be linked after Storage 409',async()=>{
  const {api,uploads,saved}=setup({uploadError:{statusCode:'409',message:'The resource already exists'}});
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'stored');
  assert.equal(uploads.length,1);
  assert.equal(saved.length,1);
});
test('orphan owned by someone else is rejected by backend verification',async()=>{
  const {api,saved}=setup({uploadError:{statusCode:'409',message:'The resource already exists'},metadataError:{code:'42501',message:'not owner'}});
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'error');
  assert.equal(saved.length,0);
});


const STAFF_ID='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const simulatorGuard=(overrides={})=>({actor:STAFF_ID,supplyId:SUPPLY_ID,stillAuthorized:()=>true,...overrides});
test('guarded simulator archive checks the confirmed supply and authenticated actor',async()=>{
  for (const [guard,status] of [[simulatorGuard({supplyId:'wrong'}),'error'],
    [simulatorGuard({actor:'different'}),'pending']]){
    const {api,uploads,saved}=setup({role:'staff'});
    assert.equal((await api.archive(pdf,parsed,{invoice_id:INVOICE_ID},guard)).status,status);
    assert.equal(uploads.length,0);assert.equal(saved.length,0);
  }
  const {api,uploads,saved}=setup({role:'staff'});
  assert.equal((await api.archive(pdf,parsed,{invoice_id:INVOICE_ID},simulatorGuard())).status,'stored');
  assert.equal(uploads.length,1);assert.equal(saved[0].uploaded_by,STAFF_ID);
});

async function guardAcross(phase){
  const h=setup({role:'staff'});let authorized=true,started,release;
  const waiting=new Promise(resolve=>{started=resolve});
  const pause=()=>new Promise(resolve=>{release=resolve;started();});
  const wrapped={...pdf,arrayBuffer:async()=>{
    if(phase==='fingerprint')await pause();
    return pdf.arrayBuffer();
  }};
  let authReads=0;
  const auth=h.db.auth.getUser;
  h.db.auth.getUser=async()=>{
    const seen=++authReads;
    if((phase==='auth-before-upload'&&seen===1)||(phase==='auth-before-link'&&seen===2))await pause();
    return auth();
  };
  if(phase==='upload'){
    const from=h.db.storage.from;
    h.db.storage.from=(bucket)=>{
      const store=from(bucket),upload=store.upload;
      store.upload=async(...args)=>{const result=await upload(...args);await pause();return result;};
      return store;
    };
  }
  const task=h.api.archive(wrapped,parsed,{invoice_id:INVOICE_ID},simulatorGuard({stillAuthorized:()=>authorized}));
  await waiting;authorized=false;release();
  return {result:await task,uploads:h.uploads,saved:h.saved};
}
test('revocation between async stages cannot upload or link using a different session',async()=>{
  for(const phase of ['fingerprint','auth-before-upload','upload','auth-before-link']){
    const {result,uploads,saved}=await guardAcross(phase);
    assert.equal(result.status,'pending');
    assert.equal(uploads.length,['upload','auth-before-link'].includes(phase)?1:0);
    assert.equal(saved.length,0);
  }
});

function periodHarness({documents=[], downloadError='', role='client', rpcError=null}={}) {
  const links=[], entries=[], downloaded=[], requests=[];
  function element(tag='span') {
    return {
      tagName:tag, children:[], handlers:{}, textContent:'', className:'', disabled:false,
      isConnected:true, style:{},
      append(...children){this.children.push(...children)},
      replaceChildren(...children){this.children=[...children];this.textContent=''},
      addEventListener(name,fn){this.handlers[name]=fn},
      click(){
        if(tag==='a'){links.push({filename:this.download,href:this.href});return}
        return this.handlers.click?.();
      },
      remove(){}
    };
  }
  const doc = {readyState:'loading',addEventListener(){},body:{append(){}},
    createElement:tag=>element(tag),querySelector:()=>null};
  const db = {
    rpc:async(name,args)=>{
      requests.push({name,args});
      assert.equal(name,'list_invoice_period_documents');
      return {data:documents,error:rpcError};
    },
    storage:{from(bucket){
      assert.equal(bucket,'invoice-originals');
      return {download:async objectPath=>{
        downloaded.push(objectPath);
        return downloadError===objectPath
          ? {data:null,error:{message:'Access denied'}}
          : {data:new Blob([Buffer.from('%PDF-1.4\n% synthetic')],{type:'application/pdf'}),error:null};
      }};
    }}
  };
  const window={ibtSupabase:db,ibtCurrentProfile:role?{role}:null,
    addEventListener(){},
    JSZip:class{
      file(filename,blob){entries.push({filename,blob})}
      async generateAsync(){return new Blob([Buffer.from('synthetic-zip')],{type:'application/zip'})}
    }
  };
  const urls={createObjectURL:()=>('blob:synthetic-'+(links.length+1)),revokeObjectURL(){}};
  const source=fs.readFileSync(path.join(__dirname,'..','invoice-documents.js'),'utf8');
  vm.runInNewContext(source,{window,document:doc,console,crypto:webcrypto,TextDecoder,Blob,
    setTimeout:fn=>fn(),URL:urls,alert(){throw Error('Unexpected alert')}});
  return {api:window.IBTInvoiceDocuments,host:element(),links,entries,downloaded,requests};
}
const PERIOD_DOCS = [
  {id:'doc-1',invoice_id:INVOICE_ID,invoice_number:'DEMO-001',
    object_path:INVOICE_ID+'/'+('a'.repeat(64))+'.pdf',original_filename:'factura-1.pdf'},
  {id:'doc-2',invoice_id:INVOICE_ID,invoice_number:'DEMO-001',
    object_path:INVOICE_ID+'/'+('b'.repeat(64))+'.pdf',original_filename:'factura-2.pdf'},
  {id:'doc-3',invoice_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',invoice_number:'DEMO-002',
    object_path:'dddddddd-dddd-4ddd-8ddd-dddddddddddd/'+('c'.repeat(64))+'.pdf',
    original_filename:'rectificativa.pdf'}
];
test('History period offers one ZIP with ALL originals, even multiple invoices and documents',async()=>{
  const {api,host,links,entries,downloaded,requests}=periodHarness({documents:PERIOD_DOCS});
  await api.showForPeriod(INVOICE_ID,host);
  const buttons=host.children.filter(el=>el.tagName==='button');
  assert.equal(buttons.length,1);
  assert.match(buttons[0].textContent,/todas \(3 PDF.*ZIP\)/);
  assert.equal(requests.length,1);
  assert.equal(requests[0].args.p_invoice_id,INVOICE_ID);
  await buttons[0].click();
  assert.equal(downloaded.length,3,'Every authorized original must be fetched');
  assert.deepEqual(downloaded,PERIOD_DOCS.map(doc=>doc.object_path));
  assert.equal(entries.length,3,'ZIP must include every fetched PDF');
  assert.equal(new Set(entries.map(f=>f.filename)).size,3);
  assert.equal(links.length,1,'Browser receives one ZIP, not three blocked downloads');
  assert.match(links[0].filename,/\.zip$/);
});
test('History period with exactly one original downloads a PDF directly',async()=>{
  const {api,host,links,entries}=periodHarness({documents:PERIOD_DOCS.slice(0,1)});
  await api.showForPeriod(INVOICE_ID,host);
  const button=host.children.find(el=>el.tagName==='button');
  assert.match(button.textContent,/Descargar factura PDF/);
  await button.click();
  assert.equal(links.length,1);
  assert.match(links[0].filename,/\.pdf$/);
  assert.equal(entries.length,0,'A single PDF must not become a ZIP');
});
test('History period without an archived PDF shows only a quiet note',async()=>{
  const {api,host}=periodHarness();
  await api.showForPeriod(INVOICE_ID,host);
  assert.equal(host.children.some(el=>el.tagName==='button'),false);
  assert.match(host.children[0].textContent,/no archivado/i);
});
test('A failed download never generates an incomplete ZIP',async()=>{
  const {api,host,links,entries}=periodHarness({
    documents:PERIOD_DOCS,downloadError:PERIOD_DOCS[1].object_path
  });
  await api.showForPeriod(INVOICE_ID,host);
  await host.children.find(el=>el.tagName==='button').click();
  assert.equal(links.length,0);
  assert.equal(entries.length,0);
  assert.match(host.children[1].textContent,/No se pudieron descargar todos/);
});
test('Document lookup rejects inconsistent backend object identity',async()=>{
  const docs=[{...PERIOD_DOCS[0],object_path:'../../foreign.pdf'}];
  const {api,host,links}=periodHarness({documents:docs});
  await api.showForPeriod(INVOICE_ID,host);
  assert.equal(host.children.some(el=>el.tagName==='button'),false);
  assert.match(host.children[0].textContent,/No se pudo consultar/);
  assert.equal(links.length,0);
});
test('Upload view has no original-PDF archive panel and History integrates on detail click',()=>{
  const archive=fs.readFileSync(path.join(__dirname,'..','invoice-documents.js'),'utf8');
  const history=fs.readFileSync(path.join(__dirname,'..','history-ui.js'),'utf8');
  assert.ok(!archive.includes("$('#facturasView')"),'No archive list or search in invoice upload view');
  assert.ok(archive.includes("$('#settingsView')"),'Admin cleanup belongs in Settings');
  assert.ok(history.includes('data-history-pdf-invoice'));
  assert.ok(history.includes('documents.showForPeriod(r.id, slot)'));
  assert.ok(!archive.includes('getPublicUrl'),'Original PDF never uses public links');
});

test('optional 0F suffix never decides PDF archival after validated history write',async()=>{
  for (const cups of [CUPS, CUPS+'0F', '', 'ES-TEST-SHORT']) {
    const {api,uploads,saved}=setup();
    const res=await api.archive(pdf,{...parsed,cups},{invoice_id:INVOICE_ID});
    assert.equal(res.status,'stored',cups);
    assert.equal(uploads.length,1);
    assert.equal(saved[0].invoice_id,INVOICE_ID);
  }
});
test('wrong invoice id cannot be linked even when the parsed CUPS matches',async()=>{
  const {api,uploads}=setup({invoiceRows:[invoice]});
  const result=await api.archive(pdf,parsed,{invoice_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'});
  assert.equal(result.status,'error');
  assert.equal(uploads.length,0);
});
test('missing backend invoice id must never silently fall back to a CUPS guess',async()=>{
  const {api,uploads}=setup();
  const result=await api.archive(pdf,parsed,{ok:true,mode:'inserted'});
  assert.equal(result.status,'error');
  assert.equal(uploads.length,0);
});
test('an invoice superseded after ingestion cannot accept a new PDF',async()=>{
  const {api,uploads}=setup({invoiceRows:[{...invoice,superseded_by:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'}]});
  const result=await api.archive(pdf,parsed,{invoice_id:INVOICE_ID});
  assert.equal(result.status,'error');
  assert.equal(uploads.length,0);
});

// Administrative Storage deletion tests, also part of archive CI.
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
