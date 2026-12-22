'use strict';
// Native UI with synthetic data only. Browser requests are blocked.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=process.env.EBT_TEST_SOURCE||path.join(__dirname,'..'),source=f=>fs.readFileSync(path.join(root,f),'utf8');
const html='<!doctype html><meta charset="utf-8"><style>.hidden,[hidden]{display:none!important}body{margin:0;padding:16px;background:#f2f7f6}'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><button id="settingsNav">Ajustes</button><section id="simuladorView"><div id="simulatorMount"></div></section><div id="settingsView" hidden></div>';
const reference=()=>`const powerPrices20 = {
15: [40,12], 10: [36,8], 4: [30,2],
};
const offerPrices20 = {
${[15,10,4].flatMap(n=>['1P','3P'].map(k=>`"ABF ${k} ${n}": {power: powerPrices20[${n}], energy: [${k==='1P'?'.15,.15,.15':'.2,.15,.1'}]},`)).join('\n')}
};
const offerPrices30 = {
"ABF 6P": {power: [20,10,8,6,4,2], energy: [.2,.18,.16,.14,.12,.1]},
};`;
function bootstrap(){
 if(!crypto.randomUUID)crypto.randomUUID=()=> '90000000-0000-4000-8000-000000000001';
 window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
 window.qa={calls:[],errors:[],clipboard:'',downloads:[],catalog:[],offline:false};
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.qa.clipboard=text}},configurable:true});
 window.ibtSupabase={rpc:async(name,args)=>{
  window.qa.calls.push({name,args});
  if(window.qa.offline)throw Error('Synthetic offline state');
  if(name==='get_sea_tariff_catalog')return {data:structuredClone(window.qa.catalog),error:null};
  if(name==='save_ebt_simulation')return {data:{ok:true,id:'synthetic-quote',created:true},error:null};
  throw Error('Unexpected RPC '+name);
 }};
  window.IBTHistoryPdfReport={ensurePdfLibrary:async()=>class {
    constructor(){this.lines=[];this.internal={getNumberOfPages:()=>1};}
    setProperties(value){this.properties=value;}
    setFont(){} setFontSize(){} setTextColor(){} setDrawColor(){} line(){} setPage(){} addPage(){}
    splitTextToSize(value){return [value];}
    text(value){this.lines.push(value);}
    save(filename){window.qa.contractPdf=this.lines.join('\n');window.qa.contractFile=filename;window.qa.contractTitle=this.properties.title;}
  }};
 window.addEventListener('error',e=>window.qa.errors.push(e.message));
 window.addEventListener('unhandledrejection',e=>window.qa.errors.push(String(e.reason)));
}
async function quantities(p){
 for(let i=0;i<2;i++)await p.fill('#sim-power-'+i+'-quantity','4');
 for(let i=0;i<3;i++)await p.fill('#sim-energy-'+i+'-quantity',String((i+1)*1000));
 await p.fill('#sim-power-1-fee','2');await p.fill('#sim-energy-0-fee','10');
}
async function manual(p){
 await p.click('#simPrepareContract');await p.selectOption('#simOffer','ABF 1P 10');
 await quantities(p);await p.fill('#sim-power-0-baseInput','.1');await p.fill('#sim-power-1-baseInput','.02');await p.fill('#sim-energy-0-baseInput','.15');
}
async function load(p,body=reference()){
 await p.setInputFiles('#simReferenceFile',{name:'synthetic-reference.html',mimeType:'text/html',buffer:Buffer.from(body)});
 await p.waitForFunction(()=>document.getElementById('simPriceSource').value==='reference');
}
const cases=[],check=(name,fn)=>cases.push({name,fn});
check('prepare contract needs no invoice, previous price, CUPS or catalog activation',async p=>{
 await manual(p);assert.equal(await p.inputValue('#simDays'),'365');assert.equal(await p.inputValue('#simBasis'),'annual');
 assert.equal(await p.isDisabled('#sim-energy-0-currentPrice'),true);assert.equal(await p.inputValue('#simCups'),'');
 assert.equal(await p.textContent('#simClientMonthly'),'95,27\u00a0\u20ac');assert.equal(await p.textContent('#simIncomeMonthly'),'5,67\u00a0\u20ac');
 assert.equal(await p.textContent('#sim-energy-0-proposedPrice'),'0,160000');assert.equal(await p.isVisible('#simCurrentRow'),false);
 assert.equal((await p.evaluate(()=>qa.calls)).filter(c=>c.name!=='get_sea_tariff_catalog').length,0);
});
check('fee edits update price, customer cost and income simultaneously before calculate',async p=>{
 await manual(p);await p.fill('#sim-energy-0-fee','15');await p.fill('#sim-power-1-fee','3');
 assert.equal(await p.textContent('#sim-energy-2-proposedPrice'),'0,165000');assert.equal(await p.textContent('#simClientMonthly'),'98,10\u00a0\u20ac');
 assert.equal(await p.textContent('#simIncomeMonthly'),'8,50\u00a0\u20ac');assert.equal(await p.inputValue('#sim-energy-0-baseInput'),'.15');
 assert.equal(await p.inputValue('#sim-energy-2-fee'),'15');
});
check('calculate completes offline for declared prices without any database call',async p=>{
 await manual(p);const before=await p.evaluate(()=>qa.calls.length);await p.evaluate(()=>qa.offline=true);
 await p.click('#simCalculate');assert.equal(await p.isDisabled('#simCopy'),false);assert.equal(await p.isDisabled('#simSave'),true);
 assert.equal(await p.isDisabled('#simDraftDownload'),false);assert.equal(await p.evaluate(()=>qa.calls.length),before);
 await p.click('#simCopy');const text=await p.evaluate(()=>qa.contractPdf);
 assert.equal(await p.textContent('#simCopy'),'Datos Contratación');
 assert.match(text,/^DATOS SUMINISTRO:/m);assert.match(text,/P1: consumo anual declarado 1000 kWh, base 0.15, fee 10, coste del periodo 160.00000/);
 assert.match(text,/DATOS CLIENTE:\nNombre:\nNIF\/CIF:\nDirección Fiscal:\nCorreo electrónico:\nTeléfono:\nIBAN:$/m);
 assert.doesNotMatch(text,/Ingreso bruto|Pago previsto cliente|Términos propuestos/);
 assert.equal(await p.textContent('#simClientMonthly'),'95,27\u00a0\u20ac');
 assert.equal(await p.textContent('#simIncomeMonthly'),'5,67\u00a0\u20ac');
 assert.doesNotMatch(text,/AMIGO|ENEMIGO|NEUTRAL|FAMILIAR/);
});
check('original HTML data import does not execute scripts or request a catalog',async p=>{
 await p.click('#simPrepareContract');const before=await p.evaluate(()=>qa.calls.length);
 await load(p,reference()+'<script>window.pwned=true;fetch("https://example.test")</script>');
 await p.selectOption('#simOffer','ABF 1P 10');await quantities(p);
 assert.equal(await p.textContent('#sim-power-0-base'),'0,098630');assert.equal(await p.textContent('#sim-energy-0-base'),'0,150000');
 assert.equal(await p.textContent('#simClientMonthly'),'95,33\u00a0\u20ac');assert.equal(await p.evaluate(()=>window.pwned),undefined);
 assert.equal(await p.evaluate(()=>qa.calls.length),before);
});
check('switching imported fixed offers changes their own prices and keeps quantities',async p=>{
 await p.click('#simPrepareContract');await load(p);await p.selectOption('#simOffer','ABF 1P 10');await quantities(p);
 await p.selectOption('#simOffer','ABF 3P 10');assert.equal(await p.inputValue('#sim-energy-2-quantity'),'3000');
 assert.equal(await p.textContent('#sim-energy-0-base'),'0,200000');assert.equal(await p.textContent('#sim-energy-2-base'),'0,100000');
 await p.fill('#sim-energy-1-fee','20');assert.equal(await p.textContent('#sim-energy-1-proposedPrice'),'0,170000');
});
check('incomplete energy never hides a known monthly power commission in an annual proposal',async p=>{
 await p.click('#simPrepareContract');await p.fill('#sim-power-0-quantity','4');await p.fill('#sim-power-1-quantity','4');await p.fill('#sim-power-1-fee','2');
 assert.equal(await p.textContent('#simLivePowerCommission'),'0,67\u00a0\u20ac');assert.equal(await p.textContent('#simIncomeMonthly'),'\u2014');
 assert.equal(await p.textContent('#simClientMonthly'),'\u2014');
});
check('zero fee means zero income, missing or negative fee does not become zero',async p=>{
 await manual(p);await p.fill('#sim-power-1-fee','0');await p.fill('#sim-energy-0-fee','0');assert.equal(await p.textContent('#simIncomeMonthly'),'0,00\u00a0\u20ac');
 await p.fill('#sim-energy-0-fee','');assert.equal(await p.textContent('#simIncomeMonthly'),'\u2014');await p.click('#simCalculate');assert.equal(await p.isDisabled('#simCopy'),true);
 await p.fill('#sim-energy-0-fee','-1');await p.click('#simCalculate');assert.equal(await p.isDisabled('#simCopy'),true);
});
check('declared offers survive an unrelated catalog refresh failure, without being marked activated',async p=>{
 await manual(p);await p.click('#simCalculate');await p.evaluate(async()=>{qa.offline=true;await IBTSeaTariffs.refresh()});
 assert.equal(await p.textContent('#simClientMonthly'),'95,27\u00a0\u20ac');assert.equal(await p.isDisabled('#simSave'),true);
 assert.equal(await p.isDisabled('#simCopy'),false);
});
check('manual per-offer prices are not reused for a different product or access tariff',async p=>{
 await manual(p);await p.selectOption('#simOffer','ABF 3P 10');assert.equal(await p.inputValue('#sim-energy-0-baseInput'),'');
 assert.equal(await p.textContent('#simClientMonthly'),'\u2014');await p.selectOption('#simOffer','ABF 1P 10');assert.equal(await p.inputValue('#sim-energy-0-baseInput'),'0.15');
 await p.selectOption('#simAccess','6.1TD');await p.click('#simCalculate');assert.equal(await p.isDisabled('#simCopy'),true);
});
check('print and session changes remove private working prices, income and local reference',async p=>{
 await manual(p);await p.emulateMedia({media:'print'});assert.equal(await p.isVisible('#simulatorMount'),false);await p.emulateMedia({media:'screen'});
 await p.evaluate(()=>{ibtCurrentProfile={id:'synthetic-other',role:'staff',active:true};dispatchEvent(new Event('ibt-role-changed'))});
 await p.click('#simPrepareContract');await p.selectOption('#simOffer','ABF 1P 10');assert.equal(await p.inputValue('#sim-energy-0-baseInput'),'');
 assert.equal(await p.locator('#simPriceSource option[value="reference"]').evaluate(el=>el.disabled),true);
});
check('monthly and annual views preserve annual inputs and keep the fee included once',async p=>{
 await manual(p);await p.selectOption('#simCostView','annual');assert.equal(await p.textContent('#sim-row-energy-0 [data-amount="proposed"]'),'160,00\u00a0\u20ac');
 await p.selectOption('#simCostView','monthly');assert.equal(await p.textContent('#sim-row-energy-0 [data-amount="proposed"]'),'13,33\u00a0\u20ac');
 assert.equal(await p.inputValue('#sim-energy-0-quantity'),'1000');assert.equal(await p.textContent('[data-average="proposed"]'),'0,160000');
});
check('local proposal snapshot is explicitly downloaded, never written to invoice history',async p=>{
 await manual(p);await p.click('#simCalculate');await p.evaluate(()=>{
  const original=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{qa.blob=blob;return original(blob)};
  HTMLAnchorElement.prototype.click=function(){qa.downloadName=this.download;};
 });
 await p.click('#simDraftDownload');const data=await p.evaluate(async()=>JSON.parse(await qa.blob.text()));
 assert.equal(data.validationState,'pending_review');assert.equal(data.priceSource,'declared');assert.equal(data.input.energy[0].quantity,1000);
 assert.equal(data.input.purpose,'contract_proposal');assert.equal((await p.evaluate(()=>qa.calls)).filter(c=>c.name==='save_ebt_simulation').length,0);
});
check('copy uses the live complete proposal without requiring calculate and never copies a previous fee',async p=>{
 await manual(p);assert.equal(await p.isDisabled('#simCopy'),false);assert.equal(await p.isDisabled('#simSave'),true);
 await p.click('#simCopy');assert.match(await p.evaluate(()=>qa.contractPdf),/base 0.15, fee 10, coste del periodo 160.00000/);
 await p.fill('#sim-energy-0-fee','15');await p.click('#simCopy');const text=await p.evaluate(()=>qa.contractPdf);
 assert.match(text,/base 0.15, fee 15, coste del periodo 165.00000/);assert.doesNotMatch(text,/fee 10,/);assert.equal(await p.textContent('#simClientMonthly'),'97,77\u00a0\u20ac');
 await p.fill('#sim-energy-0-quantity','');assert.equal(await p.isDisabled('#simCopy'),true);
});
check('a late HTML read cannot overwrite another price source chosen by the user',async p=>{
 await manual(p);await p.evaluate(()=>{File.prototype.text=function(){return new Promise(resolve=>qa.resolveHtml=resolve)}});
 await p.setInputFiles('#simReferenceFile',{name:'synthetic.html',mimeType:'text/html',buffer:Buffer.from('pending')});
 await p.selectOption('#simPriceSource','catalog');await p.evaluate(body=>qa.resolveHtml(body),reference());
 assert.equal(await p.inputValue('#simPriceSource'),'catalog');
 assert.equal(await p.locator('#simPriceSource option[value="reference"]').evaluate(el=>el.disabled),true);
});
check('a late HTML read cannot carry working prices into another session',async p=>{
 await manual(p);await p.evaluate(()=>{File.prototype.text=function(){return new Promise(resolve=>qa.resolveHtml=resolve)}});
 await p.setInputFiles('#simReferenceFile',{name:'synthetic.html',mimeType:'text/html',buffer:Buffer.from('pending')});
 await p.evaluate(()=>{ibtCurrentProfile={id:'synthetic-next',role:'staff',active:true};dispatchEvent(new Event('ibt-role-changed'))});
 await p.evaluate(body=>qa.resolveHtml(body),reference());
 assert.equal(await p.locator('#simPriceSource option[value="reference"]').evaluate(el=>el.disabled),true);
});
check('all seven screen widths remain usable for the contract proposal',async p=>{
 await manual(p);for(const width of [320,390,720,900,1200,1440,1920]){await p.setViewportSize({width,height:1300});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 if(process.env.EBT_QA_DIR){fs.mkdirSync(process.env.EBT_QA_DIR,{recursive:true});await p.setViewportSize({width:1440,height:2000});await p.locator('#simulatorMount').screenshot({path:path.join(process.env.EBT_QA_DIR,'contract-proposal-desktop.png')});await p.setViewportSize({width:390,height:2200});await p.locator('#simulatorMount').screenshot({path:path.join(process.env.EBT_QA_DIR,'contract-proposal-mobile.png')});}
});
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});let failed=0;
try{for(const t of cases){const c=await browser.newContext({viewport:{width:1440,height:1300}});await c.route('**/*',r=>r.abort());const p=await c.newPage();p.setDefaultTimeout(4000);
 try{await p.setContent(html);await p.evaluate(bootstrap);for(const f of ['simulator-core.js','simulator-offer-input.js','simulator-tariff-ui.js','simulator-contract-pdf.js','simulator-ui.js'])await p.addScriptTag({content:source(f)});await p.click('#simuladorNav');await t.fn(p);assert.deepEqual(await p.evaluate(()=>qa.errors),[]);console.log('PASS '+t.name);}
 catch(e){failed++;console.error('FAIL '+t.name+'\n'+e.stack);}finally{await c.close();}
}}finally{await browser.close();}console.log(JSON.stringify({scenarios:cases.length,passed:cases.length-failed,failed,synthetic:true}));if(failed)process.exitCode=1;})();
