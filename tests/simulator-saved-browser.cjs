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
  await p.setContent('<!doctype html><meta charset="utf-8"><style>'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><div id="simuladorView"><div id="simulatorMount"></div></div><div id="simSupplyGain" hidden><span id="simSupplyGainValue"></span></div>');
  await p.evaluate(()=>{
   window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
   window.qa={archives:[],decisions:[],reject:false};
   let rows=[
     {id:'private-fenie',provider:'FENIE',supply_id:'synthetic-supply',cups_hint:'ES0000000000000001AA0F',
      can_archive:true,can_accept:true,accepted:false,created_at:'2026-12-18T10:00:00Z',validation_state:'pending_review',
      tariff_snapshot:{offer:'2.0TD:Fijo Ficticio',version:'Versión ficticia'},
      input_snapshot:{date:'2026-12-18',days:30,power:[4,4],energy:[100,200,300],annualKwh:7200,commissionRate:0},
      result_snapshot:{current:150,proposed:132,difference:18,annualGain:{kind:'entered_rate',min:0,max:0}}},
     {id:'private-sea',supply_id:null,cups_hint:'ES0000000000000002AA0F',can_archive:false,created_at:'2026-12-17T10:00:00Z',
      tariff_snapshot:{offer:'ABF Ficticia'},input_snapshot:{days:30,power:[{quantity:4}],energy:[{quantity:250}]},
      result_snapshot:{proposed:96,commission:2.5}},
     {id:'private-fenie-legacy',provider:'FENIE',input_snapshot:{product:'3.0TD:Oferta antigua ficticia'},
      tariff_snapshot:{offer:' '}},
     {id:'private-missing',provider:'SEA',tariff_snapshot:{version:'Versión sin oferta'}},
     {id:'private-fenie-rate',provider:'FENIE',
       tariff_snapshot:{offer:'2.0TD:Oferta sintética con comisión',access:'2.0TD',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:[.11,0],energy:[.12,.13,.14]},
       input_snapshot:{power:[4,0],energy:[100,200,0],commissionRate:8},
       result_snapshot:{annualGain:{kind:'reference',min:100,max:900}}},
     {id:'private-fenie-bands',provider:'FENIE',
       tariff_snapshot:{offer:'3.0TD:Dos franjas ficticias',access:'3.0TD',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:[.2,.15,.13,.1,.06,.02],energy:[.14,.11]},
       input_snapshot:{power:Array(6).fill(20),energy:[1500,2500],commissionRate:null,commercialBreakdownVerified:true},
       result_snapshot:{annualGain:{kind:'fixed_remuneration',monthly:3,rate:6,min:60,max:60}}},
     {id:'private-fenie-old-rate',provider:'FENIE',
       tariff_snapshot:{offer:'3.0TD:Oferta histórica ficticia',access:'3.0TD',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:Array(6).fill(.07),energy:Array(6).fill(.1)},
       input_snapshot:{power:Array(6).fill(20),energy:Array(6).fill(100),commissionRate:4}},
     {id:'private-sea-rate',provider:'SEA',
       tariff_snapshot:{offer:'SEA con FEE ficticio',access:'2.0TD',powerUnit:'EUR_KW_YEAR',energyUnit:'EUR_KWH',power:[36.5,73],energy:[.12,.13,.14]},
       input_snapshot:{power:[{quantity:4,fee:36.5},{quantity:0,fee:0}],energy:[{quantity:200,fee:10},{quantity:0,fee:5},{quantity:0,fee:0}]},
       result_snapshot:{energy:[{period:1,base:.12,fee:10},{period:2,base:.13,fee:5},{period:3,base:.99,fee:0}]}}
   ];
   window.ibtSupabase={rpc:async(name,args)=>{
    if(name==='get_sea_tariff_catalog')return {data:[]};
    if(name==='get_ebt_simulations')return {data:structuredClone(rows.filter(r=>!args.p_supply_id||r.supply_id===args.p_supply_id))};
    if(name==='get_ebt_accepted_simulation')return {data:structuredClone(rows.find(r=>r.supply_id===args.p_supply_id&&r.accepted)||null)};
    if(name==='set_ebt_simulation_acceptance'){
     qa.decisions.push(structuredClone(args));
     const r=rows.find(r=>r.id===args.p_id&&r.supply_id===args.p_supply_id);
     if(!r||!r.can_accept||args.p_expected_decision!==(r.acceptance_decision??null))return {data:{ok:false}};
     r.accepted=args.p_accept;r.accepted_at=r.accepted?'2026-12-22T15:00:00Z':null;
     r.acceptance_decision=r.accepted?'decision-1':null;
     return {data:{ok:true}};
    }
    if(name==='archive_ebt_simulation'){
     qa.archives.push(args);
     if(qa.reject)return {data:{ok:false,reason:'not_available'}};
     rows=rows.filter(r=>r.id!==args.p_id);return {data:{ok:true}};
    }
    throw Error('Unexpected RPC '+name);
   }};
  });
  for(const name of ['simulator-core','simulator-ui','simulator-supply-gain'])await p.addScriptTag({content:source(name+'.js')});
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
  const rates=async label=>{
   const row=list.locator('.sim-saved-row').filter({hasText:label});
   await row.locator('summary').click();
   await row.getByText('Precios para el cliente (sin impuestos)').waitFor();
   return row.locator('.sim-saved-rates');
  };
  const newer=await rates('Oferta sintética con comisión');
  assert.match(await newer.textContent(),/Potencia · €\/kW\/día/);
  assert.match(await newer.textContent(),/Energía · €\/kWh/);
  assert.deepEqual(await newer.locator('dd').allTextContents(),['0,110000','0,000000','0,128000','0,138000','0,148000']);
  const band=await rates('Dos franjas ficticias');
  assert.deepEqual(await band.locator('dt').allTextContents(),['P1','P2','P3','P4','P5','P6','Franja 1','Franja 2']);
  assert.deepEqual((await band.locator('dd').allTextContents()).slice(-2),['0,140000','0,110000']);
  const historic=await rates('Oferta histórica ficticia');
  assert.deepEqual((await historic.locator('dd').allTextContents()).slice(-6),Array(6).fill('0,104000'));
  const sa=await rates('SEA con FEE ficticio');
  assert.deepEqual(await sa.locator('dd').allTextContents(),['0,200000','0,200000','0,130000','0,135000','—']);
  const missing=await rates('Oferta sin identificar');
  assert.equal(await missing.getByText('Precio no disponible en la simulación guardada.').count(),2);
  assert.equal(await list.evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  await p.evaluate(()=>IBTSimulatorSupplyGain.load('synthetic-supply'));
  assert.match(await p.textContent('#simSupplyGainValue'),/Sin oferta aceptada/);
  const mark=fenie.getByRole('button',{name:'Marcar como aceptada'});
  p.once('dialog',d=>d.dismiss());await mark.click();
  assert.equal(await p.evaluate(()=>qa.decisions.length),0);
  p.once('dialog',d=>d.accept());await mark.click();
  await p.waitForFunction(()=>/^0,00/.test(document.querySelector('#simSupplyGainValue').textContent));
  const undo=fenie.getByRole('button',{name:'Desmarcar aceptación'});
  await undo.waitFor();
  assert.equal(await fenie.getByRole('button',{name:/Quitar simulación/}).count(),0);
  assert.match(await fenie.locator('summary').textContent(),/Aceptada/);
  p.once('dialog',d=>d.accept());await undo.click();
  await p.waitForFunction(()=>document.querySelector('#simSupplyGainValue').textContent.includes('Sin oferta aceptada'));
  assert.deepEqual(await p.evaluate(()=>qa.decisions.map(x=>[x.p_accept,x.p_expected_decision])),[[true,null],[false,'decision-1']]);
  assert.equal(await p.inputValue('#simDays'),'29');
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
