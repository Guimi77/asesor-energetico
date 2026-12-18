/* Only this isolated frame handles screenshot bytes; the app CSP is unchanged. */
(function(root){
'use strict';
const framePath='simulator-sips-ocr-frame.html?v=3bd4ea715c9f';
function read(file,{signal,enhanced=false}={}){
 if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024)
   return Promise.reject(Error('Carga una captura PNG, JPG o WebP de hasta 8 MB.'));
 if(signal?.aborted)return Promise.reject(signal.reason);
 return new Promise((resolve,reject)=>{
   const frame=document.createElement('iframe'),id=crypto.randomUUID();
   frame.hidden=true;frame.title='Lector local SIPS';frame.setAttribute('sandbox','allow-scripts');
   frame.setAttribute('referrerpolicy','no-referrer');
   const stop=setTimeout(()=>finish(null,Error('El lector tardó demasiado. Vuelve a probar con el cuadro recortado.')),43000);
   const abort=()=>finish(null,signal.reason);
   const message=event=>{
     if(event.source!==frame.contentWindow||event.origin!=='null'||event.data?.kind!=='sips-ocr-result'||event.data?.id!==id)return;
     const {result,error}=event.data;
     if(error||!result||typeof result.text!=='string')finish(null,Error(error||'No se pudo leer la captura.'));
     else finish(result);
   };
   function finish(result,error){
     clearTimeout(stop);root.removeEventListener('message',message);
     signal?.removeEventListener('abort',abort);frame.remove();
     if(error)reject(error);else resolve(result);
   }
   root.addEventListener('message',message);
   signal?.addEventListener('abort',abort,{once:true});
   frame.onload=()=>frame.contentWindow?.postMessage({kind:'sips-ocr-read',id,file,enhanced},'*');
   frame.onerror=()=>finish(null,Error('No se pudo iniciar el lector local de capturas.'));
   frame.src=framePath;document.body.append(frame);
 });
}
root.EBTSipsImage=Object.freeze({read});
})(globalThis);
