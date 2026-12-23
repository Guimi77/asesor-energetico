'use strict';
// Actual simulator DOM modules in Chromium. Service responses are synthetic mocks;
// this is NOT an authenticated Supabase end-to-end test. No external requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EBT_PLAYWRIGHT_MODULE || 'playwright');
const root = path.join(__dirname, '..');
const scripts = ['simulator-core.js', 'simulator-invoice-adapter.js', 'simulator-tariff-ui.js',
  'simulator-sips-parser.js', 'simulator-documents-ui.js', 'simulator-alta-estimate.js', 'simulator-contract-pdf.js','simulator-ui.js', 'simulator-pdf-ui.js', 'simulator-candidate-ui.js'];
const bootstrap = () => {
  window.ibtCurrentProfile = { id: 'synthetic-admin-a', role: 'admin', active: true };
  if (!crypto.randomUUID) crypto.randomUUID = () => '90000000-0000-4000-8000-000000000001';
  window.qa = { calls: [], waiting: {}, deferred: {}, errors: [], clipboard: '' };
  window.qa.tariff = { id: 'synthetic-tariff', access: '2.0TD', offer: 'ABF 3P 15',
    version: 'synthetic-v1', verified: true, active: true, state: 'active', from: '2026-01-01',
    powerUnit: 'EUR_KW_DAY', energyUnit: 'EUR_KWH', power: [.1, .2], energy: [.11, .12, .13] };
  const responses = {
    get_sea_tariff_catalog: () => [window.qa.tariff],
    save_ebt_simulation: () => ({ ok: true, id: 'synthetic-simulation', created: true }),
    get_ebt_simulations: () => window.qa.saved || [],
    get_internal_supply_commercial_fee: () => ({ ok: true, energy: {}, power: {} }),
    preview_ebt_possible_client: () => ({ ok: true, action: 'link_or_create_client_only' }),
    register_ebt_possible_client: () => ({ ok: true, client_created: false }),
    create_sea_tariff_draft: () => ({ ok: true, id: 'synthetic-draft' }),
    activate_sea_tariff: () => ({ ok: true })
  };
  window.ibtSupabase = {
    rpc: async (name, args) => {
      window.qa.calls.push({ name, args: structuredClone(args || {}) });
      if (window.qa.deferred[name]) return new Promise(resolve => { window.qa.waiting[name] = resolve; });
      if (!responses[name]) throw Error('Unexpected RPC ' + name);
      return { data: responses[name](), error: null };
    },
    from: name => {
      window.qa.calls.push({ name: 'read:' + name });
      const chain = {};
      for (const method of ['select', 'eq', 'is', 'order', 'in']) chain[method] = () => chain;
      chain.limit = async () => ({ data: [], error: null });
      return chain;
    }
  };
  window.IBTInvoiceReader = { readOnly: () => new Promise(resolve => { window.qa.pdfResolve = resolve; }) };
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.qa.clipboard = text; } } });
  window.IBTHistoryPdfReport={ensurePdfLibrary:async()=>class {
    constructor(){this.lines=[];this.internal={getNumberOfPages:()=>1};}
    setProperties(value){this.properties=value;}
    setFont(){} setFontSize(){} setTextColor(){} setDrawColor(){} line(){} setPage(){} addPage(){}
    splitTextToSize(value){return [value];}
    text(value){this.lines.push(value);}
    save(filename){window.qa.contractPdf=this.lines.join('\n');window.qa.contractFile=filename;window.qa.contractTitle=this.properties.title;}
  }};
  window.addEventListener('error', event => window.qa.errors.push(event.message));
  window.addEventListener('unhandledrejection', event => window.qa.errors.push(String(event.reason)));
};
const html = '<!doctype html><meta charset="utf-8"><style>.hidden,[hidden]{display:none!important}</style>'
  + '<button id="simuladorNav">Simulador</button><button id="settingsNav">Ajustes</button>'
  + '<section id="simuladorView"><div id="simulatorMount"></div></section><div id="settingsView"></div>'
  + '<script>(' + bootstrap.toString() + ')()</script>'
  + scripts.map(file => '<script>' + fs.readFileSync(path.join(root, file), 'utf8') + '</script>').join('');
