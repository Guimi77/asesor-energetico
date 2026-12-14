/* Compact presentation adapter. Reuses the existing engine, parsers and exports.
   Technical state remains in the underlying adapter, never a second calculator. */
(function(root){
 'use strict';
 const $=id=>document.getElementById(id);
 const allowed=()=>['admin','staff'].includes(root.ibtCurrentProfile?.role)&&root.ibtCurrentProfile?.active!==false;
 let mounted=null,fileEpoch=0;
 function setStatus(message){const el=$('simCompactStatus');if(el&&el.textContent!==message)el.textContent=message;}
 function closeDialogs(){for(const id of ['simCompactPdfDialog','simCompactSipsDialog'])if($(id)?.open)$(id).close();}
 function summary(){
   if(!allowed()||!$('simCompactStatus'))return;
   try{const c=root.IBTSimulator.reportContext(),inv=c.lastInvoice;
     const parts=[];
     if(inv)parts.push('Factura '+inv.number+' | '+inv.days+' días');
     else parts.push($('simBasis').value==='annual'?'Consumo en kWh/año. Completa la tabla o arrastra una factura.':'Completa los datos de la tabla.');
     if(c.annual)parts.push('Consumo anual: '+c.annual.total.toLocaleString('es-ES')+' kWh');
     if(inv&&!c.annual)parts.push('Sin consumo anual: se compara solo esta factura.');
     const annualAvailable=!!root.EBTSimulatorCore.annualEvidence(c.quote.input);
     for(const option of $('simCostView').options)if(option.value!=='period')option.disabled=!annualAvailable;
     $('simCopy').title=$('simCopy').disabled?'Completa los datos de las tablas para copiar.':'Copiar los precios y márgenes actuales';
     setStatus(parts.join(' | '));
   }catch{/* An in-flight read owns the status until it completes. */}
 }
 function hide(node,host){if(node&&node!==host)host.append(node);}
 function dialog(id,title){
   const d=document.createElement('dialog');d.id=id;d.className='sim-compact-dialog';
   const head=document.createElement('div');head.className='sim-dialog-heading';
   const h=document.createElement('h3');h.textContent=title;h.id=id+'Title';d.setAttribute('aria-labelledby',h.id);
   const close=document.createElement('button');close.type='button';close.className='secondary';close.textContent='Cerrar';close.onclick=()=>d.close();
   head.append(h,close);d.append(head);return d;
 }
 function showSips(file){
   root.IBTSimulator.attachImage(file);
   const d=$('simCompactSipsDialog');if(!d)return;
   const c=root.IBTSimulator.context();
   if(c.cups)$('simSipsCups').value=c.cups;
   $('simSipsAccess').value=c.tariff||$('simAccess').value;
   sipsPeriods();closeDialogs();d.showModal();
   setStatus('Captura SIPS recibida. Aún no se han aplicado sus consumos.');
 }
 function sipsPeriods(){
   const n=root.EBTSimulatorCore.periods[$('simSipsAccess')?.value]?.[1]||6;
   for(let i=1;i<=6;i++){
     const el=$('simSipsP'+i);if(!el)continue;
     el.closest('label').hidden=i>n;
     if(i>n)el.value='';
   }
 }
 async function acceptFiles(files){
   if(!allowed())return;
   const batch=Array.from(files||[]),token=++fileEpoch;
   const pdf=batch.filter(f=>/\.pdf$/i.test(f.name)),images=batch.filter(f=>/^image\/(png|jpeg|webp)$/.test(f.type)),texts=batch.filter(f=>/\.txt$/i.test(f.name));
   if(!batch.length)return;
   if(pdf.length+images.length+texts.length!==batch.length||images.length>1||texts.length>1||pdf.length>12||batch.some(f=>!f.size||f.size>15*1024*1024)||batch.reduce((s,f)=>s+f.size,0)>45*1024*1024){
     setStatus('Admite facturas PDF y una captura SIPS PNG, JPG o WEBP (o su texto). Revisa el tipo y tamaño de archivo.');return;
   }
   try{
     if(pdf.length){
       setStatus('Leyendo facturas en este navegador...');
       const dt=new DataTransfer();pdf.forEach(f=>dt.items.add(f));$('simPdf').files=dt.files;
       $('simPdf').dispatchEvent(new Event('change',{bubbles:true}));
       await root.IBTSimulatorPdf.readSelection();
       if(token!==fileEpoch||!allowed())return;
     }
     if((images.length||texts.length)&&($('simPdfRead')?.disabled||$('simCompactPdfDialog')?.open)){setStatus('Primero termina la lectura o revisa la factura. La captura SIPS no se ha aplicado; puedes arrastrarla despu\u00e9s.');return;}
     if(images.length){if(images[0].size>8*1024*1024){setStatus('La captura supera 8 MB. No se ha aplicado.');return;}showSips(images[0]);return;}
     if(texts.length){
       const content=await texts[0].text();if(token!==fileEpoch||!allowed())return;
       $('simSipsRaw').value=content;root.IBTSimulatorDocuments.parseText();sipsPeriods();
       closeDialogs();$('simCompactSipsDialog').showModal();return;
     }
   }catch(error){if(token===fileEpoch&&allowed())setStatus(error.message||'No se pudo leer el documento.');}
   finally{if($('simUnifiedFiles'))$('simUnifiedFiles').value='';}
 }
 function bindDrop(){
   const mount=$('simulatorMount'),zone=$('simPdfDrop');if(!mount||!zone)return;
   zone.onclick=()=>{if(allowed())$('simUnifiedFiles').click();};
   zone.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();zone.click();}};
   const isFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
   mount.ondragenter=mount.ondragover=e=>{if(!allowed()||!isFiles(e))return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';zone.classList.add('drag');};
   mount.ondragleave=e=>{if(!mount.contains(e.relatedTarget))zone.classList.remove('drag');};
   mount.ondrop=e=>{if(!isFiles(e))return;e.preventDefault();e.stopPropagation();zone.classList.remove('drag');if(allowed())void acceptFiles(e.dataTransfer.files);};
   mount.onpaste=e=>{const items=Array.from(e.clipboardData?.items||[]).filter(i=>i.kind==='file');if(items.length){e.preventDefault();void acceptFiles(items.map(i=>i.getAsFile()).filter(Boolean));}};
 }
 function install(){
   const mount=$('simulatorMount');if(!allowed()||!mount||!$('simRows')||!root.IBTSimulatorPdf)return;
   if(mounted===mount&&mount.dataset.compact==='true'&&$('simUnifiedFiles')){bindDrop();return;}
   mounted=mount;mount.dataset.compact='true';
   const state=document.createElement('div');state.id='simCompactState';state.hidden=true;state.inert=true;mount.append(state);
   root.IBTSimulator.compactRefresh({initial:true});
   const actions=$('simCopy').closest('.sim-actions');actions.classList.add('sim-compact-actions');actions.id='simCompactActions';
   // No calculate button: live preview validates all fields before enabling copy.
   $('simCalculate')?.remove();
   for(const id of ['simSave','simSaved','simDraftDownload','simSavedList'])hide($(id),state);
   for(const cls of ['sim-proposal-start','sim-working-prices','sim-quote-highlights','sim-context'])hide(mount.querySelector('.'+cls),state);
   const zone=$('simPdfDrop'),bar=zone.parentElement;
   const entry=document.createElement('div');entry.className='sim-compact-entry';
   const input=document.createElement('input');input.type='file';input.multiple=true;input.id='simUnifiedFiles';input.accept='.pdf,image/png,image/jpeg,image/webp,text/plain,.txt';input.hidden=true;
   zone.innerHTML='<strong>Arrastra facturas o captura SIPS</strong><span>o pulsa para elegir</span>';zone.setAttribute('aria-controls','simUnifiedFiles');zone.setAttribute('aria-label','Cargar facturas PDF o captura SIPS');
   entry.append(zone,input);bar.before(entry);hide(bar,state);input.onchange=()=>void acceptFiles(input.files);
   const status=document.createElement('p');status.id='simCompactStatus';status.className='sim-note';status.setAttribute('role','status');status.setAttribute('aria-live','polite');entry.after(status);
   const pdfDialog=dialog('simCompactPdfDialog','Revisar factura');
   hide($('simPdfReviewStatus'),pdfDialog);hide($('simPdfReviewList'),pdfDialog);hide($('simPdfApply'),pdfDialog);mount.append(pdfDialog);
   pdfDialog.addEventListener('close',()=>{if($('simPdf')){$('simPdf').value='';$('simPdf').dispatchEvent(new Event('change',{bubbles:true}));summary();}});
   const sipsDialog=dialog('simCompactSipsDialog','Consumo anual SIPS');
   const note=document.createElement('p');note.className='sim-note';note.textContent='La captura no se lee automáticamente todavía. Completa solo los valores legibles o pega el texto de WOLF. No se envía la imagen.';sipsDialog.append(note);
   hide($('simScreenshotPreview'),sipsDialog);
   const paste=$('simSipsRaw')?.closest('details');hide(paste,sipsDialog);hide($('simSipsFields'),sipsDialog);
   for(const id of ['simSipsReading','simSipsFrom','simSipsTo'])hide($(id)?.closest('label'),state);
   for(const id of ['simSipsAnnual','simClientReviewed'])$(id)?.closest('label')?.remove();
   const apply=$('simSipsApply');apply.textContent='Usar consumo anual';apply.onclick=()=>root.IBTSimulatorDocuments.apply(true);
   hide(apply,sipsDialog);hide($('simSipsStatus'),sipsDialog);mount.append(sipsDialog);
   $('simSipsAccess').addEventListener('change',sipsPeriods);
   hide($('simComparePdf'),actions);hide($('simPricesPdf'),actions);
   $('simComparePdf').textContent='Comparativa PDF';$('simPricesPdf').textContent='Oferta PDF';
   hide($('simClientDocStatus'),actions);
   for(const node of [...mount.querySelectorAll('.sim-client-tools,.sim-document-tools')])hide(node,state);
   for(const id of ['simLookupStatus','simValidationStatus','simMessage','simFeeHint','simModeHelp'])hide($(id),state);
   const contract=$('simMode').querySelector('[value="contract"]');if(contract)contract.hidden=true;
   $('simMode').addEventListener('change',()=>{root.IBTSimulator.compactRefresh();summary();});
   for(const id of ['simAccess','simOffer'])$(id).addEventListener('change',()=>root.IBTSimulator.compactRefresh());
   mount.addEventListener('input',event=>{
     if(event.target.closest('#simRows')){summary();if(!document.querySelector('#simCompactActions button[disabled][id$=Pdf]'))$('simClientDocStatus').textContent='';}
   });
   for(const p of mount.querySelectorAll(':scope > p.sim-note'))if(p.textContent.startsWith('Los originales'))p.textContent='Costes antes de impuestos, alquiler y servicios. Media mensual = anual / 12.';
   bindDrop();summary();
 }
 root.addEventListener('ibt-simulator-mounted',()=>queueMicrotask(install));
 root.addEventListener('ibt-role-changed',()=>{fileEpoch++;closeDialogs();queueMicrotask(install);});
 root.addEventListener('ibt-simulator-context-changed',()=>{fileEpoch++;closeDialogs();queueMicrotask(()=>{if(allowed()){root.IBTSimulator.compactRefresh();summary();}});});
 root.addEventListener('ibt-sea-tariffs-changed',()=>{if(allowed()&&$('simUnifiedFiles'))root.IBTSimulator.compactRefresh();});
 root.addEventListener('ibt-simulator-evidence-changed',()=>{if(allowed()&&$('simUnifiedFiles')){root.IBTSimulator.compactRefresh();summary();}});
 root.addEventListener('ibt-sips-applied',()=>{closeDialogs();root.IBTSimulator.compactRefresh();summary();});
 root.addEventListener('ibt-simulator-document-status',e=>{if($('simUnifiedFiles')&&allowed())setStatus(e.detail.message);});
 root.addEventListener('ibt-simulator-document-applied',()=>{closeDialogs();summary();});
 root.addEventListener('ibt-simulator-document-read',e=>{
   if(!allowed()||!$('simUnifiedFiles'))return;
   if(e.detail.ok&&e.detail.complete){summary();return;}
   setStatus('La lectura requiere revisión. No se han aplicado datos incompletos.');
   closeDialogs();$('simCompactPdfDialog').showModal();
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>queueMicrotask(install),{once:true});else install();
})(globalThis);
