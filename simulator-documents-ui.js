/* Session-scoped SIPS review and public documents. No database or image persistence. */
(function(root){
'use strict';
const $=id=>document.getElementById(id);
const allowed=()=>['admin','staff'].includes(root.ibtCurrentProfile?.role)&&root.ibtCurrentProfile?.active!==false;
const parser=()=>root.EBTSipsParser;
const ctx=options=>root.IBTSimulator.reportContext(options);
const session=()=>JSON.stringify([root.ibtCurrentProfile?.id,root.ibtCurrentProfile?.role,root.ibtCurrentProfile?.active]);
let epoch=0,rawText='',uiRevision=0;
function status(s){if($('simSipsStatus'))$('simSipsStatus').textContent=s;}
function cancel(){epoch++;}
function clear(){cancel();rawText='';uiRevision++;if($('simSipsRaw'))$('simSipsRaw').value='';}
function scope(){let c;try{c=ctx();}catch{return session();}return session()+'|'+c.identity.cups+'|'+c.quote.input.access;}
function touch(){uiRevision++;if($('simClientReviewed'))$('simClientReviewed').checked=false;}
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
 for(let i=0;i<6;i++)$('simSipsP'+(i+1)).closest('label').hidden=i>=n;
 const energy=Array.from({length:n},(_,i)=>numeric($('simSipsP'+(i+1)).value));
 return {access,energy,total:energy.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)?Math.round(energy.reduce((a,b)=>a+b,0)*1e6)/1e6:null};
}
function applyManual(event){
 if(!allowed())return;
 cancel();touch();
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
 if(!$('simClientReviewed').checked)throw Error('Confirma la revisi\u00f3n de los datos y precios finales.');
 const c=ctx({forExport:true});
 return {model:root.EBTSimulatorClientReport.build({...c,identity:{...c.identity,name:$('simClientName').value||c.identity.name,address:$('simClientAddress').value||c.identity.address},kind,validUntil:$('simClientValidUntil').value}),c};
}
async function exportPdf(kind){
 if(!allowed())return;
 const button=$(kind==='prices'?'simPricesPdf':'simComparePdf');let token;
 try{
   const {model,c}=makeModel(kind),revision=c.revision,tariff=JSON.stringify(c.quote.tariff),ui=uiRevision,stamp=scope();token=++epoch;
   button.disabled=true;$('simClientDocStatus').textContent='Preparando PDF del cliente...';
   const stillCurrent=()=>{
     if(!allowed()||token!==epoch||ui!==uiRevision||stamp!==scope())return false;
     try { const now=ctx({forExport:true});return now.revision===revision&&JSON.stringify(now.quote.tariff)===tariff; } catch { return false; }
   };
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
 section.innerHTML='<div id="simSipsSection"><h3 class="sim-annual-heading">CONSUMOS ANUALES</h3><div id="simSipsFields" class="sim-sips-fields"><label>Tarifa<select id="simSipsAccess"><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option><option>3.0TDVE</option></select></label>'
 +Array.from({length:6},(_,i)=>'<label>P'+(i+1)+' (kWh/año)<input id="simSipsP'+(i+1)+'" inputmode="decimal" placeholder="Sin dato"></label>').join('')
 +'<label>Total (kWh/año)<input id="simSipsTotal" inputmode="decimal" placeholder="Sin dato"></label></div></div>';
 $('simRows').before(section);
 const docs=document.createElement('section');docs.className='sim-client-tools';docs.id='simClientDocuments';
 docs.innerHTML='<h3>Documentos para el cliente</h3><div class="sim-sips-fields"><label>Nombre del cliente<input id="simClientName" maxlength="160"></label><label>Direcci\u00f3n del suministro<input id="simClientAddress" maxlength="240"></label><label>Oferta v\u00e1lida hasta (opcional)<input id="simClientValidUntil" type="date"></label></div>'
 +'<p id="simClientEvidence" class="sim-note"></p><p class="sim-note">Comparativa: ahorro anual estimado si hay reparto anual revisado; ahorro del periodo con la \u00faltima factura revisada y sus d\u00edas reales. El otro PDF muestra solo precios finales, sin ahorro ni datos comerciales internos.</p>'
 +'<label class="sim-check"><input id="simClientReviewed" type="checkbox">He revisado los datos y precios finales que se enviar\u00e1n al cliente.</label>'
 +'<div class="sim-actions"><button class="primary" type="button" id="simComparePdf">COMPARATIVA CON AHORRO</button><button class="secondary" type="button" id="simPricesPdf">COMPARATIVA SIN AHORRO</button></div><p id="simClientDocStatus" role="status" aria-live="polite"></p>';
 $('simMessage').before(docs);
 $('simSipsAccess').value=$('simAccess').value;
 $('simSipsFields').addEventListener('input',applyManual);
 $('simAccess').addEventListener('change',()=>{for(const el of $('simSipsFields').querySelectorAll('input'))el.value='';$('simSipsAccess').value=$('simAccess').value;applyManual({target:$('simSipsAccess')});});
 for(const id of ['simClientName','simClientAddress','simClientValidUntil'])$(id).oninput=touch;
 $('simComparePdf').onclick=()=>void exportPdf('comparison');$('simPricesPdf').onclick=()=>void exportPdf('prices');
 refreshEvidence();
}
root.addEventListener('ibt-role-changed',()=>{clear();});
root.addEventListener('ibt-simulator-context-changed',()=>{clear();if($('simSipsSection')){
 for(const el of $('simSipsSection').querySelectorAll('input')){if(el.type==='checkbox')el.checked=false;else el.value='';}
 $('simSipsAccess').value=$('simAccess').value;for(const id of ['simClientName','simClientAddress','simClientValidUntil'])$(id).value='';status('');touch();refreshEvidence();
 }});
root.addEventListener('ibt-simulation-invalidated',()=>{touch();refreshEvidence();});
root.addEventListener('ibt-simulator-evidence-changed',refreshEvidence);
root.IBTSimulatorDocuments=Object.freeze({mount,attachImage});
})(globalThis);
