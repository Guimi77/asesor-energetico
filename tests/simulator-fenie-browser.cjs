'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const catalog=require('../simulator-fenie-catalog.js');
const fixture=require('./helpers/fenie-tariff-synthetic.cjs');
const root=path.join(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.EBT_CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
 try{
  const c=await browser.newContext();await c.route('**/*',r=>r.abort());
  const p=await c.newPage(),errors=[];p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>void d.accept());
  await p.setContent('<button id="settingsNav">Ajustes</button><div id="settingsView"></div><div id="simulatorMount"><div></div></div>');
  await p.evaluate(pages=>{
   window.qa={pages,versions:[],writes:[],hold:false};
   window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
   window.IBTInvoiceReader={previewTariffPages:async()=>qa.hold?new Promise(r=>qa.resolve=r):qa.pages};
   window.IBTSimulator={fenieInputs:()=>({access:'2.0TD',date:'2027-01-02',days:30,annualConsumption:5000,power:[4,5],energy:[10,20,30],currentCost:60})};
   window.ibtSupabase={from:table=>{
    if(table!=='fenie_fixed_tariff_versions')throw Error('wrong table');
    return {
     select:()=>({order:async()=>({data:qa.versions.filter(v=>ibtCurrentProfile.role==='admin'||v.state==='active')})}),
     insert:async payload=>{qa.writes.push(payload);qa.versions.push({...payload,id:'draft-1',state:'draft'});return{};},
     update:payload=>({eq:()=>({eq:()=>({select:()=>({single:async()=>{
      qa.writes.push(payload);qa.versions[0].state=payload.state;return {data:{id:'draft-1'}};
     }})})})})
    };
   }};
  },catalog.products.map(product=>fixture({product})));
  for(const name of ['catalog','pdf-parser','scenario','ui'])await p.addScriptTag({content:fs.readFileSync(path.join(root,'simulator-fenie-'+name+'.js'),'utf8')});
  const file={name:'synthetic-fenie.pdf',mimeType:'application/pdf',buffer:Buffer.from('synthetic')};
  await p.setInputFiles('#fenieFile',file);
  await p.waitForFunction(()=>document.querySelectorAll('#fenieReview tr').length===12);
  assert.equal(await p.evaluate(()=>qa.writes.length),0,'review does not save');
  await p.fill('#fenieStart','2027-01-01');await p.click('#fenieSave');
  await p.waitForFunction(()=>document.getElementById('fenieVersions').textContent.includes('Borrador'));
  assert.deepEqual(await p.evaluate(()=>Object.keys(qa.writes[0].offers[0]).sort()),['energy','offer','power','until']);
  assert.equal(await p.locator('#fenieScenario').count(),0,'no duplicate calculator on opening');
  await p.evaluate(()=>IBTFenieTariffs.openScenario('2.0TD:Fijo Energético 1P'));
  await p.click('#fenieCalculate');
  assert.match(await p.textContent('#fenieResult'),/vigente no disponible/);
  await p.getByRole('button',{name:'Activar tras revisar'}).click();
  await p.waitForFunction(()=>document.getElementById('fenieVersions').textContent.includes('Activo'));
  await p.click('#fenieCalculate');
  assert.match(await p.textContent('#fenieResult'),/46,80/);
  await p.fill('#fenieDate','2028-03-01');await p.click('#fenieCalculate');
  assert.match(await p.textContent('#fenieResult'),/vigente no disponible/);
  await p.evaluate(()=>qa.hold=true);await p.setInputFiles('#fenieFile',file);
  await p.waitForFunction(()=>typeof qa.resolve==='function');
  await p.evaluate(()=>{ibtCurrentProfile={id:'synthetic-staff',role:'staff',active:true};dispatchEvent(new Event('ibt-role-changed'));qa.resolve(qa.pages);});
  assert.equal(await p.locator('#fenieSettings').count(),0);
  assert.equal(await p.locator('#fenieScenario').count(),0);
  await p.evaluate(()=>{ibtCurrentProfile={id:'synthetic-client',role:'client',active:true};dispatchEvent(new Event('ibt-role-changed'));});
  assert.equal(await p.locator('#fenieScenario').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS Feníe browser: private review, draft, explicit activation, cost, expiry and role isolation');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
