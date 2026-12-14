'use strict';
// All prices/identities are synthetic. Network blocked; no production writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const fixture=require('./helpers/sea-tariff-synthetic.cjs');
const root=process.env.EBT_TEST_SOURCE||path.join(__dirname,'..'),source=f=>fs.readFileSync(path.join(root,f),'utf8');
const html='<!doctype html><meta charset="utf-8"><style>[hidden]{display:none!important}*{box-sizing:border-box}body{font:14px system-ui;margin:16px;background:#f2f7f6;color:#172e31}.card{background:white;border:1px solid #d5e0df;border-radius:10px;padding:16px}input,select,button{padding:7px;font:inherit;border:1px solid #95c8bf;border-radius:5px}button{background:#07565b;color:white}h2{color:#07565b}</style><button id="settingsNav">Ajustes</button><section id="settingsView"></section>';
function bootstrap(){
 window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
 window.qa={calls:[],errors:[],catalog:[],pending:false,confirm:true};
 window.confirm=()=>qa.confirm;
 window.ibtSupabase={rpc:async(name,args)=>{qa.calls.push({name,args});
  if(name==='get_sea_tariff_catalog')return{data:structuredClone(qa.catalog),error:null};
  if(name==='create_sea_tariff_draft'){
   qa.catalog=[{id:'synthetic-draft',access:args.p_access,offer:args.p_offer,version:args.p_version,from:args.p_from,state:'draft'}];return{data:{ok:true,id:'synthetic-draft'},error:null};
  }
  if(name==='activate_sea_tariff')return{data:{ok:true},error:null};
  throw Error('Unexpected RPC');
 }};
 window.IBTInvoiceReader={previewText:async file=>{if(qa.pending)return new Promise(resolve=>qa.resolve=resolve);return file.text();}};
 window.addEventListener('error',e=>qa.errors.push(e.message));window.addEventListener('unhandledrejection',e=>qa.errors.push(String(e.reason)));
}
async function load(p,text=fixture().text,name='synthetic-tariffs.pdf'){
 await p.setInputFiles('#seaPdfInput',{name,mimeType:'application/pdf',buffer:Buffer.from(text)});
 await p.waitForFunction(()=>document.getElementById('seaTariffStatus').textContent!=='Leyendo y comprobando las tablas del PDF localmente...');
}
const cases=[],check=(name,fn)=>cases.push({name,fn});
check('upload produces a table of ten offers without any save or activation',async p=>{
 await load(p);assert.equal(await p.locator('#seaPdfOffers option').count(),10);assert.match(await p.textContent('#seaPdfSummary'),/7 fijas y 3 indexadas/);
 assert.equal(await p.inputValue('#seaTariffPeriods input[data-kind="power"] >> nth=0'),'');
 assert.ok((await p.evaluate(()=>qa.calls)).every(c=>c.name==='get_sea_tariff_catalog'));
 assert.equal(await p.isVisible('#seaPdfText'),false);
});
check('selected fixed offer fills the right units, filename and month, but never invents a date',async p=>{
 await load(p);await p.click('#seaPdfApply');
 assert.equal(await p.inputValue('#seaTariffVersion'),'2026-11');assert.equal(await p.inputValue('#seaTariffSource'),'synthetic-tariffs.pdf');
 for(const id of ['seaTariffDocumentDate','seaTariffFrom','seaTariffUntil'])assert.equal(await p.inputValue('#'+id),'');
 assert.equal(await p.inputValue('#seaTariffPeriods input[data-kind="power"] >> nth=0'),'0,150685');
 assert.equal(await p.inputValue('#seaTariffPeriods input[data-kind="energy"] >> nth=2'),'0,180000');
});
check('3P and 6P prices retain their own columns and periods',async p=>{
 await load(p);await p.selectOption('#seaPdfOffers','1');await p.click('#seaPdfApply');
 assert.equal(await p.inputValue('#seaTariffOffer'),'ABF 3P 15');assert.equal(await p.inputValue('#seaTariffPeriods input[data-kind="energy"] >> nth=2'),'0,110000');
 await p.selectOption('#seaPdfOffers','7');await p.click('#seaPdfApply');assert.equal(await p.inputValue('#seaTariffAccess'),'3.0TD');
 assert.equal(await p.locator('#seaTariffPeriods input[data-kind="power"]').count(),6);assert.equal(await p.inputValue('#seaTariffPeriods input[data-kind="energy"] >> nth=5'),'0,160000');
});
check('indexed offers show formula and power but cannot be imported as fixed prices',async p=>{
 await load(p);await p.selectOption('#seaPdfOffers','9');assert.match(await p.textContent('#seaPdfTable'),/F\u00f3rmula indexada/);assert.equal(await p.isDisabled('#seaPdfApply'),true);
});
check('saving requires explicit effective date and activation remains separate',async p=>{
 await load(p);await p.click('#seaPdfApply');await p.click('#seaSaveDraft');assert.equal((await p.evaluate(()=>qa.calls)).filter(c=>c.name==='create_sea_tariff_draft').length,0);
 await p.fill('#seaTariffFrom','2026-12-01');await p.click('#seaSaveDraft');await p.waitForFunction(()=>qa.calls.some(c=>c.name==='create_sea_tariff_draft'));
 const call=(await p.evaluate(()=>qa.calls)).find(c=>c.name==='create_sea_tariff_draft');assert.deepEqual(call.args.p_power,[.150685,.073973]);assert.equal(call.args.p_document_date,null);
 assert.equal((await p.evaluate(()=>qa.calls)).filter(c=>c.name==='activate_sea_tariff').length,0);
});
check('explicit apply checks before replacing manually edited fields',async p=>{
 await p.fill('#seaTariffVersion','manual');await p.evaluate(()=>qa.confirm=false);await load(p);await p.click('#seaPdfApply');assert.equal(await p.inputValue('#seaTariffVersion'),'manual');
 await p.evaluate(()=>qa.confirm=true);await p.click('#seaPdfApply');assert.equal(await p.inputValue('#seaTariffVersion'),'2026-11');
});
check('unknown or incomplete PDF clears prior review but preserves the form',async p=>{
 await load(p);await p.click('#seaPdfApply');await load(p,'unrecognized');assert.equal(await p.isVisible('#seaPdfReview'),false);assert.match(await p.textContent('#seaTariffStatus'),/No se han importado precios/);assert.equal(await p.inputValue('#seaTariffVersion'),'2026-11');
});
check('a late read cannot cross admin accounts',async p=>{
 await p.evaluate(()=>qa.pending=true);await p.setInputFiles('#seaPdfInput',{name:'late.pdf',mimeType:'application/pdf',buffer:Buffer.from('pending')});
 await p.waitForFunction(()=>typeof qa.resolve==='function');await p.evaluate(()=>{ibtCurrentProfile={id:'synthetic-other',role:'admin',active:true};dispatchEvent(new Event('ibt-role-changed'));});
 await p.evaluate(text=>qa.resolve(text),fixture().text);assert.equal(await p.isVisible('#seaPdfReview'),false);assert.equal(await p.textContent('#seaPdfText'),'');
});
check('staff cannot see document review and a role change removes imported prices',async p=>{
 await load(p);await p.click('#seaPdfApply');await p.evaluate(()=>{ibtCurrentProfile={id:'synthetic-staff',role:'staff',active:true};dispatchEvent(new Event('ibt-role-changed'));});
 assert.equal(await p.isVisible('#seaTariffSettings'),false);assert.equal(await p.textContent('#seaPdfText'),'');assert.equal(await p.inputValue('#seaTariffVersion'),'');
});
check('text content is not interpreted as markup or executable code',async p=>{
 await load(p,fixture().text.replace('ANEXO I','ANEXO I <img src=x onerror="window.pwned=1">'));await p.locator('summary').click();
 assert.equal(await p.locator('#seaPdfText img').count(),0);assert.equal(await p.evaluate(()=>window.pwned),undefined);
});
check('table scrolls on mobile and private prices are not printed',async p=>{
 await load(p);await p.selectOption('#seaPdfOffers','7');
 for(const width of [320,390,720,1280,1920]){await p.setViewportSize({width,height:1200});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await p.emulateMedia({media:'print'});assert.equal(await p.isVisible('#seaTariffSettings'),false);await p.emulateMedia({media:'screen'});
 if(process.env.EBT_QA_DIR){await p.click('#seaPdfApply');fs.mkdirSync(process.env.EBT_QA_DIR,{recursive:true});await p.setViewportSize({width:1280,height:1400});await p.locator('#seaTariffSettings').screenshot({path:path.join(process.env.EBT_QA_DIR,'tariff-pdf-structured-synthetic.png')});}
});
(async()=>{const browser=await chromium.launch({executablePath:process.env.EBT_CHROMIUM_PATH||undefined,headless:true});let failed=0;
try{for(const t of cases){const c=await browser.newContext();await c.route('**/*',r=>r.abort());const p=await c.newPage();p.setDefaultTimeout(4000);
 try{await p.setContent(html);await p.evaluate(bootstrap);for(const f of ['simulator-core.js','simulator-sea-pdf-parser.js','simulator-tariff-ui.js'])await p.addScriptTag({content:source(f)});await t.fn(p);assert.deepEqual(await p.evaluate(()=>qa.errors),[]);console.log('PASS '+t.name);}
 catch(e){failed++;console.error('FAIL '+t.name+'\n'+e.stack);}finally{await c.close();}
}}finally{await browser.close();}console.log(JSON.stringify({scenarios:cases.length,passed:cases.length-failed,failed,synthetic:true}));if(failed)process.exitCode=1;})();
