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
  for(const name of ['i18n','simulator-core','simulator-invoice-adapter','simulator-tariff-ui','simulator-offer-input','simulator-sips-parser','simulator-documents-ui','simulator-fenie-catalog','simulator-fenie-scenario','simulator-best-offer','simulator-supply-gain','simulator-alta-estimate','simulator-contract-pdf','simulator-ui','simulator-fenie-ui'])await p.addScriptTag({content:source(name+'.js')});

  await p.click('#simuladorNav');
  const disabled=id=>p.isDisabled('#'+id),money=async id=>Number((await p.textContent('#'+id)).replace(/[€\s.]/g,'').replace(',','.'));
  const close=(a,b)=>assert.ok(Math.abs(a-b)<0.011,a+' vs '+b);
  const ready=async()=>{for(const id of ['simCopy','simSave','simDraftDownload'])assert.equal(await disabled(id),false,id);};
  const blocked=async()=>{for(const id of ['simCopy','simSave','simDraftDownload'])assert.equal(await disabled(id),true,id);};
  await blocked();
  assert.equal(await p.locator('#simCalculate').count(),0);
  await p.selectOption('#simBasis','annual');await p.fill('#simDate',caseDate);
  await p.selectOption('#simOffer','ABF 3P 10');
  for(const [kind,rows] of [['power',[[4,.09,0],[4,.025,2]]],['energy',[[1200,.2,5],[2400,.18,5],[3600,.14,5]]]])for(let i=0;i<rows.length;i++){
    await p.fill('#sim-'+kind+'-'+i+'-quantity',String(rows[i][0]));
    await p.fill('#sim-'+kind+'-'+i+'-currentPrice',String(rows[i][1]));
    await p.fill('#sim-'+kind+'-'+i+'-fee',String(rows[i][2]));
  }
  await p.waitForFunction(()=>!document.getElementById('simSave').disabled);await ready();
  assert.equal(await p.evaluate(()=>qa.saves.length),0,'never save on edit');
  close(await money('simClientMonthly'),(8*.06*365+1200*.285+2400*.255+3600*.245+8)/12);
  close(await money('simIncomeMonthly'),44/12);
  assert.equal(await p.evaluate(()=>!!(document.getElementById('simResults').compareDocumentPosition(document.getElementById('simQuoteHighlights'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
  await p.fill('#sim-energy-0-fee','8');await ready();close(await money('simIncomeMonthly'),47.6/12);
  await p.fill('#sim-energy-0-fee','-8');await blocked();
  await p.fill('#sim-energy-0-fee','5');await ready();
  await p.click('#simCopy');assert.match(await p.evaluate(()=>qa.contractText),/fee 5/);
  const download= p.waitForEvent('download');await p.click('#simDraftDownload');const d=await download;
  const snapshot=JSON.parse(fs.readFileSync(await d.path(),'utf8'));assert.equal(snapshot.input.energy[0].fee,5);
  await p.evaluate(()=>qa.seaPrice=.29);
  await p.click('#simSave');await p.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('tarifario ha cambiado'));
  assert.equal(await p.evaluate(()=>qa.saves.length),0,'never save a silently changed tariff');await ready();
  await p.click('#simSave');await p.waitForFunction(()=>qa.saves.length===1);assert.equal(await disabled('simSave'),true);
  await p.fill('#sim-energy-0-fee','6');await ready();
  await p.evaluate(async()=>{qa.seaDown=true;await IBTSeaTariffs.refresh();});await blocked();
  await p.evaluate(async()=>{qa.seaDown=false;await IBTSeaTariffs.refresh();});await ready();
  await p.evaluate(()=>{qa.defer=true;void IBTSeaTariffs.refresh();});
  await p.waitForFunction(()=>typeof qa.release==='function');
  await p.fill('#sim-energy-0-fee','7');
  await p.evaluate(()=>{qa.defer=false;qa.release();});
  await ready();close(await money('simIncomeMonthly'),46.4/12);
  console.log('PASS SEA automatic validation, export, save, catalog failure and recovery');
  await p.selectOption('#simProvider','FENIE');
  await p.selectOption('#simOffer','2.0TD:Fijo Energético 1P');
  await p.waitForFunction(()=>!document.getElementById('simSave').disabled);await ready();
  await p.fill('#simFenieFeeTrialRate','8');await ready();
  close(await money('simClientMonthly'),(8*.1*365+7200*.148)/12);
  close(await money('simIncomeMonthly'),57.6/12);close(await money('simFenieGainMonthly'),57.6/12);assert.match(await p.textContent('#simFenieGainMonthlyNote'),/Media mensual/);
  assert.equal(await p.isVisible('#simQuoteHighlights'),true);
  await p.fill('#simFenieFeeTrialRate','-1');await blocked();
  await p.fill('#simFenieFeeTrialRate','2');await ready();close(await money('simIncomeMonthly'),14.4/12);
  await p.click('#simCopy');assert.match(await p.evaluate(()=>qa.contractText),/fee 2/);
  const fd=p.waitForEvent('download');await p.click('#simDraftDownload');const f=await fd;
  const fsnap=JSON.parse(fs.readFileSync(await f.path(),'utf8'));assert.equal(fsnap.provider,'FENIE');assert.equal(fsnap.commissionRate,2);assert.equal(fsnap.annualGrossGain,14.4);
  await p.click('#simSave');await p.waitForFunction(()=>qa.saves.length===2);
  assert.equal(await p.evaluate(()=>qa.saves[1].p_input.commissionRate),2);
  await p.evaluate(async()=>{qa.fenieDown=true;await IBTFenieTariffs.refresh();});await blocked();
  await p.evaluate(async()=>{qa.fenieDown=false;await IBTFenieTariffs.refresh();});await ready();
  for(const width of [320,393,1280]){
    await p.setViewportSize({width,height:900});
    assert.ok(await p.locator('#simQuoteHighlights').evaluate(e=>e.scrollWidth<=e.clientWidth));
  }
  console.log('PASS Feníe summary, current rate, direct contract/draft/save and mobile');
  // Confirmed fixed 2.0 rule: monthly gain is not the price increment.
  await p.evaluate(async()=>{qa.fixed20=true;await IBTFenieTariffs.refresh();});
  assert.equal(await p.inputValue('#simFenieFeeTrialRate'),'0,2');await ready();
  close(await money('simIncomeMonthly'),7200*.2/1000/12);
  await p.fill('#simFenieFeeTrialRate','8');close(await money('simIncomeMonthly'),4.8);await ready();
  await p.fill('#simFenieFeeTrialRate','8.1');await blocked();
  await p.fill('#simFenieFeeTrialRate','0.2');await ready();
  console.log('PASS Feníe fixed 2.0 minimum/range and distinct remuneration');
  await p.evaluate(()=>qa.offerExtra=[{offer:'3.0TD:Megavatio',until:'2027-12-31',power:Array(6).fill(.1),energy:Array(6).fill(.15)}]);
  await p.selectOption('#simAccess','3.0TD');await p.selectOption('#simOffer','3.0TD:Megavatio');
  await p.fill('#simDate',caseDate);
  for(let i=0;i<6;i++){
    await p.fill('#sim-power-'+i+'-quantity','20');
    await p.fill('#sim-energy-'+i+'-quantity','1000');
    await p.fill('#sim-power-'+i+'-currentPrice','.12');
    await p.fill('#sim-energy-'+i+'-currentPrice','.17');
  }
  await p.waitForFunction(()=>!document.getElementById('simSave').disabled);await ready();
  assert.equal(await p.isVisible('#simFenieFeeTrialRate'),false);
  close(await money('simClientMonthly'),(20*.1*6*365+6000*.15)/12);
  close(await money('simIncomeMonthly'),(2*12+6*1.75)/12);close(await money('simFenieGainMonthly'),(2*12+6*1.75)/12);
  await p.locator('#simPdf').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-synthetic')});await blocked();
  console.log('PASS Feníe 3.0 fixed remuneration and pending PDF block');



  await p.evaluate(()=>{window.ibtCurrentProfile={id:'synthetic-client',role:'client',active:true};window.dispatchEvent(new Event('ibt-role-changed'));});
  assert.equal(await p.locator('#simulatorMount').textContent(),'');
  assert.deepEqual(errors,[]);
  console.log('PASS client cannot read simulator or its gain');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
