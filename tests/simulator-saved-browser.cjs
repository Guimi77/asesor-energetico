'use strict';
// Saved offer details are read-only; only confirmed, authorized archival writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.EBT_CHROMIUM_PATH||undefined,headless:true});
 try{
  const c=await browser.newContext({viewport:{width:320,height:820}});await c.route('**/*',r=>r.abort());
  const p=await c.newPage();p.setDefaultTimeout(5000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<!doctype html><meta charset="utf-8"><style>'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><div id="simuladorView"><div id="simulatorMount"></div></div>');
  await p.evaluate(()=>{
   window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
   window.qa={archives:[],reject:false};
   let rows=[
     {id:'private-fenie',provider:'FENIE',supply_id:'synthetic-supply',cups_hint:'ES0000000000000001AA0F',
      can_archive:true,created_at:'2026-12-18T10:00:00Z',validation_state:'pending_review',
      tariff_snapshot:{offer:'2.0TD:Fijo Ficticio',version:'Versión ficticia'},
      input_snapshot:{date:'2026-12-18',days:30,power:[4,4],energy:[100,200,300],annualKwh:7200,commissionRate:0},
      result_snapshot:{current:150,proposed:132,difference:18,annualGain:{kind:'entered_rate',min:0,max:0}}},
     {id:'private-sea',supply_id:null,cups_hint:'ES0000000000000002AA0F',can_archive:false,created_at:'2026-12-17T10:00:00Z',
      tariff_snapshot:{offer:'ABF Ficticia'},input_snapshot:{days:30,power:[{quantity:4}],energy:[{quantity:250}]},
      result_snapshot:{proposed:96,commission:2.5}},
     {id:'private-fenie-legacy',provider:'FENIE',input_snapshot:{product:'3.0TD:Oferta antigua ficticia'},
      tariff_snapshot:{offer:' '}},
     {id:'private-missing',provider:'SEA',tariff_snapshot:{version:'Versión sin oferta'}}
   ];
   window.ibtSupabase={rpc:async(name,args)=>{
    if(name==='get_sea_tariff_catalog')return {data:[]};
    if(name==='get_ebt_simulations')return {data:structuredClone(rows.filter(r=>!args.p_supply_id||r.supply_id===args.p_supply_id))};
    if(name==='archive_ebt_simulation'){
     qa.archives.push(args);
     if(qa.reject)return {data:{ok:false,reason:'not_available'}};
     rows=rows.filter(r=>r.id!==args.p_id);return {data:{ok:true}};
    }
    throw Error('Unexpected RPC '+name);
   }};
  });
  for(const name of ['simulator-core','simulator-ui'])await p.addScriptTag({content:source(name+'.js')});
  await p.click('#simuladorNav');
  await p.fill('#simDays','29');
  await p.click('#simSaved');
  const list=p.locator('#simSavedList'),fenie=list.locator('.sim-saved-row').filter({hasText:'Fijo Ficticio'});
  const sea=list.locator('.sim-saved-row').filter({hasText:'ABF Ficticia'});
  assert.equal(await fenie.locator('summary strong').textContent(),'Fijo Ficticio');
  assert.equal(await sea.locator('summary strong').textContent(),'ABF Ficticia');
  assert.equal(await list.locator('summary strong').allTextContents().then(names=>names.includes('Oferta antigua ficticia')),true);
  assert.equal(await list.locator('summary strong').allTextContents().then(names=>names.includes('Oferta sin identificar')),true);
  await fenie.locator('summary').click();
  assert.equal(await fenie.locator('dl div').filter({hasText:'Oferta elegida'}).locator('dd').textContent(),'Feníe · Fijo Ficticio');
  assert.equal(await fenie.locator('dl div').filter({hasText:'Tarifario'}).locator('dd').textContent(),'Versión ficticia');
  assert.match(await fenie.textContent(),/132,00.*18,00.*0,00/);
  assert.match(await fenie.textContent(),/P1 100 kWh.*P3 300 kWh/);
  assert.match(await sea.textContent(),/SEA/);
  assert.equal(await sea.locator('button').count(),0);
  assert.equal(await p.inputValue('#simDays'),'29','opening a snapshot must not overwrite live input');
  assert.equal(await list.evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  const x=fenie.getByRole('button',{name:/Quitar simulación/});
  p.once('dialog',d=>d.dismiss());await x.click();
  assert.deepEqual(await p.evaluate(()=>qa.archives),[]);
  await p.evaluate(()=>qa.reject=true);
  p.once('dialog',d=>d.accept());await x.click();
  await p.getByText('No se pudo quitar la simulación.',{exact:false}).waitFor();
  assert.equal(await fenie.isVisible(),true);assert.equal(await x.isEnabled(),true);
  await p.evaluate(()=>{qa.reject=false;qa.archives=[];});
  let confirmation;
  p.once('dialog',d=>{confirmation=d.message();return d.accept();});await x.click();
  await fenie.waitFor({state:'detached'});
  assert.match(confirmation,/Fijo Ficticio/);
  assert.deepEqual(await p.evaluate(()=>qa.archives),[{p_id:'private-fenie',p_provider:'FENIE',p_supply_id:'synthetic-supply'}]);
  assert.equal(await p.inputValue('#simDays'),'29');
  await p.click('#simSaved');
  assert.equal(await sea.isVisible(),true);
  assert.equal(await fenie.count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS saved snapshots, optional archive confirmation, permissions, refresh and mobile layout');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
