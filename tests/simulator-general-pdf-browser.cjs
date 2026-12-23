'use strict';
// Exercise the ordinary simulator with an anonymous synthetic invoice and catalogs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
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
  const c=await browser.newContext({acceptDownloads:true});await c.route('**/*',r=>r.abort());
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
     if(name==='save_ebt_simulation'){qa.saves.push(structuredClone(args));return {data:{ok:true,id:'synthetic-sea',created:true}};}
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
     const data=[{id:'sea-test',access:'2.0TD',offer:'ABF 3P 10',version:'sea-test',active:true,verified:true,from:'2027-01-01',until:'2027-12-31',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:[.06,.06],energy:[qa.seaPrice??.28,.25,.24]}];
     if(qa.defer)return new Promise(resolve=>qa.release=()=>resolve({data}));
     return {data};
    },
    from:table=>{
     if(['invoices','supplies','invoice_energy_periods','invoice_power_periods'].includes(table)){
       const rows={invoices:qa.invoices||[],supplies:qa.lookupSupply?[qa.lookupSupply]:[],invoice_energy_periods:qa.energyRows||[],invoice_power_periods:qa.powerRows||[]};
       const q={then:(resolve,reject)=>Promise.resolve({data:rows[table]}).then(resolve,reject)};
       for(const key of ['select','eq','is','order','limit','like','in'])q[key]=()=>q;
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
  for(const name of ['i18n','simulator-core','simulator-invoice-adapter','simulator-tariff-ui','simulator-offer-input','simulator-sips-parser','simulator-documents-ui','simulator-fenie-catalog','simulator-fenie-scenario','simulator-best-offer','simulator-supply-gain','simulator-alta-estimate','simulator-contract-pdf','simulator-general-pdf','simulator-ui','simulator-fenie-ui'])await p.addScriptTag({content:source(name+'.js')});


  await p.addScriptTag({path:process.env.EBT_JSPDF_BROWSER||require.resolve('jspdf/dist/jspdf.umd.min.js')});
  await p.evaluate(()=>{window.IBTHistoryPdfReport={ensurePdfLibrary:async()=>window.jspdf.jsPDF};qa.fixed20=true;});
  await p.click('#simuladorNav');
  await p.selectOption('#simBasis','annual');await p.fill('#simDate',caseDate);
  await p.selectOption('#simOffer','ABF 3P 10');
  for(const [kind,rows] of [['power',[[4,.09,10],[4,.025,20]]],['energy',[[1200,.2,8],[2400,.18,12],[3600,.14,15]]]])for(let i=0;i<rows.length;i++){
    await p.fill('#sim-'+kind+'-'+i+'-quantity',String(rows[i][0]));
    await p.fill('#sim-'+kind+'-'+i+'-currentPrice',String(rows[i][1]));
    await p.fill('#sim-'+kind+'-'+i+'-fee',String(rows[i][2]));
  }
  await p.waitForFunction(()=>!document.getElementById('simSave').disabled);
  const fields=()=>p.locator('#simRows input').evaluateAll(es=>es.map(e=>e.value));
  const before=await fields();
  const outcome=p.waitForEvent('download');await p.click('#simGeneral');const d=await outcome;
  assert.match(d.suggestedFilename(),/^Simulación general/);
  if(process.env.EBT_GENERAL_QA_PDF)await d.saveAs(process.env.EBT_GENERAL_QA_PDF);
  const pdf=fs.readFileSync(await d.path());assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  const content=await p.evaluate(async()=>{const saved=await window.IBTSeaTariffs.refresh();return saved.length;});assert.equal(content,1);
  assert.deepEqual(await fields(),before);assert.equal(await p.evaluate(()=>qa.saves.length),0);
  // Real PDF bytes are checked in local QA with pdftotext where available.
  const extracted=spawnSync('pdftotext',['-layout',await d.path(),'-'],{encoding:'utf8'});
  if(!extracted.error&&extracted.status===0){assert.match(extracted.stdout,/Simulación general/);assert.match(extracted.stdout,/ABF 3P 10/);assert.match(extracted.stdout,/Fijo Energético 1P/);assert.match(extracted.stdout,/0,20/);assert.doesNotMatch(extracted.stdout,/IBAN/);}
  await p.evaluate(()=>qa.fenieDown=true);await p.click('#simGeneral');await p.waitForFunction(()=>document.getElementById('simGeneralStatus').textContent.startsWith('No generado'));
  await p.evaluate(()=>{qa.fenieDown=false;qa.defer=true;});
  let downloads=0;p.on('download',()=>downloads++);
  await p.click('#simGeneral');await p.waitForFunction(()=>typeof qa.release==='function');
  await p.fill('#sim-energy-0-fee','7');await p.evaluate(()=>{qa.defer=false;qa.release();});
  await p.waitForTimeout(100);assert.equal(downloads,0);
  assert.equal(await p.evaluate(()=>qa.saves.length),0);
  // Existing Feníe supply: selection, ranking and real PDF must use renewal, not capture.
  const openSupply=async(retailer,n)=>{
    await p.evaluate(({retailer,n})=>IBTSimulator.openForSupply({cups:'ES'+String(n).padStart(16,'0')+'AA0F',supplyId:'synthetic-variant-'+n,tariff:'2.0TD',retailer,p1:4,p2:4}),{retailer,n});
    await p.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='empty');
  };
  const fillAnnual=async()=>{
    await p.selectOption('#simProvider','SEA');await p.selectOption('#simBasis','annual');await p.fill('#simDate',caseDate);
    for(let i=0;i<2;i++){await p.fill('#sim-power-'+i+'-quantity','4');await p.fill('#sim-power-'+i+'-currentPrice','0.12');}
    for(let i=0;i<3;i++){await p.fill('#sim-energy-'+i+'-quantity',String(annual[i]));await p.fill('#sim-energy-'+i+'-currentPrice','0.20');}
  };
  await openSupply('Feníe Energía, S.A.',11);assert.equal(await p.inputValue('#simFenieVariant'),'renewal');assert.equal(await p.isDisabled('#simFenieVariant'),true);
  await fillAnnual();await p.click('#simBestOffer');
  await p.locator('#simBestResults tbody tr').filter({hasText:'Fijo Energético 1P · Renovación'}).waitFor();
  assert.doesNotMatch(await p.textContent('#simBestResults'),/Captación/);
  let renewalDownload=p.waitForEvent('download');await p.click('#simGeneral');let renewalPdf=await renewalDownload;
  const renewalText=spawnSync('pdftotext',['-layout',await renewalPdf.path(),'-'],{encoding:'utf8'});
  if(!renewalText.error&&renewalText.status===0){assert.match(renewalText.stdout,/Fijo Energético 1P · Renovación/);assert.doesNotMatch(renewalText.stdout,/Captación/);}
  await openSupply('ENDESA ENERGIA',12);assert.equal(await p.inputValue('#simFenieVariant'),'capture');
  await fillAnnual();await p.click('#simBestOffer');await p.locator('#simBestResults tbody tr').filter({hasText:'Fijo Energético 1P'}).waitFor();assert.doesNotMatch(await p.textContent('#simBestResults'),/Renovación/);
  // New supply resets automatic renewal; unknown issuer stays manually selectable.
  await p.selectOption('#simMode','new');assert.equal(await p.inputValue('#simFenieVariant'),'capture');
  await openSupply('',13);assert.equal(await p.isDisabled('#simFenieVariant'),false);assert.equal(await p.inputValue('#simFenieVariant'),'capture');
  // A PDF reviewed in the ordinary simulator is a valid fallback for an unknown master.
  const applied=await p.evaluate(()=>IBTSimulator.applyPdfDraft({cups:IBTSimulator.context().cups,access:'2.0TD',days:30,retailer:'FENIE ENERGIA',power:[{quantity:4,currentCost:12},{quantity:4,currentCost:5}],energy:[{quantity:100,currentCost:20},{quantity:200,currentCost:40},{quantity:300,currentCost:60}],complete:true}));
  assert.equal(applied.ok,true);assert.equal(await p.inputValue('#simFenieVariant'),'renewal');assert.equal(await p.isDisabled('#simFenieVariant'),true);
  await p.click('#simuladorNav');assert.equal(await p.inputValue('#simFenieVariant'),'capture');assert.equal(await p.isDisabled('#simFenieVariant'),false);
  // CUPS typed lookup must fetch central retailer; when unknown, latest valid bill is the fallback.
  const syntheticCups='ES'+String(14).padStart(16,'0')+'AA0F';
  await p.evaluate(cups=>{
    qa.lookupSupply={id:'synthetic-typed',cups,current_tariff:'2.0TD',current_retailer:'FENIE ENERGIA'};
  },syntheticCups);
  await p.fill('#simCups',syntheticCups);await p.click('#simCupsSearch');
  await p.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='empty');
  assert.equal(await p.inputValue('#simFenieVariant'),'renewal');
  await p.evaluate(()=>{
    qa.lookupSupply.current_retailer='';
    qa.invoices=[{id:'synthetic-invoice',invoice_number:'QA-01',billing_start:'2026-12-01',billing_end:'2026-12-31',billing_days:30,tariff:'2.0TD',validation_status:'valid',superseded_by:null,retailer:'FENIE ENERGIA',consumption_kwh:600,energy_cost_eur:120,power_cost_eur:17}];
    qa.energyRows=[1,2,3].map(period=>({invoice_id:'synthetic-invoice',period,consumption_kwh:period*100,energy_cost_eur:period*20}));
    qa.powerRows=[1,2].map(period=>({invoice_id:'synthetic-invoice',period,contracted_kw:4,billed_power_eur:period===1?12:5}));
  });
  await p.click('#simuladorNav');await p.fill('#simCups',syntheticCups);await p.click('#simCupsSearch');
  await p.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='loaded');
  assert.equal(await p.inputValue('#simFenieVariant'),'renewal');assert.equal(await p.inputValue('#sim-energy-0-quantity'),'100');
  // Central retailer is authoritative if older historical invoices differ.
  await p.evaluate(()=>qa.lookupSupply.current_retailer='ENDESA ENERGIA');
  await p.click('#simuladorNav');await p.fill('#simCups',syntheticCups);await p.click('#simCupsSearch');
  await p.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='loaded');assert.equal(await p.inputValue('#simFenieVariant'),'capture');

  await p.evaluate(()=>{window.ibtCurrentProfile={id:'synthetic-client',role:'client',active:true};dispatchEvent(new Event('ibt-role-changed'));});
  assert.equal(await p.locator('#simGeneral').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS general PDF real bytes, no fee override to working draft, complete catalogs, stale-read cancellation and role isolation');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
