/* Simulator PDFs use the local common parser. Only accepted drafts are sent
   to the shared historical validation and archival workflow. No local OCR. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const allowed=()=>['admin','staff'].includes(window.ibtCurrentProfile?.role) &&
   window.ibtCurrentProfile?.active!==false;
 let epoch=0,review=null,dropRead=null;
 const historyPendingByButton=new WeakMap();
 const stamp=()=>JSON.stringify([...( $('simPdf')?.files||[])].map(f=>[f.name,f.size,f.lastModified]));
 const context=()=>JSON.stringify(window.IBTSimulator?.context?.()||null);
 const status=t=>{if($('simPdfReviewStatus'))$('simPdfReviewStatus').textContent=t};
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
     // starts with local parsing; history uses only the validated result.
     try{
       const transfer=new DataTransfer();files.forEach(file=>transfer.items.add(file));
       $('simPdf').files=transfer.files;
       $('simPdf').dispatchEvent(new Event('change',{bubbles:true}));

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
    +'<div id="simPdfReviewList"></div><ul id="simPdfHistoryResults" aria-live="polite" hidden></ul>';
   $('simPdfStatus').after(box);
   $('simPdfRead').addEventListener('click',()=>void readFiles());
   $('simPdfApply').addEventListener('click',apply);
   bindDrop();
 }
 function clear({notify=false}={}){
   epoch++;
   review=null;dropRead=null;
   if($('simPdfReviewPanel'))$('simPdfReviewPanel').querySelector('.sim-actions').hidden=false;
   if($('simPdfApply'))$('simPdfApply').disabled=true;
   if($('simPdfReviewList'))$('simPdfReviewList').replaceChildren();
   const history=$('simPdfHistoryResults');if(history){history.replaceChildren();history.hidden=true;}
   if(notify)status('PDF pendientes de lectura y revisión.');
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
   head.innerHTML='<tr><th>Término</th><th>Periodo</th><th>Cantidad</th><th>Precio unitario original</th><th>Coste actual (€)</th></tr>';
   const tbody=document.createElement('tbody');
   for(const kind of ['power','energy']){
     result.draft[kind].forEach((value,i)=>{
       const tr=document.createElement('tr');
       for(const entry of [kind==='power'?'Potencia kW':'Energía kWh','P'+(i+1),
         value.quantity===null?'Pendiente':String(value.quantity),
         value.currentPrice==null?'—':String(value.currentPrice),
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
         from:last.start,to:last.end,days:last.days,power:last.power,energy:last.energy,identity:last.identity};
     }
     render(result);
     review=result.ok?{draft:result.draft,fileStamp,ctxStamp,files,rows}:null;
     $('simPdfApply').disabled=!review;
     status(result.ok
       ?result.draft.complete
         ?'Lectura compatible. Comprueba los importes y confirma para precargar el simulador.'
         :'Lectura parcial compatible. Algunos periodos siguen pendientes: revisa y completa antes de calcular.'
       :'Lectura bloqueada por incidencias. Ningún importe se ha precargado.');
     if(result.ok&&result.draft.complete)apply();
   }catch(error){
     if(token===epoch){
       review=null;
       status('No se pudo interpretar el PDF de forma fiable: '+(error?.message||'error de lectura')+
         '. Usa otra factura o completa los datos manualmente.');
     }
   }finally{
     // Selection changes invalidate the result, not this button's completion.
     if($('simPdfRead')===readButton){
       readButton.disabled=false;
       const pending=dropRead;dropRead=null;
       if(pending && allowed() && pending.files===stamp() && pending.context===context())void readFiles();
     }
   }
 }
 function historyIngest(){
   if(window.XtraHistory?.ingestSimulator)return Promise.resolve(window.XtraHistory);
   return new Promise(resolve=>{
     const start=Date.now();
     const check=()=>{
       if(window.XtraHistory?.ingestSimulator||Date.now()-start>=5000)resolve(window.XtraHistory);
       else setTimeout(check,100);
     };
     check();
   });
 }
 function paintHistory(files,outcomes){
   const list=$('simPdfHistoryResults');if(!list)return;
   list.replaceChildren();list.hidden=false;
   for(const [i,file] of files.entries()){
     const row=document.createElement('li'),name=document.createElement('span'),state=document.createElement('span');
     const outcome=outcomes?.[i],saved=outcome?.kind==='inserted'||outcome?.kind==='updated';
     name.className='sim-pdf-filename';name.textContent=file.name;row.append(name);
     if(saved){
       const tick=document.createElement('span');
       tick.className='sim-pdf-history-saved';tick.textContent='✓';tick.setAttribute('aria-hidden','true');
       row.append(tick);
     }
     state.className='sim-pdf-history-state';
     if(saved)state.textContent=outcome.kind==='updated'?'Actualizada en Histórico':'Guardada en Histórico';
     else if(outcome?.mode==='existing_unchanged')state.textContent='Ya estaba en Histórico';
     else if(outcome?.kind==='duplicate')state.textContent='Sustituida: no guardada';
     else if(outcome?.kind==='error'||outcome?.kind==='unconfirmed')state.textContent='Guardado no confirmado';
     else if(outcome?.reason==='simulator_supply_not_found')state.textContent='No guardada: comprueba que el CUPS esté en Clientes';
     else if(outcome?.kind==='omitted')state.textContent='No guardada en Histórico';
     else state.textContent='Comprobando guardado en Histórico…';
     row.append(state);
     const archiveStatus={stored:'PDF original archivado',existing:'PDF original ya archivado',
       pending:'Archivo del PDF original pendiente de confirmar',error:'PDF original no archivado'}[outcome?.archive];
     if(archiveStatus){
       const note=document.createElement('small');note.textContent=archiveStatus;row.append(note);
     }
     list.append(row);
   }
 }
 async function saveToHistory({files,rows,fileStamp},token){
   const actor=window.ibtCurrentProfile?.id,appliedContext=context();
   const stillCurrent=()=>!!actor&&token===epoch&&allowed()&&window.ibtCurrentProfile?.id===actor&&stamp()===fileStamp&&context()===appliedContext;
   if(!stillCurrent())return;
   paintHistory(files);
   let outcomes;
   try{
     const history=await historyIngest();
     if(!stillCurrent())return;
     if(!history?.ingestSimulator)throw Error('Histórico no disponible');
     outcomes=await history.ingestSimulator(files,rows,{stillCurrent,supplyId:window.IBTSimulator.context().supplyId});
   }catch{
     outcomes=files.map(()=>({kind:'error'}));
   }
   if(stillCurrent())paintHistory(files,outcomes);
 }
 function apply(){
   if(!allowed()||!review||!window.IBTSimulator?.applyPdfDraft)return;
   if(review.fileStamp!==stamp()||review.ctxStamp!==context()){
     clear({notify:true});
     status('La selección o el CUPS ha cambiado. Vuelve a leer antes de aplicar.');
     return;
   }
   const accepted=review,draft=accepted.draft;
   const result=window.IBTSimulator.applyPdfDraft(draft);
   if(!result?.ok){status('Precarga rechazada: '+(result?.reason||'inconsistencia'));return;}
   const summary=draft.sourceInvoices?.map(x=>x.invoiceNumber).filter(Boolean).join(', ')||'PDF';
   review=null;
   $('simPdfApply').disabled=true;
   $('simPdfReviewList').replaceChildren();
   $('simPdfReviewPanel').querySelector('.sim-actions').hidden=true;
   status(result.complete
     ?'Factura '+summary+' · '+draft.from+' a '+draft.to+' · aplicada'
     :'Datos disponibles aplicados. Los periodos sin lectura/coste siguen vacíos y el cálculo se bloqueará hasta completarlos.');
   const reset=$('simReset');
   if(reset){
     historyPendingByButton.set(reset,(historyPendingByButton.get(reset)||0)+1);
     reset.disabled=true;
   }
   void saveToHistory(accepted,epoch).finally(()=>{
     if(!reset)return;
     const remaining=historyPendingByButton.get(reset)-1;
     historyPendingByButton.set(reset,remaining);
     if(reset.isConnected&&!remaining)reset.disabled=false;
   });
 }
 document.addEventListener('change',event=>{
   if(event.target?.id==='simPdf'){mount();clear({notify:true});if($('simPdf')?.files.length){if($('simPdfRead').disabled)dropRead={files:stamp(),context:context()};else void readFiles();}}
 });
 window.addEventListener('ibt-simulator-context-changed',()=>{clear();mount();});
 window.addEventListener('ibt-auth-session-ended',()=>clear());
 window.addEventListener('ibt-role-changed',()=>{
   clear();
   if(allowed())mount();
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});
 else mount();
})();
