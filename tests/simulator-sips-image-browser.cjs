'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const http=require('node:http');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..'),source=f=>fs.readFileSync(path.join(root,f),'utf8');
const assets=process.env.EBT_SIPS_OCR_ASSETS;
assert.ok(assets,'Set EBT_SIPS_OCR_ASSETS to the four pinned public OCR files');
const known=new Set(['tesseract.min.js','worker.min.js','tesseract-core-lstm.wasm.js','eng.traineddata.gz']);
const modules=['i18n.js','simulator-core.js','simulator-sips-parser.js','simulator-sips-image.js','simulator-documents-ui.js','simulator-ui.js'];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.EBT_CHROMIUM_PATH||undefined,headless:true});
 let simulateIncompleteReading=false;
 const server=http.createServer((request,response)=>{
  const asset=new URL(request.url,'http://127.0.0.1').pathname.slice(1);
  if(['simulator-sips-ocr-frame.html','simulator-sips-ocr-engine.js'].includes(asset)){
   response.setHeader('content-type',asset.endsWith('.js')?'application/javascript':'text/html');
   const script=source(asset);
   // Simulate one browser producing incomplete OCR tokens, then exercise the
   // real retry read of the same pixels through the isolated frame.
   if(asset==='simulator-sips-ocr-engine.js'&&simulateIncompleteReading){
    return response.end(script.replace('return {text:data.text,words:data.words};',
      "if(!enhanced)return {text:'Consumo (kWh)\\nP1 10300',words:[]};return {text:data.text,words:data.words};"));
   }
   return response.end(script);
  }
  response.setHeader('content-type','text/html');
  response.end('<!doctype html><meta charset="utf-8"><style>'+source('simulator-comparison.css')+'</style><button id="simuladorNav">Simulador</button><div id="simuladorView"><div id="simulatorMount"></div></div>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 try{
  const c=await browser.newContext(),p=await c.newPage(),unexpected=[],requests=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(45000);
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url()),name=path.basename(u.pathname);
   if(u.origin===origin&&r.request().method()==='GET')return r.continue();
   if(u.origin==='https://cdn.jsdelivr.net'&&r.request().method()==='GET'&&known.has(name)){
     requests.push(name);
     return r.fulfill({body:fs.readFileSync(path.join(assets,name)),headers:{'access-control-allow-origin':'*',
       'content-type':name.endsWith('.js')?'application/javascript':'application/octet-stream'}});
   }
   unexpected.push(r.request().method()+' '+u.origin);return r.abort();
  });
  await p.goto(origin);
  await p.evaluate(()=>{window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};});
  for(const name of modules)await p.addScriptTag({content:source(name)});
  const csp=source('index.html').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/i)?.[1];
  assert.ok(csp);
  await p.evaluate(policy=>{const meta=document.createElement('meta');meta.httpEquiv='Content-Security-Policy';meta.content=policy;document.head.append(meta);},csp);
  await p.click('#simuladorNav');
  const make=(values,bold=false)=>p.evaluate(({values,bold})=>{
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   canvas.width=225;canvas.height=45+values.length*35+36;
   const box=(y,h,color)=>{ctx.fillStyle=color;ctx.fillRect(4,y,205,h);};
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.font='18px Arial';box(4,32,'#c7cfd8');ctx.fillStyle='#00334f';ctx.fillText('Consumo (kWh)',10,26);
   values.concat(values.reduce((a,b)=>a+b,0)).forEach((value,i)=>{
    const y=37+i*35,total=i===values.length;box(y,35,total?'#e4e9ed':i%2===0?'#f4f4f4':'#fafafa');
    ctx.fillStyle='#d5d9db';ctx.fillRect(114,y,1,35);
    ctx.font=bold?'bold 18px Arial':(total?'bold ':'')+'16px Arial';ctx.fillStyle='#293d4d';
    ctx.fillText(total?'Total':'P'+(i+1),10,y+23);
    ctx.textAlign='right';ctx.fillText(String(value),198,y+23);ctx.textAlign='left';
   });
   return canvas.toDataURL('image/png').split(',')[1];
  },{values,bold});
  const sum=async()=>p.inputValue('#simSipsTotal');
  const apply=p.locator('#simSipsApplyCapture');
  const upload=data=>p.locator('#simSipsCaptureFile').setInputFiles({name:'sips-synthetic.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
  const two=await make([1234,2222,3456]);
  assert.deepEqual(requests,[],'the OCR engine must not load before a user selects an image');
  const chooser=p.waitForEvent('filechooser');
  await p.getByRole('button',{name:/Leer captura SIPS/}).click();
  await (await chooser).setFiles({name:'sips-synthetic.png',mimeType:'image/png',buffer:Buffer.from(two,'base64')});
  await apply.waitFor({state:'visible',timeout:12000}).catch(async e=>{console.error(await p.textContent('#simSipsStatus'),requests,unexpected,errors);throw e;});
  assert.equal(await sum(),'');
  assert.match(await p.textContent('#simSipsStatus'),/Total: 6912 kWh/);
  await apply.click();assert.equal(await sum(),'6912');
  assert.equal(await p.inputValue('#simSipsP2'),'2222');
  assert.equal(await p.inputValue('#simBasis'),'period');
  assert.equal(await p.evaluate(()=>IBTSimulator.reportContext().annual.total),6912);
  const three=await make([10300,11200,12000,14100,5000,35000]);
  await upload(three);
  await p.getByText('La captura contiene consumos de seis periodos. Selecciona 3.0TD.',{exact:true}).waitFor();
  assert.equal(await sum(),'6912');assert.equal(await apply.isVisible(),false);
  await p.selectOption('#simAccess','3.0TD');
  await p.evaluate(data=>{
   const dt=new DataTransfer(),bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
   dt.items.add(new File([bytes],'sips-drag.png',{type:'image/png'}));
   document.querySelector('#simSipsCapture').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
  },three);
  await apply.waitFor({state:'visible',timeout:12000}).catch(async e=>{console.error(await p.textContent('#simSipsStatus'),requests,unexpected,errors);throw e;});await apply.click();
  assert.equal(await sum(),'87600');assert.equal(await p.inputValue('#simSipsP6'),'35000');
  simulateIncompleteReading=true;
  const beforeRetry=requests.length;
  await upload(await make([10300,11200,12000,14100,5000,35000],true));
  await apply.waitFor({state:'visible',timeout:24000}).catch(async e=>{console.error(await p.textContent('#simSipsStatus'));throw e;});
  assert.equal(await sum(),'87600','the preview must not modify annual consumption');
  assert.equal(requests.length-beforeRetry,8,'initial OCR and retry use only the pinned public assets');
  await apply.click();
  for(const [i,n] of [10300,11200,12000,14100,5000,35000].entries())
   assert.equal(await p.inputValue('#simSipsP'+(i+1)),String(n));
  simulateIncompleteReading=false;
  await p.selectOption('#simAccess','2.0TD');
  const paste=(selector,payload)=>p.evaluate(({selector,payload})=>{
   const transfer=new DataTransfer();
   if(payload)transfer.items.add(new File([Uint8Array.from(atob(payload),c=>c.charCodeAt(0))],'clipboard.png',{type:'image/png'}));
   else transfer.setData('text/plain','1234');
   const target=selector?document.querySelector(selector):document.body;
   return target.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer}));
  },{selector,payload});
  const pasteRequests=requests.length;
  assert.equal(await paste('#simSipsP1',two),true,'clipboard must not intercept editing a quantity');
  assert.equal(await paste(null,null),true,'ordinary text paste must continue unhandled');
  await p.locator('#simuladorView').evaluate(el=>el.style.display='none');
  assert.equal(await paste(null,two),true,'clipboard must not intercept a hidden simulator');
  await p.locator('#simuladorView').evaluate(el=>el.style.display='');
  assert.equal(requests.length,pasteRequests,'no OCR when the paste is not handled');
  assert.equal(await paste('#simClientMonthly',two),false,'the existing manual image preview still works outside annual consumption');
  assert.equal(await p.locator('#simScreenshotPreview').isVisible(),true);
  assert.equal(await paste('#simSipsCapture',two),false,'pasted image is handled by the SIPS reader');
  await apply.waitFor({state:'visible',timeout:15000});
  assert.equal(await sum(),'');
  await apply.click();assert.equal(await sum(),'6912');
  // A real Ctrl+V goes to whatever was last focused, not the hovered button.
  await c.grantPermissions(['clipboard-write'],{origin});
  const clipboardImage=()=>p.evaluate(async data=>{
   const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
   await navigator.clipboard.write([new ClipboardItem({'image/png':new Blob([bytes],{type:'image/png'})})]);
  },two);
  const zone=p.locator('#simSipsCapture');
  let pasteOpenedPicker=false;
  p.on('filechooser',()=>{pasteOpenedPicker=true;});
  await p.locator('#simuladorNav').focus();
  await zone.hover();
  await clipboardImage();
  await p.keyboard.press('Control+v');
  assert.notEqual(await p.textContent("#simSipsStatus"),"", "native paste must reach the hovered capture reader");
  await apply.waitFor({state:'visible',timeout:15000});
  assert.equal(await p.evaluate(()=>document.activeElement.id),'simuladorNav');
  assert.equal(pasteOpenedPicker,false,'hover-only paste must not open the file chooser');
  await apply.click();

  await p.locator('#simSipsP1').focus();
  await zone.hover();
  assert.equal(await paste('#simSipsP1',null),true,'hover must not intercept ordinary text');
  await clipboardImage();
  await p.keyboard.press('Control+v');
  assert.notEqual(await p.textContent("#simSipsStatus"),"", "native paste must reach the hovered capture reader");
  await apply.waitFor({state:'visible',timeout:15000});
  assert.equal(await p.evaluate(()=>document.activeElement.id),'simSipsP1');
  assert.equal(await sum(),'6912');
  assert.equal(pasteOpenedPicker,false);
  for(const width of [1440,390,320]){
   await p.setViewportSize({width,height:900});
   assert.equal(await p.locator('#simSipsSection').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  }
  assert.ok(requests.length>0&&requests.every(x=>known.has(x)));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS local SEA OCR via file input, drag and native hover paste; no file dialog, no image network, responsive.');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
