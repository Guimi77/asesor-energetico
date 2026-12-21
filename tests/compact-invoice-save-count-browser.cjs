'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const history=fs.readFileSync('xtra-history.js','utf8')
  .replace(/^import[^\n]*\n/gm,'').replace(/^pdfjsLib\.GlobalWorkerOptions[^\n]*\n/gm,'')+`
  persistOne=async file=>{if(file.error)throw Error(file.error);return file.result;};
  window.testUpload={
    async run(results){enqueue(results.map((result,index)=>({name:'synthetic-'+index+'.pdf',result})));await queue;},
    clear:clearHistoryUploadUi,
    pending(){historyStatus('Synthetic pending details','review',{saved:0,pending:true});}
  };`;
const bulk=fs.readFileSync('bulk-performance.js','utf8').replace('  const startObservers = () => {',
  '  window.testBulkBegin=begin;\n  const startObservers = () => {');
const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="ui-compact.css"></head><body>
<main style="padding:24px;max-width:1280px;margin:auto"><h1>Facturas procesadas</h1>
<section class="card uploader" id="dropZone"><div class="upload-icon">\u21e7</div><div><h2>Cargar facturas</h2></div>
<input type="file" id="fileInput" hidden><button class="primary" id="pickFiles">Cargar facturas PDF</button><button class="secondary" id="pickFolder">Cargar carpeta completa</button></section>
<div class="toolbar"><button class="secondary" id="clearData">Limpiar an\u00e1lisis</button></div></main>
<script src="i18n.js"></script><script src="bulk-test.js"></script><script src="ui-compact.js"></script><script src="history-test.js"></script></body></html>`;
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 let scenarios=0;
 try{
  const page=await browser.newPage({viewport:{width:1280,height:600}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  // Inline the checked-in assets; abort every network request. No server or remote session.
  await page.route('**/*',route=>route.abort());
  await page.setContent(html.replace(/<link[^>]*>/g,'').replace(/<script[\s\S]*?<\/script>/g,''));
  for(const name of ['styles.css','ui-compact.css'])await page.addStyleTag({content:fs.readFileSync(name,'utf8')});
  for(const code of [fs.readFileSync('i18n.js','utf8'),bulk,fs.readFileSync('ui-compact.js','utf8'),history])await page.addScriptTag({content:code});
  await page.waitForFunction(()=>window.testUpload);
  for(const [mode,label] of [['inserted','1 guardada'],['existing_refreshed','1 guardada'],['existing_unchanged','0 guardadas'],['superseded_input_ignored','0 guardadas'],['future_mode','0 guardadas']]){
   await page.evaluate(mode=>window.testUpload.run([{ok:true,mode}]),mode);
   assert.equal(await page.locator('#historyUploadStatus').innerText(),label);
   assert.equal(await page.locator('#historyUploadDetails').innerText(),label);
   assert.equal(await page.locator('#historyWriteDetails').isVisible(),false);
   assert.equal(await page.locator('#ibtCompactToast.is-visible').count(),0);
   scenarios++;
  }
  await page.evaluate(()=>window.testUpload.pending());
  assert.equal(await page.locator('#historyUploadStatus').innerText(),'Guardando\u2026');scenarios++;
  await page.evaluate(()=>window.testUpload.run([{ok:false,reason:'crosscheck_failed'}]));
  assert.equal(await page.locator('#historyUploadDetails').innerText(),'0 guardadas');
  await page.locator('#historyUploadToggle').focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator('#historyWriteDetails').isVisible(),true);
  assert.match(await page.locator('#historyWriteDetails').innerText(),/crosscheck_failed/);scenarios++;
  await page.keyboard.press('Enter');assert.equal(await page.locator('#historyWriteDetails').isVisible(),false);
  await page.evaluate(()=>window.testUpload.run([{ok:true,mode:'inserted'},{ok:true,mode:'existing_refreshed'},{ok:true,mode:'existing_unchanged'}]));
  assert.equal(await page.locator('#historyUploadDetails').innerText(),'2 guardadas');scenarios++;
  await page.evaluate(()=>window.IBTI18n.setLanguage('ca'));
  await page.waitForFunction(()=>document.querySelector('#historyUploadStatus').textContent==='2 desades');scenarios++;
  await page.evaluate(()=>window.IBTI18n.setLanguage('en'));
  await page.waitForFunction(()=>document.querySelector('#historyUploadStatus').textContent==='2 saved');scenarios++;
  await page.evaluate(()=>window.IBTI18n.setLanguage('es'));
  await page.waitForFunction(()=>document.querySelector('#historyUploadStatus').textContent==='2 guardadas');
  await page.locator('#clearData').click();assert.equal(await page.locator('#historyUploadDetails').isVisible(),false);scenarios++;
  // Exercise the real bulk completion listener with synthetic outcomes only.
  await page.evaluate(()=>window.testBulkBegin(Array.from({length:80},(_,i)=>({name:'synthetic-'+i+'.pdf'}))));
  assert.equal(await page.locator('#bulkProcessingStatus').isVisible(),true);
  await page.evaluate(()=>window.testUpload.run(Array.from({length:80},()=>({ok:true,mode:'existing_unchanged'}))));
  assert.equal(await page.locator('#historyUploadDetails').innerText(),'0 guardadas');
  assert.equal(await page.locator('#bulkProcessingStatus').isVisible(),false);
  assert.equal(await page.locator('#ibtCompactToast.is-visible').count(),0);scenarios++;
  for(const width of [1280,390]){
   await page.setViewportSize({width,height:600});
   await page.evaluate(()=>window.testUpload.run([{ok:true,mode:'inserted'}]));
   assert.equal(await page.locator('#historyUploadDetails').innerText(),'1 guardada');
   const box=await page.locator('#historyUploadStatus').boundingBox();
   assert.ok(box.width>50&&box.height>=24);assert.ok(box.x>=0&&box.x+box.width<=width);
   assert.equal(await page.locator('#historyUploadTechnicalStatus').isVisible(),false);
   const text=await page.locator('#dropZone').innerText();
   assert.doesNotMatch(text,/Resultado de la escritura|portable:|Hist\u00f3rico:|PDF ya archivado/);
   if(process.env.SCREENSHOT_DIR){fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'save-counter-'+width+'.png')});}
   scenarios++;
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: '+scenarios+' browser scenarios; confirmed modes, collapsed diagnostics, keyboard, reset, translations, 80-file bulk completion, desktop/mobile. Synthetic data only.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
