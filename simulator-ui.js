/* Native EBT simulator: DOM adapter only. Opening and calculating never write. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const roleOK=()=>['admin','staff'].includes(window.ibtCurrentProfile?.role) && window.ibtCurrentProfile?.active!==false;
 const core=()=>window.EBTSimulatorCore;
 const offers={'2.0TD':['ABF 1P 15','ABF 1P 10','ABF 1P 4','ABF 3P 15','ABF 3P 10','ABF 3P 4','ABI'],'3.0TD':['ABF 6P','ABI'],'6.1TD':['ABI']};
 const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
 const number=v=>v==null||v===''?null:Number.isFinite(Number(v))?Number(v):null;
 const parse=el=>{const s=String(el?.value??'').trim().replace(',','.');if(!s)return null;if(!/^\d+(?:\.\d{1,8})?$/.test(s)||Number(s)>1e9)throw Error('Valor no válido en '+el.getAttribute('aria-label'));return Number(s)};
 const eur=n=>Number(n).toLocaleString('es-ES',{style:'currency',currency:'EUR'});
 let supply=null,invoices=[],selected=[],calculation=null,chosenTariff=null,hasPdf=false,previewUrl=null,mounted=false,invoiceToken=0,lastInput=null,saveKey=null,navigatingFromSupply=false,dataOrigin=null,calcRevision=0,historyRequest=0;
 let cupsLookupTimer=0,cupsLookupToken=0,typedCupsKey='';
 const msg=t=>{if($('simMessage'))$('simMessage').textContent=t};
 const markEdited=()=>{if(dataOrigin)dataOrigin.userModified=true;};
 const set=(id,v)=>{if($(id))$(id).value=v==null?'':String(v)};
 const text=(id,v)=>{if($(id))$(id).textContent=v};
 function invalidate(){
   calcRevision++;
   calculation=null;chosenTariff=null;lastInput=null;saveKey=null;
   window.dispatchEvent(new Event('ibt-simulation-invalidated'));
   if($('simSave'))$('simSave').disabled=true;
   if($('simResults'))$('simResults').hidden=true;
   if($('simCopy'))$('simCopy').disabled=true;
   const val=number($('simAnnual')?.value);
   if($('simWarning'))$('simWarning').hidden=!(val!==null&&val>30000&&['2.0TD','3.0TD'].includes($('simAccess')?.value));
 }
 function clearScreenshot(){
   if(previewUrl)URL.revokeObjectURL(previewUrl);
   previewUrl=null;
   if($('simScreenshot'))$('simScreenshot').value='';
   const image=$('simScreenshotPreview');
   if(image){image.hidden=true;image.removeAttribute('src');}
 }
 function periodRows({preserve=false}={}){
   const previous=new Map(preserve
     ? [...$('simRows').querySelectorAll('input')].map(el=>[el.id,el.value]) : []);
   const [np,ne]=core().periods[$('simAccess').value];
   const table=(kind,n)=>'<section><h3>'+ (kind==='power'?'Potencia · €/kW/día':'Energía · €/kWh')+'</h3><div class="table-wrap"><table class="sim-table"><thead><tr><th>Periodo</th><th>'+ (kind==='power'?'kW':'kWh')+'</th><th>Coste actual (€)</th><th>Fee ('+(kind==='power'?'€/kW/año':'€/MWh')+')</th></tr></thead><tbody>'
    +Array.from({length:n},(_,i)=>'<tr><th>P'+(i+1)+'</th>'+['quantity','currentCost','fee'].map(k=>'<td><input id="sim-'+kind+'-'+i+'-'+k+'" class="sim-amount" type="text" inputmode="decimal" aria-label="'+kind+' '+k+' P'+(i+1)+'" placeholder="Pendiente"></td>').join('')+'</tr>').join('')+'</tbody></table></div></section>';
   $('simRows').innerHTML=table('power',np)+table('energy',ne);
   for(const [id,value] of previous)if($(id))$(id).value=value;
   if($('simOffer').value.startsWith('ABF 1P')){
     // A single-price offer cannot silently adopt one of several different fees.
     const fees=Array.from({length:3},(_,i)=>$('sim-energy-'+i+'-fee').value);
     if(preserve && fees.some(value=>value!==fees[0])){
       for(let i=0;i<3;i++)set('sim-energy-'+i+'-fee','');
       msg('FEE por periodos distintos: indica el FEE único de la oferta ABF 1P.');
     }
     const first=$('sim-energy-0-fee');
     first.addEventListener('input',()=>{
       for(let i=1;i<3;i++)$('sim-energy-'+i+'-fee').value=first.value;
       invalidate();
     });
     for(let i=1;i<3;i++){$('sim-energy-'+i+'-fee').readOnly=true;$('sim-energy-'+i+'-fee').title='Fee único de energía';}
   }
   $('simRows').querySelectorAll('input').forEach(el=>el.addEventListener('input',()=>{markEdited();invalidate();}));
   modeChange();
 }
 function offerChange(){
   const access=$('simAccess').value,old=$('simOffer').value;
   $('simOffer').replaceChildren(...offers[access].map(v=>new Option(v,v)));
   if(offers[access].includes(old))$('simOffer').value=old;
   periodRows();
 }
 function modeChange(){
   const fresh=$('simMode').value==='new';
   $('simRows').querySelectorAll('input[id$="-currentCost"]').forEach(el=>{el.disabled=fresh;if(fresh)el.value=''});
   text('simModeHelp',fresh?'Alta nueva: sin coste anterior. No se inventan ahorros.':'Solo se comparan términos de potencia y energía, sin impuestos ni otros conceptos.');
   invalidate();
 }
 function collect(){
   const access=$('simAccess').value,offer=$('simOffer').value,[np,ne]=core().periods[access];
   const fresh=$('simMode').value==='new';
   const build=(kind,n)=>Array.from({length:n},(_,i)=>({
     quantity:parse($('sim-'+kind+'-'+i+'-quantity')),
     fee:parse($('sim-'+kind+'-'+i+'-fee')),
     currentCost:fresh?null:parse($('sim-'+kind+'-'+i+'-currentCost'))
   }));
   const days=parse($('simDays'));
   if(!Number.isInteger(days)||days<=0)throw Error('Indica los días reales del periodo.');
   const data={access,offer,date:$('simDate').value,days,newSupply:fresh,annualConsumption:parse($('simAnnual')),power:build('power',np),energy:build('energy',ne)};
   if(dataOrigin)data.sourceProvenance=structuredClone(dataOrigin);
   return data;
 }
 async function calculate(){
   if(!roleOK())return;
   invalidate();
   const revision=calcRevision;
   try{
     if(hasPdf)throw Error('Hay PDF pendientes de leer mediante los parsers comunes. No se calculan datos sin validar.');
     const data=collect();
     if(data.offer==='ABI')throw Error('Fórmula indexada sin todos los componentes reales: cálculo bloqueado.');
     await window.IBTSeaTariffs.refresh();
     // A tariff RPC must never calculate against inputs that changed while awaiting.
     if(revision!==calcRevision || !roleOK())return;
     chosenTariff=window.IBTSeaTariffs.selectTariff(data.access,data.offer,data.date);
     if(!chosenTariff)throw Error('Pendiente de tarifario SEA vigente, validado y activado.');
     calculation=core().calculate(data,chosenTariff);
     lastInput=data;saveKey=crypto.randomUUID();
     if($('simSave'))$('simSave').disabled=false;
     text('simVersionUsed','Tarifario '+calculation.version+' (vigente desde '+chosenTariff.from+').');
     text('simCurrent',calculation.current===null?'No procede':eur(calculation.current));
     text('simProposed',eur(calculation.proposed));
     text('simDifference',calculation.difference===null?'No procede':eur(calculation.difference));
     text('simPowerCommission',eur(calculation.power.reduce((a,v)=>a+v.commission,0)));
     text('simEnergyCommission',eur(calculation.energy.reduce((a,v)=>a+v.commission,0)));
     text('simCommission',eur(calculation.commission));
     $('simResults').hidden=false;$('simCopy').disabled=false;
     msg('Simulación calculada. Los importes cubren solo energía y potencia del periodo indicado.');
   }catch(error){
     if(revision!==calcRevision || !roleOK())return;
     invalidate();msg('Cálculo bloqueado: '+error.message);
   }
 }
 async function copyWolf(){
   if(!roleOK()||!calculation||!chosenTariff)return;
   try{
     const data=collect(),proof=data.sourceProvenance?.annualBreakdown;
     // WOLF asks for annual consumption by period, not the simulated billing kWh.
     // Preserve accredited annual detail only while the measured inputs still match.
     const annualKnown=proof && [365,366].includes(proof.days) && data.days===proof.days &&
       Array.isArray(proof.energy) && proof.energy.length===data.energy.length &&
       proof.energy.every((value,i)=>typeof value==='number' && Number.isFinite(value) &&
         value>=0 && value===data.energy[i].quantity) && data.annualConsumption!==null &&
       Math.abs(proof.energy.reduce((sum,value)=>sum+value,0)-data.annualConsumption)<0.000001;
     const lines=['ENERG\u00cdA BT \u00b7 Datos para transcripci\u00f3n manual en WOLF',
       'No es una importaci\u00f3n autom\u00e1tica ni tramita contratos.',
       'CUPS: '+(supply?.cups||$('simCups')?.value.trim()||'pendiente'),
       'Tarifa de acceso: '+data.access,'Oferta: '+data.offer,'Versi\u00f3n SEA: '+calculation.version,
       'Fecha de simulaci\u00f3n (no fecha de firma): '+data.date,'D\u00edas del periodo: '+data.days,
       'Consumo anual total indicado: '+(data.annualConsumption===null?'pendiente':data.annualConsumption+' kWh'),
       'CONSUMO ANUAL POR PERIODO PARA WOLF'];
     data.energy.forEach((row,i)=>lines.push('P'+(i+1)+' anual: '+
       (annualKnown?proof.energy[i]+' kWh':'pendiente; no inferir del periodo facturado')));
     lines.push('DESGLOSE DEL PERIODO SIMULADO (NO ANUALIZADO)');
     for(const kind of ['power','energy']){
       lines.push(kind==='power'?'POTENCIA base \u20ac/kW/d\u00eda \u00b7 fee \u20ac/kW/a\u00f1o':'ENERG\u00cdA base \u20ac/kWh \u00b7 fee \u20ac/MWh');
       calculation[kind].forEach(r=>lines.push('P'+r.period+': '+
         (kind==='power'?'potencia '+r.quantity+' kW':'consumo del periodo '+r.quantity+' kWh')+
         ', base '+r.base+', fee '+r.fee+', coste del periodo '+r.proposed.toFixed(5)));
     }
     lines.push('T\u00e9rminos propuestos '+calculation.proposed.toFixed(2)+' EUR (periodo simulado)');
     lines.push('Comisi\u00f3n del periodo simulado '+calculation.commission.toFixed(2)+' EUR; no es una comisi\u00f3n anual estimada.');
     if(calculation.authorizationRequired)lines.push('M\u00e1s de 30.000 kWh/a\u00f1o. Solicitar autorizaci\u00f3n a SEA.');
     await navigator.clipboard.writeText(lines.join('\n'));
     msg('Datos copiados para transcripci\u00f3n manual en WOLF. Revisa los campos anuales pendientes.');
   }catch(error){msg('No se pudo copiar: '+error.message);}
 }
 async function saveSimulation(){
   if(!roleOK()||!calculation||!chosenTariff?.id||!lastInput||!saveKey)return;
   const revision=calcRevision;
   // Freeze all click-time values so an in-flight save never combines different CUPS/inputs.
   const request={
     p_request_id:saveKey,p_supply_id:supply?.supplyId||null,
     p_cups:supply?.cups||$('simCups')?.value.trim()||null,
     p_tariff_id:chosenTariff.id,
     p_input:structuredClone(lastInput),p_result:structuredClone(calculation)
   };
   const button=$('simSave');button.disabled=true;
   try{
     const {data,error}=await window.ibtSupabase.rpc('save_ebt_simulation',request);
     if(!roleOK() || revision!==calcRevision)return;
     if(error)throw error;
     if(data?.ok!==true)throw Error(data?.reason||'Guardado rechazado');
     window.dispatchEvent(new CustomEvent('ibt-simulation-saved',{detail:{id:data.id}}));
     msg('Simulación '+(data.created?'guardada':'ya guardada')+' como registro comercial independiente · pendiente de revisión. ID '+data.id+'.');
   }catch(error){
     if(!roleOK() || revision!==calcRevision)return;
     button.disabled=false;msg('No se pudo guardar la simulación: '+error.message);
   }
 }
 async function savedHistory(){
   if(!roleOK()||!window.ibtSupabase)return;
   const request=++historyRequest;
   const selectedSupplyId=supply?.supplyId||null;
   try{
     const {data,error}=await window.ibtSupabase.rpc('get_ebt_simulations',{p_supply_id:selectedSupplyId});
     if(!roleOK() || request!==historyRequest || selectedSupplyId!==(supply?.supplyId||null))return;
     if(error)throw error;
     if(!Array.isArray(data))throw Error('Respuesta inesperada');
     const node=$('simSavedList');node.replaceChildren();
     for(const record of data.slice(0,30)){
       const item=document.createElement('p');
       item.textContent=[record.created_at,record.cups_hint||'Sin CUPS',record.tariff_snapshot?.offer||'',
          record.tariff_snapshot?.version||'',record.validation_state||''].join(' · ');
       node.append(item);
     }
     if(!node.hasChildNodes())node.textContent='Sin simulaciones guardadas.';
   }catch(error){
     if(roleOK() && request===historyRequest)
       msg('No se pudo consultar las simulaciones: '+error.message);
   }
 }
 function cancelCupsLookup(){
   clearTimeout(cupsLookupTimer);cupsLookupTimer=0;cupsLookupToken++;
 }
 function lookupStatus(message){text('simLookupStatus',message);}
 function cupsEdited(){
   if(!roleOK() || $('simCups').readOnly)return;
   cancelCupsLookup();
   const key=window.EBTSimulatorInvoiceAdapter?.cupsKey($('simCups').value)||'';
   // Detach immediately. Old invoice values must never become a proposal for
   // a newly typed or incomplete CUPS while a lookup is still pending.
   if(supply || dataOrigin || (typedCupsKey && key!==typedCupsKey)){
     supply=null;dataOrigin=null;invoiceToken++;historyRequest++;
     clearInvoices();clearScreenshot();
     set('simDays','');set('simAnnual','');periodRows();
     text('simInvoiceStatus','');text('simFeeHint','');text('simSavedList','');
   }
   typedCupsKey=key;
   invalidate();
   window.dispatchEvent(new Event('ibt-simulator-context-changed'));
   lookupStatus(key?'Buscando la última factura del CUPS. Solo lectura.':'Introduce un CUPS completo (20 o 22 caracteres) para consultar el histórico.');
   if(key)cupsLookupTimer=setTimeout(()=>void lookupCups(),450);
 }
 async function lookupCups(){
   cancelCupsLookup();
   if(!roleOK() || !mounted)return;
   const adapter=window.EBTSimulatorInvoiceAdapter;
   const key=adapter?.cupsKey($('simCups').value);
   if(!key){lookupStatus('Introduce un CUPS completo de 20 o 22 caracteres.');return;}
   if(hasPdf || dataOrigin?.type==='local_pdf_common_parsers'){
     lookupStatus('Hay PDF seleccionados o revisados. Inicia una nueva simulación para sustituirlos por el histórico.');return;
   }
   const token=cupsLookupToken,revision=calcRevision,db=window.ibtSupabase;
   const current=()=>roleOK() && mounted && token===cupsLookupToken && revision===calcRevision &&
     key===adapter.cupsKey($('simCups')?.value) && !hasPdf;
   if(!db){lookupStatus('Conexión al histórico no disponible.');return;}
   lookupStatus('Consultando el CUPS en el histórico. Solo lectura.');
   try{
     // cups_key is normalized in PostgreSQL. The optional suffix does not
     // identify another supply. RLS still filters this bounded SELECT.
     const {data,error}=await db.from('supplies').select('id,cups,current_tariff')
       .like('cups_key',key+'%').limit(3);
     if(!current()){
       if(token===cupsLookupToken && roleOK() && mounted)lookupStatus('Búsqueda descartada al editar los datos. Pulsa Buscar última factura para repetirla.');
       return;
     }
     if(error)throw error;
     if(!Array.isArray(data))throw Error('Respuesta inesperada del histórico');
     const matches=data.filter(row=>row?.id && adapter.cupsKey(row.cups)===key);
     if(!matches.length){lookupStatus('No se ha encontrado un suministro accesible con ese CUPS. Puedes cargar un PDF o completar los datos manualmente.');return;}
     if(matches.length!==1){lookupStatus('CUPS ambiguo en el histórico. Revisa los suministros; no se ha precargado ninguna factura.');return;}
     const row=matches[0];
     await setSupply({supplyId:row.id,cups:row.cups,tariff:row.current_tariff},{latest:true,editableCups:true});
   }catch(error){if(current())lookupStatus('No se pudo consultar el histórico: '+error.message);}
 }
 function clearInvoices(){invoices=[];selected=[];const box=$('simInvoiceList');if(box)box.textContent=supply?'Consultando histórico…':'Sin CUPS seleccionado.';}
 async function loadInvoices({latest=false}={}){
   clearInvoices();const id=supply?.supplyId,token=++invoiceToken,startRevision=calcRevision;
   if(!roleOK()||!id||!window.ibtSupabase){msg('Suministro sin identificador central, no se puede precargar histórico.');return;}
   try{
     const {data,error}=await window.ibtSupabase.from('invoices')
       .select('id,invoice_number,billing_start,billing_end,billing_days,tariff,validation_status,superseded_by,consumption_kwh,energy_cost_eur,power_cost_eur')
       .eq('supply_id',id).eq('validation_status','valid').is('superseded_by',null)
       .order('billing_end',{ascending:false,nullsFirst:false})
       .order('billing_start',{ascending:false,nullsFirst:false}).order('id',{ascending:false}).limit(150);
     if(error)throw error;
     if(token!==invoiceToken||supply?.supplyId!==id||!roleOK())return;
     if(!Array.isArray(data))throw Error('Respuesta inesperada del histórico');
     invoices=data.filter(v=>v.validation_status==='valid'&&!v.superseded_by);
     const box=$('simInvoiceList');box.replaceChildren();
     if(!invoices.length){box.textContent='Sin facturas válidas disponibles en este CUPS.';lookupStatus('CUPS encontrado, sin facturas válidas no sustituidas. Puedes cargar un PDF.');return;}
     for(const row of invoices){
       const label=document.createElement('label');
       label.style.cssText='display:flex;align-items:center;gap:8px;padding:4px 0';
       const check=document.createElement('input');check.type='checkbox';check.value=row.id;
       check.addEventListener('change',()=>{
         selected=[...box.querySelectorAll('input:checked')].map(e=>e.value);
         invalidate();text('simInvoiceStatus','Seleccionadas '+selected.length+' factura(s). Precarga para revisar los datos.');
       });
       label.append(check,document.createTextNode((row.invoice_number||'Factura')+' · '+(row.billing_start||'?')+' a '+(row.billing_end||'?')));
       box.append(label);
     }
     if(latest && startRevision===calcRevision && !hasPdf){
       const last=invoices[0];
       if(!Object.hasOwn(core().periods,last.tariff)){
         lookupStatus('La última factura válida tiene una tarifa no soportada. No se ha precargado.');return;
       }
       $('simAccess').value=last.tariff;offerChange();
       selected=[last.id];
       for(const check of box.querySelectorAll('input'))check.checked=check.value===last.id;
       lookupStatus('Comprobando detalle de la última factura válida: '+(last.invoice_number||'sin número')+'.');
       const applied=await preload();
       if(token!==invoiceToken || supply?.supplyId!==id || !roleOK())return;
       if(applied){
         lookupStatus('Última factura válida precargada: '+(last.invoice_number||'sin número')+
           ' - '+last.billing_start+' a '+last.billing_end+'. Revisa los datos antes de calcular.');
         return true;
       }
       lookupStatus('La última factura no se ha aplicado. Revisa el aviso; no se sustituyen datos que hayas editado.');
     }
   }catch(error){if(token===invoiceToken && roleOK())lookupStatus('No se pudo consultar histórico: '+error.message);}
 }
 async function preload(){
   if(!roleOK()||!supply?.supplyId||!selected.length)return;
   if(hasPdf){msg('Hay PDF pendientes: revísalos o retíralos antes de precargar el histórico.');return false;}
   const startRevision=calcRevision,loadToken=invoiceToken,loadSupplyId=supply.supplyId;
   const items=invoices.filter(inv=>selected.includes(inv.id));
   if(items.length!==selected.length){msg('Se ha perdido alguna selección.');return;}
   const ranges=window.EBTSimulatorInvoiceAdapter?.validateStoredInvoiceRanges?.(items);
   if(!ranges?.ok){msg(ranges?.reason||'Periodos no validados; operación detenida.');return;}
   const access=$('simAccess').value,[np,ne]=core().periods[access];
   if(items.some(v=>v.tariff&&v.tariff!==access)){msg('Las facturas seleccionadas no pertenecen a la misma tarifa.');return;}
   try{
     const token=invoiceToken,targetSupplyId=supply.supplyId;
     const ids=items.map(v=>v.id),db=window.ibtSupabase;
     const [a,b]=await Promise.all([
       db.from('invoice_energy_periods').select('invoice_id,period,consumption_kwh,energy_cost_eur').in('invoice_id',ids),
       db.from('invoice_power_periods').select('invoice_id,period,contracted_kw,billed_power_eur').in('invoice_id',ids)
     ]);
     if(a.error||b.error)throw a.error||b.error;
     if(token!==invoiceToken || supply?.supplyId!==targetSupplyId || startRevision!==calcRevision || !roleOK())return;
     const integrity=window.EBTSimulatorInvoiceAdapter?.validateStoredDetailTotals?.(items,a.data,b.data);
     if(!integrity?.ok){msg(integrity?.reason||'Totales del histórico no comprobables.');return;}
     const days=ranges.days;
     const annualVerified=ranges.continuous && (days===365||days===366) &&
       items.every(inv=>number(inv.consumption_kwh)!==null);
     const annualKwh=annualVerified ? items.reduce((sum,inv)=>sum+number(inv.consumption_kwh),0) : null;
     $('simMode').value='compare';modeChange();set('simDays',days);
     set('simAnnual',annualKwh);
     const cautions=[];
     function fill(kind,list,count){
       for(let i=0;i<count;i++){
         const groups=ids.map(id=>(list||[]).filter(v=>v.invoice_id===id&&Number(v.period)===i+1));
         let qty=null,cost=null;
         if(groups.every(g=>g.length===1)){
           const rows=groups.map(g=>g[0]),qfield=kind==='power'?'contracted_kw':'consumption_kwh',cfield=kind==='power'?'billed_power_eur':'energy_cost_eur';
           if(rows.every(r=>number(r[qfield])!==null)){
             if(kind==='power'){
               const contracted=rows.map(r=>number(r[qfield]));
               if(contracted.every(v=>Math.abs(v-contracted[0])<0.0001))qty=contracted[0];
               else cautions.push('Potencia P'+(i+1)+' distinta en el histórico: no se calcula una media.');
             }else qty=rows.reduce((sum,r)=>sum+number(r[qfield]),0);
           }
           if(rows.every(r=>number(r[cfield])!==null))cost=rows.reduce((sum,r)=>sum+number(r[cfield]),0);
         }
         set('sim-'+kind+'-'+i+'-quantity',qty);
         set('sim-'+kind+'-'+i+'-currentCost',cost);
       }
     }
     fill('power',b.data,np);fill('energy',a.data,ne);
     text('simInvoiceStatus','Precargados '+items.length+' documentos, '+days+' días. '+
       (annualVerified?'Consumo anual completo y acreditado: '+annualKwh+' kWh.':'Consumo anual pendiente: no hay 365/366 días consecutivos comprobables.')+
       ' Campos sin dato = pendientes, nunca cero. '+cautions.join(' '));
     invalidate();
     dataOrigin={type:'historic_invoice_detail',invoices:items.map(i=>({id:i.id,number:i.invoice_number,from:i.billing_start,to:i.billing_end})),
       annualBreakdown:annualVerified?{days,energy:Array.from({length:ne},(_,i)=>number($('sim-energy-'+i+'-quantity').value))}:null,userModified:false};
     return true;
   }catch(error){if(roleOK() && loadToken===invoiceToken && supply?.supplyId===loadSupplyId && startRevision===calcRevision)msg('Precarga rechazada: '+error.message);}
 }
 async function prefillSupplyFees(next){
   const id=next?.supplyId,token=invoiceToken,startRevision=calcRevision;
   if(!id || !roleOK() || !window.ibtSupabase)return;
   try{
     const {data,error}=await window.ibtSupabase.rpc('get_internal_supply_commercial_fee',{p_supply_id:id});
     if(error)throw error;
     if(!data?.ok || token!==invoiceToken || supply?.supplyId!==id || startRevision!==calcRevision || !roleOK())return;
     const shape=core().periods[$('simAccess')?.value];
     if(!shape)return;
     // Supply fee units: energy €/kWh, power €/kW/day.
     // Simulator commercial fee units: energy €/MWh, power €/kW/year.
     for(const [kind,count,multiplier] of [['energy',shape[1],1000],['power',shape[0],365]]){
       for(let i=0;i<count;i++){
         const raw=data[kind]?.['P'+(i+1)];
         const n=number(raw);
         const target=$('sim-'+kind+'-'+i+'-fee');
         if(target && n!==null && target.value==='')target.value=String(Number((n*multiplier).toFixed(8)));
       }
     }
     if($('simOffer').value.startsWith('ABF 1P')){
       const source=$('sim-energy-0-fee')?.value;
       if(source && ['1','2'].some(i=>$('sim-energy-'+i+'-fee')?.value!==source)){
         ['1','2'].forEach(i=>set('sim-energy-'+i+'-fee',''));
         msg('FEE de energía por periodos distintos. Revisa el FEE único de la oferta ABF 1P.');
       }
     }
     invalidate();
     text('simFeeHint','FEE precargados del suministro como valores de trabajo, convertidos a las unidades del simulador. Los originales no se modifican.');
   }catch(error){text('simFeeHint','FEE internos no precargados. Revisa manualmente sus valores.');}
 }
 async function setSupply(next,{latest=false,editableCups=false}={}){
   if(!roleOK()||!next?.cups)return;
   cancelCupsLookup();typedCupsKey='';
   historyRequest++;dataOrigin=null;supply=next;invalidate();hasPdf=false;clearScreenshot();
   if($('simPdf'))$('simPdf').value='';
   text('simPdfStatus','');text('simSavedList','');
   set('simAnnual','');set('simDays','');set('simCups',next.cups);
   if($('simCups'))$('simCups').readOnly=!editableCups;
   $('simAccess').value=offers[next.tariff]?next.tariff:'2.0TD';offerChange();
   const np=core().periods[$('simAccess').value][0];
   for(let i=0;i<np;i++){const n=number(next['p'+(i+1)]);if(n!==null)set('sim-power-'+i+'-quantity',n);}
   window.dispatchEvent(new Event('ibt-simulator-context-changed'));
   msg('Suministro y facturas en modo lectura. Los FEE contractuales permanecen intactos.');
   lookupStatus('Consultando las facturas guardadas del CUPS.');
   const revision=calcRevision;
   const applied=await loadInvoices({latest});
   if(supply!==next || !roleOK() || hasPdf)return;
   // Sequence the FEE read after automatic invoice preloading, so neither
   // request invalidates the other. User edits still cancel late responses.
   if(applied || revision===calcRevision)await prefillSupplyFees(next);
 }
 function openForSupply(s){
   if(!roleOK())return;
   if(!mounted)mount();
   navigatingFromSupply=true;
   $('simuladorNav')?.click();
   navigatingFromSupply=false;
   void setSupply(s,{latest:true});
 }
 // Applies only a reviewed, structured draft from the shared parser adapter.
 // The proposal's FEE remains an editable commercial value, never a supply write.
 function context(){
   return {supplyId:supply?.supplyId||null,cups:supply?.cups||$('simCups')?.value||'',
     tariff:supply?.tariff||null};
 }
 function applyPdfDraft(draft){
   if(!roleOK()||!draft||typeof draft!=='object')return {ok:false,reason:'invalid_draft'};
   const access=String(draft.access||''),shape=core().periods[access];
   const adapter=window.EBTSimulatorInvoiceAdapter;
   if(!shape || !adapter || !Array.isArray(draft.power) || !Array.isArray(draft.energy) ||
     draft.power.length!==shape[0] || draft.energy.length!==shape[1] ||
     !Number.isInteger(draft.days) || draft.days<1 || draft.days>1096)
      return {ok:false,reason:'invalid_periods'};
   const canonical=adapter.cupsKey(draft.cups),expected=adapter.cupsKey(context().cups);
   if(!canonical || (expected && canonical!==expected) ||
     (supply?.tariff && access!==String(supply.tariff).trim()))
      return {ok:false,reason:'cups_or_tariff_mismatch'};
   const valid=value=>value===null||(typeof value==='number'&&Number.isFinite(value)&&value>=0);
   if([...draft.power,...draft.energy].some(row=>!row ||
       !valid(row.quantity)||!valid(row.currentCost)))
      return {ok:false,reason:'unverified_period_values'};
   const oldAccess=$('simAccess').value,fees={};
   if(oldAccess===access){
     for(const kind of ['power','energy']){
       const count=shape[kind==='power'?0:1];
       fees[kind]=Array.from({length:count},(_,i)=>$('sim-'+kind+'-'+i+'-fee')?.value||'');
     }
   }
   $('simMode').value='compare';
   $('simAccess').value=access;
   offerChange();
   $('simCups').value=supply?.cups||draft.cups;
   // The CUPS imported from a PDF is immutable for this draft. A new CUPS requires
   // a fresh manual simulation, otherwise provenance could point to a different supply.
   $('simCups').readOnly=true;
   set('simDays',draft.days);
   // Annual consumption is never inferred from partial invoice coverage.
   set('simAnnual','');
   for(const kind of ['power','energy']){
     draft[kind].forEach((row,i)=>{
       set('sim-'+kind+'-'+i+'-quantity',row.quantity);
       set('sim-'+kind+'-'+i+'-currentCost',row.currentCost);
       if(fees[kind] && fees[kind][i])set('sim-'+kind+'-'+i+'-fee',fees[kind][i]);
     });
   }
   hasPdf=false;
   invoiceToken++;
   invalidate();
   dataOrigin={type:'local_pdf_common_parsers',invoices:Array.isArray(draft.sourceInvoices)?structuredClone(draft.sourceInvoices):[],userModified:false};
   text('simPdfStatus','PDF revisados y aplicados al formulario. Sin escrituras en el histórico.');
   msg('Datos de facturas revisados y aplicados en memoria, del '+draft.from+' al '+draft.to+
     '. Completa los campos pendientes; ni el maestro ni el histórico se han modificado.');
   return {ok:true,complete:!!draft.complete};
 }
  function attachImage(file){
   if(!file||!file.type.startsWith('image/'))return;
   if(file.size>8*1024*1024){msg('La captura supera 8 MB.');return;}
   if(previewUrl)URL.revokeObjectURL(previewUrl);
   previewUrl=URL.createObjectURL(file);
   $('simScreenshotPreview').src=previewUrl;$('simScreenshotPreview').hidden=false;
   msg('Captura local. Transcribe únicamente periodos e importes legibles. No se reparte el consumo anual por estimación.');
 }
 function mount(){
   if(mounted||!$('simulatorMount'))return;
   mounted=true;
   $('simulatorMount').innerHTML=
    '<div class="sim-fields"><label>Modalidad<select id="simMode"><option value="compare">Comparativa</option><option value="new">Alta nueva</option></select></label>'
    +'<label>CUPS (opcional)<input id="simCups" placeholder="Sin suministro"></label>'
    +'<label>Tarifa<select id="simAccess"><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option></select></label>'
    +'<label>Oferta SEA<select id="simOffer"></select></label><label>Fecha oferta<input id="simDate" type="date"></label>'
    +'<label>Días facturados<input id="simDays" type="number" step="1" min="1" placeholder="Pendiente"></label>'
    +'<label>Consumo anual acreditado (kWh)<input id="simAnnual" type="number" step="any" min="0" placeholder="Sin dato"></label></div>'
    +'<div class="sim-actions"><button id="simCupsSearch" type="button" class="secondary">Buscar última factura</button><span id="simLookupStatus" role="status" aria-live="polite">Al introducir un CUPS se busca su última factura válida guardada.</span></div>'
    +'<div id="simPdfDrop" class="sim-pdf-drop" role="button" tabindex="0" aria-controls="simPdf">Arrastra aquí una o varias facturas PDF, o pulsa para seleccionarlas. Lectura local, sin guardar en el histórico.</div>'
    +'<p id="simModeHelp"></p><details class="sim-documents"><summary>Seleccionar facturas de este CUPS</summary>'
    +'<div id="simInvoiceList">Selecciona un suministro.</div><button id="simPreload" type="button" class="secondary">Precargar seleccionadas</button><p id="simInvoiceStatus"></p></details>'
    +'<details class="sim-documents"><summary>PDF y capturas (revisión local)</summary><label>Facturas PDF<input id="simPdf" type="file" accept=".pdf" multiple></label><p id="simPdfStatus"></p>'
    +'<label>Captura<input id="simScreenshot" type="file" accept="image/*"></label><img id="simScreenshotPreview" hidden alt="Captura de consumo para transcripción manual" style="max-width:100%;max-height:300px;object-fit:contain">'
    +'<p>También puedes pegar una captura aquí. Los PDF que todavía no se han leído no se calculan.</p></details>'
    +'<div id="simRows"></div><p id="simFeeHint"></p><div class="sim-actions"><button class="primary" id="simCalculate" type="button">Calcular</button><button class="secondary" id="simCopy" disabled type="button">Copiar para WOLF</button><button class="secondary" id="simSave" disabled type="button">Guardar simulación</button><button class="secondary" id="simSaved" type="button">Consultar simulaciones guardadas</button></div><div id="simSavedList"></div>'
    +'<p id="simWarning" hidden style="font-weight:700;color:#9e3b24">Más de 30.000 kWh/año. Solicitar autorización a SEA.</p>'
    +'<p id="simMessage" role="status" aria-live="polite">Pendiente de tarifario. Revisa antes de calcular.</p>'
    +'<section id="simResults" hidden><h3>Comparativa de términos de energía y potencia</h3><p id="simVersionUsed"></p><div class="sim-kpis">'
    +'<div>Coste actual<strong id="simCurrent"></strong></div><div>Propuesta EBT<strong id="simProposed"></strong></div><div>Diferencia<strong id="simDifference"></strong></div>'
    +'<div>Comisión potencia<strong id="simPowerCommission"></strong></div><div>Comisión energía<strong id="simEnergyCommission"></strong></div><div>Comisión total<strong id="simCommission"></strong></div>'
    +'</div><p>Solo términos de potencia y energía. No incluye impuestos ni conceptos ajenos. Los resultados no son promesas de ahorro.</p></section>';
   const style=$('simulatorStyle')||document.createElement('style');style.id='simulatorStyle';style.textContent=
    '#simulatorMount .sim-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}#simulatorMount .sim-fields label{display:grid;gap:5px}#simulatorMount .sim-table{width:100%;min-width:610px;border-collapse:collapse}#simulatorMount .sim-table th,#simulatorMount .sim-table td{padding:7px;border-bottom:1px solid #d5e0df;text-align:center}#simulatorMount .sim-amount{width:100%;min-width:80px;max-width:140px}#simulatorMount .sim-documents{padding:12px;border:1px solid #d6e3e1;border-radius:8px;margin:12px 0}#simulatorMount .sim-actions{display:flex;gap:12px;flex-wrap:wrap;margin:15px 0}#simulatorMount .sim-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}#simulatorMount .sim-kpis>div{border:1px solid #d6e3e1;padding:12px;border-radius:8px;display:grid;gap:8px}';
   style.textContent+='#simulatorMount .sim-pdf-drop{border:2px dashed #008c82;border-radius:8px;padding:18px;margin:12px 0;cursor:pointer;background:#f2faf8}#simulatorMount .sim-pdf-drop.drag,#simulatorMount .sim-pdf-drop:focus-visible{background:#dcefeb;outline:2px solid #008c82;outline-offset:2px}';
   if(!style.isConnected)document.head.append(style);
   set('simDate',today());offerChange();
   $('simAccess').addEventListener('change',()=>{markEdited();offerChange();invalidate();});
   $('simCups').addEventListener('input',cupsEdited);
   $('simCups').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void lookupCups();}});
   $('simCupsSearch').addEventListener('click',()=>void lookupCups());
   $('simOffer').addEventListener('change',()=>{markEdited();periodRows({preserve:true});});
   $('simMode').addEventListener('change',()=>{markEdited();modeChange();});
   for(const id of ['simDate','simDays','simAnnual'])$(id).addEventListener('input',()=>{markEdited();invalidate();});
   $('simCalculate').addEventListener('click',()=>void calculate());
   $('simCopy').addEventListener('click',()=>void copyWolf());
   $('simSave').addEventListener('click',()=>void saveSimulation());
   $('simSaved').addEventListener('click',()=>void savedHistory());
   $('simPreload').addEventListener('click',()=>void preload());
   $('simPdf').addEventListener('change',()=>{
      cancelCupsLookup();
      hasPdf=$('simPdf').files.length>0;
      text('simPdfStatus',hasPdf?'PDF pendientes de lectura con parsers comunes. Se bloquea el cálculo hasta retirar o validar los documentos.':'');
      invalidate();
   });
   $('simScreenshot').addEventListener('change',e=>attachImage(e.target.files?.[0]));
   $('simulatorMount').onpaste=e=>{
      const item=[...(e.clipboardData?.items||[])].find(x=>x.type.startsWith('image/'));
      if(item){attachImage(item.getAsFile());e.preventDefault();}
   };
 }
 let sessionKey=null;
 function sync(){
   const profile=window.ibtCurrentProfile;
   const nextKey=JSON.stringify([profile?.id||null,profile?.role||null,profile?.active!==false]);
   const changed=nextKey!==sessionKey;
   sessionKey=nextKey;
   $('simuladorNav')?.classList.toggle('hidden',!roleOK());
   if(!roleOK() || changed){
     cancelCupsLookup();typedCupsKey='';
     calcRevision++;historyRequest++;
     supply=null;invoices=[];selected=[];calculation=null;chosenTariff=null;lastInput=null;saveKey=null;dataOrigin=null;hasPdf=false;invoiceToken++;
     window.dispatchEvent(new Event('ibt-simulation-invalidated'));
     clearScreenshot();
     if($('simulatorMount'))$('simulatorMount').replaceChildren();
     if(!roleOK() && $('simuladorView'))$('simuladorView').classList.add('hidden');
     mounted=false;
   }
   if(roleOK() && !mounted)mount();
 }
 function openManual(){
   if(!roleOK() || navigatingFromSupply || !mounted)return;
   cancelCupsLookup();typedCupsKey='';lookupStatus('Introduce un CUPS o arrastra una factura PDF.');
   historyRequest++;supply=null;invoiceToken++;invoices=[];selected=[];dataOrigin=null;hasPdf=false;clearScreenshot();
   for(const id of ['simCups','simDays','simAnnual'])set(id,'');
   text('simFeeHint','');
   if($('simCups'))$('simCups').readOnly=false;
   if($('simPdf'))$('simPdf').value='';
   text('simPdfStatus','');text('simSavedList','');
   $('simMode').value='compare';periodRows();
   $('simInvoiceList').textContent='Sin CUPS seleccionado.';
   text('simInvoiceStatus','');
   window.dispatchEvent(new Event('ibt-simulator-context-changed'));
   msg('Entrada manual. Ningún suministro se crea ni se modifica al abrir o calcular.');
 }
 $('simuladorNav')?.addEventListener('click',openManual);
 document.addEventListener('click',e=>{
   const button=e.target.closest('.sim-supply');
   if(!button || button.closest('#cupsBody') || !roleOK())return;
   e.preventDefault();e.stopPropagation();
   openForSupply(window.EnergyMaster?.find(button.dataset.cups));
 });
 $('simSupplyFromEditor')?.addEventListener('click',()=>{
   const next=window.EnergyMaster?.find($('clientCups')?.value);
   if(!next){window.alert('Primero guarda y válida el suministro para simular desde su CUPS.');return;}
   if(!window.confirm('Se abrirá el simulador con los datos guardados. Los cambios de ficha sin guardar se descartarán.'))return;
   $('cancelClient')?.click();openForSupply(next);
 });
 window.IBTSimulator=Object.freeze({openForSupply,context,applyPdfDraft,open:()=>{if(roleOK())$('simuladorNav')?.click()}});
 window.addEventListener('ibt-role-changed',sync);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync,{once:true});else sync();
})();
