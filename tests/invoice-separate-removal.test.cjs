'use strict';
// Entirely synthetic UI regression: never use customer invoices or identities.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const INVOICE='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PDF={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',invoice_id:INVOICE,
  invoice_number:'SYNTH-01',original_filename:'synthetic-01.pdf',
  object_path:INVOICE+'/'+('a'.repeat(64))+'.pdf'};
const source=fs.readFileSync(path.join(__dirname,'..','invoice-documents.js'),'utf8');
function makeHarness({role='admin',docs=[PDF],prompts=[],confirms=[],canDeleteHistory=false,
  responseError=null,backedUp=true}={}){
  const calls=[],events=[],downloads=[],elements=[];
  const files=[...docs],answers=[...prompts],yes=[...confirms];
  function element(tag='span'){
    const node={tagName:tag,children:[],textContent:'',className:'',disabled:false,
      style:{},isConnected:true,handlers:{},type:'button',
      append(...args){this.children.push(...args)},
      replaceChildren(...args){this.children=[...args];this.textContent=''},
      addEventListener(type,fn){this.handlers[type]=fn},
      click(){return this.handlers.click?.();},remove(){}};
    elements.push(node);return node;
  }
  const doc={readyState:'loading',addEventListener(){},body:{append(){}},
    createElement:element,querySelector(){return null}};
  const db={
    rpc:async(name,args)=>{
      calls.push({name,args});
      if(responseError) return {data:null,error:responseError};
      if(name==='list_invoice_period_documents')return {data:files,error:null};
      if(name==='admin_remove_invoice_pdf_only_v1'){
        if(!backedUp)return {data:{ok:false,reason:'verified_external_backup_required'},error:null};
        const index=files.findIndex(d=>d.id===args.p_document_id);
        if(index<0)return {data:{ok:false,reason:'document_not_found'},error:null};
        files.splice(index,1);
        return {data:{ok:true,mode:'pdf_unlinked_cleanup_pending'},error:null};
      }
      if(name==='admin_pending_invoice_file_deletions')return {data:[],error:null};
      if(name==='admin_preview_invoice_history_removal_v1'){
        return {data:{ok:true,invoice_number:'SYNTH-01',billing_start:'2026-10-01',
          billing_end:'2026-10-31',can_delete:canDeleteHistory,signature:'synthetic_signature',
          blockers:canDeleteHistory?[]:['pdf_documents_or_cleanup_pending']},error:null};
      }
      if(name==='admin_remove_invoice_history_only_v1')return {data:{
        ok:true,mode:'historic_invoice_deleted'},error:null};
      throw Error('Unexpected RPC '+name);
    },
    storage:{from(bucket){assert.equal(bucket,'invoice-originals');
      return {download:async p=>{downloads.push(p);return {data:new Blob(['%PDF-1.4']),error:null}}};
    }}
  };
  const window={ibtCurrentProfile:role?{role}:null,ibtSupabase:db,
    addEventListener(){},dispatchEvent(e){events.push(e.type)},
    confirm:()=>yes.shift() ?? false,prompt:()=>answers.shift()??null};
  vm.runInNewContext(source,{window,document:doc,console,
    crypto:crypto.webcrypto,TextDecoder,Blob,setTimeout(fn){fn()},
    URL:{createObjectURL(){return 'blob:synthetic'},revokeObjectURL(){}},
    CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}}
  },{filename:'invoice-documents.js'});
  return {api:window.IBTInvoiceDocuments,docs:files,calls,events,downloads,
    host:element(),elements};
}
test('admin sees two independent sections; ordinary client sees no deletion controls',async()=>{
  const admin=makeHarness();
  await admin.api.showForPeriod(INVOICE,admin.host);
  const management=admin.host.children.find(c=>c.tagName==='details');
  assert.ok(management);
  assert.match(management.children[1].children[0].textContent,/PDF originales \(sin borrar histórico\)/);
  assert.match(management.children[2].children[0].textContent,/Datos energéticos del histórico/);
  const client=makeHarness({role:'client'});
  await client.api.showForPeriod(INVOICE,client.host);
  assert.equal(client.host.children.some(el=>el.tagName==='details'),false);
});
test('PDF-only delete invokes only PDF RPC and leaves history untouched',async()=>{
  const h=makeHarness({prompts:['synthetic-01.pdf','Documento erróneo de prueba'],confirms:[true]});
  const result=await h.api.adminRemovePdfOnly(INVOICE,PDF);
  assert.equal(result.status,'removed');
  assert.equal(h.docs.length,0);
  assert.ok(h.calls.some(c=>c.name==='admin_remove_invoice_pdf_only_v1'));
  assert.ok(!h.calls.some(c=>c.name==='admin_remove_invoice_history_only_v1'));
  assert.equal(h.events.length,0);
});
test('PDF-only delete is blocked without exact verified encrypted backup proof',async()=>{
  const h=makeHarness({backedUp:false,prompts:['synthetic-01.pdf','Documento erróneo de prueba'],
    confirms:[true]});
  const result=await h.api.adminRemovePdfOnly(INVOICE,PDF);
  assert.equal(result.status,'blocked');
  assert.match(result.reason,/copia cifrada externa verificada/);
  assert.equal(h.docs.length,1);
  assert.ok(!h.calls.some(c=>c.name==='admin_pending_invoice_file_deletions'));
  assert.ok(!h.calls.some(c=>c.name==='admin_remove_invoice_history_only_v1'));
});

