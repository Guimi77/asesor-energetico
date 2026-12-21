'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const source=name=>fs.readFileSync(path.join(__dirname,'..',name+'.js'),'utf8');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.EBT_CHROMIUM_PATH||undefined,headless:true});
 try {
  const page=await browser.newPage();page.setDefaultTimeout(5000);
  await page.route('**/*',route=>route.abort());
  await page.setContent('<button id="simuladorNav">Simulador</button><div id="simuladorView"><div id="simulatorMount"></div></div><div id="settingsView"></div>');
  await page.evaluate(()=>{
   window.ibtCurrentProfile={id:'fixture',role:'admin',active:true};
   const base={tariff:'3.0TD',retailer:'Synthetic',contract_type:'Indexado',contract_number:'fictional',validation_status:'valid',superseded_by:null,power_cost_eur:60};
   const bill=(id,m,end,q,cost)=>({...base,id,invoice_number:id,billing_start:'2026-'+m+'-01',billing_end:'2026-'+m+'-'+end,billing_days:end,consumption_kwh:q,energy_cost_eur:cost});
   const nov=bill('nov','11',30,600,170),oct=bill('oct','10',31,200,30),sep=bill('sep','09',30,100,15);
   const detail=(id,q,c)=>q.map((kwh,i)=>({invoice_id:id,period:i+1,consumption_kwh:kwh,energy_cost_eur:c[i]}));
   const energy=[...detail('nov',[0,0,0,100,200,300],[0,0,0,20,60,90]),...detail('oct',[0,100,100,0,0,0],[0,10,20,0,0,0]),...detail('sep',[100,0,0,0,0,0],[15,0,0,0,0,0])];
   const power=Array.from({length:6},(_,i)=>({invoice_id:'nov',period:i+1,contracted_kw:20,billed_power_eur:10}));
   const older=Array.from({length:9},(_,i)=>{
    const y=i===0?2025:2026,m=(i===0?12:i),month=String(m).padStart(2,'0'),end=new Date(Date.UTC(y,m,0)).getUTCDate();
    return {...bill('older-'+i,month,end,100,50),billing_start:y+'-'+month+'-01',billing_end:y+'-'+month+'-'+end,contract_number:'previous-fixture'};
   });
   const yearly=[nov,oct,{...sep,contract_number:'previous-fixture'},...older.reverse()];
   const yearEnergy=[...energy,...older.flatMap(b=>detail(b.id,[100,0,0,0,0,0],[50,0,0,0,0,0]))];
   const yearPower=yearly.flatMap(b=>power.map(row=>({...row,invoice_id:b.id})));
   window.fixture={reads:[],defer:false,error:false,release:null,year:false};
   window.ibtSupabase={
    rpc:async name=>name==='get_internal_supply_commercial_fee'?{data:{ok:true,energy:{},power:{}}}:{data:[]},
    from(table){
     let ids=[],supply='',metadata=false;
     const q={
      then(resolve,reject){
       const bills=fixture.year?yearly:[nov,oct,sep];
       const data=table==='invoices'?(supply==='fixture-supply'?(metadata?bills.filter(x=>ids.includes(x.id)).map(({id,retailer,contract_type,contract_number})=>({id,retailer,contract_type,contract_number})):bills):[]):
        table==='invoice_energy_periods'?(fixture.year?yearEnergy:energy).filter(x=>ids.includes(x.invoice_id)):
        table==='invoice_power_periods'?(fixture.year?yearPower:power).filter(x=>ids.includes(x.invoice_id)):[];
       if(table==='invoice_energy_periods'&&ids.includes('oct')){
        fixture.reads.push(ids);
        if(fixture.error)return Promise.resolve({error:{message:'Offline'}}).then(resolve,reject);
        if(fixture.defer)return new Promise(done=>{fixture.release=()=>done({data});}).then(resolve,reject);
       }
       return Promise.resolve({data}).then(resolve,reject);
      },
      eq(key,val){if(key==='supply_id')supply=val;return q;},
      in(key,val){ids=val;return q;}
     };
     q.select=columns=>{metadata=table==='invoices'&&columns==='id,retailer,contract_type,contract_number';return q;};
     for(const key of ['is','order','limit'])q[key]=()=>q;
     return q;
    }
   };
  });
  for(const name of ['i18n','simulator-core','simulator-invoice-adapter','simulator-fenie-catalog','simulator-fenie-scenario','simulator-best-offer','simulator-ui'])await page.addScriptTag({content:source(name)});
  await page.evaluate(()=>{
   window.IBTSeaTariffs={refresh:async()=>[],selectTariff:()=>null};
   window.IBTFenieTariffs={hideScenario:()=>{},commercialEvidence:()=>({}),refresh:async()=>[{id:'fixed',state:'active',effective_from:'2026-12-01',offers:[
     {offer:'3.0TD:Premium',until:'2026-12-31',power:Array(6).fill(.025),energy:Array(6).fill(.12)}]}]};
  });
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.click('#simuladorNav');
  await page.evaluate(()=>IBTSimulator.openForSupply({cups:'ES0000000000000001AA0F',supplyId:'fixture-supply',tariff:'3.0TD'}));
  await page.waitForFunction(()=>document.querySelector('#simInvoiceStatus').dataset.state==='loaded').catch(async e=>{console.error(await page.textContent('#simInvoiceStatus'),errors);throw e;});
  await page.fill('#simDate','2026-12-18');
  await page.evaluate(()=>IBTSimulator.setManualAnnual({access:'3.0TD',energy:[1000,1000,1000,1000,1000,1000],total:6000}));
  const search=async()=>{await page.click('#simBestOffer');await page.waitForFunction(()=>document.querySelector('#simBestResults tbody tr'));};
  await search();
  assert.match(await page.textContent('#simBestStatus'),/Ahorro estimado: 165,00/);
  assert.match(await page.textContent('#simBestSeasonalReferences'),/P1 \(01\/09.*P2 \(01\/10.*P3 \(01\/10.*Estimación anual/);
  assert.equal(await page.inputValue('#sim-energy-0-currentPrice'),'');
  assert.equal(await page.inputValue('#sim-energy-0-currentCost'),'0');
  assert.equal(await page.inputValue('#sim-power-0-currentCost'),'10');
  assert.equal(await page.inputValue('#simDays'),'30');
  await page.evaluate(()=>IBTI18n.setLanguage('en'));
  assert.match(await page.textContent('#simBestSeasonalReferences'),/Energy prices from earlier bills.*Annual estimate/);
  await page.evaluate(()=>IBTI18n.setLanguage('es'));
  await page.fill('#sim-energy-0-currentPrice','0.25');
  await search();
  assert.doesNotMatch(await page.textContent('#simBestSeasonalReferences'),/P1 /);
  assert.match(await page.textContent('#simBestStatus'),/Ahorro estimado: 265,00/);
  await page.evaluate(()=>fixture.error=true);
  await search();
  assert.match(await page.textContent('#simBestStatus'),/Ahorro no calculado/);
  assert.match(await page.textContent('#simBestResults'),/No se pudieron consultar los precios de facturas anteriores/);
  await page.evaluate(()=>{fixture.error=false;fixture.defer=true;});
  await page.click('#simBestOffer');
  await page.waitForFunction(()=>!!fixture.release);
  await page.evaluate(()=>IBTSimulator.openForSupply({cups:'ES0000000000000002AA0F',supplyId:'other',tariff:'3.0TD'}));
  await page.evaluate(()=>fixture.release());
  assert.equal(await page.locator('#simBestResults tbody tr').count(),0);
  assert.equal(await page.locator('#simBestSeasonalReferences').count(),0);
  await page.evaluate(()=>{
   fixture.defer=false;fixture.year=true;
   IBTSimulator.openForSupply({cups:'ES0000000000000001AA0F',supplyId:'fixture-supply',tariff:'3.0TD'});
  });
  await page.waitForFunction(()=>document.querySelector('#simInvoiceStatus').dataset.state==='loaded');
  await page.fill('#simDate','2026-12-18');
  await search();
  assert.match(await page.textContent('#simBestStatus'),/Ahorro estimado frente a lo facturado: 74,00.*12 facturas.*1[.\s]?800 kWh facturados/);
  assert.equal(await page.inputValue('#simDays'),'30');
  assert.equal(await page.inputValue('#sim-energy-0-currentPrice'),'');
  await page.evaluate(()=>IBTSimulator.setManualAnnual({access:'3.0TD',energy:[1000,1000,1000,1000,1000,1000],total:6000}));
  await search();
  assert.match(await page.textContent('#simBestStatus'),/1815,00.*consulta la comparación con el histórico/);
  assert.match(await page.textContent('#simBestHistoricalStatus'),/74,00.*no consumo SIPS/);
  assert.doesNotMatch(await page.textContent('#simBestHistorical'),/Precios de energía de facturas anteriores/);
  assert.equal(await page.inputValue('#simAnnual'),'6000');
  await page.evaluate(()=>IBTI18n.setLanguage('en'));
  assert.match(await page.textContent('#simBestHistoricalStatus'),/Estimated savings vs billed costs.*not SIPS consumption/);
  assert.deepEqual(errors,[]);
  console.log('PASS 3.0TD seasonal prices complete annual savings without rewriting invoice, power, or manual rates');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
