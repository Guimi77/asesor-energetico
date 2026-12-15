/* Session-scoped SIPS review and public documents. No database or image persistence. */
(function(root){
'use strict';
const $=id=>document.getElementById(id);
const allowed=()=>['admin','staff'].includes(root.ibtCurrentProfile?.role)&&root.ibtCurrentProfile?.active!==false;
const parser=()=>root.EBTSipsParser;
const ctx=()=>root.IBTSimulator.reportContext();
const session=()=>JSON.stringify([root.ibtCurrentProfile?.id,root.ibtCurrentProfile?.role,root.ibtCurrentProfile?.active]);
let epoch=0,rawText='',uiRevision=0;
function status(s){if($('simSipsStatus'))$('simSipsStatus').textContent=s;}
function cancel(){epoch++;}
function clear(){cancel();rawText='';uiRevision++;if($('simSipsRaw'))$('simSipsRaw').value='';}
function scope(){let c;try{c=ctx();}catch{return session();}return session()+'|'+c.identity.cups+'|'+c.quote.input.access;}
function touch(){uiRevision++;if($('simClientReviewed'))$('simClientReviewed').checked=false;}
function resetReview(){if(!$('simSipsFields'))return;for(const el of $('simSipsFields').querySelectorAll('input,select'))el.value='';$('simSipsAnnual').checked=false;}
function attachImage(){
 if(!allowed())return;mount();clear();resetReview();$('simSipsSection').open=true;touch();
 status('Captura disponible como referencia visual. Pega el texto de WOLF o completa los consumos por periodo. La lectura automatica de imagenes sigue pendiente; los PDF no dependen de ella.');
}
function fillReview(data){
 $('simSipsCups').value=data.cups||'';$('simSipsAccess').value=data.access||'';
 for(let i=0;i<6;i++)$('simSipsP'+(i+1)).value=data.energy?.[i]===null||data.energy?.[i]===undefined?'':String(data.energy[i]).replace('.',',');
 $('simSipsTotal').value=data.total==null?'':String(data.total).replace('.',',');
 $('simSipsReading').value=data.lastReading||'';
 $('simSipsFrom').value='';$('simSipsTo').value='';$('simSipsAnnual').checked=false;
 updateSipsTotal();touch();status('Resumen extra\u00eddo, pendiente de revisar. '+data.issues.join(' '));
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
function updateSipsTotal(){
 const access=$('simSipsAccess').value||$('simAccess').value;
 const n=root.EBTSimulatorCore.periods[access]?.[1]||6;
 for(let i=0;i<6;i++)$('simSipsP'+(i+1)).closest('label').hidden=i>=n;
 const values=Array.from({length:n},(_,i)=>parser().numeric($('simSipsP'+(i+1)).value));
 const total=values.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)?values.reduce((a,b)=>a+b,0):null;
 $('simSipsComputed').textContent=total===null?'Pendiente':total.toLocaleString('es-ES')+' kWh/año';
 return total;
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
   const url=URL.createObjectURL(result.blob),a=document.createElement('a');a.href=url;a.download=result.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
   $('simClientDocStatus').textContent='PDF generado. Solo incluye informaci\u00f3n de la oferta para el cliente.';
 }catch(e){if(allowed()&&$('simClientDocStatus'))$('simClientDocStatus').textContent='No generado: '+e.message;}
 finally{if(button?.isConnected)button.disabled=false;}
}
function mount(){
 if(!allowed()||!$('simRows')||$('simSipsSection'))return;
 const section=document.createElement('section');section.className='sim-client-tools';
 section.innerHTML='<details id="simSipsSection" open><summary>Consumo anual SIPS: entrada revisada</summary>'
 +'<p>Usa el resumen Consumo (kWh). Las lecturas paginadas no se suman como si fueran un a\u00f1o. El SIPS complementa las facturas: no duplica su consumo.</p>'
 +'<p class="sim-note">Introduce los consumos anuales revisados o pega el texto de WOLF. No necesitas una captura ni OCR para descargar los documentos.</p>'
 +'<details><summary>Pegar texto de WOLF o consultar lectura</summary><textarea id="simSipsRaw" rows="5" maxlength="150000" aria-label="Texto SIPS"></textarea><button type="button" class="secondary" id="simSipsParse">Interpretar texto SIPS</button></details>'
 +'<div id="simSipsFields" class="sim-sips-fields"><label>CUPS de la captura<input id="simSipsCups" maxlength="30"></label><label>Tarifa<select id="simSipsAccess"><option value="">Revisar</option><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option></select></label>'
 +Array.from({length:6},(_,i)=>'<label>P'+(i+1)+' (kWh/a\u00f1o)<input id="simSipsP'+(i+1)+'" inputmode="decimal" placeholder="Sin dato"></label>').join('')
 +'<label>Total (kWh/a\u00f1o)<input id="simSipsTotal" inputmode="decimal" placeholder="Sin dato"></label><label>\u00daltima lectura (no es el periodo anual)<input id="simSipsReading" type="date"></label><label>Cobertura desde (si consta)<input id="simSipsFrom" type="date"></label><label>Hasta, incluido (si consta)<input id="simSipsTo" type="date"></label></div>'
 +'<p><strong>Total anual calculado: <span id="simSipsComputed">Pendiente</span></strong></p><label class="sim-check"><input type="checkbox" id="simSipsAnnual">He revisado los periodos y confirmo que el resumen corresponde a consumo anual.</label>'
 +'<div class="sim-actions"><button type="button" class="secondary" id="simSipsApply">Usar como complemento anual</button><button type="button" class="secondary" id="simSipsUse">Simular con este consumo anual</button></div><p id="simSipsStatus" role="status" aria-live="polite"></p></details>';
 $('simRows').before(section);
 const docs=document.createElement('section');docs.className='sim-client-tools';docs.id='simClientDocuments';
 docs.innerHTML='<h3>Documentos para el cliente</h3><div class="sim-sips-fields"><label>Nombre del cliente<input id="simClientName" maxlength="160"></label><label>Direcci\u00f3n del suministro<input id="simClientAddress" maxlength="240"></label><label>Oferta v\u00e1lida hasta (opcional)<input id="simClientValidUntil" type="date"></label></div>'
 +'<p id="simClientEvidence" class="sim-note"></p><p class="sim-note">Comparativa: ahorro anual estimado si hay reparto anual revisado; ahorro del periodo con la \u00faltima factura revisada y sus d\u00edas reales. El otro PDF muestra solo precios finales, sin ahorro ni datos comerciales internos.</p>'
 +'<label class="sim-check"><input id="simClientReviewed" type="checkbox">He revisado los datos y precios finales que se enviar\u00e1n al cliente.</label>'
 +'<div class="sim-actions"><button class="primary" type="button" id="simComparePdf">COMPARATIVA CON AHORRO</button><button class="secondary" type="button" id="simPricesPdf">COMPARATIVA SIN AHORRO</button></div><p id="simClientDocStatus" role="status" aria-live="polite"></p>';
 $('simMessage').before(docs);
 $('simSipsParse').onclick=parseText;$('simSipsApply').onclick=()=>apply(false);$('simSipsUse').onclick=()=>apply(true);
 $('simSipsFields').addEventListener('input',event=>{cancel();$('simSipsAnnual').checked=false;const total=updateSipsTotal();if(/^simSipsP[1-6]$/.test(event.target.id)&&total!==null)$('simSipsTotal').value=String(total).replace('.',',');touch();});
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
