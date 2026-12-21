/* Explicit possible-client workflow, independent of calculations and master writes. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const allowed=()=>['admin','staff'].includes(window.ibtCurrentProfile?.role) && window.ibtCurrentProfile?.active!==false;
 const value=id=>String($(id)?.value||'').trim();
 let simulationId=null,approved=null,revision=0;
 const feedback=t=>{if($('simCandidateStatus'))$('simCandidateStatus').textContent=t};
 const disable=()=>{revision++;approved=null;if($('simCandidateConfirm'))$('simCandidateConfirm').disabled=true};
 function current(){
   return {
     p_client_name:value('simLeadName'),
     p_client_tax_id:value('simLeadTax'),
     p_holder_name:value('simLeadHolder')||value('simLeadName'),
     p_holder_tax_id:value('simLeadHolderTax'),
     p_cups:value('simCups'),
     p_supply_address:value('simLeadAddress'),
     p_city:value('simLeadCity')
   };
 }
 async function preview(){
   disable();
   if(!simulationId||!allowed()||!window.ibtSupabase){feedback('Primero guarda una simulación validada por el motor.');return;}
   const fields=current(),token=revision,savedId=simulationId;
   const stillCurrent=()=>allowed() && token===revision && savedId===simulationId && JSON.stringify(fields)===JSON.stringify(current());
   if(fields.p_client_name.length<2){feedback('Indica el nombre del cliente.');return;}
   feedback('Comprobando identidad y CUPS…');
   try{
     const {data,error}=await window.ibtSupabase.rpc('preview_ebt_possible_client',{
       p_client_name:fields.p_client_name,p_client_tax_id:fields.p_client_tax_id,
       p_cups:fields.p_cups
     });
     if(!stillCurrent())return;
     if(error)throw error;
     if(!data?.ok)throw Error(data?.reason||'Identidad pendiente de revisión');
     const action={
       link_existing_supply:'Vincular al suministro existente, sin modificarlo',
       create_supply:'Crear un suministro prospectivo inactivo, sin contrato confirmado',
       link_or_create_client_only:'Vincular o crear ficha con suministro pendiente'
     }[data.action]||'Revisión adicional';
     approved={simulationId:savedId,fields};
     feedback('Comprobación correcta: '+action+'. '+(data.client_id?'Cliente identificado.':'Cliente nuevo.')+' Revisa los datos antes de confirmar.');
     $('simCandidateConfirm').disabled=false;
   }catch(error){if(stillCurrent())feedback('Guardado bloqueado: '+error.message);}
 }
 async function register(){
   if(!approved||!allowed()||approved.simulationId!==simulationId)return;
   const fields=current();
   if(JSON.stringify(fields)!==JSON.stringify(approved.fields)){
     disable();feedback('Datos modificados. Repite la comprobación de duplicados.');return;
   }
   if(!window.confirm('¿Guardar como posible cliente? Esta acción puede crear fichas y suministros y quedará auditada.'))return;
   const button=$('simCandidateConfirm'),token=revision,savedId=simulationId;button.disabled=true;
   try{
     const {data,error}=await window.ibtSupabase.rpc('register_ebt_possible_client',{
       p_simulation_id:savedId,...fields
     });
     if(!allowed() || token!==revision || savedId!==simulationId)return;
     if(error)throw error;
     if(!data?.ok)throw Error(data?.reason||'Identidad pendiente de revisión');
     feedback('Registro confirmado: '+(data.client_created?'posible cliente nuevo':'cliente existente')+
      (data.supply_id?' y suministro '+data.supply_id:' con suministro pendiente')+
      '. La simulación permanece independiente.');
     disable();
     if(data.supply_id)await window.CentralSupabaseMaster?.reload?.();
   }catch(error){
     if(!allowed() || token!==revision || savedId!==simulationId)return;
     disable();feedback('No se guardó: '+error.message+'. Comprueba la identidad de nuevo.');
   }
 }
 function mount(){
   if($('simCandidatePanel')||!$('simulatorMount')||!$('simSavedList'))return;
   const panel=document.createElement('details');
   panel.id='simCandidatePanel';panel.className='sim-documents';panel.hidden=true;
   panel.innerHTML=
     '<summary>Guardar como posible cliente</summary><p>Guarda primero la simulación. Se revisarán coincidencias y contradicciones antes de crear o vincular fichas.</p>'
     +'<div class="sim-fields"><label>Nombre del cliente<input id="simLeadName" maxlength="200"></label>'
     +'<label>NIF/CIF cliente (opcional)<input id="simLeadTax" maxlength="60"></label>'
     +'<label>Nombre del titular<input id="simLeadHolder" maxlength="200"></label>'
     +'<label>NIF/CIF titular (opcional)<input id="simLeadHolderTax" maxlength="60"></label>'
     +'<label>Dirección del suministro<input id="simLeadAddress" maxlength="240"></label>'
     +'<label>Localidad<input id="simLeadCity" maxlength="140"></label></div>'
     +'<div class="sim-actions"><button id="simCandidatePreview" type="button" class="secondary">Comprobar duplicidades</button>'
     +'<button id="simCandidateConfirm" class="primary" type="button" disabled>Confirmar y guardar posible cliente</button></div>'
     +'<p id="simCandidateStatus" role="status" aria-live="polite"></p>';
   $('simSavedList').after(panel);
   $('simCandidatePreview').addEventListener('click',()=>void preview());
   $('simCandidateConfirm').addEventListener('click',()=>void register());
   panel.querySelectorAll('input').forEach(el=>el.addEventListener('input',()=>{
     disable();feedback('Datos modificados. Repite la comprobación de duplicados.');
   }));
 }
 function reset(){
   simulationId=null;disable();feedback('');
   if($('simCandidatePanel')){
     $('simCandidatePanel').hidden=true;
     $('simCandidatePanel').open=false;
     $('simCandidatePanel').querySelectorAll('input').forEach(el=>el.value='');
   }
 }
 window.addEventListener('ibt-simulation-saved',event=>{
   if(!allowed()||!event.detail?.id)return;
   mount();disable();simulationId=event.detail.id;
   const panel=$('simCandidatePanel');
   if(panel){panel.hidden=false;feedback('Simulación guardada. Puedes comprobar duplicados y registrar un posible cliente.');}
 });
 window.addEventListener('ibt-simulation-archived',event=>{if(event.detail?.id===simulationId)reset();});
 window.addEventListener('ibt-simulation-invalidated',reset);
 window.addEventListener('ibt-role-changed',()=>{
   if(!allowed())reset();
   else mount();
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});
 else mount();
})();
