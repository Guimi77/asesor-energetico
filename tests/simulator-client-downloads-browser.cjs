'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=process.env.EBT_TEST_SOURCE||path.join(__dirname,'..'),source=f=>fs.readFileSync(path.join(root,f),'utf8');
const html='<!doctype html><meta charset="utf-8"><style>.hidden,[hidden]{display:none!important}body{margin:0;padding:16px;background:#f2f7f6}'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><button id="settingsNav">Ajustes</button><section id="simuladorView"><div id="simulatorMount"></div></section><div id="settingsView" hidden></div>';
const cups='ES0000000000000000AA';
const raw=()=>`Consulta SIPS\nCUPS ${cups}0F\nTarifa 2.0TD\nConsumo (kWh)\nP1 800\nP2 1200\nP3 4000\nP4 0\nP5 0\nP6 0\nTotal 6000\nLecturas de activa (ultimas 20)\nTotal 999999`;
const draft=()=>({cups,access:'2.0TD',days:30,from:'2026-10-01',to:'2026-10-31',complete:true,
 power:[{quantity:4,currentCost:12},{quantity:4,currentCost:3}],energy:[100,200,300].map((quantity,i)=>({quantity,currentCost:[20,30,30][i]})),
 sourceInvoices:[{invoiceNumber:'SYNTHETIC-REF',from:'2026-10-01',to:'2026-10-31'}]});
