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
     if(qa.seaExtra)data.push(...qa.seaExtra);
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
       {offer:'2.0TD:Fijo Energético 1P',until:'2027-12-31',power:[.1,.1],energy:[.14,.14,.14]},
       {offer:'2.0TD:Fijo 3P',until:'2026-12-31',power:[0,0],energy:[0,0,0]},
       ...qa.offerExtra
      ]
     }]};}})};
    }
   };
  });
  for(const name of ['i18n','simulator-core','simulator-invoice-adapter','simulator-tariff-ui','simulator-offer-input','simulator-sips-parser','simulator-documents-ui','simulator-fenie-catalog','simulator-fenie-scenario','simulator-best-offer','simulator-supply-gain','simulator-ui','simulator-fenie-ui'])await p.addScriptTag({content:source(name+'.js')});
  await p.click('#simuladorNav');
  const applied=await p.evaluate(rows=>IBTSimulator.applyPdfDraft({access:'2.0TD',days:30,cups:'ES0000000000000001AA',power:rows.slice(0,2),energy:rows.slice(2),from:'2026-11-01',to:'2026-12-01',
   sourceInvoices:[{invoiceNumber:'synthetic-1'}],complete:true}),current);
  assert.equal(applied.ok,true);
  await p.fill('#simDate',caseDate);
  await p.click('#simBestOffer');await p.waitForFunction(()=>document.querySelector('#simBestStatus').textContent.includes('consumo anual'));
  for(let i=0;i<annual.length;i++)await p.fill('#simSipsP'+(i+1),String(annual[i]));
  await p.click('#simBestOffer');await p.waitForFunction(()=>document.querySelector('#simBestResults tbody tr'));
  const top=p.locator('#simBestResults tbody tr').first();
  assert.match(await top.textContent(),/Feníe.*Fijo Energético 1P.*1300,00/);
  assert.match(await p.textContent('#simBestStatus'),/Ahorro estimado/);
  assert.match(await p.textContent('#simBestResults'),/FEE no informados/);
  assert.equal(await p.locator('#simBestResults tbody tr').count(),2);
  assert.equal(await p.inputValue('#sim-energy-0-quantity'),'100');
  const table=p.locator('#simBestResults table');
  const head=name=>table.getByRole('columnheader',{name,exact:true});
  const by=name=>head(name).getByRole('button');
  assert.equal(await head('Total/año').getAttribute('aria-sort'),'ascending');
  const reads=await p.evaluate(()=>qa.reads.length);
  const summary=await p.textContent('#simBestStatus');
  await by('Potencia/año').focus();
  await p.keyboard.press('Enter');
  assert.match(await top.textContent(),/^SEA/);
  assert.equal(await head('Potencia/año').getAttribute('aria-sort'),'ascending');
  assert.equal(await head('Total/año').getAttribute('aria-sort'),null);
  assert.equal(await by('Potencia/año').evaluate(el=>document.activeElement===el),true);
  assert.match(await table.locator('.sim-best-lowest').textContent(),/^Feníe/);
  await by('Potencia/año').click();
  assert.match(await top.textContent(),/^Feníe/);
  await by('Energía/año').click();
  assert.match(await top.textContent(),/^Feníe/);
  await by('Energía/año').click();
  assert.match(await top.textContent(),/^SEA/);
  await by('Total/año').click();
  assert.match(await top.textContent(),/^Feníe/);
  await by('Total/año').click();
  assert.match(await top.textContent(),/^SEA/);
  await by('Ahorro/año').click();
  assert.equal(await head('Ahorro/año').getAttribute('aria-sort'),'descending');
  assert.match(await top.textContent(),/^Feníe/);
  await by('Ahorro/año').click();
  assert.match(await top.textContent(),/^SEA/);
  assert.equal(await p.textContent('#simBestStatus'),summary);
  assert.equal(await p.evaluate(()=>qa.reads.length),reads);
  await by('Ahorro/año').click();
  await p.setViewportSize({width:540,height:430});
  const useDefaultFenie=top.getByRole('button',{name:'Usar oferta'});
  await useDefaultFenie.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest'}));
  assert.ok(await p.locator('#simOffer').evaluate(el=>el.getBoundingClientRect().bottom<0),'upper selector starts offscreen');
  await useDefaultFenie.click();
  assert.equal(await p.evaluate(()=>document.activeElement?.id),'simFenieFeeHeading');
  assert.ok(await p.locator('#simOffer').evaluate(el=>el.getBoundingClientRect().bottom<0),'selecting Feníe must not send the user back to the top');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(()=>document.activeElement?.id),'simFenieFeeTrialRate');
  await p.setViewportSize({width:1280,height:900});
  assert.equal(await p.inputValue('#simProvider'),'FENIE');
  assert.equal(await p.inputValue('#simOffer'),'2.0TD:Fijo Energético 1P');
  assert.deepEqual(await p.evaluate(()=>{
   const ids=['simSipsSection','simBestSection','simFenieCommission','simRows'];
   const nodes=ids.map(id=>document.getElementById(id));
   return nodes.every((el,i)=>i===0||Boolean(nodes[i-1].compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING))
     ? ids : [];
  }),['simSipsSection','simBestSection','simFenieCommission','simRows']);
  assert.equal(await p.inputValue('#sim-energy-0-currentPrice'),'0.3');
  assert.equal(await p.inputValue('#simSipsP1'),'1200');
  assert.equal(await p.locator('#fenieScenario').count(),0);
  await p.selectOption('#simCostView','annual');
  assert.match(await p.textContent('#sim-row-energy-0 [data-amount="proposed"]'),/168,00/);
  assert.equal(await p.isDisabled('#simSave'),true);
  assert.equal(await p.isDisabled('#simCopy'),true);
  assert.equal(await p.isVisible('#simClientDocuments'),true);
  await p.selectOption('#simBasis','annual');
  assert.equal(await p.inputValue('#sim-energy-0-quantity'),'');
  assert.equal(await p.inputValue('#sim-energy-0-currentPrice'),'0.3');
  for(let i=0;i<annual.length;i++)await p.fill('#sim-energy-'+i+'-quantity',String(annual[i]));
  await p.click('#simCalculate');await p.waitForFunction(()=>document.querySelector('#simValidationStatus').textContent.includes('Comparación Feníe calculada'));
  assert.equal(await p.isDisabled('#simCopy'),false,'a validated Feníe offer enables the internal contract PDF');
  // The single editable partner rate suffices, without a second Feníe field.
  await p.selectOption("#simCostView","annual");
  const proposalCost=await p.textContent('#sim-row-energy-0 [data-amount="proposed"]');
  const powerCost=await p.textContent('#sim-row-power-0 [data-amount="proposed"]');
  assert.equal(await p.isVisible('#simFenieCommission'),true);
  assert.equal(await p.locator('#simFenieCommission input').count(),1);
  assert.match(await p.textContent('#simFenieFeeTrialAmount'),/^0,00/);
  assert.match(await p.textContent('#simFenieFeeTrialDetail'),/Sin comisión.*precio base/);
  assert.equal(await p.textContent('#sim-row-energy-0 [data-amount="proposed"]'),proposalCost);
  await p.fill('#simFenieFeeTrialRate','2,5');
  await p.locator('#simFenieFeeTrialRate').blur();
  assert.match(await p.textContent('#simFenieFeeTrialAmount'),/18,00/);
  assert.match(await p.textContent('#sim-row-energy-0 [data-amount="proposed"]'),/171,00/);
  assert.equal(await p.textContent('#sim-row-power-0 [data-amount="proposed"]'),powerCost);
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,142500/);
  await p.click('#simBestOffer');
  await p.waitForFunction(()=>document.querySelector('#simBestResults tbody tr'));
  const paidRow=p.locator('#simBestResults tbody tr').filter({hasText:'Feníe'});
  assert.match(await paidRow.textContent(),/Con comisión/);
  assert.match(await paidRow.locator('td').nth(3).textContent(),/1[.\s]?026,00/);
  await paidRow.getByRole('button',{name:'Usar oferta'}).click();
  assert.equal(await p.inputValue('#simFenieFeeTrialRate'),'2,5');
  await p.fill('#simFenieFeeTrialRate','-1');
  assert.match(await p.textContent('#simValidationStatus'),/comisión variable válida/);
  assert.equal(await p.locator('#simBestResults tbody tr').count(),0);
  await p.fill('#simFenieFeeTrialRate','2,5');
  assert.equal(await p.isDisabled('#simSave'),true);
  assert.equal(await p.isVisible('#simClientDocuments'),true);
  assert.equal(await p.evaluate(()=>Object.keys(IBTSimulator.reportContext().quote.input).some(x=>/commission|retribu/i.test(x))),false);
  const publicPrices=await p.evaluate(()=>IBTSimulator.reportContext({forExport:true}).quote);
  assert.deepEqual(publicPrices.tariff.power,[.1,.1]);
  assert.ok(publicPrices.tariff.energy.every(x=>Math.abs(x-.1425)<1e-8));
  assert.ok(publicPrices.input.energy.every(x=>x.fee===0));
  await p.fill('#simFenieFeeTrialRate','');
  const withoutCommission=await p.evaluate(()=>IBTSimulator.reportContext({forExport:true}).quote);
  assert.deepEqual(withoutCommission.tariff.energy,[.14,.14,.14]);
  assert.deepEqual(withoutCommission.tariff.power,[.1,.1]);
  await p.fill('#simFenieFeeTrialRate','0');
  assert.deepEqual(await p.evaluate(()=>IBTSimulator.reportContext({forExport:true}).quote),withoutCommission);
  await p.fill('#simFenieFeeTrialRate','');
  assert.equal(await p.inputValue('#simFenieFeeTrialRate'),'');
  assert.match(await p.textContent('#simFenieFeeTrialAmount'),/^0,00/);
  assert.match(await p.textContent('#simFenieFeeTrialDetail'),/Sin comisión/);
  assert.equal(await p.inputValue('#simFenieFeeTrialRate'),'');
  const setAnnualKwh=async total=>{
    await p.selectOption('#simBasis','annual');
    const quantities=p.locator('input[id^="sim-energy-"][id$="-quantity"]');
    for(let i=0;i<await quantities.count();i++)await quantities.nth(i).fill(String(i===0?total:0));
  };
  await p.fill('#simFenieFeeTrialRate','2.5');
  await setAnnualKwh(12000);
  assert.match(await p.textContent('#simFenieFeeTrialAmount'),/30,00/);
  await setAnnualKwh(3367);
  await p.fill('#simFenieFeeTrialRate','2');
  assert.match(await p.textContent('#simFenieFeeTrialAmount'),/6,73/);
  await p.evaluate(()=>{qa.offerExtra=[{offer:'3.0TD:Megavatio',until:'2027-12-31',power:Array(6).fill(.1),energy:Array(6).fill(.15)}];});
  await p.evaluate(()=>IBTFenieTariffs.refresh());
  for(const access of ['3.0TD','3.0TDVE','2.0TD']){
    await p.selectOption('#simAccess',access);
    const products=await p.locator('#simOffer option').evaluateAll(o=>o.map(x=>x.value));
    assert.ok(products.length);
    for(const id of products){
      await p.selectOption('#simOffer',id);
      assert.equal(await p.isVisible('#simFenieCommission'),true);
      assert.equal(await p.inputValue('#simFenieFeeTrialRate'),'');
      assert.equal(await p.isVisible('#simFenieFeeTrialRate'),access==='2.0TD');
      if(access!=='2.0TD'){
        for(let i=0;i<6;i++)await p.fill('#sim-power-'+i+'-quantity','25');
        if(id==='3.0TD:Megavatio'){
          await setAnnualKwh(21000);
          assert.match(await p.textContent('#simFenieFeeTrialAmount'),/^60,75/);
          const exported=await p.evaluate(()=>IBTSimulator.reportContext({forExport:true}).quote);
          assert.deepEqual(exported.tariff.energy,Array(6).fill(.15));
          assert.deepEqual(exported.tariff.power,Array(6).fill(.1));
          assert.ok(!JSON.stringify(exported).includes('monthly_contract_eur'));
          assert.ok(exported.input.energy.every(row=>row.fee===0));
          assert.match(await p.textContent('#simFenieEnergyCost'),/^3[.\s]?150,00/);
          await p.fill('#simDate','2027-02-01');
          assert.equal(await p.textContent('#simFenieFeeTrialAmount'),'—');
          assert.match(await p.textContent('#simFenieEnergyCost'),/^3[.\s]?150,00/);
          await p.fill('#simDate',caseDate);
          assert.match(await p.textContent('#simFenieFeeTrialAmount'),/^60,75/);
        }else assert.equal(await p.textContent('#simFenieFeeTrialAmount'),'—');
        continue;
      }
      await setAnnualKwh(21000);
      await p.fill('#simFenieFeeTrialRate','0,75');
      assert.match(await p.textContent('#simFenieFeeTrialAmount'),/15,75/,id);
    }
  }
  await p.selectOption('#simProvider','SEA');
  assert.equal(await p.isVisible('#simFenieCommission'),false);
  await p.selectOption('#simProvider','FENIE');
  assert.equal(await p.inputValue('#simFenieFeeTrialRate'),'');
  await p.selectOption('#simAccess','2.0TD');
  await p.selectOption('#simProvider','FENIE');
  for(let i=0;i<annual.length;i++)await p.fill('#sim-energy-'+i+'-quantity',String(annual[i]));
  for(let i=0;i<2;i++)await p.fill('#sim-power-'+i+'-quantity','4');
  for(let i=0;i<annual.length;i++)await p.fill('#sim-energy-'+i+'-currentPrice','.2');
  // A late response cannot restore a previous ranking after a newer edit.
  await p.evaluate(()=>qa.defer=true);await p.click('#simBestOffer');await p.waitForFunction(()=>!!qa.release);
  await p.fill('#sim-energy-0-quantity','1300');await p.evaluate(()=>qa.release());
  await p.waitForFunction(()=>!document.querySelector('#simBestOffer').disabled);
  assert.equal(await p.locator('#simBestResults tbody tr').count(),0);
  await p.evaluate(()=>{qa.defer=false;qa.fenieDown=true;});
  await p.click('#simBestOffer');await p.waitForFunction(()=>document.querySelector('#simBestStatus').textContent.includes('no se pudo consultar Feníe'));
  assert.equal(await table.locator('tbody tr').count(),1);
  assert.match(await top.textContent(),/^SEA/);
  assert.doesNotMatch(await p.textContent('#simBestStatus'),/No hay ofertas comparables de la otra comercializadora/);
  await p.evaluate(()=>IBTI18n.setLanguage('en'));
  assert.match(await p.textContent('#simBestStatus'),/Incomplete comparison.*could not load Feníe/);
  assert.equal(await p.getByRole('button',{name:'Find the best offer'}).count(),1);
  assert.equal(await table.getByRole('columnheader',{name:'Savings/year'}).count(),1);
  assert.equal(await top.getByRole('button',{name:'Use offer'}).count(),1);
  await p.evaluate(()=>IBTI18n.setLanguage('ca'));
  assert.match(await p.textContent('#simBestStatus'),/Comparativa incompleta.*no s’ha pogut consultar Feníe/);
  assert.equal(await top.getByRole('button',{name:'Fes servir l’oferta'}).count(),1);
  await p.evaluate(()=>{IBTI18n.setLanguage('es');qa.seaDown=true;});
  await p.click('#simBestOffer');await p.waitForFunction(()=>document.querySelector('#simBestStatus').textContent.includes('No se pudieron consultar'));
  assert.equal(await table.locator('tbody tr').count(),0);
  await p.evaluate(()=>{qa.seaDown=false;qa.fenieDown=false;});
  await p.selectOption('#simProvider','SEA');
  await p.selectOption('#simAccess','3.0TD');
  await p.selectOption('#simOffer','ABF 1P P0');
  await p.fill('#sim-energy-0-fee','7');
  assert.equal(await p.inputValue('#sim-energy-5-fee'),'7');
  assert.equal(await p.locator('#sim-energy-5-fee').getAttribute('readonly'),'');
  await p.selectOption('#simAccess','6.1TD');
  await p.selectOption('#simOffer','ABF 6P P0');
  assert.equal(await p.locator('#simRows input[id^="sim-energy-"][id$="-quantity"]').count(),6);
  // Save Feníe only after an explicit calculation, with a specific tariff and
  // linked CUPS, then read the internal gain with the same supply-card module.
  await p.evaluate(()=>IBTSimulator.openForSupply({cups:'ES0000000000000001AA0F',supplyId:'synthetic-linked',tariff:'2.0TD',p1:4,p2:4}));
  await p.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='empty');
  await p.selectOption('#simProvider','FENIE');
  await p.selectOption('#simOffer','2.0TD:Fijo Energético 1P');
  await p.fill('#simDate',caseDate);
  await p.selectOption('#simBasis','annual');
  for(let i=0;i<annual.length;i++)await p.fill('#sim-energy-'+i+'-quantity',String(annual[i]));
  assert.equal(await p.isDisabled('#simSave'),true);
  assert.equal(await p.evaluate(()=>qa.saves.length),0);
  const recalculate=async()=>{await p.click('#simCalculate');await p.waitForFunction(()=>!document.getElementById('simSave').disabled);};
  const saveResult=async()=>{await p.click('#simSave');await p.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('Disponible en la ficha'));};
  await recalculate();
  await saveResult();
  await p.evaluate(()=>IBTSimulatorSupplyGain.load('synthetic-linked'));
  assert.match(await p.textContent('#simSupplyGainValue'),/Sin oferta aceptada/);
  await p.evaluate(()=>{qa.acceptedSnapshot={...qa.saved[0],accepted_at:'2027-01-03T08:00:00Z'};});
  await p.evaluate(()=>IBTSimulatorSupplyGain.load('synthetic-linked'));
  assert.match(await p.textContent('#simSupplyGainValue'),/^0,00.*Sin comisión/);
  await p.fill('#simFenieFeeTrialRate','8');
  assert.equal(await p.isDisabled('#simSave'),true,'editing invalidates the previously validated save');
  await recalculate();
  await saveResult();
  const write=await p.evaluate(()=>qa.saves.at(-1));
  assert.equal(write.p_tariff_id,'synthetic-fenie-version');
  assert.equal(write.p_supply_id,'synthetic-linked');
  assert.equal(write.p_input.annualKwh,7200);
  assert.equal(write.p_input.commissionRate,8);
  assert.equal('powerFee' in write.p_input,false);
  await p.evaluate(()=>IBTSimulatorSupplyGain.load('synthetic-linked'));
  assert.match(await p.textContent('#simSupplyGainValue'),/^0,00.*Sin comisión/,'a newer saved offer does not override the accepted one');
  await p.evaluate(()=>{qa.acceptedSnapshot={...qa.saved[0],accepted_at:'2027-01-03T08:00:00Z'};});
  await p.evaluate(()=>IBTSimulatorSupplyGain.load('synthetic-linked'));
  assert.match(await p.textContent('#simSupplyGainValue'),/^57,60.*Comisión introducida/);
  await p.evaluate(()=>IBTSimulatorSupplyGain.load('synthetic-other'));
  assert.match(await p.textContent('#simSupplyGainValue'),/Sin oferta aceptada/);

  await p.evaluate(()=>qa.offerExtra=[{offer:'3.0TD:Energético Comercial',until:'2027-01-31',power:Array(6).fill(.1),energy:[.12,.14]}]);
  await p.selectOption('#simAccess','3.0TD');
  await p.selectOption('#simOffer','3.0TD:Energético Comercial');
  await p.fill('#simDate',caseDate);
  assert.equal(await p.isVisible('#simFenieFeeTrialRate'),false);
  await p.click('#simCalculate');
  await p.evaluate(()=>IBTFenieTariffs.refresh());
  await p.fill('#fenieDate',caseDate);
  await p.fill('#fenieDays','365');
  await p.fill('#fenieAnnual','3600');
  for(let i=0;i<6;i++)await p.fill('#feniePower'+i,'20');
  await p.fill('#fenieEnergy0','1000');await p.fill('#fenieEnergy1','2600');
  await p.check('#fenieBands');
  await p.click('#fenieCalculate');
  assert.equal(await p.isDisabled('#fenieSaveScenario'),false);
  await p.click('#fenieSaveScenario');
  await p.waitForFunction(()=>document.getElementById('fenieResult').textContent.includes('Simulación Feníe guardada'));
  const twoBands=await p.evaluate(()=>qa.saves.at(-1).p_input);
  assert.deepEqual(twoBands.energy,[1000,2600]);assert.equal(twoBands.annualBasis,'bands');assert.equal(twoBands.commissionRate,null);
  await p.fill('#fenieEnergy1','2800');
  assert.equal(await p.isDisabled('#fenieSaveScenario'),true);
  await p.click('#fenieCalculate');
  assert.match(await p.textContent('#fenieResult'),/no coincide con el consumo anual/);
  assert.equal(await p.evaluate(()=>qa.saves.length),3);
  // SEA is not ranked above its volume cap; the received quote is a
  // separate internal scenario that reuses the already-entered quantities.
  await p.evaluate(()=>{qa.seaExtra=[{id:'sea-private-cap',access:'3.0TD',offer:'ABF 6P P0',
    version:'synthetic-high-load',active:true,verified:true,from:'2027-01-01',until:'2027-12-31',
    annualKwhMax:100000,powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:Array(6).fill(.04),energy:Array(6).fill(.10)}];
    qa.offerExtra=[{offer:'3.0TD:Premium',until:'2027-01-31',power:Array(6).fill(.1),energy:Array(6).fill(.15)}];
  });
  await p.click('#simuladorNav');
  await p.selectOption('#simProvider','SEA');
  await p.selectOption('#simAccess','3.0TD');
  await p.fill('#simDate',caseDate);
  await p.selectOption('#simBasis','annual');
  const big=[20000,21000,22000,23000,24000,20000];
  for(let i=0;i<6;i++){
    await p.fill('#sim-energy-'+i+'-quantity',String(big[i]));
    await p.fill('#sim-energy-'+i+'-currentPrice','.18');
    await p.fill('#sim-power-'+i+'-quantity','25');
    await p.fill('#sim-power-'+i+'-currentPrice','.09');
  }
  await p.click('#simBestOffer');await p.waitForSelector('#simBestSeaLimit');
  assert.match(await p.textContent('#simBestSeaLimit'),/SEA: pedir oferta por consumo superior a 100[.\s]?000 kWh\/año.*130[.\s]?000/);
  assert.doesNotMatch(await p.textContent('#simBestStatus'),/No hay ofertas comparables de la otra comercializadora/);
  assert.equal(await p.locator('#simBestResults tbody tr').filter({hasText:'Feníe'}).count(),1);
  await p.evaluate(()=>IBTI18n.setLanguage('en'));
  assert.match(await p.textContent('#simBestSeaLimit'),/SEA: request a quote above 100[.\s]?000 kWh\/year/);
  await p.evaluate(()=>IBTI18n.setLanguage('es'));
  await p.getByRole('button',{name:'Introducir oferta recibida de SEA'}).click();
  assert.equal(await p.inputValue('#simPriceSource'),'manual');
  assert.equal(await p.inputValue('#simOffer'),'ABF 6P P0');
  assert.equal(await p.inputValue('#simAnnual'),'130000');
  assert.equal(await p.inputValue('#sim-energy-0-quantity'),'20000');
  assert.equal(await p.inputValue('#sim-power-0-quantity'),'25');
  assert.equal(await p.inputValue('#sim-energy-0-baseInput'),'');
  assert.equal(await p.isVisible('#simSeaManualNote'),true);
  assert.equal(await p.isVisible('#simWarning'),false);
  for(let i=0;i<6;i++){
    await p.fill('#sim-energy-'+i+'-baseInput','.12');
    await p.fill('#sim-energy-'+i+'-fee','10');
    await p.fill('#sim-power-'+i+'-baseInput','.04');
    await p.fill('#sim-power-'+i+'-fee','0');
  }
  await p.click('#simCalculate');
  await p.waitForFunction(()=>document.querySelector('#simValidationStatus').textContent.includes('precios declarados'));
  assert.match(await p.textContent('#simCommissionAnnual'),/1[.\s]?300,00/);
  assert.match(await p.textContent('#simProposedAnnual'),/19[.\s]?090,00/);
  assert.equal(await p.isDisabled('#simSave'),true);
  assert.equal(await p.evaluate(()=>qa.saves.length),3);
  await p.evaluate(()=>IBTSimulator.openForSupply({cups:'ES0000000000000002AA0F',supplyId:'synthetic-next',tariff:'3.0TD'}));
  await p.waitForFunction(()=>document.querySelector('#simInvoiceStatus').dataset.state==='empty');
  await p.selectOption('#simOffer','ABF 6P P0');
  await p.selectOption('#simPriceSource','manual');
  assert.equal(await p.inputValue('#sim-energy-0-baseInput'),'');
  // Modeled fixed 2.0: the same rate and renewal price survive global search and selection.
  await p.evaluate(()=>{qa.offerExtra=[{offer:'2.0TD:Fijo Uniprecio',until:'2027-01-31',
    pricingModel:'fixed20_reference_350_v1',power:[.1,.1],energy:[.202,.202,.202],
    renewal:{from:'2027-01-01',until:'2027-01-31',power:[.1,.1],energy:[.204,.204,.204]}}];});
  await p.evaluate(()=>IBTSimulator.openForSupply({cups:'ES0000000000000001AA0F',supplyId:'synthetic-linked',tariff:'2.0TD',p1:4,p2:4}));
  await p.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='empty');
  await p.selectOption('#simMode','compare');
  await p.selectOption('#simProvider','FENIE');
  await p.selectOption('#simOffer','2.0TD:Fijo Uniprecio');
  await p.fill('#simDate',caseDate);
  await p.evaluate(()=>IBTFenieTariffs.refresh());
  await p.selectOption('#simFenieVariant','renewal');
  await p.selectOption('#simBasis','annual');
  for(let i=0;i<2;i++)await p.fill('#sim-power-'+i+'-quantity','4');
  for(let i=0;i<3;i++)await p.fill('#sim-energy-'+i+'-quantity',String(annual[i]));
  assert.equal(await p.inputValue('#simFenieFeeTrialRate'),'0,2');
  await p.fill('#simFenieFeeTrialRate','8');
  assert.equal(await p.locator('#simFenieFeeTrialRate').evaluate(el=>el.checkValidity()),true);
  for(const rejected of ['0','0,19','8,01']){
    await p.fill('#simFenieFeeTrialRate',rejected);
    assert.equal(await p.locator('#simFenieFeeTrialRate').evaluate(el=>el.checkValidity()),false);
    assert.match(await p.textContent('#simFenieFeeTrialDetail'),/0,20 y 8/);
    assert.equal(await p.isDisabled('#simSave'),true);
  }
  await p.fill('#simFenieFeeTrialRate','');
  assert.equal(await p.locator('#simFenieFeeTrialRate').evaluate(el=>el.checkValidity()),true);
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,193949/);
  await p.fill('#simFenieFeeTrialRate','8');
  await p.selectOption('#simProvider','SEA');
  assert.equal(await p.inputValue('#simFenieVariant'),'renewal');
  await p.click('#simBestOffer');
  const renewal=p.locator('#simBestResults tbody tr').filter({hasText:'Fijo Uniprecio · Renovación'});
  await renewal.waitFor();
  assert.match(await renewal.locator('td').nth(3).textContent(),/1[.\s]?396,43/);
  await renewal.getByRole('button',{name:'Usar oferta'}).click();
  assert.equal(await p.inputValue('#simFenieVariant'),'renewal');
  assert.equal(await p.inputValue('#simFenieFeeTrialRate'),'0,2');
  assert.match(await p.textContent('#sim-energy-0-proposedPrice'),/0,193949/);
  await recalculate();
  const exportQuote=await p.evaluate(()=>IBTSimulator.reportContext({forExport:true}).quote);
  assert.deepEqual(exportQuote.tariff.energy,[.193949,.193949,.193949]);
  assert.deepEqual(exportQuote.tariff.power,[.1,.1]);
  await saveResult();
  const savedRenewal=await p.evaluate(()=>qa.saves.at(-1).p_input);
  assert.equal(savedRenewal.commissionRate,.2);
  assert.equal(savedRenewal.tariffVariant,'renewal');
  await p.selectOption('#simMode','new');
  assert.equal(await p.inputValue('#simFenieVariant'),'capture');
  assert.equal(await p.isVisible('#simFenieVariant'),false);
  assert.deepEqual(errors,[]);
  console.log('PASS Feníe selection, annual SEA/Feníe ranking, invoice unit prices, and stale-result isolation.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