const cases = [];
const check = (name, run) => cases.push({ name, run });
async function fill(page) {
  await page.selectOption('#simOffer', 'ABF 3P 15');
  await page.fill('#simDate', '2026-12-10');
  await page.fill('#simDays', '30');
  await page.fill('#simSipsTotal', '30001');
  for (const [kind, rows] of [['power', [[4, 20, 36.5], [4, 30, 73]]],
    ['energy', [[100, 20, 5], [200, 40, 5], [300, 60, 5]]]]) {
    for (let i = 0; i < rows.length; i++) {
      for (const [j, key] of ['quantity', 'currentCost', 'fee'].entries()) {
        await page.fill('#sim-' + kind + '-' + i + '-' + key, String(rows[i][j]));
      }
    }
  }
}
async function calculate(page) {
  await fill(page);
  
  await page.waitForFunction(() => !document.getElementById('simResults').hidden);
}
async function resolveRpc(page, name, data) {
  await page.evaluate(({ name, data }) => {
    delete window.qa.deferred[name];
    window.qa.waiting[name]({ data, error: null });
  }, { name, data });
}
check('fixed offer calculates, copies and saves only after explicit action', async page => {
  await calculate(page);
  assert.equal(await page.textContent('#simProposed'), '149,00\u00a0\u20ac');
  assert.equal(await page.textContent('#simCurrent'), '170,00\u00a0\u20ac');
  assert.equal(await page.textContent('#simCommission'), '39,00\u00a0\u20ac');
  assert.equal(await page.isVisible('#simWarning'), true);
  assert.equal(await page.evaluate(() => window.qa.calls.filter(c => c.name === 'save_ebt_simulation').length), 0);
  await page.click('#simCopy');
  const copied=await page.evaluate(() => window.qa.contractPdf);
  assert.match(copied,/^DATOS SUMINISTRO:/m);
  assert.equal(await page.evaluate(()=>window.qa.clipboard),'');
  assert.equal(await page.evaluate(()=>window.qa.contractFile),'Cliente pendiente - Dirección pendiente - CUPS pendiente.pdf');
  assert.doesNotMatch(copied,/Términos propuestos|Comisión del periodo|P1 anual:/);
  assert.match(copied,/^IBAN:$/m);
  assert.match(await page.evaluate(() => window.qa.contractPdf), /consumo del periodo 100 kWh/);
  assert.equal(await page.textContent('#simCommission'), '39,00\u00a0\u20ac');
  await page.click('#simSave');
  await page.waitForFunction(() => document.getElementById('simMessage').textContent.includes('independiente'));
  const calls = await page.evaluate(() => window.qa.calls.filter(c => c.name === 'save_ebt_simulation'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.p_result.proposed, 149);
  assert.equal(await page.isDisabled('#simSave'), true);
});
check('WOLF annual breakdown needs accredited full-year detail and unchanged measured quantities', async page => {
  await page.evaluate(() => {
    const id='synthetic-invoice';
    const tables={
      invoices:[{id,invoice_number:'TEST-ANNUAL',billing_start:'2025-12-10',billing_end:'2026-12-10',
        billing_days:365,tariff:'2.0TD',validation_status:'valid',consumption_kwh:600,energy_cost_eur:120,power_cost_eur:50}],
      invoice_energy_periods:[100,200,300].map((quantity,i)=>({invoice_id:id,period:i+1,consumption_kwh:quantity,energy_cost_eur:20*(i+1)})),
      invoice_power_periods:[20,30].map((cost,i)=>({invoice_id:id,period:i+1,contracted_kw:4,billed_power_eur:cost}))
    };
    window.ibtSupabase.from=name=>{
      const chain={then:resolve=>Promise.resolve({data:tables[name],error:null}).then(resolve)};
      for(const method of ['select','eq','is','order','in','limit'])chain[method]=()=>chain;
      return chain;
    };
    window.IBTSimulator.openForSupply({cups:'ES0000000000000001AA0F',supplyId:'synthetic-supply',tariff:'2.0TD',address:'Calle de Prueba 1',iban:'IBAN-NO-COPIAR'});
    window.EnergyMaster={find:()=>({cups:'ES0000000000000001AA0F',supplyId:'synthetic-supply',holder:'Titular Sintético',address:'Calle de Prueba 1',
      holderTaxId:'00000001A',effectiveEmail:'test@example.com',effectivePhone:'000000000',effectiveBankAccount:'ZZ00SINTETICOFALSO0001'})};
  });
  await page.locator('#simInvoiceList').evaluate(el=>{el.closest('details').hidden=false;el.closest('details').open=true;});
  await page.locator('#simInvoiceList input').check();
  await page.click('#simPreload');
  await page.waitForFunction(()=>document.getElementById('simAnnual').value==='600');
  await page.selectOption('#simOffer','ABF 3P 15');
  await page.fill('#simDate','2026-12-10');
  for(const [kind,count] of [['power',2],['energy',3]])for(let i=0;i<count;i++)await page.fill('#sim-'+kind+'-'+i+'-fee','1');
  
  await page.waitForFunction(()=>!document.getElementById('simResults').hidden);
  await page.click('#simCopy');
  assert.match(await page.evaluate(()=>window.qa.contractPdf),/P1: consumo anual acreditado 100 kWh/);
  assert.match(await page.evaluate(()=>window.qa.contractPdf),/Dirección suministro: Calle de Prueba 1/);
  assert.equal(await page.evaluate(()=>window.qa.contractTitle),'Titular Sintético - Calle de Prueba 1 - ES0000000000000001AA0F');
  assert.doesNotMatch(await page.evaluate(()=>window.qa.contractPdf),/IBAN-NO-COPIAR/);
  assert.match(await page.evaluate(()=>window.qa.contractPdf),/^IBAN: ZZ00SINTETICOFALSO0001$/m);
  assert.match(await page.evaluate(()=>window.qa.contractPdf),/^NIF\/CIF: 00000001A$/m);
  assert.match(await page.evaluate(()=>window.qa.contractPdf),/P3: consumo anual acreditado 300 kWh/);
  await page.fill('#sim-energy-0-quantity','101');
  
  await page.waitForFunction(()=>!document.getElementById('simResults').hidden);
  await page.click('#simCopy');
  assert.match(await page.evaluate(()=>window.qa.contractPdf),/P1: consumo del periodo 101 kWh/);
  assert.doesNotMatch(await page.evaluate(()=>window.qa.contractPdf),/consumo anual acreditado|IBAN-NO-COPIAR/);
  await page.evaluate(()=>{window.ibtCurrentProfile={...window.ibtCurrentProfile,role:'staff'};});
  await page.click('#simCopy');
  assert.match(await page.evaluate(()=>window.qa.contractPdf),/^IBAN:$/m);
  assert.doesNotMatch(await page.evaluate(()=>window.qa.contractPdf),/ZZ00SINTETICOFALSO0001/);
  await page.evaluate(()=>{window.ibtCurrentProfile={...window.ibtCurrentProfile,role:'admin'};const previous=window.EnergyMaster.find;window.EnergyMaster.find=()=>({...previous(),supplyId:'different-supply'});});
  await page.click('#simCopy');
  assert.match(await page.evaluate(()=>window.qa.contractPdf),/^IBAN:$/m);
  assert.doesNotMatch(await page.evaluate(()=>window.qa.contractPdf),/ZZ00SINTETICOFALSO0001/);
});
check('late tariff response never calculates over edited inputs', async page => {
  await fill(page);
  await page.evaluate(() => { window.qa.deferred.get_sea_tariff_catalog = true; });
  await page.click('#simSave');
  await page.waitForFunction(()=>typeof qa.waiting.get_sea_tariff_catalog==='function');
  await page.fill('#simDays', '31');
  const tariff = await page.evaluate(() => window.qa.tariff);
  await resolveRpc(page, 'get_sea_tariff_catalog', [tariff]);
  assert.equal(await page.isVisible('#simResults'), true);
  assert.equal(await page.isDisabled('#simSave'), false);
  assert.equal(await page.evaluate(()=>qa.calls.filter(c=>c.name==='save_ebt_simulation').length),0);
});
check('switching offer keeps measured quantities and current invoice costs', async page => {
  await fill(page);
  await page.selectOption('#simOffer', 'ABF 3P 10');
  assert.equal(await page.inputValue('#sim-energy-2-quantity'), '300');
  assert.equal(await page.inputValue('#sim-power-0-currentCost'), '20');
  assert.equal(await page.inputValue('#sim-energy-2-fee'), '5');
});
check('a new manual context removes the previous consumption screenshot', async page => {
  await page.locator('#simScreenshot').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0c0AAAAASUVORK5CYII=', 'base64') });
  assert.equal(await page.locator('#simScreenshotPreview').getAttribute('hidden'), null);
  await page.click('#simuladorNav');
  assert.equal(await page.locator('#simScreenshotPreview').evaluate(el => el.hidden && !el.getAttribute('src')), true);
});
check('changing PDF selection while reading does not strand the read button', async page => {
  await page.locator('#simPdf').setInputFiles({ name: 'synthetic-a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await page.locator('#simPdfRead').evaluate(el => el.click());
  assert.equal(await page.isDisabled('#simPdfRead'), true);
  await page.locator('#simPdf').setInputFiles({ name: 'synthetic-b.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await page.evaluate(() => window.qa.pdfResolve({}));
  await page.waitForFunction(()=>document.getElementById('simPdfReviewStatus').textContent.includes('Leyendo'));
  assert.equal(await page.isDisabled('#simPdfRead'), true);
  await page.evaluate(() => window.qa.pdfResolve({}));
  await page.waitForFunction(()=>!document.getElementById('simPdfRead').disabled);
  assert.equal(await page.isDisabled('#simPdfApply'),true);
});
check('reset cancels safely, clears the complete draft and preserves saved records', async page => {
  await calculate(page);
  await page.click('#simSave');
  await page.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('independiente'));
  await page.evaluate(()=>{qa.saved=[{id:'synthetic-simulation',tariff_snapshot:{offer:'Fijo ficticio guardado'}}];});
  await page.fill('#simClientValidUntil','2026-12-30');
  await page.click('#simSaved');
  await page.waitForFunction(()=>document.getElementById('simSavedList').textContent.length>0);
  await page.locator('#simScreenshot').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0c0AAAAASUVORK5CYII=','base64')});
  await page.selectOption('#simRelationship','AMIGO');
  await page.evaluate(()=>{window.qa.originalMount=document.getElementById('simulatorMount');});
  page.once('dialog',d=>d.dismiss());await page.click('#simReset');
  assert.equal(await page.inputValue('#simDays'),'30');
  assert.equal(await page.inputValue('#simClientValidUntil'),'2026-12-30');
  page.once('dialog',d=>d.accept());await page.click('#simReset');
  for(const id of ['simCups','simDays','simAnnual','simSipsTotal','simClientValidUntil','simRelationship','sim-energy-0-fee','sim-power-0-quantity','simScreenshot','simPdf'])
    assert.equal(await page.inputValue('#'+id),'',id);
  assert.equal(await page.inputValue('#simProvider'),'SEA');
  assert.equal(await page.inputValue('#simMode'),'compare');
  assert.equal(await page.inputValue('#simAccess'),'2.0TD');
  assert.notEqual(await page.inputValue('#simDate'),'2026-12-10');
  assert.equal(await page.textContent('#simSavedList'),'');
  assert.equal(await page.isVisible('#simResults'),false);
  assert.equal(await page.isDisabled('#simSave'),true);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'simCups');
  assert.equal(await page.evaluate(()=>window.qa.originalMount===document.getElementById('simulatorMount')),true);
  assert.equal(await page.evaluate(()=>window.qa.calls.filter(c=>c.name==='save_ebt_simulation').length),1);
  assert.equal(await page.evaluate(()=>window.qa.calls.some(c=>c.name.includes('archive'))),false);
  await page.click('#simSaved');
  await page.getByText('Fijo ficticio guardado',{exact:false}).waitFor();
  await calculate(page);
  assert.equal(await page.textContent('#simProposed'),'149,00\u00a0\u20ac');
});
check('reset rejects late lookup and PDF reads; a new PDF can still be dropped',async page=>{
  await page.evaluate(()=>{
    qa.deferred.get_ebt_simulations=true;
    const pending=[];
    IBTInvoiceReader.readOnly=(file)=>new Promise(resolve=>{pending.push({name:file.name,resolve});});
    qa.pdfPending=pending;
  });
  await page.click('#simSaved');
  await page.locator('#simPdf').setInputFiles({name:'synthetic-old.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
  await page.waitForFunction(()=>qa.pdfPending.length===1);
  page.once('dialog',d=>d.accept());await page.click('#simReset');
  await resolveRpc(page,'get_ebt_simulations',[{cups_hint:'SYNTHETIC-PRIVATE-MARKER'}]);
  await page.evaluate(()=>{
    const dt=new DataTransfer();
    dt.items.add(new File(['%PDF-1.4'],'synthetic-new.pdf',{type:'application/pdf'}));
    document.getElementById('simPdfDrop').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
  });
  await page.waitForFunction(()=>qa.pdfPending.length===2);
  await page.evaluate(()=>qa.pdfPending[0].resolve({}));
  assert.equal(await page.isDisabled('#simPdfRead'),true);
  assert.equal(await page.textContent('#simSavedList'),'');
  assert.match(await page.textContent('#simPdfReviewStatus'),/Leyendo/);
  await page.evaluate(()=>qa.pdfPending[1].resolve({}));
  await page.waitForFunction(()=>!document.getElementById('simPdfRead').disabled);
});
check('reset cannot interrupt a reviewed invoice while history is confirming',async page=>{
  await page.evaluate(()=>{
    const adapter=window.EBTSimulatorInvoiceAdapter;
    const power=Array.from({length:2},()=>({quantity:4,currentCost:12}));
    const energy=Array.from({length:3},()=>({quantity:100,currentCost:20}));
    window.EBTSimulatorInvoiceAdapter={...adapter,fromParser:()=>({ok:false}),aggregate:()=>({ok:true,sources:[],issues:[],
      draft:{cups:'ES0000000000000001AA0F',access:'2.0TD',days:30,from:'2026-11-01',to:'2026-11-30',power,energy,complete:true}})};
    IBTInvoiceReader.readOnly=async()=>({});
    window.XtraHistory={ingestSimulator:()=>new Promise(resolve=>{qa.confirmHistory=resolve;})};
  });
  await page.locator('#simPdf').setInputFiles({name:'synthetic-history.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
  await page.waitForFunction(()=>typeof qa.confirmHistory==='function');
  assert.equal(await page.isDisabled('#simReset'),true);
  await page.evaluate(()=>qa.confirmHistory([{kind:'inserted',archive:'stored'}]));
  await page.waitForFunction(()=>!document.getElementById('simReset').disabled);
  assert.match(await page.textContent('#simPdfHistoryResults'),/Guardada en Histórico/);
  assert.match(await page.textContent('#simPdfHistoryResults'),/PDF original archivado/);
  page.once('dialog',d=>d.accept());await page.click('#simReset');
  assert.equal(await page.inputValue('#simCups'),'');
  assert.equal(await page.textContent('#simPdfHistoryResults'),'');
});
check('switching supplies after the submitted import archives only its original and never shows an old tick',async page=>{
  await page.evaluate(()=>{
    const adapter=window.EBTSimulatorInvoiceAdapter;
    const cups='ES0000000000000001AA0F';
    const power=Array.from({length:2},()=>({quantity:4,currentCost:12}));
    const energy=Array.from({length:3},()=>({quantity:100,currentCost:20}));
    const proof={matched:true,readOk:true,balanced:true,kwh:300,energy:60,power:24,excess:0,reactive:0,total:84};
    qa.archiveRow={cups,tariff:'2.0TD',retailer:'FENIE',invoiceNumber:'TEST-ARCHIVE',period:{start:'2026-11-01',end:'2026-11-30',days:30},
      kwh:300,energy:60,power:24,excess:0,reactive:0,total:84,powerReliable:true,assessment:'complete'};
    window.EBTSimulatorInvoiceAdapter={...adapter,fromParser:()=>({ok:false}),aggregate:()=>({ok:true,sources:[],issues:[],
      draft:{cups,access:'2.0TD',days:30,from:'2026-11-01',to:'2026-11-30',power,energy,complete:true}})};
    IBTInvoiceReader.readOnly=async()=>({});
    IBTInvoiceReader.historyProof=()=>()=>proof;
    const from=ibtSupabase.from;ibtSupabase.from=(table)=>table==='supplies'
      ? {select:()=>({like:()=>({limit:async()=>({data:[{id:'synthetic-supply-a',cups_key:cups}],error:null})})})}
      :from(table);
    qa.deferred.upsert_xtra_energy_history_v3=true;
    window.IBTInvoiceDocuments={archive:async(file,row,result,guard)=>{
      qa.archiveResult={name:file.name,number:row.invoiceNumber,id:result.invoice_id,supply:guard.supplyId,authorized:guard.stillAuthorized()};
      return {status:'stored'};
    }};
  });
  const moduleSource=fs.readFileSync(path.join(root,'xtra-history.js'),'utf8');
  const history='const pdfjsLib={GlobalWorkerOptions:{}};'+moduleSource.slice(moduleSource.indexOf(String.fromCharCode(10)));
  await page.addScriptTag({content:history+';readPdf=async()=>({text:""});extractHistory=()=>qa.archiveRow;'});
  await page.locator('#simPdf').setInputFiles({name:'synthetic-archive.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
  await page.waitForFunction(()=>typeof qa.waiting.upsert_xtra_energy_history_v3==='function');
  await page.evaluate(()=>IBTSimulator.openForSupply({cups:'ES0000000000000002AA0F',supplyId:'synthetic-supply-b',tariff:'2.0TD'}));
  const invoiceId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await resolveRpc(page,'upsert_xtra_energy_history_v3',{ok:true,mode:'inserted',invoice_id:invoiceId});
  await page.waitForFunction(()=>qa.archiveResult&&!document.getElementById('simReset').disabled);
  assert.deepEqual(await page.evaluate(()=>qa.archiveResult),{name:'synthetic-archive.pdf',number:'TEST-ARCHIVE',id:invoiceId,supply:'synthetic-supply-a',authorized:true});
  assert.equal(await page.inputValue('#simCups'),'ES0000000000000002AA0F');
  assert.equal(await page.textContent('#simPdfHistoryResults'),'');
});
check('Alta nueva fills all three annual periods, keeps power and never saves an estimate',async page=>{
  await page.setViewportSize({width:320,height:820});
  assert.equal(await page.isVisible('#simAltaProfilePanel'),false);
  await page.selectOption('#simMode','new');
  await page.selectOption('#simAltaProfile','homeLow');
  assert.equal(await page.inputValue('#simDays'),'365');
  assert.equal(await page.inputValue('#simAnnual'),'2000');
  assert.deepEqual(await Promise.all([0,1,2].map(i=>page.inputValue('#sim-energy-'+i+'-quantity'))),['520','560','920']);
  assert.match(await page.textContent('#simAltaStatus'),/Estimación orientativa/);
  await page.fill('#simDate','2026-12-10');await page.selectOption('#simOffer','ABF 3P 15');
  for(const [kind,count] of [['power',2],['energy',3]])for(let i=0;i<count;i++)await page.fill('#sim-'+kind+'-'+i+'-fee','0');
  await page.fill('#sim-power-0-quantity','3.45');await page.fill('#sim-power-1-quantity','3.45');
  
  await page.waitForFunction(()=>document.getElementById('simValidationStatus').textContent.includes('consumo estimado'));
  assert.equal(await page.inputValue('#simAnnual'),'2000');
  assert.equal(await page.isDisabled('#simSave'),true);
  assert.equal(await page.isDisabled('#simCopy'),true);
  assert.equal(await page.isDisabled('#simDraftDownload'),true);
  assert.equal(await page.isVisible('#simClientDocuments'),false);
  assert.equal(await page.isVisible('#simCurrentRow'),false);
  assert.equal(await page.isVisible('#simDifferenceRow'),false);
  assert.deepEqual(await page.evaluate(()=>qa.calls.filter(c=>c.name.startsWith('save_'))),[]);
  await page.selectOption('#simMode','compare');
  assert.equal(await page.isVisible('#simAltaProfilePanel'),false);
  assert.equal(await page.inputValue('#simBasis'),'period');
  assert.equal(await page.inputValue('#sim-energy-0-quantity'),'');
  assert.equal(await page.inputValue('#sim-power-0-quantity'),'3.45');
});
check('Alta nueva uses selected kW for 3.0TD and never overwrites adjusted estimates',async page=>{
  await page.selectOption('#simMode','new');
  await page.selectOption('#simAccess','3.0TD');
  await page.selectOption('#simAltaProfile','businessLow');
  for(let i=0;i<6;i++)await page.fill('#sim-power-'+i+'-quantity','25');
  assert.equal(await page.inputValue('#simAnnual'),'25000');
  await page.fill('#sim-power-5-quantity','30');
  assert.equal(await page.isVisible('#simAltaPowerPeriod'),true);
  assert.equal(await page.inputValue('#simAnnual'),'25000');
  await page.selectOption('#simAltaPowerPeriod','5');
  assert.equal(await page.inputValue('#simAnnual'),'30000');
  await page.fill('#sim-energy-0-quantity','100');
  await page.fill('#sim-power-5-quantity','35');
  assert.equal(await page.inputValue('#sim-energy-0-quantity'),'100');
  assert.match(await page.textContent('#simAltaStatus'),/No se cambian tus datos/);
  page.once('dialog',d=>d.accept());await page.click('#simAltaApply');
  assert.equal(await page.inputValue('#simAnnual'),'35000');
  assert.equal(await page.inputValue('#sim-power-0-quantity'),'25');
  assert.equal(await page.inputValue('#sim-power-5-quantity'),'35');
});
check('Alta nueva 6.1TD requires an explicit total or loads, with a six-period split',async page=>{
  await page.selectOption('#simMode','new');await page.selectOption('#simAccess','6.1TD');
  await page.selectOption('#simAltaProfile','businessHigh');
  assert.equal(await page.inputValue('#simAnnual'),'');
  assert.equal(await page.inputValue('#simAltaMethod'),'total');
  await page.fill('#simAltaTotal','187500');
  const periods=await Promise.all(Array.from({length:6},(_,i)=>page.inputValue('#sim-energy-'+i+'-quantity')));
  assert.equal(periods.map(Number).reduce((a,b)=>a+b,0),187500);
  assert.equal(await page.inputValue('#sim-power-5-quantity'),'');
  await page.selectOption('#simAltaMethod','load');
  await page.fill('#simAltaLoad','20');await page.fill('#simAltaHours','2500');
  assert.equal(await page.inputValue('#simAnnual'),'50000');
  await page.selectOption('#simAccess','3.0TDVE');
  assert.equal(await page.isVisible('#simAltaProfilePanel'),false);
  assert.equal(await page.inputValue('#simAnnual'),'');
});
check('pending lead preview is invalidated when its simulation is edited', async page => {
  await calculate(page);
  await page.click('#simSave');
  await page.locator('#simCandidatePanel').evaluate(el => { el.open = true; });
  await page.fill('#simLeadName', 'Synthetic prospect');
  await page.evaluate(() => { window.qa.deferred.preview_ebt_possible_client = true; });
  await page.click('#simCandidatePreview');
  await page.fill('#simDays', '31');
  await resolveRpc(page, 'preview_ebt_possible_client', { ok: true, action: 'link_or_create_client_only' });
  assert.equal(await page.isDisabled('#simCandidateConfirm'), true);
  assert.equal(await page.textContent('#simCandidateStatus'), '');
});
check('internal account change clears another account draft and results', async page => {
  await calculate(page);
  await page.evaluate(() => {
    window.ibtCurrentProfile = { id: 'synthetic-staff-b', role: 'staff', active: true };
    window.dispatchEvent(new Event('ibt-role-changed'));
  });
  assert.equal(await page.isVisible('#simResults'), false);
  assert.equal(await page.inputValue('#simDays'), '');
  assert.equal(await page.isDisabled('#simSave'), true);
});
check('late saved history response cannot reveal data after logout', async page => {
  await page.evaluate(() => { window.qa.deferred.get_ebt_simulations = true; });
  await page.click('#simSaved');
  await page.evaluate(() => {
    window.ibtCurrentProfile = null;
    window.dispatchEvent(new Event('ibt-role-changed'));
  });
  await resolveRpc(page, 'get_ebt_simulations', [{ cups_hint: 'SYNTHETIC-PRIVATE-MARKER' }]);
  assert.equal(await page.textContent('#simulatorMount'), '');
  assert.equal((await page.content()).includes('SYNTHETIC-PRIVATE-MARKER'), false);
});
check('client and inactive staff never mount commercial controls or call RPC', async page => {
  for (const profile of [{ id: 'synthetic-client', role: 'client', active: true },
    { id: 'synthetic-staff', role: 'staff', active: false }]) {
    await page.evaluate(profile => {
      window.ibtCurrentProfile = profile;
      window.dispatchEvent(new Event('ibt-role-changed'));
      window.qa.calls = [];
      window.IBTSimulator.open();
      window.IBTSimulator.openForSupply({ cups: 'ES0000000000000001AA', tariff: '2.0TD' });
    }, profile);
    assert.equal(await page.textContent('#simulatorMount'), '');
    assert.equal(await page.isVisible('#seaTariffSettings'), false);
    assert.deepEqual(await page.evaluate(() => window.qa.calls), []);
  }
});
check('staff can calculate but cannot manage the private tariff', async page => {
  await page.evaluate(() => {
    window.ibtCurrentProfile = { id: 'synthetic-staff', role: 'staff', active: true };
    window.dispatchEvent(new Event('ibt-role-changed'));
  });
  await calculate(page);
  assert.equal(await page.isVisible('#seaTariffSettings'), false);
});
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.EBT_CHROMIUM_PATH || undefined });
  let failed = 0;
  try {
    for (const entry of cases) {
      const context = await browser.newContext();
      await context.route('**/*', route => route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      try {
        await page.setContent(html);
        await page.waitForSelector('#simDays');
        await entry.run(page);
        assert.deepEqual(await page.evaluate(() => window.qa.errors), []);
        console.log('PASS ' + entry.name);
      } catch (error) { failed++; console.error('FAIL ' + entry.name + '\n' + error.stack); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({ cases: cases.length, passed: cases.length - failed, failed, syntheticServices: true }));
  if (failed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
