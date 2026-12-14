/* Session-scoped SIPS review and public documents. No database or image persistence. */
(function(root){
'use strict';
const $=id=>document.getElementById(id);
const allowed=()=>['admin','staff'].includes(root.ibtCurrentProfile?.role)&&root.ibtCurrentProfile?.active!==false;
const parser=()=>root.EBTSipsParser;
const ctx=()=>root.IBTSimulator.reportContext();
const session=()=>JSON.stringify([root.ibtCurrentProfile?.id,root.ibtCurrentProfile?.role,root.ibtCurrentProfile?.active]);
let file=null,epoch=0,controller=null,rawText='',uiRevision=0;
function status(s){if($('simSipsStatus'))$('simSipsStatus').textContent=s;}
function cancel(){epoch++;controller?.abort();controller=null;if($('simSipsRead'))$('simSipsRead').disabled=!file;}
function clear(){cancel();file=null;rawText='';uiRevision++;if($('simSipsRaw'))$('simSipsRaw').value='';if($('simSipsRead'))$('simSipsRead').disabled=true;}
function scope(){let c;try{c=ctx();}catch{return session();}return session()+'|'+c.identity.cups+'|'+c.quote.input.access;}
function touch(){uiRevision++;if($('simClientReviewed'))$('simClientReviewed').checked=false;}
function resetReview(){if(!$('simSipsFields'))return;for(const el of $('simSipsFields').querySelectorAll('input,select'))el.value='';$('simSipsAnnual').checked=false;}
function attachImage(value){
 if(!allowed())return;mount();clear();resetReview();file=value;
 if(!file||!/^image\/(?:png|jpeg|webp)$/.test(file.type)||file.size>8*1024*1024){file=null;status('Usa una captura PNG, JPEG o WEBP de hasta 8 MB.');return;}
 $('simSipsRead').disabled=false;$('simSipsSection').open=true;touch();
 status('Captura preparada. Pulsa Leer captura localmente y revisa los datos. No se ha aplicado ni guardado nada.');
}
function fillReview(data){
 $('simSipsCups').value=data.cups||'';$('simSipsAccess').value=data.access||'';
 for(let i=0;i<6;i++)$('simSipsP'+(i+1)).value=data.energy?.[i]===null||data.energy?.[i]===undefined?'':String(data.energy[i]).replace('.',',');
 $('simSipsTotal').value=data.total==null?'':String(data.total).replace('.',',');
 $('simSipsReading').value=data.lastReading||'';
 $('simSipsFrom').value='';$('simSipsTo').value='';$('simSipsAnnual').checked=false;
 touch();status('Resumen extra\u00eddo, pendiente de revisar. '+data.issues.join(' '));
}
async function readImage(){
 if(!allowed()||!file)return;cancel();controller=new AbortController();const token=epoch,selected=file,stamp=scope(),signal=controller.signal;
 $('simSipsRead').disabled=true;status('Leyendo la captura en este navegador...');
 try{
   if(!root.EBTSipsOcr)throw Error('Lector de capturas no disponible.');
   const result=await root.EBTSipsOcr.read(selected,{signal,onProgress:p=>{if(token===epoch)status('Lectura local: '+Math.round(p*100)+' %.');}});
   if(token!==epoch||stamp!==scope()||!allowed())return;
   rawText=result.text;$('simSipsRaw').value=rawText;fillReview(parser().fromWords(result.words,result.text));
 }catch(error){if(token===epoch&&allowed())status('Lectura no aplicada: '+error.message+' Puedes corregir o completar los campos manualmente.');}
 finally{if(token===epoch&&$('simSipsRead')){$('simSipsRead').disabled=!file;controller=null;}}
}
function parseText(){
 if(!allowed())return;cancel();resetReview();touch();rawText=$('simSipsRaw').value;
 try{fillReview(parser().parse(rawText));}catch(e){status(e.message+' No se ha aplicado ning\u00fan dato.');}
}
function reviewData(){
 const energy=Array.from({length:6},(_,i)=>parser().numeric($('simSipsP'+(i+1)).value));
 return {cups:$('simSipsCups').value,access:$('simSipsAccess').value,energy,total:parser().numeric($('simSipsTotal').value),
   lastReading:$('simSipsReading').value,from:$('simSipsFrom').value,to:$('simSipsTo').value,annualConfirmed:$('simSipsAnnual').checked};
}
function apply(useForSimulation){
 if(!allowed())return;cancel();
 try{
   const annual=root.IBTSimulator.applyAnnualEvidence(reviewData(),{useForSimulation});
   status('Aplicado: '+annual.total.toLocaleString('es-ES')+' kWh/a\u00f1o, fuente SIPS revisada. '+(annual.period?'Cobertura fechada.':'Fechas de cobertura pendientes, sin inventarlas.')+' No se han sumado otra vez las facturas.');
   refreshEvidence();
 }catch(e){status('No aplicado: '+e.message);}
}
function refreshEvidence(){
 if(!allowed()||!$('simClientEvidence'))return;
 try{const c=ctx(),a=c.annual,i=c.lastInvoice;
   $('simClientEvidence').textContent=(a?'Consumo anual disponible: '+a.total.toLocaleString('es-ES')+' kWh. ':'Consumo anual pendiente. ')+(i?'Factura de referencia: '+i.number+' ('+i.from+' a '+i.to+', '+i.days+' d\u00edas).':'Factura de referencia pendiente: se puede generar la oferta de precios sin ahorro.');
 }catch(e){$('simClientEvidence').textContent=e.message;}
}
function makeModel(kind){
 if(!allowed())throw Error('Acceso interno requerido.');
 if(!$('simClientReviewed').checked)throw Error('Confirma la revisi\u00f3n de los datos y precios finales.');
 const c=ctx();
 return root.EBTSimulatorClientReport.build({...c,identity:{...c.identity,name:$('simClientName').value||c.identity.name,address:$('simClientAddress').value||c.identity.address},kind,validUntil:$('simClientValidUntil').value});
}
async function exportPdf(kind){
 if(!allowed())return;
 const button=$(kind==='prices'?'simPricesPdf':'simComparePdf');let token;
 try{
   const model=makeModel(kind),revision=ctx().revision,ui=uiRevision,stamp=scope();token=++epoch;
   button.disabled=true;$('simClientDocStatus').textContent='Preparando PDF del cliente...';
   const stillCurrent=()=>allowed()&&token===epoch&&ui===uiRevision&&stamp===scope()&&ctx().revision===revision;
   const result=await root.EBTClientOfferPdf.generate(model,{stillCurrent});
   if(!stillCurrent())throw Error('Los datos o la sesi\u00f3n cambiaron. Vuelve a revisar antes de exportar.');
   const url=URL.createObjectURL(result.blob),a=document.createElement('a');a.href=url;a.download=result.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
   $('simClientDocStatus').textContent='PDF generado. Solo incluye informaci\u00f3n de la oferta para el cliente.';
 }catch(e){if(allowed()&&$('simClientDocStatus'))$('simClientDocStatus').textContent='No generado: '+e.message;}
 finally{if(button?.isConnected)button.disabled=false;}
}
function mount(){
 if(!allowed()||!$('simRows')||$('simSipsSection'))return;
 const section=document.createElement('section');section.className='sim-client-tools';
 section.innerHTML='<details id="simSipsSection"><summary>SIPS WOLF: revisar consumo anual</summary>'
 +'<p>Usa el resumen Consumo (kWh). Las lecturas paginadas no se suman como si fueran un a\u00f1o. El SIPS complementa las facturas: no duplica su consumo.</p>'
 +'<div id="simSipsDrop" class="sim-pdf-drop" tabindex="0" role="button"><strong>Arrastra o pega una captura SIPS</strong><span>o pulsa para adjuntar PNG, JPEG o WEBP</span></div>'
 +'<button id="simSipsRead" class="secondary" type="button" disabled>Leer captura localmente</button>'
 +'<p class="sim-note">La lectura OCR es opcional: descarga el motor desde jsDelivr y el idioma desde tessdata.projectnaptha.com. La imagen se procesa en este navegador; no se env\u00eda a esos servidores. Revisa los n\u00fameros antes de aplicarlos.</p>'
 +'<details><summary>Pegar texto de WOLF o consultar lectura</summary><textarea id="simSipsRaw" rows="5" maxlength="150000" aria-label="Texto SIPS"></textarea><button type="button" class="secondary" id="simSipsParse">Interpretar texto SIPS</button></details>'
 +'<div id="simSipsFields" class="sim-sips-fields"><label>CUPS de la captura<input id="simSipsCups" maxlength="30"></label><label>Tarifa<select id="simSipsAccess"><option value="">Revisar</option><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option></select></label>'
 +Array.from({length:6},(_,i)=>'<label>P'+(i+1)+' (kWh/a\u00f1o)<input id="simSipsP'+(i+1)+'" inputmode="decimal" placeholder="Sin dato"></label>').join('')
 +'<label>Total (kWh/a\u00f1o)<input id="simSipsTotal" inputmode="decimal" placeholder="Sin dato"></label><label>\u00daltima lectura (no es el periodo anual)<input id="simSipsReading" type="date"></label><label>Cobertura desde (si consta)<input id="simSipsFrom" type="date"></label><label>Hasta, incluido (si consta)<input id="simSipsTo" type="date"></label></div>'
 +'<label class="sim-check"><input type="checkbox" id="simSipsAnnual">He revisado los periodos y confirmo que el resumen corresponde a consumo anual.</label>'
 +'<div class="sim-actions"><button type="button" class="secondary" id="simSipsApply">Usar como complemento anual</button><button type="button" class="secondary" id="simSipsUse">Simular con este consumo anual</button></div><p id="simSipsStatus" role="status" aria-live="polite"></p></details>';
 $('simRows').before(section);
 const docs=document.createElement('section');docs.className='sim-client-tools';docs.id='simClientDocuments';
 docs.innerHTML='<h3>Documentos para el cliente</h3><div class="sim-sips-fields"><label>Nombre del cliente<input id="simClientName" maxlength="160"></label><label>Direcci\u00f3n del suministro<input id="simClientAddress" maxlength="240"></label><label>Oferta v\u00e1lida hasta (opcional)<input id="simClientValidUntil" type="date"></label></div>'
 +'<p id="simClientEvidence" class="sim-note"></p><p class="sim-note">Comparativa: ahorro anual estimado con consumo anual; ahorro del periodo con la \u00faltima factura revisada y sus d\u00edas reales. El otro PDF muestra solo precios finales, sin ahorro ni datos comerciales internos.</p>'
 +'<label class="sim-check"><input id="simClientReviewed" type="checkbox">He revisado los datos y precios finales que se enviar\u00e1n al cliente.</label>'
 +'<div class="sim-actions"><button class="primary" type="button" id="simComparePdf">PDF comparativa con ahorro</button><button class="secondary" type="button" id="simPricesPdf">PDF oferta solo precios</button></div><p id="simClientDocStatus" role="status" aria-live="polite"></p>';
 $('simMessage').before(docs);
 const drop=$('simSipsDrop');drop.addEventListener('click',()=>$('simScreenshot').click());drop.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();$('simScreenshot').click();}});
 drop.addEventListener('dragover',e=>e.preventDefault());drop.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();const f=e.dataTransfer?.files?.[0];if(!f)return;const dt=new DataTransfer();dt.items.add(f);$('simScreenshot').files=dt.files;$('simScreenshot').dispatchEvent(new Event('change',{bubbles:true}));});
 $('simSipsRead').onclick=()=>void readImage();$('simSipsParse').onclick=parseText;$('simSipsApply').onclick=()=>apply(false);$('simSipsUse').onclick=()=>apply(true);
 $('simSipsFields').addEventListener('input',()=>{cancel();$('simSipsAnnual').checked=false;touch();});
 $('simSipsRaw').oninput=()=>{cancel();resetReview();touch();};$('simSipsAnnual').onchange=touch;
 for(const id of ['simClientName','simClientAddress','simClientValidUntil'])$(id).oninput=touch;
 $('simComparePdf').onclick=()=>void exportPdf('comparison');$('simPricesPdf').onclick=()=>void exportPdf('prices');
 refreshEvidence();
}
root.addEventListener('ibt-role-changed',()=>{clear();});
root.addEventListener('ibt-simulator-context-changed',()=>{clear();if($('simSipsSection')){
 for(const el of $('simSipsSection').querySelectorAll('input')){if(el.type==='checkbox')el.checked=false;else el.value='';}
 $('simSipsAccess').value='';for(const id of ['simClientName','simClientAddress','simClientValidUntil'])$(id).value='';status('');touch();refreshEvidence();
 }});
root.addEventListener('ibt-simulation-invalidated',()=>{touch();refreshEvidence();});
root.addEventListener('ibt-simulator-evidence-changed',refreshEvidence);
root.IBTSimulatorDocuments=Object.freeze({mount,attachImage});
})(globalThis);
