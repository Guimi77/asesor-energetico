/* Session-scoped SIPS review and public documents. No database or image persistence. */
(function(root){
'use strict';
const $=id=>document.getElementById(id);
const allowed=()=>['admin','staff'].includes(root.ibtCurrentProfile?.role)&&root.ibtCurrentProfile?.active!==false;
const parser=()=>root.EBTSipsParser;
const ctx=options=>root.IBTSimulator.reportContext(options);
const session=()=>JSON.stringify([root.ibtCurrentProfile?.id,root.ibtCurrentProfile?.role,root.ibtCurrentProfile?.active]);
let epoch=0,rawText='',uiRevision=0,captureController=null,pendingCapture=null;
function status(s){if($('simSipsStatus'))$('simSipsStatus').textContent=s;}
function cancel(){epoch++;}
function clear(){cancel();clearCapture();rawText='';uiRevision++;if($('simSipsRaw'))$('simSipsRaw').value='';}
function scope(){let c;try{c=ctx();}catch{return session();}return session()+'|'+c.identity.cups+'|'+c.quote.input.access;}
function touch(){uiRevision++;}
function clearCapture(){
 captureController?.abort();captureController=null;pendingCapture=null;
 if($('simSipsApplyCapture'))$('simSipsApplyCapture').hidden=true;
 $('simSipsCapture')?.removeAttribute('aria-busy');
 status('');
}
function pasteCapture(event){
 const zone=$('simSipsCapture'),target=event.target;
 if(!allowed()||!zone||zone.hidden||!zone.getClientRects().length||event.defaultPrevented)return;
 // A native paste targets the focused element, not the mouse pointer.
 // Hover explicitly routes supported images here without moving focus.
 if(!zone.matches(':hover')){
   if(target?.isContentEditable||target?.closest?.('input,textarea,select,[role="textbox"]'))return;
   // Otherwise keep the keyboard path and the separate manual review unchanged.
   if(target!==document.body&&target!==document.documentElement&&
     !target?.closest?.('#simSipsSection'))return;
 }
 const clipboard=event.clipboardData;
 const isImage=file=>['image/png','image/jpeg','image/webp'].includes(file?.type);
 let files=[...(clipboard?.files??[])].filter(isImage);
 if(!files.length)files=[...(clipboard?.items??[])].filter(item=>item.kind==='file'&&isImage(item))
   .map(item=>item.getAsFile()).filter(Boolean);
 if(!files.length)return;
 event.preventDefault();event.stopPropagation();
 void readCapture(files);
}
function captureScope(){
 const access=$('simAccess')?.value;
 return {stamp:scope()+'|'+$('simSipsAccess')?.value,access,cups:root.IBTSimulator.context().cups};
}
async function readCapture(files){
 if(!allowed())return;
 clearCapture();
 if(files.length!==1){status('Selecciona una sola captura PNG, JPG o WebP.');return;}
 if(!root.EBTSipsImage?.read){status('Recarga la app para activar el lector de capturas.');return;}
 const expected=captureScope();
 if(!['2.0TD','3.0TD'].includes(expected.access)||$('simSipsAccess').value!==expected.access){
   status('Selecciona la misma tarifa 2.0TD o 3.0TD en el simulador y en consumos anuales.');return;
 }
 const controller=new AbortController();captureController=controller;
 $('simSipsCapture').setAttribute('aria-busy','true');
 status('Leyendo la captura en este navegador…');
 try{
   const stillCurrent=()=>!controller.signal.aborted&&allowed()&&expected.stamp===captureScope().stamp;
   const result=await root.EBTSipsImage.read(files[0],{signal:controller.signal});
   if(!stillCurrent())return;
   let data;
   try{data=parser().seaCapture(result,expected);}
   catch(error){
     if(error.code!=='SIPS_OCR_INCOMPLETE')throw error;
     status('Revisando la captura con más contraste…');
     const retry=await root.EBTSipsImage.read(files[0],{signal:controller.signal,enhanced:true});
     if(!stillCurrent())return;
     data=parser().seaCapture(retry,expected);
   }
   pendingCapture={data,stamp:expected.stamp};
   const show=n=>n.toLocaleString('es-ES',{maximumFractionDigits:6});
   status(data.energy.map((q,i)=>'P'+(i+1)+': '+show(q)).join(' · ')+' · Total: '+show(data.total)+' kWh. Confirma que son consumos anuales de este suministro.');
   $('simSipsApplyCapture').hidden=false;
 }catch(error){if(!controller.signal.aborted&&allowed()&&expected.stamp===captureScope().stamp)status(error.message||'No se pudo leer la captura.');}
 finally{
   if(captureController===controller){captureController=null;$('simSipsCapture')?.removeAttribute('aria-busy');}
 }
}
function applyCapture(){
 const read=pendingCapture;
 if(!allowed()||!read||read.stamp!==captureScope().stamp){clearCapture();return;}
 clearCapture();cancel();touch();
 const {data}=read;
 for(let i=0;i<6;i++)$('simSipsP'+(i+1)).value=i<data.energy.length?String(data.energy[i]).replace('.',','):'';
 $('simSipsTotal').value=String(data.total).replace('.',',');
 updateSipsTotal();
 root.IBTSimulator.setManualAnnual(data);
 status('Consumos anuales aplicados a la simulación. No se ha modificado la factura.');
}
function attachImage(){if(allowed())mount();}
function numeric(value){
 const s=String(value??'').trim();
 if(/^\d{1,3}(,\d{3})+\.\d{1,6}$/.test(s))return Number(s.replace(/,/g,''));
 if(/^\d+\.\d{1,6}$/.test(s)&&! /^\d{1,3}\.\d{3}$/.test(s))return Number(s);
 return parser().numeric(s);
}
function updateSipsTotal(){
 const access=$('simSipsAccess').value||$('simAccess').value;
 const n=root.EBTSimulatorCore.periods[access]?.[1]||6;
 $('simSipsFields').dataset.periods=String(n);
 $('simSipsCapture').hidden=!['2.0TD','3.0TD'].includes(access);
 for(let i=0;i<6;i++)$('simSipsP'+(i+1)).closest('label').hidden=i>=n;
 const energy=Array.from({length:n},(_,i)=>numeric($('simSipsP'+(i+1)).value));
 return {access,energy,total:energy.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)?Math.round(energy.reduce((a,b)=>a+b,0)*1e6)/1e6:null};
}
function applyManual(event){
 if(!allowed())return;
 clearCapture();cancel();touch();
 const data=updateSipsTotal();
 if(/^simSipsP[1-6]$/.test(event.target.id))$('simSipsTotal').value=data.total===null?'':String(data.total).replace('.',',');
 const total=numeric($('simSipsTotal').value);
 root.IBTSimulator.setManualAnnual({...data,total});
}
function refreshEvidence(){
 if(!allowed()||!$('simClientEvidence'))return;
 updateSipsTotal();
 try{const c=ctx(),a=c.annual,i=c.lastInvoice;
   $('simClientEvidence').textContent=(a?'Consumo anual disponible: '+a.total.toLocaleString('es-ES')+' kWh. ':'Consumo anual pendiente. ')+(i?'Factura de referencia: '+i.number+' ('+i.from+' a '+i.to+', '+i.days+' d\u00edas).':'Factura de referencia pendiente: se puede generar la oferta de precios sin ahorro.');
 }catch(e){$('simClientEvidence').textContent=e.message;}
}
function makeModel(kind){
 if(!allowed())throw Error('Acceso interno requerido.');
 const c=ctx({forExport:true,kind});
 return {model:root.EBTSimulatorClientReport.build({...c,kind,validUntil:kind==='alta_estimate'?'':$('simClientValidUntil').value}),c};
}
async function exportPdf(kind){
 if(!allowed())return;
 const alta=kind==='alta_estimate',statusId=alta?'simAltaPdfStatus':'simClientDocStatus';
 const button=$(alta?'simAltaPdf':kind==='invoice_comparison'?'simInvoiceComparisonPdf':kind==='prices'?'simPricesPdf':'simComparePdf');let token;
 try{
   const {model,c}=makeModel(kind),revision=c.revision,tariff=JSON.stringify(c.quote.tariff),ui=uiRevision,stamp=scope();token=++epoch;
   button.disabled=true;$(statusId).textContent='Preparando PDF del cliente...';
   const stillCurrent=()=>{
     if(!allowed()||token!==epoch||ui!==uiRevision||stamp!==scope())return false;
     try { const now=ctx({forExport:true,kind});return now.revision===revision&&JSON.stringify(now.quote.tariff)===tariff; } catch { return false; }
   };
   const result=await root.EBTClientOfferPdf.generate(model,{stillCurrent});
   if(!stillCurrent())throw Error('Los datos o la sesi\u00f3n cambiaron. Vuelve a revisar antes de exportar.');
   const url=URL.createObjectURL(result.blob),a=document.createElement('a');a.href=url;a.download=result.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
   $(statusId).textContent='PDF generado. Solo incluye informaci\u00f3n de la oferta para el cliente.';
 }catch(e){if(button?.isConnected&&allowed()&&$(statusId))$(statusId).textContent='No generado: '+e.message;}
 finally{if(button?.isConnected){if(alta)refreshAltaPdf();else button.disabled=false;}}
}
function refreshAltaPdf({clear=false}={}){
 const panel=$('simAltaPdfPanel'),state=root.IBTSimulator?.altaPdfState?.();
 if(!panel)return;
 panel.hidden=!state?.visible;
 $('simAltaPdf').disabled=!state?.ready;
 if(clear)$('simAltaPdfStatus').textContent='';
}
function mount(){
 if(!allowed()||!$('simRows')||$('simSipsSection'))return;
 const section=document.createElement('section');section.className='sim-client-tools';
 section.innerHTML='<div id="simSipsSection" tabindex="-1"><h3 class="sim-annual-heading">CONSUMOS ANUALES</h3><div id="simSipsFields" class="sim-sips-fields"><label>Tarifa<select id="simSipsAccess"><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option><option>3.0TDVE</option></select></label>'
 +Array.from({length:6},(_,i)=>'<label>P'+(i+1)+' (kWh/año)<input id="simSipsP'+(i+1)+'" inputmode="decimal" placeholder="Sin dato"></label>').join('')
 +'<label>Total (kWh/año)<input id="simSipsTotal" inputmode="decimal" placeholder="Sin dato"></label>'
 +'<button id="simSipsCapture" type="button" class="secondary sim-sips-capture" aria-controls="simSipsCaptureFile" aria-describedby="simSipsStatus"><strong>Leer captura SIPS</strong><small>Arrastra, haz clic o pulsa Ctrl+V aquí</small></button></div>'
 +'<input type="file" id="simSipsCaptureFile" accept="image/png,image/jpeg,image/webp" hidden>'
 +'<p id="simSipsStatus" class="sim-note" role="status" aria-live="polite"></p>'
 +'<button id="simSipsApplyCapture" type="button" class="primary" hidden>Aplicar consumos anuales</button></div>';
 $('simRows').before(section);
 const docs=document.createElement('section');docs.className='sim-client-tools';docs.id='simClientDocuments';
 docs.innerHTML='<div class="sim-client-doc-head"><h3>Documentos para el cliente</h3><label>Oferta v\u00e1lida hasta (opcional)<input id="simClientValidUntil" type="date"></label></div>'
 +'<p id="simClientEvidence" class="sim-note"></p>'
 +'<div class="sim-actions"><button class="primary" type="button" id="simComparePdf">COMPARATIVA CON AHORRO</button><button class="secondary" type="button" id="simPricesPdf">COMPARATIVA SIN AHORRO</button><button class="secondary" type="button" id="simInvoiceComparisonPdf">FACTURA VS. OFERTA (SIN AHORRO)</button></div><p id="simClientDocStatus" role="status" aria-live="polite"></p>';
 $('simMessage').before(docs);
 const alta=document.createElement('section');alta.className='sim-client-tools';alta.id='simAltaPdfPanel';alta.hidden=true;
 alta.innerHTML='<h3>Oferta de alta nueva</h3><p class="sim-note">Pulsa Calcular para descargar la oferta con el consumo y el coste estimados, sin comparativa de ahorro.</p>'
 +'<button class="primary" type="button" id="simAltaPdf" disabled>Descargar PDF orientativo</button><p id="simAltaPdfStatus" role="status" aria-live="polite"></p>';
 docs.after(alta);
 $('simAltaPdf').onclick=()=>void exportPdf('alta_estimate');
 $('simSipsAccess').value=$('simAccess').value;
 $('simSipsFields').addEventListener('input',applyManual);
 const zone=$('simSipsCapture'),file=$('simSipsCaptureFile');
 zone.addEventListener('click',()=>file.click());
 file.addEventListener('change',()=>{const files=[...file.files];file.value='';if(files.length)void readCapture(files);});
 for(const type of ['dragenter','dragover'])zone.addEventListener(type,event=>{event.preventDefault();event.stopPropagation();zone.classList.add('is-dragover');});
 zone.addEventListener('dragleave',()=>zone.classList.remove('is-dragover'));
 zone.addEventListener('drop',event=>{
   event.preventDefault();event.stopPropagation();zone.classList.remove('is-dragover');
   void readCapture([...(event.dataTransfer?.files??[])]);
 });
 $('simSipsApplyCapture').addEventListener('click',applyCapture);
 $('simAccess').addEventListener('change',()=>{for(const el of $('simSipsFields').querySelectorAll('input'))el.value='';$('simSipsAccess').value=$('simAccess').value;applyManual({target:$('simSipsAccess')});});
 $('simClientValidUntil').oninput=touch;
 $('simComparePdf').onclick=()=>void exportPdf('comparison');$('simPricesPdf').onclick=()=>void exportPdf('prices');
 $('simInvoiceComparisonPdf').onclick=()=>void exportPdf('invoice_comparison');
 refreshEvidence();refreshAltaPdf();
}
document.addEventListener('paste',pasteCapture,true);
root.addEventListener('ibt-role-changed',()=>{clear();});
root.addEventListener('ibt-simulator-context-changed',()=>{clear();if($('simSipsSection')){
 for(const el of $('simSipsSection').querySelectorAll('input')){if(el.type==='checkbox')el.checked=false;else el.value='';}
 $('simSipsAccess').value=$('simAccess').value;$('simClientValidUntil').value='';$('simClientDocStatus').textContent='';status('');touch();refreshEvidence();
 }});
root.addEventListener('ibt-simulation-invalidated',()=>{touch();refreshEvidence();refreshAltaPdf({clear:true});});
root.addEventListener('ibt-alta-pdf-changed',()=>refreshAltaPdf({clear:true}));
root.addEventListener('ibt-simulator-evidence-changed',refreshEvidence);
root.IBTSimulatorDocuments=Object.freeze({mount,attachImage});
})(globalThis);
