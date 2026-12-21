'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const {webcrypto}=require('node:crypto');
const root=path.join(__dirname,'..');
const src=name=>fs.readFileSync(path.join(root,name),'utf8');
const invoiceId='aaaaaaaa-0000-4000-8000-000000000003';
const sentinel='SYNTHETIC-BANKING-SENTINEL';
const record={number:'FAKE-001',from:'2026-11-01',until:'2026-11-30',issued:'2026-12-01',days:30,tariff:'3.0TD',consumption:321,total:123.45,
  energy:55,power:25,energyPeriods:[[1,321,.17,55]],powerPeriods:[[1,7,.2,25]],
  iban:sentinel,original_filename:sentinel,source_holder_name:sentinel,pdf:sentinel};
function harness(rows=[record],role='client'){
  const downloads=[],requests=[],entries=[],pdfCalls=[];
  const profile={id:'synthetic-client',role,active:true};
  function el(tag){
    return {tag,children:[],textContent:'',isConnected:true,
      replaceChildren(){this.children=[];this.textContent=''},append(...n){this.children.push(...n)},
      setAttribute(){},addEventListener(key,fn){this[key]=fn},click(){downloads.push(this.download)},remove(){}};
  }
  const doc={readyState:'loading',addEventListener(){},body:el('body'),querySelector:()=>null,createElement:el};
  const window={ibtCurrentProfile:profile,ibtSupabase:{
    async rpc(name,args){requests.push({name,id:args.p_invoice_id});return {data:rows}},
    storage:{from(){throw Error('Non-admin copy may not access original Storage')}}
  },addEventListener(){},
  jspdf:{jsPDF:class{
    setProperties(p){pdfCalls.push(JSON.stringify(p))}
    setFontSize(){}setFont(){}addPage(){}
    text(t){pdfCalls.push(t)}
    output(){return new Blob(['%PDF-1.4\n'+pdfCalls.join('\n')],{type:'application/pdf'})}
  }},
  JSZip:class{
    file(name,blob){entries.push({name,blob})}
    async generateAsync(){return new Blob(['synthetic ZIP'],{type:'application/zip'})}
  }};
  const box=vm.createContext(Object.assign(window,{document:doc,console,crypto:webcrypto,TextDecoder,Blob,setTimeout:fn=>fn(),URL:{createObjectURL:()=> 'blob:synthetic',revokeObjectURL(){}}}));
  box.window=window;
  for(const name of ['invoice-safe-copy.js','invoice-documents.js'])vm.runInContext(src(name),box);
  return {api:window.IBTInvoiceDocuments,host:el('div'),downloads,requests,entries,pdfCalls,profile,window};
}
test('copy is a fresh PDF with recorded amounts, not original bytes or arbitrary fields',async()=>{
  for (const role of ['staff','client']) {
    const h=harness(undefined,role);
    await h.api.showCopiesForPeriod(invoiceId,h.host);
    await h.host.children[0].click();
    assert.deepEqual(h.requests,[{name:'list_invoice_period_safe_copies',id:invoiceId}]);
    assert.deepEqual(h.downloads,['Copia_informativa_001.pdf']);
    assert.match(h.pdfCalls.join('\n'),/123,45 EUR/);
    assert.match(h.pdfCalls.join('\n'),/321 kWh/);
    assert.match(h.pdfCalls.join('\n'),/No sustituye a la factura original/);
    assert.doesNotMatch(h.pdfCalls.join('\n'),/SYNTHETIC-BANKING-SENTINEL|original_filename|source_holder_name/);
  }
});
test('all safe copies download as one ZIP, and unexpected error or new session blocks delivery',async()=>{
  const h=harness([record,{...record,rectified:true,number:'FAKE-002'}]);
  await h.api.showCopiesForPeriod(invoiceId,h.host);
  await h.host.children[0].click();
  assert.equal(h.entries.length,2);
  assert.deepEqual(h.downloads,['Copias_informativas_del_periodo.zip']);
  assert.doesNotMatch(await h.entries[1].blob.text(),/SYNTHETIC-BANKING-SENTINEL/);
  assert.match(await h.entries[1].blob.text(),/rectificada/);
  const stale=harness();
  await stale.api.showCopiesForPeriod(invoiceId,stale.host);
  stale.window.ibtCurrentProfile={id:'new-account',role:'client',active:true};
  await stale.host.children[0].click();
  assert.deepEqual(stale.downloads,[]);
  const broken=harness([record,{...record,from:null}]);
  await broken.api.showCopiesForPeriod(invoiceId,broken.host);
  await broken.host.children[0].click();
  assert.equal(broken.entries.length,0);
  assert.deepEqual(broken.downloads,[]);
});
