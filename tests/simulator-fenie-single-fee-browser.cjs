'use strict';
// Exercise the ordinary simulator with an anonymous synthetic invoice and catalogs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..'),source=f=>fs.readFileSync(path.join(root,f),'utf8');
const caseDate='2027-01-03';
const current=[
 {quantity:4,currentPrice:.14,currentCost:16.8},{quantity:4,currentPrice:.09,currentCost:10.8},
 {quantity:100,currentPrice:.30,currentCost:30},{quantity:200,currentPrice:.25,currentCost:50},{quantity:300,currentPrice:.20,currentCost:60}
];
const annual=[1200,2400,3600];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.EBT_CHROMIUM_PATH||undefined,headless:true});
 try{
  const c=await browser.newContext();await c.route('**/*',r=>r.abort());
  const p=await c.newPage();p.setDefaultTimeout(5000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<!doctype html><meta charset="utf-8"><style>'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><button id="settingsNav">Ajustes</button><div id="simuladorView"><div id="simulatorMount"></div></div><div id="settingsView"></div><div id="simSupplyGain" hidden><span id="simSupplyGainValue"></span></div>');
  await p.evaluate(()=>{
   window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};window.qa={reads:[],defer:false,seaDown:false,fenieDown:false,saves:[],saved:[],offerExtra:[]};
   window.IBTHistoryPdfReport={ensurePdfLibrary:async()=>class {
    constructor(){this.lines=[];this.internal={getNumberOfPages:()=>1};}
    setProperties(p){this.title=p.title;}
    setFont(){} setFontSize(){} setTextColor(){} setDrawColor(){} setPage(){} line(){}
    splitTextToSize(s){return [s];}
    text(s){this.lines.push(s);}
    save(){qa.contractText=this.lines.join('\n');qa.contractTitle=this.title;}
   }};
   if(!crypto.randomUUID){let seq=0;crypto.randomUUID=()=>'90000000-0000-4000-8000-'+String(++seq).padStart(12,'0');}
   window.ibtSupabase={
    rpc:async(name,args)=>{
     if(name==='get_internal_supply_commercial_fee')return {data:{ok:true,energy:{},power:{}}};
     if(name==='save_fenie_simulation'){
       qa.saves.push(structuredClone(args));
       const d=args.p_input,amount=d.commissionRate===null?null:d.annualKwh*d.commissionRate/1000;
       qa.saved.unshift({supply_id:args.p_supply_id,provider:'FENIE',input_snapshot:d,created_at:'2027-01-03T08:00:00Z',
         result_snapshot:{annualGain:amount===null?{kind:'reference',min:7.2,max:28.8}:{kind:'entered_rate',min:amount,max:amount}}});
       return {data:{ok:true,id:'synthetic-saved',created:true}};
     }
     if(name==='get_ebt_simulations')return {data:qa.saved.filter(x=>x.supply_id===args.p_supply_id)};
     if(name==='get_ebt_accepted_simulation')return {data:qa.acceptedSnapshot?.supply_id===args.p_supply_id?qa.acceptedSnapshot:null};
 
     if(name!=='get_sea_tariff_catalog')throw Error('unexpected RPC '+name);
     qa.reads.push(name);
     if(qa.seaDown)return {error:{message:'Offline'}};
     const data=[{id:'sea-test',access:'2.0TD',offer:'ABF 3P 10',version:'sea-test',active:true,verified:true,from:'2027-01-01',until:'2027-12-31',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:[.06,.06],energy:[.28,.25,.24]}];
     if(qa.defer)return new Promise(resolve=>qa.release=()=>resolve({data}));
     return {data};
    },
    from:table=>{
     if(table==='invoices'){
       const q={then:(resolve,reject)=>Promise.resolve({data:[]}).then(resolve,reject)};
       for(const key of ['select','eq','is','order','limit'])q[key]=()=>q;
       return q;
     }
     if(table==='fenie_variable_commission_estimates')return {select:()=>({order:async()=>({data:[
       {product:'2.0TD:Fijo Energético 1P',valid_from:'2027-01-01',valid_until:'2027-01-31',rate_min:'1',rate_max:'4',evidence_kind:'product_range',source_label:'Guía sintética'},
       {product:'3.0TD:Megavatio',valid_from:'2027-01-01',valid_until:'2027-01-31',rate_min:1.75,rate_max:1.75,monthly_contract_eur:2,evidence_kind:'product',source_label:'Guía sintética'},
       {product:'3.0TD:Energético Comercial',valid_from:'2027-01-01',valid_until:'2027-01-31',rate_min:2.5,rate_max:2.5,monthly_contract_eur:1.5,evidence_kind:'product',source_label:'Guía sintética'}
     ]})})};
     if(table!=='fenie_fixed_tariff_versions')throw Error('unexpected table');
     return {select:()=>({order:async()=>{qa.reads.push(table);if(qa.fenieDown)return {error:{message:'Offline'}};return {data:[{
      id:'synthetic-fenie-version',state:'active',effective_from:'2027-01-01',offers:[
       {offer:'2.0TD:Fijo Energético 1P',until:'2027-12-31',power:[.1,.1],energy:[.14,.14,.14],...(qa.fixed20?{pricingModel:'fixed20_reference_350_v1',renewal:{from:'2027-01-03',until:'2027-01-28',power:[.1,.1],energy:[.144,.144,.144]}}:{})},
       {offer:'2.0TD:Fijo 3P',until:'2026-12-31',power:[0,0],energy:[0,0,0]},
       ...qa.offerExtra
      ]
     }]};}})};
    }
   };
  });
  for(const name of ['i18n','simulator-core','simulator-invoice-adapter','simulator-tariff-ui','simulator-sips-parser','simulator-documents-ui','simulator-fenie-catalog','simulator-fenie-scenario','simulator-best-offer','simulator-supply-gain','simulator-alta-estimate','simulator-contract-pdf','simulator-ui','simulator-fenie-ui'])await p.addScriptTag({content:source(name+'.js')});
  await p.click('#simuladorNav');
  const rate=p.locator('#simFenieFeeTrialRate'),money=async id=>Number((await p.textContent(id)).replace(/[€\s.]/g,'').replace(',','.'));
  const close=(a,b)=>assert.ok(Math.abs(a-b)<0.001,a+' vs '+b);
  await p.evaluate(()=>IBTSimulator.openForSupply({cups:'ES0000000000000001AA0F',supplyId:'synthetic-linked',tariff:'2.0TD',p1:4,p2:4}));
  await p.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='empty');
  await p.selectOption('#simProvider','FENIE');
  await p.selectOption('#simOffer','2.0TD:Fijo Energético 1P');
  await p.fill('#simDate',caseDate);
  await p.selectOption('#simBasis','annual');
  for(let i=0;i<annual.length;i++)await p.fill('#sim-energy-'+i+'-quantity',String(annual[i]));
  await p.waitForFunction(()=>document.getElementById('simFenieEnergyCost').textContent!=='—');
  const panel=p.locator('#simFenieCommission');
  assert.equal(await panel.locator('input').count(),1);
  await p.setViewportSize({width:1280,height:900});
  const compact=await panel.evaluate(e=>({height:e.getBoundingClientRect().height,
    field:e.querySelector('input').getBoundingClientRect().width,content:e.scrollWidth,visible:e.clientWidth}));
  assert.ok(compact.height<=160,'desktop panel must be compact: '+compact.height);
  assert.ok(compact.field<=140&&compact.content<=compact.visible);

  assert.equal(await rate.inputValue(),'');
  assert.equal(await rate.getAttribute('placeholder'),'0');
  close(await money('#simFenieFeeTrialAmount'),0);
  assert.match(await p.textContent('#simFenieFeeTrialDetail'),/Sin comisión.*precio base/);
  assert.match(await p.textContent('#simLiveFenieGainAnnual'),/0,00/);
  const energy=await money('#simFenieEnergyCost'),power=await money('#simFeniePowerCost'),total=await money('#simFenieTotalCost');
  await rate.fill('0');
  close(await money('#simFenieFeeTrialAmount'),0);
  close(await money('#simFenieTotalCost'),total);
  await rate.fill('2');
  close(await money('#simFenieFeeTrialAmount'),14.4);
  close(await money('#simFenieEnergyCost'),energy+14.4);
  close(await money('#simFeniePowerCost'),power);
  await rate.fill('0,20');
  close(await money('#simFenieFeeTrialAmount'),1.44);
  close(await money('#simFenieEnergyCost'),energy+1.44);
  await rate.fill('8');
  close(await money('#simFenieFeeTrialAmount'),57.6);
  close(await money('#simFenieEnergyCost'),energy+57.6);
  close(await money('#simFenieTotalCost'),total+57.6);
  close(await money('#simFeniePowerCost'),power);
  assert.equal(await p.isDisabled('#simSave'),true);
  assert.equal(await p.evaluate(()=>qa.saves.length),0);
  assert.equal(await p.isDisabled('#simCopy'),true,'a preview cannot produce a contract PDF');
  await p.click('#simCalculate');await p.waitForFunction(()=>!document.getElementById('simSave').disabled);
  await p.click('#simCopy');
  const contract=await p.evaluate(()=>qa.contractText);
  assert.match(contract,/Comercializadora: Feníe Energía/);
  assert.match(contract,/Oferta: Fijo Energético 1P/);
  assert.match(contract,/P1: potencia 4 kW, base 0.1, fee 0, coste del periodo 146.00000/);
  assert.match(contract,/P1: consumo anual declarado 1200 kWh, base 0.14, fee 8, coste del periodo 177.60000/);
  assert.match(contract,/^IBAN:$/m);
  assert.equal(await p.evaluate(()=>qa.saves.length),0,'PDF must not save a simulation');

  await p.click('#simSave');await p.waitForFunction(()=>qa.saves.length===1);
  await p.evaluate(()=>IBTSimulatorSupplyGain.load('synthetic-linked'));
  assert.match(await p.textContent('#simSupplyGainValue'),/Sin oferta aceptada/);
  await p.evaluate(()=>{qa.acceptedSnapshot={...qa.saved[0],accepted_at:'2027-01-03T08:00:00Z'};});
  await p.evaluate(()=>IBTSimulatorSupplyGain.load('synthetic-linked'));
  close(await money('#simFenieFeeTrialAmount'),57.6);
  assert.match(await p.textContent('#simSupplyGainValue'),/^57,60.*Comisión introducida/);
  await p.fill('#simFenieFeeTrialRate','-1');
  assert.equal(await p.isDisabled('#simCopy'),true,'editing withdraws the validated contract');
  assert.equal(await rate.getAttribute('aria-invalid'),'true');
  assert.equal(await p.textContent('#simFenieFeeTrialAmount'),'—');
  assert.equal(await p.textContent('#simFenieEnergyCost'),'—');
  await rate.fill('8');
  await p.setViewportSize({width:393,height:860});
  await panel.scrollIntoViewIfNeeded();
  const width=await panel.evaluate(e=>({content:e.scrollWidth,visible:e.clientWidth}));
  assert.ok(width.content<=width.visible,width.content+' > '+width.visible);
  if(process.env.FENIE_SCREENSHOT)await panel.screenshot({path:process.env.FENIE_SCREENSHOT});
  await p.setViewportSize({width:320,height:860});
  const narrow=await panel.evaluate(e=>({content:e.scrollWidth,visible:e.clientWidth,height:e.getBoundingClientRect().height}));
  assert.ok(narrow.content<=narrow.visible&&narrow.height<=250,JSON.stringify(narrow));
  await p.setViewportSize({width:1280,height:900});
  await p.evaluate(()=>qa.offerExtra=[{offer:'3.0TD:Energético Comercial',until:'2027-01-31',power:Array(6).fill(.1),energy:[.12,.14]}]);
  await p.selectOption('#simAccess','3.0TD');await p.selectOption('#simOffer','3.0TD:Energético Comercial');
  await p.fill('#simDate',caseDate);
  assert.equal(await rate.isVisible(),false);
  assert.equal(await rate.isDisabled(),true);
  await p.click('#simCalculate');await p.evaluate(()=>IBTFenieTariffs.refresh());
  await p.fill('#fenieDate','2027-01-04');
  assert.equal(await p.inputValue('#simDate'),'2027-01-04');
  await p.fill('#fenieDays','365');await p.fill('#fenieAnnual','3600');
  for(let i=0;i<6;i++)await p.fill('#feniePower'+i,'20');
  await p.fill('#fenieEnergy0','1000');await p.fill('#fenieEnergy1','2600');await p.check('#fenieBands');
  await p.click('#fenieCalculate');
  close(await money('#simFenieFeeTrialAmount'),27);
  close(await money('#simFenieEnergyCost'),484);
  close(await money('#simFeniePowerCost'),4380);
  assert.match(await p.textContent('#simFeniePriceNote'),/no cambia energía ni potencia/);
  await p.evaluate(()=>{const input=document.querySelector('#simFenieFeeTrialRate');input.value='8';input.dispatchEvent(new Event('input',{bubbles:true}));});
  close(await money('#simFenieFeeTrialAmount'),27);
  close(await money('#simFenieEnergyCost'),484);
  await p.click('#simCopy');
  const bandContract=await p.evaluate(()=>qa.contractText);
  assert.match(bandContract,/Oferta: Energético Comercial/);
  assert.match(bandContract,/Franja 1: consumo anual 1000 kWh, base 0.12, fee 0, coste del periodo 120.00000/);
  assert.match(bandContract,/Franja 2: consumo anual 2600 kWh, base 0.14, fee 0, coste del periodo 364.00000/);
  assert.doesNotMatch(bandContract,/P[12]: consumo/);
  assert.deepEqual(await p.evaluate(()=>[document.getElementById('fenieEnergy0').value,document.getElementById('fenieEnergy1').value]),['1000','2600']);
  assert.equal(await p.evaluate(()=>qa.saves.length),1);
  await p.click('#fenieSaveScenario');await p.waitForFunction(()=>qa.saves.length===2);
  const fresh=await p.evaluate(()=>qa.saves.at(-1).p_input);
  assert.equal(fresh.commissionRate,null);assert.equal(fresh.date,'2027-01-04');
  await p.fill('#fenieEnergy1','2900');
  assert.equal(await p.isDisabled('#simCopy'),true);
  assert.equal(await p.isDisabled('#fenieSaveScenario'),true);
  await p.click('#fenieCalculate');
  assert.match(await p.textContent('#fenieResult'),/no coincide con el consumo anual/);
  // Reproduce a partial bill plus separate yearly quantities. Amounts in
  // both views must use the same cadence while the saved bill stays intact.
  await p.evaluate(()=>IBTSimulator.open());
  const bill=await p.evaluate(()=>IBTSimulator.applyPdfDraft({
    access:'2.0TD',days:30,cups:'ES0000000000000001AA0F',complete:true,
    from:'2026-11-01',to:'2026-11-30',reason:null,
    power:[4,4].map(quantity=>({quantity,currentCost:12})),
    energy:[100,200,300].map(quantity=>({quantity,currentCost:quantity*.2}))
  }));
  assert.equal(bill.ok,true);
  await p.selectOption('#simProvider','FENIE');
  await p.selectOption('#simOffer','2.0TD:Fijo Energético 1P');
  await p.fill('#simDate',caseDate);
  const energyRow='[data-total="energy-proposed"]',powerRow='[data-total="power-proposed"]';
  const currentTotal=async()=>money(await p.isVisible('#simResults')?'#simProposedAnnual':'#simLiveProposedAnnual');
  const currentGain=async()=>money(await p.isVisible('#simResults')?'#simFenieGainAnnual':'#simLiveFenieGainAnnual');
  await p.evaluate(()=>IBTSimulator.setManualAnnual({access:'2.0TD',energy:[1200,2400,3600],total:7200}));
  await p.waitForFunction(()=>document.querySelector('#simFenieEnergyCost').textContent!=='—');
  await rate.fill('2');
  assert.equal(await p.inputValue('#simCostView'),'annual');
  close(await money(energyRow),1022.4);close(await money('#simFenieEnergyCost'),1022.4);
  close(await money(powerRow),292);close(await currentTotal(),1314.4);close(await currentGain(),14.4);
  await rate.fill('8');
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,148000/);
  close(await money(energyRow),1065.6);close(await money('#simFenieEnergyCost'),1065.6);
  close(await money(powerRow),292);close(await currentTotal(),1357.6);close(await currentGain(),57.6);
  assert.equal(await p.inputValue('#sim-energy-0-quantity'),'100');
  assert.match(await p.textContent('#sim-row-energy-0 [data-display-quantity]'),/1[.\s]?200/);
  await p.selectOption('#simCostView','monthly');
  close(await money(energyRow),88.8);close(await money('#simFenieEnergyCost'),88.8);
  close(await currentTotal(),1357.6);close(await currentGain(),57.6);
  await p.selectOption('#simCostView','period');
  await rate.fill('2');
  close(await money(energyRow),85.2);close(await money('#simFenieEnergyCost'),85.2);
  assert.match(await p.textContent('#simFenieCostCadence'),/30 días/);
  close(await currentTotal(),1314.4);close(await currentGain(),14.4);
  assert.equal(await p.inputValue('#simDays'),'30');
  assert.equal(await p.evaluate(()=>qa.saves.length),2);
  await rate.fill('');
  await p.click('#simCalculate');await p.waitForFunction(()=>!document.getElementById('simSave').disabled);
  await p.click('#simSave');await p.waitForFunction(()=>qa.saves.length===3);
  assert.equal(await p.evaluate(()=>qa.saves.at(-1).p_input.commissionRate),0);
  await p.click('#simuladorNav');
  await p.selectOption('#simMode','new');
  await p.selectOption('#simProvider','FENIE');
  await p.selectOption('#simOffer','2.0TD:Fijo Energético 1P');
  await p.selectOption('#simAltaProfile','homeLow');
  await p.fill('#simDate',caseDate);
  await p.fill('#sim-power-0-quantity','4');
  await p.fill('#sim-power-1-quantity','4');
  await rate.fill('2');
  await p.click('#simCalculate');
  await p.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('no acredita'));
  close(await money('#simFenieFeeTrialAmount'),4);
  assert.equal(await p.isDisabled('#simSave'),true);
  assert.equal(await p.isVisible('#simClientDocuments'),false);
  assert.equal(await p.evaluate(()=>qa.saves.length),3);
  // The new catalog marker opts in without rewriting older simulations.
  await p.selectOption('#simMode','compare');
  await p.evaluate(async()=>{qa.fixed20=true;await IBTFenieTariffs.refresh();});
  await p.fill('#simDate',caseDate);
  await p.selectOption('#simBasis','annual');
  for(let i=0;i<annual.length;i++)await p.fill('#sim-energy-'+i+'-quantity',String(annual[i]));
  await p.fill('#sim-power-0-quantity','4');
  await p.fill('#sim-power-1-quantity','4');
  assert.equal(Number((await rate.inputValue()).replace(',','.')),.20);
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,129949/);
  await rate.fill('3,5'); // The published capture rate remains exact at its reference commission.
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,140000/);
  const oldPower=await p.textContent('#sim-power-0-proposedPrice');
  await rate.fill('0,20');
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,129949/);
  assert.equal(await p.textContent('#sim-power-0-proposedPrice'),oldPower);
  const finalRate=await p.evaluate(()=>IBTSimulator.reportContext({forExport:true,kind:'prices'}).quote.tariff.energy[0]);
  assert.equal(finalRate,.129949);
  await rate.fill('8,01');
  assert.equal(await rate.getAttribute('aria-invalid'),'true');
  await rate.fill('');
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,129949/);
  assert.equal(await p.inputValue('#simFenieVariant'),'capture');
  await p.selectOption('#simFenieVariant','renewal');
  assert.match(await p.textContent('#simTariffSource'),/Renovación/);
  assert.equal(Number((await rate.inputValue()).replace(',','.')),.20);
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,133949/);
  await rate.fill('3,5'); // The published renewal rate remains exact at its reference commission.
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,144000/);
  await rate.fill('0,20');
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,133949/);
  assert.equal(await p.textContent('#sim-power-0-proposedPrice'),oldPower);
  const provenRenew=await p.evaluate(()=>IBTSimulator.reportContext({forExport:true,kind:'prices'}).quote.tariff);
  assert.equal(provenRenew.energy[0],.133949);
  assert.match(provenRenew.publicOffer,/Renovación/);
  await p.click('#simCalculate');
  await p.waitForFunction(()=>!document.getElementById('simSave').disabled);
  await p.click('#simSave');await p.waitForFunction(()=>qa.saves.length===4);
  assert.equal(await p.evaluate(()=>qa.saves.at(-1).p_input.tariffVariant),'renewal');
  await p.fill('#simDate','2027-01-02');
  assert.match(await p.textContent('#simTariffSource'),/No hay precios Feníe de renovación/);
  assert.equal(await p.isDisabled('#simSave'),true);
  await p.selectOption('#simMode','new');
  assert.equal(await p.isVisible('#simFenieVariant'),false);
  assert.equal(await p.inputValue('#simFenieVariant'),'capture');
  assert.deepEqual(errors,[]);
  console.log('PASS single Feníe commission: mobile, live regular and two-band costs, unchanged power, blank equals explicit zero and protected save');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