function bootstrap(){
 if(!crypto.randomUUID)crypto.randomUUID=()=> '90000000-0000-4000-8000-000000000001';
 window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
 window.qa={errors:[],calls:[],exports:[],downloads:[]};
 window.ibtSupabase={rpc:async(name,args)=>{qa.calls.push({name,args});if(name==='get_sea_tariff_catalog')return {data:[],error:null};throw Error('Unexpected '+name);}};
 window.EBTClientOfferPdf={generate:async model=>{qa.exports.push(model);return {blob:new Blob(['synthetic PDF']),name:'synthetic.pdf'};}};
 HTMLAnchorElement.prototype.click=function(){qa.downloads.push(this.download);};
 window.addEventListener('error',e=>qa.errors.push(e.message));window.addEventListener('unhandledrejection',e=>qa.errors.push(String(e.reason)));
}
async function prices(p){await p.selectOption('#simPriceSource','manual');for(let i=0;i<2;i++){await p.fill('#sim-power-'+i+'-baseInput',i?'.02':'.1');await p.fill('#sim-power-'+i+'-fee','2');}await p.fill('#sim-energy-0-baseInput','.1');await p.fill('#sim-energy-0-fee','10');}
async function invoice(p){assert.equal((await p.evaluate(d=>IBTSimulator.applyPdfDraft(d),draft())).ok,true);await prices(p);}
async function sips(p){assert.equal(await p.locator('#simSipsSection').evaluate(el=>el.open),true);await p.click('#simSipsSection details > summary');await p.fill('#simSipsRaw',raw());await p.click('#simSipsParse');}
async function model(p,kind){await p.check('#simClientReviewed');await p.click(kind==='prices'?'#simPricesPdf':'#simComparePdf');await p.waitForFunction(()=>qa.exports.length>0);return p.evaluate(()=>qa.exports.at(-1));}
const cases=[],check=(name,fn)=>cases.push({name,fn});
check('annual SIPS fields are visible and total updates without treating blanks as zero',async p=>{await invoice(p);assert.equal(await p.locator('#simSipsP1').isVisible(),true);assert.equal(await p.locator('#simSipsP4').isVisible(),false);await p.fill('#simSipsP1','100');await p.fill('#simSipsP2','200');assert.equal(await p.textContent('#simSipsComputed'),'Pendiente');await p.fill('#simSipsP3','300');assert.equal(await p.inputValue('#simSipsTotal'),'600');});
check('SIPS parsing is only a review until explicit annual confirmation and apply',async p=>{
 await invoice(p);await sips(p);assert.equal(await p.inputValue('#simSipsTotal'),'6000');assert.equal(await p.inputValue('#simAnnual'),'');
 await p.click('#simSipsApply');assert.match(await p.textContent('#simSipsStatus'),/Confirma/);await p.check('#simSipsAnnual');await p.click('#simSipsApply');assert.equal(await p.inputValue('#simAnnual'),'6000');assert.equal(await p.inputValue('#sim-energy-2-quantity'),'300');
});
check('complementary annual SIPS and last invoice generate distinct savings and no internal data',async p=>{
 await invoice(p);await sips(p);await p.check('#simSipsAnnual');await p.click('#simSipsApply');const m=await model(p,'comparison');
 assert.ok(Math.abs(m.annual.saving-71.3)<1e-8);assert.ok(Math.abs(m.invoice.saving-(95-66-191.2*30/365))<1e-8);
 assert.notEqual(m.annual.saving/12,m.invoice.saving);assert.doesNotMatch(JSON.stringify(m),/"fee"|commission|"base"|ENEMIGO/);assert.equal(m.invoice.number,'SYNTHETIC-REF');
});
check('using SIPS annual quantities preserves the original reference invoice and current powers',async p=>{
 await invoice(p);await sips(p);await p.check('#simSipsAnnual');await p.click('#simSipsUse');
 assert.equal(await p.inputValue('#simBasis'),'annual');assert.equal(await p.inputValue('#sim-energy-2-quantity'),'4000');assert.equal(await p.inputValue('#sim-power-0-quantity'),'4');
 const m=await model(p,'comparison');assert.equal(m.invoice.totalKwh,600);assert.equal(m.annual.consumption.total,6000);assert.equal(m.invoice.current,95);
});
check('an offer with prices only works without invoice or annual quantities',async p=>{
 await prices(p);const m=await model(p,'prices');assert.equal(m.kind,'prices');assert.equal(m.invoice,undefined);assert.equal(m.annual,undefined);assert.doesNotMatch(JSON.stringify(m),/ahorro|saving|"current"/);
});
check('savings document downloads the invoice comparison without an annual source',async p=>{
 await invoice(p);const m=await model(p,'comparison');assert.equal(m.annual,undefined);assert.equal(m.invoice.current,95);assert.ok(Math.abs(m.invoice.saving-(95-66-191.2*30/365))<1e-8);await p.waitForFunction(()=>qa.downloads.length===1);assert.match(m.notes.join(' '),/Sin reparto anual/);
});
check('the capture cannot be applied to another CUPS and does not replace invoice figures',async p=>{
 await invoice(p);await sips(p);await p.fill('#simSipsCups','ES0000000000000001AA');await p.check('#simSipsAnnual');await p.click('#simSipsApply');assert.match(await p.textContent('#simSipsStatus'),/CUPS/);assert.equal(await p.inputValue('#simAnnual'),'');assert.equal(await p.inputValue('#sim-energy-2-quantity'),'300');
});
check('fee edits invalidate the report review and the new final prices are exported on reconfirmation',async p=>{
 await prices(p);await p.check('#simClientReviewed');await p.fill('#sim-energy-0-fee','15');assert.equal(await p.isChecked('#simClientReviewed'),false);
 await p.click('#simPricesPdf');assert.equal(await p.evaluate(()=>qa.exports.length),0);const m=await model(p,'prices');assert.ok(Math.abs(m.rates.energy[0].price-.115)<1e-10);
});
check('a late PDF preparation never downloads a quote from before the latest edit',async p=>{
 await prices(p);await p.evaluate(()=>EBTClientOfferPdf.generate=()=>new Promise(resolve=>qa.resolvePdf=resolve));await p.check('#simClientReviewed');await p.click('#simPricesPdf');
 await p.fill('#sim-energy-0-fee','12');await p.evaluate(()=>qa.resolvePdf({blob:new Blob(['old']),name:'old.pdf'}));await p.waitForFunction(()=>document.getElementById('simClientDocStatus').textContent.startsWith('No generado:'));assert.deepEqual(await p.evaluate(()=>qa.downloads),[]);
});
check('image attachment stays visual and never starts OCR or blocks manual documents',async p=>{
 await prices(p);await p.setInputFiles('#simScreenshot',{name:'synthetic.webp',mimeType:'image/webp',buffer:Buffer.from('synthetic image')});
 assert.equal(await p.locator('#simSipsRead').count(),0);assert.equal(await p.evaluate(()=>typeof EBTSipsOcr),'undefined');
 assert.match(await p.textContent('#simSipsStatus'),/referencia visual/);assert.equal((await model(p,'prices')).kind,'prices');
});
check('changing account clears annual sources, reference invoice and client identity',async p=>{
 await invoice(p);await sips(p);await p.check('#simSipsAnnual');await p.click('#simSipsApply');await p.fill('#simClientName','SYNTHETIC PRIVATE NAME');
 await p.evaluate(()=>{ibtCurrentProfile={id:'synthetic-staff',role:'staff',active:true};dispatchEvent(new Event('ibt-role-changed'));});
 const c=await p.evaluate(()=>IBTSimulator.reportContext());assert.equal(c.lastInvoice,null);assert.equal(c.annual,null);assert.equal(await p.inputValue('#simClientName'),'');
});
check('client and inactive sessions cannot create client documents through the internal adapter',async p=>{
 for(const profile of [{id:'synthetic-client',role:'client',active:true},{id:'synthetic-admin',role:'admin',active:false}]){
 await p.evaluate(profile=>{ibtCurrentProfile=profile;dispatchEvent(new Event('ibt-role-changed'));},profile);assert.equal(await p.locator('#simClientDocuments').count(),0);
 assert.equal(await p.evaluate(()=>{try{IBTSimulator.reportContext();return false;}catch{return true;}}),true);
 }
});
check('seven widths remain bounded and private review is excluded from print',async p=>{
 await invoice(p);await sips(p);await p.check('#simSipsAnnual');await p.click('#simSipsApply');
 for(const width of [320,390,720,900,1200,1440,1920]){await p.setViewportSize({width,height:1300});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await p.emulateMedia({media:'print'});assert.equal(await p.isVisible('#simClientDocuments'),false);await p.emulateMedia({media:'screen'});
 if(process.env.EBT_QA_DIR){fs.mkdirSync(process.env.EBT_QA_DIR,{recursive:true});await p.setViewportSize({width:1440,height:1800});await p.locator('#simulatorMount').screenshot({path:path.join(process.env.EBT_QA_DIR,'sips-client-documents.png')});}
});
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});let failed=0;
try{for(const t of cases){const c=await browser.newContext({viewport:{width:1440,height:1300}});await c.route('**/*',r=>r.abort());const p=await c.newPage();p.setDefaultTimeout(4000);
 try{await p.setContent(html);await p.evaluate(bootstrap);for(const f of ['simulator-core.js','simulator-offer-input.js','simulator-invoice-adapter.js','simulator-sips-parser.js','simulator-client-report.js','simulator-documents-ui.js','simulator-tariff-ui.js','simulator-ui.js'])await p.addScriptTag({content:source(f)});await p.click('#simuladorNav');await t.fn(p);assert.deepEqual(await p.evaluate(()=>qa.errors),[]);console.log('PASS '+t.name);}
 catch(e){failed++;console.error('FAIL '+t.name+'\n'+e.stack);}finally{await c.close();}
}}finally{await browser.close();}console.log(JSON.stringify({scenarios:cases.length,passed:cases.length-failed,failed,synthetic:true}));if(failed)process.exitCode=1;})();
