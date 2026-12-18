'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const source=file=>fs.readFileSync(file,'utf8');
const fixtureSource=source('tests/fenie-guarantee-refund.test.cjs');
const ctx={};
vm.runInNewContext(fixtureSource.slice(fixtureSource.indexOf('const label='),fixtureSource.indexOf('function historyApi('))+'fixture=invoice();',ctx);
const base=ctx.fixture.pages[0];
const withId=(cups,invoice='SYNTH-GUARANTEE-001')=>[base.map(line=>line.replace(/ES0000000000000000AA/g,cups).replace(/SYNTH-GUARANTEE-001/g,invoice).replace('EMPRESA SINTETICA','EMPRESA <Molí> & TEST')),[],[],['ANEXO SINTÉTICO']];
const pages=[withId('ES0000000000000000AA'),withId('ES0000000000000001AA'),[['FORMATO SINTÉTICO NO COMPATIBLE']]];
const billingFixture=(id,month)=>[[...base.map(line=>
  line.replace('Factura Nº: SYNTH-GUARANTEE-001','Factura Nº: '+id)
    .replace('01/11/2026 - 10/11/2026','01/'+month+'/2026 - 10/'+month+'/2026')),
  'ANEXO SINTÉTICO']];
for(const [id,month] of [['SYNTH-FENIE-009','09'],['SYNTH-FENIE-008','08']]){
  const pagesForBill=billingFixture(id,month);
  pagesForBill[0].unshift('Datos Factura Nueva Empresa');
  pages.push(pagesForBill);
}
function asTestScript(file){
 return '(function(){const pdfjsLib=window.testPdfJs;\n'+source(file).replace(/^import[^\n]*\n/gm,'').replace(/^pdfjsLib\.GlobalWorkerOptions[^\n]*\n/gm,'')+'\n})();';
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.EBT_CHROMIUM_PATH||undefined,headless:true});
 try{
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.abort());
  await p.setContent('<!doctype html><meta charset="utf-8"><div id="dropZone"><input id="fileInput" type="file" multiple><button id="pickFiles"></button></div><div id="historicoView"><div id="historyApp"></div></div><button id="clearData"></button><button id="exportExcel"></button><span id="statInvoices"></span><span id="statOk"></span><span id="statReview"></span><span id="statKwh"></span><span id="statTotal"></span><table><tbody id="resultsBody"></tbody></table>');
  await p.evaluate(pages=>{
   window.testOpened=[];window.testRpc=[];window.testDone=0;
   window.testPdfJs={getDocument:({data})=>{
    const f=data.at(-1)-48,visited=[];
    testOpened.push({f,visited});
    return {promise:Promise.resolve({numPages:pages[f].length,getPage:async i=>{
     visited.push(i);
     return {getTextContent:async()=>({items:pages[f][i-1].map((str,j)=>({str,transform:[1,0,0,1,10,750-j*10]}))}),getViewport:()=>({width:600,height:800})};
    }}),destroy:async()=>{}};
   }};
   window.ibtCurrentProfile={role:'admin',active:true,id:'synthetic-admin'};
   window.ibtSupabase={rpc:async (name,{p_payload})=>{
    testRpc.push({name,cups:p_payload.cups,invoice:p_payload.invoice_number,kwh:p_payload.consumption_kwh});
    return {data:{ok:true,mode:'inserted'}};
   }};
   window.IBTInvoiceDocuments={archive:async()=>({status:'stored'})};
   window.addEventListener('xtra-history-updated',e=>{testDone++;window.testHistory=e.detail;});
  },pages);
  for(const name of ['pdf-text-normalizer.js','invoice-supersession.js','reading-status.js','fenie-parser.js','i18n.js'])
    await p.addScriptTag({content:source(name)});
  await p.addScriptTag({content:source('drop-fix.js')});
  await p.addScriptTag({content:asTestScript('app.js')});
  await p.addScriptTag({content:asTestScript('xtra-history.js')});
  await p.evaluate(()=>IBTI18n.setLanguage('en'));
  const upload=(indices)=>p.locator('#fileInput').setInputFiles(indices.map(i=>({name:'synthetic-'+i+'.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-'+i)})));
  await upload([0,1,2]);
  await p.waitForFunction(()=>window.testDone===1);
  assert.equal(await p.locator('#resultsBody .status.ok').count(),2);
  assert.equal(await p.locator('#resultsBody .status.ok').first().textContent(),'Correct');
  const results=await p.evaluate(()=>({history:testHistory,storage:testRpc.filter(x=>x.name==='upsert_xtra_energy_history_v3'),opened:testOpened}));
  assert.equal(results.history.saved,2);assert.equal(results.history.skipped,1);
  assert.equal(results.storage.length,2);
  assert.notEqual(results.storage[0].cups,results.storage[1].cups);
  assert.equal(results.storage[0].invoice,results.storage[1].invoice);
  assert.ok(results.opened.filter(x=>x.f<2).every(x=>x.visited.join()==='1,2,3,4'));
  assert.equal(await p.locator('#resultsBody td').filter({hasText:'EMPRESA <Molí> & TEST'}).count(),2);
  assert.equal(await p.locator('#statKwh').textContent(),'200,00 kWh');
  assert.equal(await p.locator('#statTotal').textContent(),'59,02 €');
  await upload([3,4]);
  await p.waitForFunction(()=>window.testDone===2);
  const added=await p.evaluate(()=>({history:testHistory,storage:testRpc.filter(x=>x.name==='upsert_xtra_energy_history_v3').slice(-2)}));
  assert.equal(added.history.saved,2);
  assert.deepEqual(added.storage.map(x=>x.invoice),['SYNTH-FENIE-009','SYNTH-FENIE-008']);
  assert.equal(added.storage[0].cups,added.storage[1].cups);
  // Production wires both drop-fix and native handlers on the same target.
  // A converted drop must reach the history queue through change exactly once.
  await p.evaluate(()=>{
   const transfer=new DataTransfer();
   transfer.items.add(new File(['%PDF-3'],'synthetic-drag.pdf',{type:'application/pdf'}));
   document.querySelector('#dropZone').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  });
  await p.waitForFunction(()=>window.testDone>=3);
  await p.waitForTimeout(300);
  const dragged=await p.evaluate(()=>({batches:testDone,history:testHistory,
   writes:testRpc.filter(x=>x.name==='upsert_xtra_energy_history_v3').length}));
  assert.equal(dragged.batches,3);
  assert.equal(dragged.writes,5);
  assert.equal(dragged.history.saved,1);
  assert.equal(await p.textContent('#historyUploadStatus'),'1 saved');
  assert.deepEqual(errors,[]);
  console.log('PASS invoice input in English: both same-number supplies stored, fourth-page read by both paths, unsupported ignored.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
