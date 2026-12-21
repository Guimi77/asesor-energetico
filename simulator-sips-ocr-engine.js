/* SIPS screenshot OCR: only pinned public OCR assets are downloaded.
   Images and recognized text stay in this browser session. */
(function(root){
'use strict';
const assets={
 api:['https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js','sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F'],
 worker:['https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js','sha384-zxn+VqofFzXpH99dUb3fa4ywoSBQJPy6/6oEaJHPlblZXr53a0g1Jl6720vgSzB7'],
 core:['https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-lstm.wasm.js','sha384-EKWY5JDwphQoyxhvYU7eaCcyQ0EdV6fZK3L2vzfZcv2ichRdNd6pSnyWPNv6fMuR'],
 eng:['https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz','sha384-JI+fraGAoc5GBGIliuqzHRnP1nJyrukg5ggNSBv/TO+YOVj+6Te6XXQOx7ia10xq']
};
let api=null;
function workerAsset(key,signal){
 const [url,integrity]=assets[key];
 return fetch(url,{integrity,mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal}).then(response=>{
   if(!response.ok)throw Error('No se pudo cargar el lector local de capturas.');
   return response.arrayBuffer();
 });
}
async function loadApi(signal){
 if(api)return api;
 const bytes=await workerAsset('api',signal);
 signal.throwIfAborted();
 const url=URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
 const tag=document.createElement('script');
 try{
   await new Promise((resolve,reject)=>{
     tag.onload=resolve;tag.onerror=()=>reject(Error('No se pudo iniciar el lector de capturas.'));
     tag.src=url;document.head.append(tag);
   });
   if(typeof root.Tesseract?.createWorker!=='function')throw Error('El lector de capturas no está disponible.');
   api=root.Tesseract;
   return api;
 }finally{tag.remove();URL.revokeObjectURL(url);}
}
async function decode(file,signal,enhanced){
 if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024)
   throw Error('Carga una captura PNG, JPG o WebP de hasta 8 MB.');
 const bitmap=await createImageBitmap(file);
 try{
   signal.throwIfAborted();
   if(bitmap.width<90||bitmap.height<70||bitmap.width*bitmap.height>16000000)
     throw Error('Recorta la captura para que se vea el cuadro de consumos.');
   const scale=Math.min(enhanced?Math.max(1,900/bitmap.width):bitmap.width<300?3:bitmap.width<800?2:1,2400/Math.max(bitmap.width,bitmap.height));
   const width=Math.round(bitmap.width*scale),height=Math.round(bitmap.height*scale),pad=16;
   const canvas=document.createElement('canvas');canvas.width=width+2*pad;canvas.height=height+2*pad;
   const ctx=canvas.getContext('2d',{alpha:false});
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(bitmap,pad,pad,width,height);
   // Remove pale grid lines and shaded cells without losing dark text.
   const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
   const p=pixels.data;
   for(let i=0;i<p.length;i+=4){
     const shade=.2126*p[i]+.7152*p[i+1]+.0722*p[i+2];
     const ink=enhanced?(shade<178?0:255):shade>164?255:shade;
     p[i]=p[i+1]=p[i+2]=ink;
   }
   ctx.putImageData(pixels,0,0);
   return canvas;
 }finally{bitmap.close();}
}
async function read(file,{signal:externalSignal,enhanced=false}={}){
 const controller=new AbortController(),signal=controller.signal;
 const relay=()=>controller.abort(externalSignal.reason);
 if(externalSignal?.aborted)relay();
 else externalSignal?.addEventListener('abort',relay,{once:true});
 const stop=setTimeout(()=>controller.abort(Error('El lector tardó demasiado. Vuelve a probar con el cuadro recortado.')),40000);
 let worker,workerUrl,coreUrl,languageUrl;
 const cancel=()=>{if(worker)void worker.terminate();};
 const aborted=new Promise((_,reject)=>{
   if(signal.aborted)reject(signal.reason);
   else signal.addEventListener('abort',()=>{cancel();reject(signal.reason);},{once:true});
 });
 let canvas;
 try{
   return await Promise.race([aborted,(async()=>{
     canvas=await decode(file,signal,enhanced);
     // No File, image or extracted values are ever used in these requests.
     const [runtime,workerBytes,coreBytes,language]=await Promise.all([
       loadApi(signal),workerAsset('worker',signal),workerAsset('core',signal),workerAsset('eng',signal)
     ]);
     signal.throwIfAborted();
     const langPath='https://sips-reader.invalid/model';
     languageUrl=URL.createObjectURL(new Blob([language]));
     coreUrl=URL.createObjectURL(new Blob([coreBytes],{type:'text/javascript'}));
     // Serve the pinned language from memory and prohibit worker network fetches.
     const bootstrap='const sipsFetch=self.fetch.bind(self);self.fetch=(input,options)=>{'+
       'const url=String(typeof input==="string"?input:(input.url??input));'+
       'if(url==='+JSON.stringify(langPath+'/eng.traineddata.gz')+')return sipsFetch('+JSON.stringify(languageUrl)+');'+
       'if(/^(?:blob|data):/.test(url))return sipsFetch(input,options);'+
       'return Promise.reject(new Error("External OCR request blocked"));};\n';
     workerUrl=URL.createObjectURL(new Blob([bootstrap,workerBytes],{type:'text/javascript'}));
     worker=await runtime.createWorker('eng',1,{
       workerPath:workerUrl,workerBlobURL:false,corePath:coreUrl+'#core.js',langPath,cacheMethod:'none',
       errorHandler:()=>controller.abort(Error('El lector no pudo reconocer la captura.'))
     });
     if(signal.aborted){await worker.terminate();throw signal.reason;}
     await worker.setParameters({tessedit_pageseg_mode:enhanced?11:6,preserve_interword_spaces:'1'});
     const {data}=await worker.recognize(canvas);
     return {text:data.text,words:data.words};
   })()]);
 }finally{
   clearTimeout(stop);externalSignal?.removeEventListener('abort',relay);
   if(worker)await worker.terminate().catch(()=>{});
   if(workerUrl)URL.revokeObjectURL(workerUrl);
   if(coreUrl)URL.revokeObjectURL(coreUrl);
   if(languageUrl)URL.revokeObjectURL(languageUrl);
   if(canvas)canvas.width=canvas.height=0;
 }
}
root.EBTSipsImage=Object.freeze({read});
})(globalThis);

// This script runs only in the inert, sandboxed OCR frame.
if(window.parent!==window){
 let started=false;
 window.addEventListener('message',async event=>{
   if(started||event.source!==window.parent||event.origin!==location.origin||event.data?.kind!=='sips-ocr-read'||
     typeof event.data?.id!=='string')return;
   started=true;
   const {id,file,enhanced}=event.data;
   try{
     const result=await EBTSipsImage.read(file,{enhanced:enhanced===true});
     window.parent.postMessage({kind:'sips-ocr-result',id,result},event.origin);
   }catch(error){
     window.parent.postMessage({kind:'sips-ocr-result',id,error:String(error.message||error)},event.origin);
   }
 });
}