test('history-only delete is blocked while PDF is linked, never calls deletion RPC',async()=>{
  const h=makeHarness({canDeleteHistory:false});
  const result=await h.api.adminRemoveHistoryOnly(INVOICE);
  assert.equal(result.status,'blocked');
  assert.match(result.reasons[0],/PDF asociados/);
  assert.ok(!h.calls.some(c=>c.name==='admin_remove_invoice_history_only_v1'));
});
test('history-only delete requires typed invoice number, reason and two confirmations',async()=>{
  const h=makeHarness({canDeleteHistory:true,prompts:['SYNTH-01','Motivo adecuado para borrado'],
    confirms:[true,true]});
  const result=await h.api.adminRemoveHistoryOnly(INVOICE);
  assert.equal(result.status,'removed');
  const action=h.calls.find(c=>c.name==='admin_remove_invoice_history_only_v1');
  assert.equal(action.args.p_expected_signature,'synthetic_signature');
  assert.equal(action.args.p_confirm_number,'SYNTH-01');
  assert.deepEqual(h.events,['xtra-history-saved']);
  assert.ok(!h.calls.some(c=>c.name==='admin_remove_invoice_pdf_only_v1'));
  assert.equal(h.docs.length,1);
});
test('wrong invoice number cancels deletion even when preview says safe',async()=>{
  const h=makeHarness({canDeleteHistory:true,prompts:['WRONG'],confirms:[true]});
  const result=await h.api.adminRemoveHistoryOnly(INVOICE);
  assert.equal(result.status,'cancelled');
  assert.ok(!h.calls.some(c=>c.name==='admin_remove_invoice_history_only_v1'));
});
test('client cannot call admin methods even if invoked directly',async()=>{
  const h=makeHarness({role:'client'});
  await assert.rejects(h.api.adminRemovePdfOnly(INVOICE,PDF),/denegado/);
  await assert.rejects(h.api.adminRemoveHistoryOnly(INVOICE),/denegado/);
  assert.equal(h.calls.length,0);
});
test('client portal and ZIP downloads continue without admin removal access',async()=>{
  const h=makeHarness({role:'client'});
  await h.api.showForPeriod(INVOICE,h.host);
  assert.equal(h.host.children.some(x=>x.tagName==='details'),false);
  assert.equal(h.host.children.filter(x=>x.tagName==='button').length,1);
});
