'use strict';
// Actual OCR and actual PDF rendering, with synthetic content only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const {jsPDF}=require(process.env.EBT_JSPDF_MODULE||'jspdf');
const root=path.join(__dirname,'..'),out=process.env.EBT_QA_DIR||path.join(process.cwd(),'sips-test-output');
const trained=process.env.EBT_SIPS_TRAINEDDATA;if(!trained)throw Error('Provide the public English traineddata file.');
const moduleDir=name=>path.dirname(require.resolve(name+'/package.json'));
const ocrDir=moduleDir('tesseract.js'),coreDir=moduleDir('tesseract.js-core');
fs.mkdirSync(out,{recursive:true});
async function ocr(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});
 const context=await browser.newContext();const external=[];
 await context.route('**/*',async route=>{
   const u=new URL(route.request().url());let f;
   if(route.request().method()!=='GET')throw Error('Unexpected non-GET request.');
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.startsWith('/npm/tesseract.js@5.1.1/dist/'))f=path.join(ocrDir,'dist',path.basename(u.pathname));
   else if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.startsWith('/npm/tesseract.js-core@5.1.1/'))f=path.join(coreDir,path.basename(u.pathname));
   else if(u.href==='https://tessdata.projectnaptha.com/4.0.0/eng.traineddata.gz')f=trained;
   if(!f){external.push(u.origin);return route.abort();}
   await route.fulfill({body:fs.readFileSync(f),headers:{'access-control-allow-origin':'*'},contentType:f.endsWith('.wasm')?'application/wasm':f.endsWith('.gz')?'application/octet-stream':'application/javascript'});
 });
 try{
   const p=await context.newPage();await p.setContent('<!doctype html><meta charset="utf-8"><canvas id="source" width="1600" height="500"></canvas>');
   await p.addScriptTag({content:fs.readFileSync(path.join(root,'simulator-sips-ocr.js'),'utf8')});
   await p.addScriptTag({content:fs.readFileSync(path.join(root,'simulator-sips-parser.js'),'utf8')});
   const result=await p.evaluate(async()=>{
     const canvas=document.getElementById('source'),c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,1600,500);c.fillStyle='#182e31';c.font='18px monospace';
     c.fillText('Consulta SIPS',20,30);c.fillText('CUPS ES0000000000000000AA0F',20,68);c.fillText('Tarifa 2.0TD',20,360);
     c.fillText('Consumo (kWh)',820,68);[800,1200,4000,0,0,0].forEach((q,i)=>{c.fillText('P'+(i+1),820,100+i*26);c.fillText(String(q),940,100+i*26);});c.fillText('Total',820,262);c.fillText('6000',940,262);
     c.fillText('Lecturas de activa (ultimas 20)',820,302);c.fillText('P1 99999   P2 99999   P3 99999',820,340);
     const file=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
     const result=await EBTSipsOcr.read(file);return {parsed:EBTSipsParser.fromWords(result.words,result.text),text:result.text};
   });
   assert.deepEqual(result.parsed.energy,[800,1200,4000,0,0,0]);assert.equal(result.parsed.total,6000);assert.equal(result.parsed.annualConfirmed,false);assert.deepEqual(external,[]);
   fs.writeFileSync(path.join(out,'ocr-result.json'),JSON.stringify({synthetic:true,summaryPeriods:6,total:6000,externalRequests:external.length,reviewRequired:true},null,2));
   console.log('PASS real browser OCR reads the synthetic WOLF summary, without an image upload');
 }finally{await context.close();await browser.close();}
}
function pdf(){
 const reports=require('../simulator-client-report.js'),sips=require('../simulator-sips-parser.js'),renderer=require('../simulator-client-pdf.js');
 const cups='ES0000000000000000AA',input={access:'2.0TD',offer:'ABF 1P 10',date:'2026-12-14',priceSource:'declared',days:30,newSupply:false,
 power:[{quantity:4,fee:2,currentCost:12},{quantity:4,fee:2,currentCost:3}],energy:[100,200,300].map((quantity,i)=>({quantity,fee:10,currentCost:[20,30,30][i]}))};
 const tariff={sourceType:'declared',access:input.access,offer:input.offer,asOf:input.date,version:'synthetic-working',power:[.1,.02],energy:[.1,.1,.1],powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH'};
 const annual=sips.review({cups,access:input.access,energy:[800,1200,4000],total:6000,annualConfirmed:true});
 const lastInvoice={validationState:'reviewed',cups,access:input.access,number:'FACTURA FICTICIA',from:'2026-10-01',to:'2026-10-31',days:30,power:input.power,energy:input.energy};
 const data='data:image/jpeg;base64,'+fs.readFileSync(path.join(root,'assets/energia-bt-lateral.jpg')).toString('base64'),info=(new jsPDF()).getImageProperties(data),logo={data,ratio:info.width/info.height};
 for(const kind of ['prices','comparison']){
   const model=reports.build({quote:{input,tariff},identity:{cups,name:'CLIENTE DE EJEMPLO (DATOS FICTICIOS)',address:'Suministro de demostracion'},annual,lastInvoice,kind});
   const doc=renderer.render(jsPDF,model,logo),content=doc.output();
   assert.doesNotMatch(content,/ENEMIGO|commission|Sin FEE|Precio base|Comisiones/);
   if(kind==='prices')assert.doesNotMatch(content,/Ahorro|sobrecoste|FACTURA FICTICIA/);
   fs.writeFileSync(path.join(out,kind+'.pdf'),Buffer.from(doc.output('arraybuffer')));fs.writeFileSync(path.join(out,kind+'.json'),JSON.stringify(model,null,2));
 }
 console.log('PASS real PDF exports use only the public model and final offered prices');
}
(async()=>{pdf();await ocr();})().catch(e=>{console.error(e);process.exitCode=1;});
