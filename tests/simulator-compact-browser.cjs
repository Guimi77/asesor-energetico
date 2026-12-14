'use strict';
// Production presentation plus native adapters; synthetic inputs and no network.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..'),source=f=>fs.readFileSync(path.join(root,f),'utf8');
const basicHtml='<!doctype html><meta charset="utf-8"><style>.hidden,[hidden]{display:none!important}body{margin:0;padding:16px;background:#f2f7f6}'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><button id="settingsNav">Ajustes</button><section id="simuladorView"><div id="simulatorMount"></div></section><div id="settingsView" hidden></div>';
const index=source('index.html');
const nativeCss=[...index.matchAll(/<link[^>]+href="([^"?]+)[^"]*"/g)].map(m=>m[1]).filter(f=>!/^https?:/.test(f)).map(source).join('\n');
const nativeHtml=index.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'').replace(/<img\b[^>]*>/gi,'')+'<style>'+nativeCss+'</style><style>#authGate{display:none!important}</style>';
const html=process.env.EBT_NATIVE_SHELL==='1'?nativeHtml:basicHtml;
const modules=['simulator-core.js','simulator-offer-input.js','simulator-invoice-adapter.js','simulator-sips-parser.js','simulator-client-report.js','simulator-documents-ui.js','simulator-tariff-ui.js','simulator-ui.js','simulator-candidate-ui.js','simulator-pdf-ui.js','simulator-compact-ui.js'];
const cups='ES0000000000000000AA';
const invoice=()=>({cups,access:'2.0TD',days:30,from:'2026-10-01',to:'2026-10-31',complete:true,power:[{quantity:4,currentCost:12},{quantity:4,currentCost:3}],energy:[100,200,300].map((quantity,i)=>({quantity,currentCost:[20,30,30][i]})),sourceInvoices:[{invoiceNumber:'TEST-REF',from:'2026-10-01',to:'2026-10-31'}]});
function bootstrap(){
 history.replaceState=()=>{};history.pushState=()=>{};document.body.classList.remove('auth-pending');document.body.classList.add('auth-signed-in');document.querySelectorAll('.app-view').forEach(el=>el.classList.toggle('hidden',el.id!=='simuladorView'));
 if(!crypto.randomUUID)crypto.randomUUID=()=> '90000000-0000-4000-8000-000000000001';
 window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
 window.qa={errors:[],calls:[],exports:[],downloads:[],clipboard:''};
 window.ibtSupabase={rpc:async(name,args)=>{qa.calls.push({name,args});if(name==='get_sea_tariff_catalog')return {data:[],error:null};throw Error('Unexpected '+name);}};
 window.EBTClientOfferPdf={generate:async model=>{qa.exports.push(model);return {blob:new Blob(['synthetic PDF']),name:'synthetic.pdf'};}};
 HTMLAnchorElement.prototype.click=function(){qa.downloads.push(this.download);};
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{qa.clipboard=text;}}});
 window.IBTInvoiceReader={readOnly:async f=>{if(qa.delayRead)await new Promise(resolve=>qa.resumeRead=resolve);return {...qa.parsed,file:f.name};}};
 window.qa.parsed={invoiceNumber:'TEST-REF',cups:'ES0000000000000000AA',tariff:'2.0TD',billingStart:'2026-10-01',billingEnd:'2026-10-31',billingDays:30,readOk:true,balanced:true,unsupported:false,sourceFormat:'synthetic',parserRevision:'test',kwh:600,energy:80,power:15,periods:{P1:{consumption:100,cost:20},P2:{consumption:200,cost:30},P3:{consumption:300,cost:30}},contracted:{P1:4,P2:4},powerDetail:{reliable:true,entries:[{period:1,contractedKw:4,amount:12},{period:2,contractedKw:4,amount:3}]},validation:{consumptionPeriods:true,energyCost:true,power:true,economicBalance:true}};
 addEventListener('error',e=>qa.errors.push(e.message));addEventListener('unhandledrejection',e=>qa.errors.push(String(e.reason)));
}
async function prices(p){for(let i=0;i<2;i++){await p.fill('#sim-power-'+i+'-baseInput',i?'.02':'.1');await p.fill('#sim-power-'+i+'-fee','2');}await p.fill('#sim-energy-0-baseInput','.1');await p.fill('#sim-energy-0-fee','10');}
async function fill(p){await prices(p);for(let i=0;i<2;i++){await p.fill('#sim-power-'+i+'-quantity','4');await p.fill('#sim-power-'+i+'-currentPrice',i?'.025':'.09');}for(let i=0;i<3;i++){await p.fill('#sim-energy-'+i+'-quantity',String([800,1200,4000][i]));await p.fill('#sim-energy-'+i+'-currentPrice',String([.2,.15,.1][i]));}}
async function drop(p,name,type,content){await p.evaluate(({name,type,content})=>{const dt=new DataTransfer();dt.items.add(new File([content],name,{type}));document.getElementById('simPdfDrop').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));},{name,type,content});}
const cases=[],check=(name,fn)=>cases.push({name,fn});
check('compact shell has exactly one drop, no calculate button and no verification checkbox',async p=>{
 assert.equal(await p.locator('#simCalculate').count(),0);assert.equal(await p.locator('#simulatorMount input[type=checkbox]').count(),0);
 assert.equal(await p.locator('.sim-pdf-drop').count(),1);assert.match(await p.textContent('#simPdfDrop'),/facturas.*SIPS/);
 for(const id of ['simPrepareContract','simLoadReference','simPriceSource','simBasis','simClientDocuments','simSipsSection','simSave','simSaved','simDraftDownload'])assert.equal(await p.isVisible('#'+id),false,id);
 assert.equal(await p.isVisible('#simComparePdf'),true);assert.equal(await p.isVisible('#simPricesPdf'),true);
});
check('first edits update prices and earnings and copy without pressing calculate',async p=>{
 await fill(p);assert.equal(await p.textContent('#simCommissionAnnual'),'76,00\u00a0\u20ac');
 assert.equal(await p.isDisabled('#simCopy'),false);await p.fill('#sim-energy-0-fee','15');assert.equal(await p.textContent('#simCommissionAnnual'),'106,00\u00a0\u20ac');
 await p.click('#simCopy');assert.match(await p.evaluate(()=>qa.clipboard),/0,115000/);assert.equal(await p.evaluate(()=>qa.calls.some(c=>c.name.startsWith('save'))),false);
});
check('a missing catalog exposes direct prices only in the existing table',async p=>{
 assert.equal(await p.isVisible('#sim-power-0-baseInput'),true);await prices(p);
 assert.equal(await p.textContent('#sim-energy-0-proposedPrice'),'0,110000');assert.equal(await p.isVisible('#simPriceSource'),false);
});
check('price PDF has no invoice, annual or confirmation requirement',async p=>{
 await prices(p);await p.click('#simPricesPdf');await p.waitForFunction(()=>qa.exports.length===1);
 const m=await p.evaluate(()=>qa.exports[0]);assert.equal(m.kind,'prices');assert.equal(m.annual,undefined);assert.equal(m.invoice,undefined);assert.doesNotMatch(JSON.stringify(m),/commission|"fee"|"base"|ENEMIGO/);
});
check('invoice comparison exports the period without requiring annual consumption or a checkbox',async p=>{
 await p.evaluate(d=>IBTSimulator.applyPdfDraft(d),invoice());await prices(p);await p.click('#simComparePdf');await p.waitForFunction(()=>qa.exports.length===1);
 const m=await p.evaluate(()=>qa.exports[0]);assert.equal(m.annual,undefined);assert.equal(m.invoice.current,95);assert.equal(m.invoice.totalKwh,600);assert.equal(m.invoice.days,30);assert.ok(Math.abs(m.invoice.offered-(66+191.2*30/365))<1e-8);
});
check('unified drop reads and applies a complete validated PDF without a second upload form',async p=>{
 await drop(p,'invoice.pdf','application/pdf','%PDF-synthetic');await p.waitForFunction(()=>document.getElementById('sim-energy-2-quantity').value==='300');
 assert.equal(await p.inputValue('#simDays'),'30');assert.equal(await p.inputValue('#simAnnual'),'');assert.equal(await p.isVisible('#simCompactPdfDialog'),false);assert.equal(await p.isVisible('#simPdf'),false);
});
check('the same drop accepts SIPS images without claiming automatic recognition',async p=>{
 await drop(p,'sips.png','image/png','synthetic image');await p.waitForFunction(()=>document.getElementById('simCompactSipsDialog').open);
 assert.equal(await p.isVisible('#simSipsP1'),true);assert.equal(await p.isVisible('#simSipsP4'),false);assert.equal(await p.locator('#simSipsAnnual').count(),0);
 assert.equal(await p.evaluate(()=>IBTSimulator.reportContext().annual),null);assert.match(await p.textContent('#simCompactSipsDialog'),/no se lee autom/);
 await p.click('#simCompactSipsDialog .sim-dialog-heading button');assert.equal(await p.isVisible('#simCompactSipsDialog'),false);
});
check('on-demand SIPS review applies only actual typed periods and preserves the invoice',async p=>{
 await p.evaluate(d=>IBTSimulator.applyPdfDraft(d),invoice());await prices(p);await drop(p,'sips.png','image/png','synthetic image');await p.waitForFunction(()=>document.getElementById('simCompactSipsDialog').open);
 for(let i=1;i<=3;i++)await p.fill('#simSipsP'+i,String([800,1200,4000][i-1]));await p.fill('#simSipsTotal','6000');await p.click('#simSipsApply');
 assert.equal(await p.inputValue('#simAnnual'),'6000');assert.equal(await p.inputValue('#sim-energy-2-quantity'),'4000');assert.equal(await p.isVisible('#simCompactSipsDialog'),false);assert.equal(await p.textContent('#simCurrentAnnual'),'922,50\u00a0\u20ac');
 await p.click('#simComparePdf');await p.waitForFunction(()=>qa.exports.length===1);const m=await p.evaluate(()=>qa.exports[0]);assert.equal(m.annual.consumption.total,6000);assert.equal(m.invoice.totalKwh,600);
});
check('wrong supply SIPS cannot overwrite the invoice or create annual savings',async p=>{
 await p.evaluate(d=>IBTSimulator.applyPdfDraft(d),invoice());await drop(p,'sips.png','image/png','synthetic');await p.waitForFunction(()=>document.getElementById('simCompactSipsDialog').open);
 await p.fill('#simSipsCups','ES0000000000000001AA');for(let i=1;i<=3;i++)await p.fill('#simSipsP'+i,'1');await p.fill('#simSipsTotal','3');await p.click('#simSipsApply');assert.match(await p.textContent('#simSipsStatus'),/CUPS/);assert.equal(await p.evaluate(()=>IBTSimulator.reportContext().annual),null);
});
check('incomplete PDF shows only an on-demand review instead of applying partial values',async p=>{
 await p.evaluate(()=>{qa.parsed.periods.P2.cost=null;qa.parsed.validation.energyCost=false;});await drop(p,'incomplete.pdf','application/pdf','%PDF-synthetic');
 await p.waitForFunction(()=>document.getElementById('simCompactPdfDialog').open);assert.equal(await p.inputValue('#sim-energy-2-quantity'),'');
});
check('closing an unreadable invoice releases the block without inventing invoice data',async p=>{
 await prices(p);await p.evaluate(()=>{qa.parsed.readOk=false;qa.parsed.balanced=false;});await drop(p,'bad.pdf','application/pdf','%PDF-synthetic');
 await p.waitForFunction(()=>document.getElementById('simCompactPdfDialog').open);await p.click('#simCompactPdfDialog .sim-dialog-heading button');
 await p.click('#simPricesPdf');await p.waitForFunction(()=>qa.exports.length===1);assert.equal(await p.evaluate(()=>IBTSimulator.reportContext().lastInvoice),null);
});
check('a new PDF selection during a read is queued and cannot apply the older document',async p=>{
 await p.evaluate(()=>qa.delayRead=true);await drop(p,'old.pdf','application/pdf','%PDF-old');await p.waitForFunction(()=>qa.resumeRead);
 await drop(p,'new.pdf','application/pdf','%PDF-new');await p.evaluate(()=>{qa.delayRead=false;qa.resumeRead();});
 await p.waitForFunction(()=>document.getElementById('sim-energy-2-quantity').value==='300');assert.equal(await p.evaluate(()=>IBTSimulator.reportContext().lastInvoice.number),'TEST-REF');
 assert.match(await p.textContent('#simPdfReviewList'),/new.pdf/);assert.doesNotMatch(await p.textContent('#simPdfReviewList'),/old.pdf/);
});
check('one drop can carry a complete invoice and SIPS image without discarding either',async p=>{
 await p.evaluate(()=>{const dt=new DataTransfer();dt.items.add(new File(['%PDF-test'],'invoice.pdf',{type:'application/pdf'}));dt.items.add(new File(['synthetic'],'sips.png',{type:'image/png'}));document.getElementById('simPdfDrop').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));});
 await p.waitForFunction(()=>document.getElementById('simCompactSipsDialog').open);assert.equal(await p.inputValue('#sim-energy-2-quantity'),'300');assert.equal(await p.inputValue('#simSipsCups'),'ES0000000000000000AA');assert.equal(await p.evaluate(()=>IBTSimulator.reportContext().annual),null);
});
check('a partial invoice is not cancelled silently by a SIPS image in the same drop',async p=>{
 await p.evaluate(()=>{qa.parsed.periods.P2.cost=null;qa.parsed.validation.energyCost=false;const dt=new DataTransfer();dt.items.add(new File(['%PDF-test'],'partial.pdf',{type:'application/pdf'}));dt.items.add(new File(['synthetic'],'sips.png',{type:'image/png'}));document.getElementById('simPdfDrop').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));});
 await p.waitForFunction(()=>document.getElementById('simCompactPdfDialog').open);assert.equal(await p.isVisible('#simCompactSipsDialog'),false);assert.equal(await p.inputValue('#sim-energy-2-quantity'),'');assert.match(await p.textContent('#simCompactStatus'),/captura SIPS no se ha aplicado/);
});
check('late PDF download is discarded after an edit without a checkbox',async p=>{
 await prices(p);await p.evaluate(()=>EBTClientOfferPdf.generate=()=>new Promise(resolve=>qa.resumePdf=resolve));await p.click('#simPricesPdf');await p.fill('#sim-energy-0-fee','13');await p.evaluate(()=>qa.resumePdf({blob:new Blob(['old']),name:'old.pdf'}));
 await p.waitForFunction(()=>document.getElementById('simClientDocStatus').textContent.startsWith('No generado:'));assert.deepEqual(await p.evaluate(()=>qa.downloads),[]);
});
check('role changes close dialogs and no client can export private data',async p=>{
 await drop(p,'sips.png','image/png','synthetic');await p.evaluate(()=>{ibtCurrentProfile={id:'customer',role:'client',active:true};dispatchEvent(new Event('ibt-role-changed'));});
 assert.equal(await p.locator('#simCompactSipsDialog').count(),0);assert.equal(await p.locator('#simPricesPdf').count(),0);
});
check('seven screen widths have no page overflow and compact screen is not printable',async p=>{
 await fill(p);for(const width of [320,390,720,900,1200,1440,1920]){await p.setViewportSize({width,height:1100});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await p.setViewportSize({width:1200,height:1100});assert.ok(await p.locator('#simulatorMount').evaluate(el=>el.getBoundingClientRect().height<1000));
 if(process.env.EBT_QA_DIR){fs.mkdirSync(process.env.EBT_QA_DIR,{recursive:true});await p.locator('#simulatorMount').screenshot({path:path.join(process.env.EBT_QA_DIR,'compact-desktop.png')});await p.setViewportSize({width:390,height:900});await p.locator('#simulatorMount').screenshot({path:path.join(process.env.EBT_QA_DIR,'compact-mobile.png')});}
 await p.emulateMedia({media:'print'});assert.equal(await p.isVisible('#simulatorMount'),false);
});
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});let failed=0;
try{for(const t of cases){const c=await browser.newContext({viewport:{width:1200,height:1100}});await c.route('**/*',r=>r.abort());const p=await c.newPage();p.setDefaultTimeout(4000);
 try{await p.setContent(html);await p.evaluate(bootstrap);for(const f of modules)await p.addScriptTag({content:source(f)});await p.click('#simuladorNav');await p.waitForFunction(()=>document.getElementById('simUnifiedFiles'));await t.fn(p);assert.deepEqual(await p.evaluate(()=>qa.errors),[]);console.log('PASS '+t.name);}
 catch(e){failed++;console.error('FAIL '+t.name+'\n'+e.stack);}finally{await c.close();}
}}finally{await browser.close();}console.log(JSON.stringify({scenarios:cases.length,passed:cases.length-failed,failed,synthetic:true}));if(failed)process.exitCode=1;})();
