/* Simulator PDF workflow: local common parsers -> portable adapter -> explicit review.
   No OCR, cloud upload, invoice writes, or implicit zeroes. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const allowed=()=>['admin','staff'].includes(window.ibtCurrentProfile?.role) &&
   window.ibtCurrentProfile?.active!==false;
 let epoch=0,review=null,dropRead=null;
 const stamp=()=>JSON.stringify([...( $('simPdf')?.files||[])].map(f=>[f.name,f.size,f.lastModified]));
 const context=()=>JSON.stringify(window.IBTSimulator?.context?.()||null);
 const status=t=>{if($('simPdfReviewStatus'))$('simPdfReviewStatus').textContent=t;if(window.IBTSimulator?.isCompact?.())window.dispatchEvent(new CustomEvent('ibt-simulator-document-status',{detail:{message:t}}));};
 function fileError(files){
   if(!files.length)return 'Selecciona uno o varios PDF.';
   if(files.length>12 || files.some(f=>!f.name.toLowerCase().endsWith('.pdf')||f.size<1||f.size>15*1024*1024) ||
     files.reduce((total,f)=>total+f.size,0)>45*1024*1024)
     return 'Selecciona como máximo 12 PDF, hasta 15 MB cada uno y 45 MB en total. No se ha cargado la selección.';
   return '';
 }
 function bindDrop(){
   const zone=$('simPdfDrop'),root=$('simulatorMount');
   if(!zone||!root)return;
   const expand=()=>{const details=$('simPdf')?.closest('details');if(details)details.open=true;};
   zone.onclick=()=>{if(allowed()){expand();$('simPdf')?.click();}};
   zone.onkeydown=event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();zone.click();}};
   const filesEvent=event=>Array.from(event.dataTransfer?.types||[]).includes('Files');
   root.ondragenter=root.ondragover=event=>{
     if(!allowed()||!filesEvent(event))return;
     event.preventDefault();event.stopPropagation();
     event.dataTransfer.dropEffect='copy';zone.classList.add('drag');
   };
   root.ondragleave=event=>{if(!root.contains(event.relatedTarget))zone.classList.remove('drag');};
   root.ondrop=event=>{
     if(!filesEvent(event))return;
     event.preventDefault();event.stopPropagation();zone.classList.remove('drag');
     if(!allowed())return;
     expand();
     const files=Array.from(event.dataTransfer.files||[]),error=fileError(files);
     if(error){status(error);return;}
     // Use the same input/change/review pipeline as the file picker. A drop
     // starts local parsing, never applies data or writes to master/history.
     try{
       const transfer=new DataTransfer();files.forEach(file=>transfer.items.add(file));
       $('simPdf').files=transfer.files;
       $('simPdf').dispatchEvent(new Event('change',{bubbles:true}));
       if($('simPdfRead').disabled)dropRead={files:stamp(),context:context()};
       else void readFiles();
     }catch(error){status('No se pudo cargar el arrastre. Usa el selector de archivos.');}
   };
 }
 function mount(){
   if(!allowed()||$('simPdfRead')||!$('simPdfStatus'))return;
   const box=document.createElement('section');
   box.id='simPdfReviewPanel';
   box.innerHTML='<div class="sim-actions"><button type="button" class="secondary" id="simPdfRead">Leer facturas PDF localmente</button>'
    +'<button type="button" class="primary" id="simPdfApply" disabled>Aplicar datos revisados</button></div>'
    +'<p id="simPdfReviewStatus" role="status" aria-live="polite">Los PDF se leen en el navegador con los parsers comunes, sin OCR ni subida.</p>'
    +'<div id="simPdfReviewList"></div>';
   $('simPdfStatus').after(box);
   $('simPdfRead').addEventListener('click',()=>void readFiles());
   $('simPdfApply').addEventListener('click',apply);
   bindDrop();
 }
 function clear({notify=false}={}){
   epoch++;
   review=null;dropRead=null;
   if($('simPdfApply'))$('simPdfApply').disabled=true;
   if($('simPdfReviewList'))$('simPdfReviewList').replaceChildren();
   if(notify)status('PDF pendientes de lectura y revisión. Sin cambios en facturas ni histórico.');
   else status('');
 }
 function render(result){
   const list=$('simPdfReviewList');
   if(!list)return;
   list.replaceChildren();
   const note=document.createElement('p');
   note.textContent=result.ok
      ? 'Facturas compatibles: '+result.sources.length+
        ' · CUPS '+result.draft.cups+' · Tarifa '+result.draft.access+
        ' · '+result.draft.days+' días · periodo '+result.draft.from+' a '+result.draft.to+
        '. Los datos se aplicarán solo al pulsar el botón.'
      : 'Lectura no aplicable. Revisa las incidencias indicadas.';
   list.append(note);
   for(const source of result.sources){
     const p=document.createElement('p');
     p.textContent=source.file+' · '+source.invoiceNumber+' · '+source.from+
       ' a '+source.to+' · parser '+source.parser+
       ' '+source.parserRevision;
     list.append(p);
   }
   for(const issue of result.issues){
     const p=document.createElement('p');p.className='status review';
     p.textContent='Pendiente: '+issue;list.append(p);
   }
   if(!result.draft)return;
   const t=document.createElement('table');
   t.className='sim-table';
   const head=document.createElement('thead');
   head.innerHTML='<tr><th>Término</th><th>Periodo</th><th>Cantidad</th><th>Coste actual (€)</th></tr>';
   const tbody=document.createElement('tbody');
   for(const kind of ['power','energy']){
     result.draft[kind].forEach((value,i)=>{
       const tr=document.createElement('tr');
       for(const entry of [kind==='power'?'Potencia kW':'Energía kWh','P'+(i+1),
         value.quantity===null?'Pendiente':String(value.quantity),
         value.currentCost===null?'Pendiente':String(value.currentCost)]){
         const cell=document.createElement('td');cell.textContent=entry;tr.append(cell);
       }
       tbody.append(tr);
     });
   }
   t.append(head,tbody);
   const wrap=document.createElement('div');
   wrap.className='table-wrap';wrap.append(t);list.append(wrap);
 }
 async function readFiles(){
   if(!allowed())return;
   mount();
   const readButton=$('simPdfRead');
   if(!readButton || readButton.disabled)return;
   clear();
   const token=epoch,files=[...($('simPdf')?.files||[])],fileStamp=stamp(),ctxStamp=context();
   const error=fileError(files);
   if(error){status(error);return;}
   const reader=window.IBTInvoiceReader,adapter=window.EBTSimulatorInvoiceAdapter;
   if(!reader?.readOnly||!adapter?.aggregate){
     status('El lector común de facturas no está disponible. No se ha aplicado ningún dato.');return;
   }
   $('simPdfRead').disabled=true;
   status('Leyendo '+files.length+' PDF en este navegador…');
   try{
     const rows=[];
     for(const file of files){
       const parsed=await reader.readOnly(file);
       if(token!==epoch||!allowed()||ctxStamp!==context()||fileStamp!==stamp())return;
       rows.push(parsed);
     }
     const current=window.IBTSimulator.context();
     const result=adapter.aggregate(rows,{
       expectedCups:current.cups||'',
       expectedTariff:current.tariff||''
     });
     if(token!==epoch||!allowed())return;
     if(result.ok){
       const singles=rows.map((row,i)=>adapter.fromParser(row,i)).filter(row=>row.ok).sort((a,b)=>Date.parse(b.end)-Date.parse(a.end)||b.startMs-a.startMs);
       const last=singles[0];
       if(last)result.draft.comparisonInvoice={validationState:'reviewed',cups:last.cups,access:last.access,number:last.invoice,
         from:last.start,to:last.end,days:last.days,power:last.power,energy:last.energy};
     }
     render(result);
     review=result.ok?{draft:result.draft,fileStamp,ctxStamp}:null;
     $('simPdfApply').disabled=!review;
     status(result.ok
       ?result.draft.complete
         ?'Lectura compatible. Comprueba los importes y confirma para precargar el simulador.'
         :'Lectura parcial compatible. Algunos periodos siguen pendientes: revisa y completa antes de calcular.'
       :'Lectura bloqueada por incidencias. Ningún importe se ha precargado.');
     if(window.IBTSimulator?.isCompact?.()){
       if(result.ok&&result.draft.complete)apply();
       window.dispatchEvent(new CustomEvent('ibt-simulator-document-read',{detail:{ok:result.ok,complete:!!result.draft?.complete}}));
     }
   }catch(error){
     if(token===epoch){
       review=null;
       status('No se pudo interpretar el PDF de forma fiable: '+(error?.message||'error de lectura')+
         '. Usa otra factura o completa los datos manualmente.');
     }
   }finally{
     // Selection changes invalidate the result, not this button's completion.
     if($('simPdfRead')===readButton)readButton.disabled=false;
     const pending=dropRead;dropRead=null;
     if(pending && allowed() && pending.files===stamp() && pending.context===context())void readFiles();
   }
 }
 function apply(){
   if(!allowed()||!review||!window.IBTSimulator?.applyPdfDraft)return;
   if(review.fileStamp!==stamp()||review.ctxStamp!==context()){
     clear({notify:true});
     status('La selección o el CUPS ha cambiado. Vuelve a leer antes de aplicar.');
     return;
   }
   const result=window.IBTSimulator.applyPdfDraft(review.draft);
   if(!result?.ok){status('Precarga rechazada: '+(result?.reason||'inconsistencia'));return;}
   $('simPdfApply').disabled=true;
   if(window.IBTSimulator?.isCompact?.()){window.dispatchEvent(new Event('ibt-simulator-document-applied'));return;}
   status(result.complete
     ?'Datos revisados y aplicados al formulario. Confirma los FEE y calcula cuando corresponda.'
     :'Datos disponibles aplicados. Los periodos sin lectura/coste siguen vacíos y el cálculo se bloqueará hasta completarlos.');
 }
 window.IBTSimulatorPdf=Object.freeze({readFiles,apply,clear,readSelection:()=>{if($('simPdfRead')?.disabled){dropRead={files:stamp(),context:context()};return Promise.resolve(false);}return readFiles();}});
 document.addEventListener('change',event=>{
   if(event.target?.id==='simPdf'){mount();clear({notify:true});}
 });
 window.addEventListener('ibt-simulator-context-changed',()=>clear());
 window.addEventListener('ibt-role-changed',()=>{
   clear();
   if(allowed())mount();
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});
 else mount();
})();
