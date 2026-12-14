/* On-demand local OCR. Only public engine/language assets are downloaded; image bytes stay in a worker. */
(function(root){
'use strict';
const SCRIPT='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let loading;
async function engine(){
 if(root.Tesseract?.createWorker)return root.Tesseract;
 if(!loading)loading=new Promise((resolve,reject)=>{
   const s=document.createElement('script');s.src=SCRIPT;s.crossOrigin='anonymous';s.referrerPolicy='no-referrer';
   const timer=setTimeout(()=>{s.remove();reject(Error('No se pudo cargar el lector local. Puedes pegar el texto o transcribirlo.'));},20000);
   s.onload=()=>{clearTimeout(timer);root.Tesseract?.createWorker?resolve(root.Tesseract):reject(Error('Lector local no disponible.'));};
   s.onerror=()=>{clearTimeout(timer);s.remove();reject(Error('No se pudo descargar el motor OCR.'));};document.head.append(s);
 }).catch(e=>{loading=null;throw e;});
 return loading;
}
async function read(file,{signal,onProgress=()=>{}}={}){
 if(!(file instanceof Blob)||!/^image\/(?:png|jpeg|webp)$/.test(file.type)||file.size>8*1024*1024)throw Error('Usa una captura PNG, JPEG o WEBP de hasta 8 MB.');
 let worker=null,bitmap=null,aborted=false;
 const cancel=()=>{aborted=true;if(worker)void worker.terminate();};
 signal?.addEventListener('abort',cancel,{once:true});
 const current=()=>{if(aborted||signal?.aborted)throw Error('Lectura cancelada.');};
 const timer=setTimeout(cancel,60000);
 try{
   current();bitmap=await createImageBitmap(file);current();
   if(bitmap.width*bitmap.height>16000000)throw Error('La captura supera 16 megap\u00edxeles.');
   const scale=Math.min(3,4800/bitmap.width,Math.sqrt(12000000/(bitmap.width*bitmap.height))),canvas=document.createElement('canvas');
   canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
   const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const t=await engine();current();
   worker=await t.createWorker('eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',langPath:'https://tessdata.projectnaptha.com/4.0.0',logger:m=>{if(!aborted)onProgress(m.progress||0);},cacheMethod:'none'});
   current();await worker.setParameters({tessedit_pageseg_mode:'11',preserve_interword_spaces:'1'});
   const result=await worker.recognize(canvas);current();return {text:result.data.text,words:result.data.words};
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);bitmap?.close();if(worker)try{await worker.terminate();}catch{}}
}
root.EBTSipsOcr=Object.freeze({read});
})(globalThis);
