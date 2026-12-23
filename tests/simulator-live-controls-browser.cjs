'use strict';
// Real DOM and simulator modules. Synthetic services; block all external requests.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=process.env.EBT_TEST_SOURCE||path.join(__dirname,'..'),source=f=>fs.readFileSync(path.join(root,f),'utf8');
const html='<!doctype html><meta charset="utf-8"><style>.hidden,[hidden]{display:none!important}body{margin:0;padding:16px;background:#f2f7f6}'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><button id="settingsNav">Ajustes</button><section id="simuladorView"><div id="simulatorMount"></div></section><div id="settingsView" hidden></div>';
function bootstrap(){
 if(!crypto.randomUUID)crypto.randomUUID=()=> '90000000-0000-4000-8000-000000000001';
 window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
 const t={id:'synthetic-10',access:'2.0TD',offer:'ABF 1P 10',version:'synthetic-v1',active:true,verified:true,state:'active',from:'2026-01-01',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:[.1,.02],energy:[.15,.15,.15]};
 window.qa={catalog:[t,{...t,id:'synthetic-3p',offer:'ABF 3P 10',energy:[.2,.15,.1]}],calls:[],errors:[],defer:false,error:false};
 window.ibtSupabase={rpc:async(name,args)=>{
  window.qa.calls.push({name,args});
  if(name==='get_sea_tariff_catalog'){
    if(window.qa.defer)return new Promise(resolve=>window.qa.resolve=resolve);
    if(window.qa.error)return {data:null,error:{message:'Synthetic connection error'}};
    return {data:structuredClone(window.qa.catalog),error:null};
  }
  if(name==='save_ebt_simulation')return {data:{ok:true,id:'synthetic-simulation',created:true},error:null};
  throw Error('Unexpected RPC '+name);
 }};
 window.addEventListener('error',e=>window.qa.errors.push(e.message));
 window.addEventListener('unhandledrejection',e=>window.qa.errors.push(String(e.reason)));
}
async function fill(page){
 await page.selectOption('#simBasis','annual');await page.selectOption('#simOffer','ABF 1P 10');await page.fill('#simDate','2026-12-11');
 for(const [kind,rows] of [['power',[[4,.09,0],[4,.025,2]]],['energy',[[1200,.2,5],[2400,.18,5],[3600,.14,5]]]])for(let i=0;i<rows.length;i++){
  await page.fill('#sim-'+kind+'-'+i+'-quantity',String(rows[i][0]));await page.fill('#sim-'+kind+'-'+i+'-currentPrice',String(rows[i][1]));
  if(kind==='power'||i===0)await page.fill('#sim-'+kind+'-'+i+'-fee',String(rows[i][2]));
 }
}
const cases=[],check=(name,fn)=>cases.push({name,fn});
check('initial edits calculate live totals without pressing Calcular first',async p=>{
 await fill(p);assert.equal(await p.textContent('#simProposedAnnual'),'1299,20\u00a0\u20ac');
 await p.fill('#sim-energy-0-fee','8');assert.equal(await p.textContent('#simProposedAnnual'),'1320,80\u00a0\u20ac');
 assert.equal(await p.textContent('#simCommissionAnnual'),'65,60\u00a0\u20ac');assert.equal(await p.inputValue('#sim-energy-2-fee'),'8');
 assert.equal(await p.isDisabled('#simSave'),false);assert.equal(await p.isDisabled('#simCopy'),false);
});
check('empty catalog keeps actual costs and live fee income, without invented proposed prices',async p=>{
 await p.evaluate(async()=>{window.qa.catalog=[];await window.IBTSeaTariffs.refresh();});await fill(p);
 assert.equal(await p.textContent('#simLiveCurrentAnnual'),'1343,90\u00a0\u20ac');assert.equal(await p.textContent('#simLiveCommissionAnnual'),'44,00\u00a0\u20ac');
 await p.fill('#sim-power-0-fee','4');assert.equal(await p.textContent('#simLiveCommissionAnnual'),'60,00\u00a0\u20ac');
 assert.equal(await p.textContent('#simLiveProposedAnnual'),'\u2014');assert.equal(await p.textContent('[data-total="power-current"]'),'13,99\u00a0\u20ac');
 await p.waitForFunction(()=>document.getElementById('simValidationStatus').dataset.state==='pending');
 assert.equal(await p.textContent('#simLiveCommissionAnnual'),'60,00\u00a0\u20ac');assert.equal(await p.isDisabled('#simSave'),true);
});
check('one missing current price cannot freeze costs and fees of other rows',async p=>{
 await fill(p);await p.fill('#sim-energy-1-currentPrice','');
 assert.equal(await p.textContent('#simLiveCommissionAnnual'),'44,00\u00a0\u20ac');assert.equal(await p.textContent('#simLiveProposedAnnual'),'1299,20\u00a0\u20ac');
 assert.equal(await p.textContent('#simLiveCurrentAnnual'),'\u2014');await p.fill('#sim-energy-0-fee','8');
 assert.equal(await p.textContent('#simLiveCommissionAnnual'),'65,60\u00a0\u20ac');
});
check('switching offers uses selected prices immediately and preserves current inputs',async p=>{
 await fill(p);const before=await p.inputValue('#sim-energy-2-currentCost');await p.selectOption('#simOffer','ABF 3P 10');
 assert.equal(await p.textContent('#sim-energy-0-base'),'0,200000');assert.equal(await p.textContent('#simProposedAnnual'),'1179,20\u00a0\u20ac');
 assert.equal(await p.inputValue('#sim-energy-2-currentCost'),before);await p.fill('#sim-energy-1-fee','9');
 assert.equal(await p.textContent('#simProposedAnnual'),'1188,80\u00a0\u20ac');
});
check('editing quantities and days recomputes actual costs using the unrounded source price',async p=>{
 await fill(p);await p.selectOption('#simCostView','period');if(!await p.isVisible('#sim-power-0-currentCost'))await p.click('#sim-row-power-0 [data-amount="current"]');await p.fill('#sim-power-0-currentCost','12.345678');await p.fill('#sim-power-0-quantity','8');
 assert.equal(await p.inputValue('#sim-power-0-currentCost'),'24.691356');await p.fill('#sim-power-0-fee','3');
 assert.equal(await p.inputValue('#sim-power-0-currentCost'),'24.691356');
 await p.selectOption('#simBasis','period');await p.fill('#simDays','30');await p.fill('#sim-power-0-quantity','4');if(!await p.isVisible('#sim-power-0-currentCost'))await p.click('#sim-row-power-0 [data-amount="current"]');await p.fill('#sim-power-0-currentCost','12');
 await p.fill('#simDays','60');assert.equal(await p.inputValue('#sim-power-0-currentCost'),'24');await p.fill('#sim-power-0-quantity','8');
 assert.equal(await p.inputValue('#sim-power-0-currentCost'),'48');
});
check('late catalog arrival activates preview without overwriting user inputs',async p=>{
 const catalog=await p.evaluate(()=>window.qa.catalog);await p.evaluate(async()=>{window.qa.catalog=[];await window.IBTSeaTariffs.refresh();});await fill(p);
 assert.equal(await p.isVisible('#simResults'),false);await p.evaluate(async catalog=>{window.qa.catalog=catalog;await window.IBTSeaTariffs.refresh();},catalog);
 assert.equal(await p.textContent('#simProposedAnnual'),'1299,20\u00a0\u20ac');assert.match(await p.textContent('#simTariffSource'),/synthetic-v1/);assert.equal(await p.inputValue('#sim-energy-0-quantity'),'1200');assert.equal(await p.isDisabled('#simSave'),false);
});
check('invalid inputs are named and highlighted, rather than silently swallowed',async p=>{
 await fill(p);await p.fill('#sim-energy-0-fee','-5');
 assert.equal(await p.locator('#sim-energy-0-fee').getAttribute('aria-invalid'),'true');assert.match(await p.textContent('#simValidationStatus'),/fee P1|FEE/);
 assert.equal(await p.textContent('#simLiveCurrentAnnual'),'1343,90\u00a0\u20ac');assert.equal(await p.isDisabled('#simCopy'),true);
 await p.fill('#sim-energy-0-fee','5');assert.equal(await p.locator('#sim-energy-0-fee').getAttribute('aria-invalid'),null);
});
check('energy quantities and prices respond before billed days are entered',async p=>{
 await p.fill('#sim-energy-0-quantity','100');await p.fill('#sim-energy-0-currentPrice','0,2');
 assert.equal(await p.inputValue('#sim-energy-0-currentCost'),'20');await p.fill('#sim-energy-0-quantity','200');
 assert.equal(await p.inputValue('#sim-energy-0-currentCost'),'40');assert.equal(await p.inputValue('#simDays'),'');
});
check('monthly and annual view changes apply to partial results as well',async p=>{
 await p.evaluate(async()=>{window.qa.catalog=[];await window.IBTSeaTariffs.refresh();});await fill(p);
 await p.selectOption('#simCostView','annual');assert.equal(await p.textContent('#sim-row-energy-0 [data-amount="current"]'),'240,00\u00a0\u20ac');
 await p.selectOption('#simCostView','monthly');assert.equal(await p.textContent('#sim-row-energy-0 [data-amount="current"]'),'20,00\u00a0\u20ac');
});
check('a late output validation never saves or replaces the edited draft',async p=>{
 await fill(p);await p.evaluate(()=>window.qa.defer=true);await p.click('#simSave');await p.waitForFunction(()=>typeof qa.resolve==='function');await p.fill('#sim-energy-0-fee','8');
 await p.evaluate(()=>{window.qa.defer=false;window.qa.resolve({data:window.qa.catalog,error:null});});
 assert.equal(await p.isDisabled('#simSave'),false);assert.equal(await p.isDisabled('#simCopy'),false);
 assert.equal(await p.textContent('#simProposedAnnual'),'1320,80\u00a0\u20ac');
 assert.equal(await p.evaluate(()=>qa.calls.filter(c=>c.name==='save_ebt_simulation').length),0);
});
check('failed refresh removes stale proposed prices but keeps independent results',async p=>{
 await fill(p);await p.waitForFunction(()=>!document.getElementById('simSave').disabled);
 await p.evaluate(async()=>{window.qa.error=true;await window.IBTSeaTariffs.refresh();});
 assert.equal(await p.textContent('#sim-energy-0-base'),'\u2014');assert.equal(await p.isDisabled('#simSave'),true);
 assert.equal(await p.textContent('#simLiveCurrentAnnual'),'1343,90\u00a0\u20ac');assert.equal(await p.textContent('#simLiveCommissionAnnual'),'44,00\u00a0\u20ac');
});
check('new supply and relationship remain independent from actual invoices and fees',async p=>{
 await fill(p);await p.selectOption('#simRelationship','AMIGO');assert.equal(await p.textContent('#simCommissionAnnual'),'44,00\u00a0\u20ac');
 await p.selectOption('#simMode','new');assert.equal(await p.inputValue('#sim-energy-0-quantity'),'');
 assert.equal(await p.isVisible('#simLiveCurrentRow'),false);assert.equal(await p.isVisible('#simLiveDifferenceRow'),false);
 for(let i=0;i<3;i++)await p.fill('#sim-energy-'+i+'-quantity','100');assert.equal(await p.isVisible('#simCurrentRow'),false);
});
check('partial result privacy and responsive layout remain intact',async p=>{
 await p.evaluate(async()=>{window.qa.catalog=[];await window.IBTSeaTariffs.refresh();});await fill(p);
 for(const width of [320,390,900,1440]){await p.setViewportSize({width,height:1100});const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false);}
 if(process.env.EBT_QA_DIR){fs.mkdirSync(process.env.EBT_QA_DIR,{recursive:true});await p.setViewportSize({width:1440,height:1800});await p.locator('#simulatorMount').screenshot({path:path.join(process.env.EBT_QA_DIR,'live-independent-values.png')});}
 await p.emulateMedia({media:'print'});assert.equal(await p.isVisible('#simulatorMount'),false);await p.emulateMedia({media:'screen'});
 await p.evaluate(()=>{window.ibtCurrentProfile={id:'synthetic-client',role:'client',active:true};window.dispatchEvent(new Event('ibt-role-changed'));});
 assert.equal(await p.textContent('#simulatorMount'),'');
});
const selected=process.env.EBT_CASE_FILTER?cases.filter(t=>t.name.includes(process.env.EBT_CASE_FILTER)):cases;
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});let failed=0;
try{for(const t of selected){const context=await browser.newContext({viewport:{width:1440,height:1100}});await context.route('**/*',r=>r.abort());const p=await context.newPage();p.setDefaultTimeout(4000);
 try{await p.setContent(html);await p.evaluate(bootstrap);for(const file of ['simulator-core.js','simulator-tariff-ui.js','simulator-ui.js'])await p.addScriptTag({content:source(file)});await p.click('#simuladorNav');await t.fn(p);assert.deepEqual(await p.evaluate(()=>window.qa.errors),[]);console.log('PASS '+t.name);}
 catch(e){failed++;console.error('FAIL '+t.name+'\n'+e.stack);}finally{await context.close();}
}}finally{await browser.close();}console.log(JSON.stringify({scenarios:selected.length,passed:selected.length-failed,failed,synthetic:true}));if(failed)process.exitCode=1;})().catch(e=>{console.error(e);process.exitCode=1;});
