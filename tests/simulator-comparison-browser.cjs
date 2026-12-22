'use strict';
// Native HTML, styles, menu and simulator modules. Synthetic services only.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..'),source=f=>fs.readFileSync(path.join(root,f),'utf8');
const index=source('index.html');
const styles=[...index.matchAll(/<link[^>]+href="([^"?]+)[^"]*"/g)].map(m=>m[1]).filter(f=>!/^https?:/.test(f)).map(source).join('\n');
const html=index.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'').replace(/<img\b[^>]*>/gi,'')+'<style>'+styles+'</style><style>#authGate{display:none!important}</style>';
const modules=['master-v2.js','simulator-core.js','simulator-invoice-adapter.js','simulator-tariff-ui.js','client-classification.js','simulator-contract-pdf.js','simulator-ui.js','simulator-pdf-ui.js','simulator-candidate-ui.js','client-archive-integrated.js','drop-fix.js','ui-compact.js'];
function bootstrap(){
 history.replaceState=()=>{};history.pushState=()=>{};
 document.body.classList.remove('auth-pending');document.body.classList.add('auth-signed-in');
 const storage=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)}});
 if(!crypto.randomUUID)crypto.randomUUID=()=> '90000000-0000-4000-8000-000000000001';
 window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
 window.qa={calls:[],errors:[],clipboard:'',tables:{invoices:[]},classifications:[{client_id:'synthetic-client',classification:'AMIGO'}]};
 const t={id:'synthetic-tariff',access:'2.0TD',offer:'ABF 1P 10',version:'synthetic-v1',verified:true,active:true,state:'active',from:'2026-01-01',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:[.1,.02],energy:[.15,.15,.15],source_label:'Tarifario SINTETICO de pruebas'};
 window.qa.catalog=[t,{...t,id:'synthetic-3p',offer:'ABF 3P 10',energy:[.2,.15,.1]},
  {...t,id:'synthetic-30',access:'3.0TD',offer:'ABF 6P',power:[.06,.04,.03,.02,.01,.005],energy:[.2,.18,.16,.14,.12,.1]}];
 window.ibtSupabase={rpc:(name,args)=>{
   window.qa.calls.push({name,args:structuredClone(args||{})});
   let data;
   if(name==='get_sea_tariff_catalog')data=structuredClone(window.qa.catalog);
   else if(name==='get_internal_client_classifications')data=structuredClone(window.qa.classifications);
   else if(name==='get_internal_supply_commercial_fee')data={ok:true,energy:{},power:{}};
   else if(name==='save_ebt_simulation')data={ok:true,id:'synthetic-simulation',created:true};
   else if(name==='get_ebt_simulations')data=[];
   else throw Error('Unexpected RPC '+name);
   const promise=Promise.resolve({data,error:null});promise.range=(a,b)=>Promise.resolve({data:data.slice(a,b+1),error:null});return promise;
  },from:name=>{
   const chain={then:resolve=>{window.qa.calls.push({name:'read:'+name});return Promise.resolve({data:window.qa.tables[name]||[],error:null}).then(resolve);}};
   for(const method of ['select','eq','is','order','limit','in','like'])chain[method]=()=>chain;return chain;
  }};
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.qa.clipboard=text;}}});
  window.IBTHistoryPdfReport={ensurePdfLibrary:async()=>class {
    constructor(){this.lines=[];this.internal={getNumberOfPages:()=>1};}
    setProperties(value){this.properties=value;}
    setFont(){} setFontSize(){} setTextColor(){} setDrawColor(){} line(){} setPage(){} addPage(){}
    splitTextToSize(value){return [value];}
    text(value){this.lines.push(value);}
    save(filename){window.qa.contractPdf=this.lines.join('\n');window.qa.contractFile=filename;window.qa.contractTitle=this.properties.title;}
  }};
 window.addEventListener('error',e=>window.qa.errors.push(e.message));window.addEventListener('unhandledrejection',e=>window.qa.errors.push(String(e.reason)));
}
const cases=[];const check=(name,run)=>cases.push({name,run});
async function fillAnnual(page){
 await page.selectOption('#simBasis','annual');await page.selectOption('#simOffer','ABF 1P 10');await page.fill('#simDate','2026-12-11');
 for(const [kind,rows] of [['power',[[4,.09,0],[4,.025,2]]],['energy',[[1200,.2,5],[2400,.17,null],[3600,.13,null]]]]){
  for(let i=0;i<rows.length;i++)for(const [j,key] of ['quantity','currentPrice','fee'].entries())if(rows[i][j]!==null)await page.fill('#sim-'+kind+'-'+i+'-'+key,String(rows[i][j]));
 }
}
async function calculate(page){await page.click('#simCalculate');await page.waitForFunction(()=>!document.getElementById('simResults').hidden&&!document.getElementById('simCopy').disabled);}
async function historical(page){
 await page.evaluate(()=>{
  window.qa.tables.invoices=[{id:'synthetic-invoice',invoice_number:'SYNTHETIC-30',billing_start:'2026-10-19',billing_end:'2026-11-18',billing_days:30,tariff:'2.0TD',validation_status:'valid',superseded_by:null,consumption_kwh:600,energy_cost_eur:120,power_cost_eur:50}];
  window.qa.tables.invoice_energy_periods=[100,200,300].map((q,i)=>({invoice_id:'synthetic-invoice',period:i+1,consumption_kwh:q,energy_cost_eur:20*(i+1)}));
  window.qa.tables.invoice_power_periods=[20,30].map((c,i)=>({invoice_id:'synthetic-invoice',period:i+1,contracted_kw:4,billed_power_eur:c}));
  window.IBTSimulator.openForSupply({cups:'ES'+'0000000000000001'+'AA'+'0F',supplyId:'synthetic-supply',clientId:'synthetic-client',tariff:'2.0TD'});
 });
 await page.waitForFunction(()=>document.getElementById('simDays').value==='30');await page.selectOption('#simOffer','ABF 1P 10');
 for(const id of ['sim-power-0-fee','sim-power-1-fee','sim-energy-0-fee'])await page.fill('#'+id,'5');
}
check('native comparison starts without sample client, quantities, prices or inferred zeroes',async page=>{
 assert.equal(await page.locator('#simRows tr[data-kind="power"]').count(),2);assert.equal(await page.locator('#simRows tr[data-kind="energy"]').count(),3);
 for(const id of ['simCups','simDays','sim-power-0-quantity','sim-energy-0-currentPrice','sim-energy-0-fee'])assert.equal(await page.inputValue('#'+id),'');
 assert.match(await page.textContent('.sim-banner'),/SIMULADOR COMPARATIVA/);assert.equal(await page.isVisible('#simResults'),false);
 assert.equal(await page.evaluate(()=>window.qa.calls.some(x=>x.name.startsWith('save')||x.name.startsWith('set_'))),false);
});
check('annual prices, weighted averages and monthly annual summaries match domain values',async page=>{
 await fillAnnual(page);await calculate(page);
 assert.equal(await page.inputValue('#simAnnual'),'7200');assert.equal(await page.textContent('#simProposed'),'108,27\u00a0\u20ac');
 assert.equal(await page.textContent('#simProposedAnnual'),'1299,20\u00a0\u20ac');assert.equal(await page.textContent('#simCurrentAnnual'),'1283,90\u00a0\u20ac');
 assert.equal(await page.textContent('#simCommissionAnnual'),'44,00\u00a0\u20ac');assert.equal(await page.textContent('[data-average="proposed"]'),'0,155000');
 assert.match(await page.textContent('#simCoverageNote'),/declarados/);assert.equal(await page.locator('#simDifferenceRow').evaluate(e=>e.classList.contains('sim-negative')),true);
});
check('single-price fees link all energy periods and preview needs explicit validation before save',async page=>{
 await fillAnnual(page);await calculate(page);await page.fill('#sim-energy-0-fee','8');
 assert.equal(await page.inputValue('#sim-energy-2-fee'),'8');assert.equal(await page.locator('#sim-energy-2-fee').evaluate(e=>e.readOnly),true);
 assert.equal(await page.textContent('#sim-energy-2-proposedPrice'),'0,158000');assert.equal(await page.isVisible('#simResults'),true);
 assert.equal(await page.isDisabled('#simSave'),true);assert.equal(await page.isDisabled('#simCopy'),true);
 assert.match(await page.textContent('#simPreviewNote'),/Vista previa/);
});
check('monthly annual display switch changes display only, not entered inputs or totals',async page=>{
 await fillAnnual(page);await calculate(page);
 const before=await page.locator('#simRows input').evaluateAll(es=>es.map(e=>e.value));
 await page.selectOption('#simCostView','annual');assert.equal(await page.textContent('#sim-row-energy-0 [data-amount="proposed"]'),'186,00\u00a0\u20ac');
 assert.deepEqual(await page.locator('#simRows input').evaluateAll(es=>es.map(e=>e.value)),before);
 await page.selectOption('#simCostView','monthly');assert.equal(await page.textContent('#sim-row-energy-0 [data-amount="proposed"]'),'15,50\u00a0\u20ac');
});
check('empty annual input hides totals immediately, does not retain prior proposal',async page=>{
 await fillAnnual(page);await calculate(page);await page.fill('#sim-energy-1-quantity','');
 assert.equal(await page.isVisible('#simResults'),false);assert.equal(await page.inputValue('#simAnnual'),'');
 assert.equal(await page.textContent('[data-total="energy-proposed"]'),'\u2014');assert.equal(await page.isDisabled('#simCopy'),true);
});
check('new supply clears former consumption and never invents previous costs or saving',async page=>{
 await fillAnnual(page);await calculate(page);await page.selectOption('#simMode','new');
 assert.equal(await page.inputValue('#sim-energy-0-quantity'),'');assert.equal(await page.inputValue('#sim-energy-0-currentPrice'),'');
 for(let i=0;i<3;i++)await page.fill('#sim-energy-'+i+'-quantity','100');await calculate(page);
 assert.equal(await page.isVisible('#simDifferenceRow'),false);assert.equal(await page.isVisible('#simCurrentRow'),false);
});
check('changing annual to period does not relabel an annual total as billed consumption',async page=>{
 await fillAnnual(page);await calculate(page);await page.selectOption('#simBasis','period');
 assert.equal(await page.inputValue('#simDays'),'');assert.equal(await page.inputValue('#sim-energy-0-quantity'),'');
 assert.equal(await page.inputValue('#sim-energy-0-currentPrice'),'');assert.equal(await page.inputValue('#sim-power-0-quantity'),'4');
});
check('latest invoice remains exact with derived unit prices and no yearly extrapolation',async page=>{
 await historical(page);await calculate(page);
 assert.equal(await page.inputValue('#simBasis'),'period');assert.equal(await page.inputValue('#sim-power-0-currentCost'),'20');
 assert.equal(await page.inputValue('#sim-power-0-currentPrice'),'0.16666667');assert.equal(await page.textContent('#simCurrent'),'170,00\u00a0\u20ac');
 assert.equal(await page.textContent('#simCurrentAnnual'),'\u2014');await page.selectOption('#simCostView','annual');
 assert.equal(await page.textContent('#sim-row-energy-0 [data-amount="proposed"]'),'\u2014');
});
check('annual basis after invoice clears prior energy and current costs rather than annualizing them',async page=>{
 await historical(page);await page.selectOption('#simBasis','annual');
 assert.equal(await page.inputValue('#simDays'),'365');assert.equal(await page.inputValue('#sim-energy-0-quantity'),'');assert.equal(await page.inputValue('#sim-energy-0-currentCost'),'');
});
check('relationship reads shared private classification, remains simulation-only and never changes fees',async page=>{
 await historical(page);await page.waitForFunction(()=>document.getElementById('simRelationship').value==='AMIGO');
 const before=await page.locator('#simRows input[id$="-fee"]').evaluateAll(es=>es.map(e=>e.value));
 await page.selectOption('#simRelationship','FAMILIAR');await page.evaluate(()=>window.dispatchEvent(new Event('ibt-client-classifications-changed')));
 assert.equal(await page.inputValue('#simRelationship'),'FAMILIAR');assert.deepEqual(await page.locator('#simRows input[id$="-fee"]').evaluateAll(es=>es.map(e=>e.value)),before);
 assert.equal(await page.evaluate(()=>window.qa.calls.some(x=>x.name==='set_internal_client_classification')),false);
});
check('contract PDF marks annual quantities as declared and excludes private relationship classification',async page=>{
 await fillAnnual(page);await page.selectOption('#simRelationship','ENEMIGO');await calculate(page);await page.click('#simCopy');
 const text=await page.evaluate(()=>window.qa.contractPdf);assert.match(text,/^DATOS SUMINISTRO:/m);assert.match(text,/P1: consumo anual declarado 1200 kWh/);assert.match(text,/^IBAN:$/m);assert.doesNotMatch(text,/ENEMIGO|Relaci/);
});
check('manual calculation saves original business input and private metadata only after click',async page=>{
 await fillAnnual(page);await page.selectOption('#simRelationship','NEUTRAL');await calculate(page);
 assert.equal(await page.evaluate(()=>window.qa.calls.filter(x=>x.name==='save_ebt_simulation').length),0);
 await page.click('#simSave');const saved=await page.evaluate(()=>window.qa.calls.find(x=>x.name==='save_ebt_simulation').args);
 assert.equal(saved.p_input.consumptionBasis,'annual');assert.equal(saved.p_input.internalRelationship,'NEUTRAL');assert.equal(saved.p_result.proposed,1299.2);
});
check('indexed and 6.1TD never display illustrative proposed costs',async page=>{
 await fillAnnual(page);await calculate(page);await page.selectOption('#simAccess','6.1TD');await page.click('#simCalculate');
 assert.equal(await page.isVisible('#simResults'),false);assert.equal(await page.textContent('#sim-energy-0-base'),'\u2014');
 assert.equal(await page.locator('#simRows tr[data-kind="power"]').count(),6);assert.equal(await page.isDisabled('#simCopy'),true);
});
check('different fees on 3P are not silently copied into a single-price offer',async page=>{
 await fillAnnual(page);await page.selectOption('#simOffer','ABF 3P 10');await page.fill('#sim-energy-1-fee','9');
 await page.selectOption('#simOffer','ABF 1P 10');for(let i=0;i<3;i++)assert.equal(await page.inputValue('#sim-energy-'+i+'-fee'),'');
});
check('zero price is not absence and zero total current avoids NaN ratios',async page=>{
 await fillAnnual(page);for(const kind of ['power','energy'])for(let i=0;i<(kind==='power'?2:3);i++)await page.fill('#sim-'+kind+'-'+i+'-currentPrice','0');
 await calculate(page);assert.equal(await page.textContent('#simCurrent'),'0,00\u00a0\u20ac');assert.equal(await page.textContent('#simDifferenceRatio'),'');
 assert.doesNotMatch(await page.textContent('#simulatorMount'),/NaN|Infinity/);
});
check('current cost precision survives changing fee and the visible effective price',async page=>{
 await historical(page);await page.click('#sim-row-power-0 [data-amount="current"]');await page.fill('#sim-power-0-currentCost','12.345678');await page.fill('#sim-power-0-fee','9');assert.match(await page.textContent('#sim-row-power-0 [data-amount="current"]'),/12,35\s*€/);
 assert.equal(await page.inputValue('#sim-power-0-currentCost'),'12.345678');await calculate(page);
});
check('session change removes commercial data and private classification read access',async page=>{
 await fillAnnual(page);await calculate(page);await page.evaluate(()=>{window.ibtCurrentProfile={id:'synthetic-client',role:'client',active:true};window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}}));});
 assert.equal(await page.textContent('#simulatorMount'),'');assert.deepEqual(await page.evaluate(()=>window.IBTClientClassification.readInternal('synthetic-client')),{ready:false,value:null});
});
check('native responsive layout contains table scrolling and excludes private screen from print',async page=>{
 await fillAnnual(page);await calculate(page);
 for(const width of [320,390,720,900,1280,1440,1920]){
  await page.setViewportSize({width,height:1100});await page.evaluate(()=>window.scrollTo(0,0));
  const layout=await page.evaluate(()=>{const root=document.getElementById('simulatorMount'),r=root.getBoundingClientRect();return {width:r.width,scroll:root.scrollWidth,right:r.right,viewport:innerWidth};});
  assert.ok(layout.scroll<=layout.width+2,JSON.stringify({width,...layout}));assert.ok(layout.right<=width+2,JSON.stringify({width,...layout}));
  for(const name of ['power','energy'])assert.equal(await page.locator('#sim-'+name+'-title').isVisible(),true);
 }
 if(process.env.EBT_QA_DIR){fs.mkdirSync(process.env.EBT_QA_DIR,{recursive:true});await page.setViewportSize({width:1440,height:1900});await page.evaluate(()=>window.scrollTo(0,0));const clip=await page.locator('#simulatorMount').boundingBox();await page.screenshot({path:path.join(process.env.EBT_QA_DIR,'simulator-redesign-desktop.png'),clip});await page.setViewportSize({width:390,height:1100});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(process.env.EBT_QA_DIR,'simulator-redesign-mobile.png'),fullPage:true});}
 await page.emulateMedia({media:'print'});assert.equal(await page.isVisible('#simulatorMount'),false);
});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});let failed=0;
 try{for(const entry of cases){const context=await browser.newContext({bypassCSP:true,viewport:{width:1440,height:1100}});await context.route('**/*',r=>r.abort());const page=await context.newPage();page.setDefaultTimeout(5000);
  try{await page.setContent(html);await page.evaluate(bootstrap);for(const module of modules)await page.addScriptTag({content:source(module)});await page.click('#simuladorNav');await entry.run(page);assert.deepEqual(await page.evaluate(()=>window.qa.errors),[]);console.log('PASS '+entry.name);}
  catch(e){failed++;console.error('FAIL '+entry.name+'\n'+e.stack);}
  finally{await context.close();}
 }}finally{await browser.close();}
 console.log(JSON.stringify({scenarios:cases.length,passed:cases.length-failed,failed,nativeShell:true,synthetic:true}));if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
