'use strict';
// Actual button -> public model -> existing jsPDF loader -> downloadable bytes.
// All fixtures are synthetic and all asset responses are served from local files.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const http=require('node:http');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..'),out=process.env.EBT_QA_DIR||path.join(process.cwd(),'client-pdf-test-output');
const runtime=process.env.EBT_JSPDF_BROWSER||require.resolve('jspdf/dist/jspdf.umd.min.js');
const source=f=>fs.readFileSync(path.join(root,f),'utf8');
const cups='ES0000000000000000AA';
const reference={cups,access:'2.0TD',days:30,from:'2026-10-01',to:'2026-10-31',complete:true,comparisonInvoice:{validationState:'reviewed',cups,access:'2.0TD',number:'SYNTHETIC-REF',from:'2026-10-01',to:'2026-10-31',days:30,power:[{quantity:4,currentCost:12},{quantity:4,currentCost:3}],energy:[100,200,300].map((quantity,i)=>({quantity,currentCost:[20,30,30][i]})),identity:{name:'CLIENTE FICTICIO',address:'CALLE FICTICIA 3'}},power:[{quantity:4,currentCost:12},{quantity:4,currentCost:3}],energy:[100,200,300].map((quantity,i)=>({quantity,currentCost:[20,30,30][i]})),sourceInvoices:[{invoiceNumber:'SYNTHETIC-REF',from:'2026-10-01',to:'2026-10-31'}]};
const html='<!doctype html><meta charset="utf-8"><style>.hidden,[hidden]{display:none!important}body{margin:0;padding:16px}'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><button id="settingsNav">Ajustes</button><section id="simuladorView"><div id="simulatorMount"></div></section><div id="settingsView" hidden></div>';
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});
 const server=http.createServer((req,res)=>{
  if(req.url==='/'){res.setHeader('content-type','text/html');return res.end(html);}
  if(req.url==='/assets/logo_triangular_EBT.png'){res.setHeader('content-type','image/png');return res.end(fs.readFileSync(path.join(root,'assets/logo_triangular_EBT.png')));}
  res.statusCode=404;res.end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const c=await browser.newContext({acceptDownloads:true}),requests=[],unexpected=[];
 await c.route('**/*',async r=>{
  const u=new URL(r.request().url());requests.push(u.origin+u.pathname);
  if(r.request().method()==='GET'&&u.origin===origin)return r.continue();
  unexpected.push(u.href);return r.abort();
 });
 try{
  const p=await c.newPage();p.setDefaultTimeout(7000);if(process.env.EBT_OFFLINE_ASSETS==='1'){
   await p.setContent(html);
   const logo='data:image/png;base64,'+fs.readFileSync(path.join(root,'assets/logo_triangular_EBT.png')).toString('base64');
   await p.evaluate(logo=>{const descriptor=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');Object.defineProperty(HTMLImageElement.prototype,'src',{...descriptor,set(value){descriptor.set.call(this,value==='assets/logo_triangular_EBT.png'?logo:value);}});},logo);
  }else await p.goto(origin+'/');
  // Use the existing loader's supported preloaded-library path, not a generator mock.
  await p.addScriptTag({content:fs.readFileSync(runtime,'utf8')});
  await p.evaluate(()=>{window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};window.ibtSupabase={from:table=>({select:()=>({order:async()=>({data:table==='fenie_fixed_tariff_versions'?[{state:'active',effective_from:'2026-01-01',offers:[{offer:'2.0TD:Fijo Energético 1P',until:'2027-12-31',power:[.1,.02],energy:[.12,.12,.12]}]}]:[],error:null})})}),rpc:async name=>{if(name==='get_sea_tariff_catalog')return {data:[],error:null};throw Error('Unexpected database write');}};window.qaErrors=[];addEventListener('error',e=>qaErrors.push(e.message));});
  for(const f of ['history-pdf-report.js','simulator-core.js','simulator-offer-input.js','simulator-invoice-adapter.js','simulator-sips-parser.js','simulator-client-report.js','simulator-client-pdf.js','simulator-documents-ui.js','simulator-tariff-ui.js','simulator-fenie-catalog.js','simulator-fenie-scenario.js','simulator-alta-estimate.js','simulator-ui.js','simulator-fenie-ui.js'])await p.addScriptTag({content:source(f)});
  await p.click('#simuladorNav');await p.selectOption('#simPriceSource','manual');
  for(let i=0;i<2;i++){await p.fill('#sim-power-'+i+'-baseInput',i?'.02':'.1');await p.fill('#sim-power-'+i+'-fee','2');}
  await p.fill('#sim-energy-0-baseInput','.1');await p.fill('#sim-energy-0-fee','10');
  
  
  async function download(button,filename,expectedName){
   if(button==='#simAltaPdf')await p.waitForFunction(()=>IBTSimulator.altaPdfState().ready).catch(async e=>{throw Error((await p.textContent('#simMessage'))+' | '+(await p.textContent('#simValidationStatus')),{cause:e});});const [d]=await Promise.all([p.waitForEvent('download'),p.click(button)]);assert.equal(d.suggestedFilename(),expectedName??(filename!=='prices.pdf'?'Comparativa '+cups+'.pdf':'Comparativa.pdf'));await d.saveAs(path.join(out,filename));
   const bytes=fs.readFileSync(path.join(out,filename));assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert.ok(bytes.length>10000);assert.doesNotMatch(bytes.toString('latin1'),/commission|Comisiones|ENEMIGO|Precio base|Sin FEE/);
   return bytes.toString('latin1');
  }
  const prices=await download('#simPricesPdf','prices.pdf');assert.doesNotMatch(prices,/Ahorro|sobrecoste|SYNTHETIC-REF|COMPARATIVA (CON|SIN) AHORRO/);assert.match(prices,/Tu electricidad/);assert.doesNotMatch(prices,/COSTE ACTUAL|COSTE PROPUESTO|AHORRO ESTIMADO/);
  console.log('PASS actual price-only PDF download without invoice, annual consumption, OCR or activated catalog');
  await p.click('#simInvoiceComparisonPdf');
  await p.waitForFunction(()=>document.querySelector('#simClientDocStatus').textContent.includes('Falta una factura individual revisada'));
  assert.equal((await p.evaluate(d=>IBTSimulator.applyPdfDraft(d),reference)).ok,true);
  await p.evaluate(cups=>IBTSimulator.applyAnnualEvidence({cups,access:'2.0TD',energy:[800,1200,4000],total:6000,annualConfirmed:true}),cups);
  
  const comparison=await download('#simComparePdf','comparison.pdf');assert.doesNotMatch(comparison,/SYNTHETIC-REF|Factura de referencia|Mismos consumos/);assert.match(comparison,/Anual estimado/);assert.ok(comparison.includes(cups));assert.match(comparison,/Tu electricidad/);assert.match(comparison,/COSTE ACTUAL/);assert.match(comparison,/COSTE PROPUESTO/);assert.doesNotMatch(comparison,/COMPARATIVA (CON|SIN) AHORRO/);assert.match(comparison,/Desglose del coste/);assert.match(comparison,/CLIENTE FICTICIO/);assert.match(comparison,/CALLE FICTICIA 3/);
  console.log('PASS actual comparison PDF download with independent annual and last-invoice savings');
  async function neutral(filename){
   const pdf=await download('#simInvoiceComparisonPdf',filename,'Comparativa factura y oferta '+cups+'.pdf');
   assert.match(pdf,/Factura de referencia frente a oferta/);
   assert.match(pdf,/01\/10\/2026 al 31\/10\/2026/);
   assert.match(pdf,/COSTE ACTUAL/);assert.match(pdf,/COSTE PROPUESTO/);
   assert.match(pdf,/95,00/);assert.match(pdf,/Total potencia y energía/);
   assert.doesNotMatch(pdf,/ahorro|sobrecoste|anual estimado|SYNTHETIC-REF|comisi[oó]n|0,120000/i);
   return pdf;
  }
  assert.match(await neutral('sea-invoice-comparison.pdf'),/0,110000/);
  await p.selectOption('#simProvider','FENIE');
  await p.fill('#simDate','2026-12-17');
  await p.fill('#simFenieFeeTrialRate','2.5');
  await p.click('#simCalculate');
  await p.waitForFunction(()=>document.querySelector('#simValidationStatus').textContent.includes('Comisión incluida solo en energía'));
  assert.equal(await p.locator('#fenieScenario').count(),0);
  
  const fenie=await download('#simComparePdf','fenie-comparison.pdf');
  assert.match(fenie,/Comercializadora propuesta:/);
  assert.match(fenie,/Energético 1P/);
  assert.match(fenie,/0,122500/);
  assert.match(fenie,/0,100000/);
  assert.doesNotMatch(fenie,/comisi[oó]n|0,120000/i);
  
  const feniePrices=await download('#simPricesPdf','fenie-prices.pdf');
  assert.match(feniePrices,/0,122500/);
  assert.doesNotMatch(feniePrices,/COSTE ACTUAL|comisi[oó]n/i);
  console.log('PASS actual Feníe PDFs with and without savings; final energy prices and unchanged power');
  const fenieNeutral=await neutral('fenie-invoice-comparison.pdf');
  assert.match(fenieNeutral,/0,122500/);assert.match(fenieNeutral,/0,100000/);
  console.log('PASS actual SEA and Feníe neutral PDFs compare the reviewed period without annual, savings or internal commission');
  await p.click('#simuladorNav');
  await p.selectOption('#simMode','new');
  await p.selectOption('#simAltaProfile','homeLow');
  assert.equal(await p.isVisible('#simAltaPdf'),true);
  assert.equal(await p.isDisabled('#simAltaPdf'),true);
  assert.equal(await p.isVisible('#simClientDocuments'),false);
  await p.selectOption('#simProvider','SEA');
  await p.selectOption('#simPriceSource','manual');
  await p.selectOption('#simOffer','ABF 1P 15');
  for(let i=0;i<2;i++){
   await p.fill('#sim-power-'+i+'-quantity','4');
   await p.fill('#sim-power-'+i+'-baseInput',i?'.02':'.1');
   await p.fill('#sim-power-'+i+'-fee','2');
  }
  await p.fill('#sim-energy-0-baseInput','.1');
  await p.fill('#sim-energy-0-fee','10');
  await p.click('#simCalculate');
  const seaAlta=await download('#simAltaPdf','sea-alta.pdf','Oferta orientativa alta nueva.pdf');
  assert.match(seaAlta,/Oferta orientativa de alta nueva/);
  assert.match(seaAlta,/411,20/);assert.match(seaAlta,/0,110000/);
  assert.doesNotMatch(seaAlta,/COSTE ACTUAL|AHORRO ESTIMADO|SYNTHETIC-REF|comisi[oó]n/i);
  assert.equal(await p.isDisabled('#simSave'),true);
  await p.fill('#sim-energy-0-fee','12');
  assert.equal(await p.isDisabled('#simAltaPdf'),true);
  await p.selectOption('#simProvider','FENIE');
  await p.selectOption('#simOffer','2.0TD:Fijo Energético 1P');
  await p.fill('#simDate','2026-12-17');
  await p.fill('#simFenieFeeTrialRate','2.5');
  await p.click('#simCalculate');
  const fenieAlta=await download('#simAltaPdf','fenie-alta.pdf','Oferta orientativa alta nueva.pdf');
  assert.match(fenieAlta,/420,20/);assert.match(fenieAlta,/0,122500/);assert.match(fenieAlta,/0,100000/);
  assert.doesNotMatch(fenieAlta,/COSTE ACTUAL|AHORRO ESTIMADO|SYNTHETIC-REF|comisi[oó]n/i);
  assert.equal(await p.isDisabled('#simSave'),true);
  await p.selectOption('#simProvider','SEA');
  await p.selectOption('#simAccess','6.1TD');
  await p.selectOption('#simAltaProfile','businessLow');
  await p.fill('#simAltaTotal','60000');
  await p.selectOption('#simPriceSource','manual');
  for(const [kind,price] of [['power','.04'],['energy','.1']])for(let i=0;i<6;i++){
   await p.fill('#sim-'+kind+'-'+i+'-baseInput',price);
   await p.fill('#sim-'+kind+'-'+i+'-fee','0');
   if(kind==='power')await p.fill('#sim-power-'+i+'-quantity','25');
  }
  await p.click('#simCalculate');
  const six=await download('#simAltaPdf','sea-alta-61.pdf','Oferta orientativa alta nueva.pdf');
  assert.match(six,/6\.1TD/);assert.match(six,/8190,00/);assert.match(six,/P6/);
  assert.equal(await p.isDisabled('#simSave'),true);
  await p.selectOption('#simMode','compare');
  assert.equal(await p.isVisible('#simAltaPdf'),false);
  assert.equal(await p.isVisible('#simClientDocuments'),true);
  console.log('PASS actual Alta nueva PDFs: SEA and Feníe, estimate only, no savings or internal commission');
  assert.equal(await p.evaluate(()=>typeof EBTSipsOcr),'undefined');assert.equal(requests.some(r=>/tesseract|tessdata/i.test(r)),false);assert.deepEqual(unexpected,[]);assert.deepEqual(await p.evaluate(()=>qaErrors),[]);
  fs.writeFileSync(path.join(out,'download-verification.json'),JSON.stringify({synthetic:true,downloads:9,unexpectedRequests:0,ocrResourcesRequested:0,usesExistingPdfLoader:true,requests},null,2));
 }finally{await c.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
