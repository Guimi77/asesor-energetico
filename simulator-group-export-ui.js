/* Read-only export for an exact commercial portfolio. Scopes every invoice read to
   the authorized group; no contacts, IBAN, raw invoices, or DB writes. */
(function(root){
'use strict';
const common=typeof module==='object'&&module.exports;
const domain=()=>common?require('./simulator-group-workbook.js'):root.EBTGroupWorkbook;
const adapt=()=>common?require('./simulator-invoice-adapter.js'):root.EBTSimulatorInvoiceAdapter;
const num=x=>((typeof x==='number'||typeof x==='string'&&x.trim()!=='')&&Number.isFinite(Number(x))&&Number(x)>=0)?Number(x):null;
const chunk=(values,size)=>Array.from({length:Math.ceil(values.length/size)},(_,i)=>values.slice(i*size,(i+1)*size));
const limitMs=30000;
function check(current){if(!current())throw Error('Exportación cancelada al cambiar el grupo o la sesión.');}
async function request(task,current,label){
 check(current);let timer;
 try{
   const result=await Promise.race([Promise.resolve(task),new Promise((_,no)=>timer=setTimeout(()=>no(Error('Tiempo agotado consultando '+label)),limitMs))]);
   check(current);
   if(result?.error)throw Error('No se pudo consultar '+label+'.');
   return result?.data;
 }finally{clearTimeout(timer);}
}
async function mapBatches(batches,fn,current){
 const out=[];let cursor=0;
 const runners=Array.from({length:Math.min(4,batches.length)},async()=>{
   for(;;){check(current);const i=cursor++;if(i>=batches.length)return;
     out[i]=await fn(batches[i],i);
     // Yield to the UI after each service batch.
     await new Promise(resolve=>setTimeout(resolve,0));
   }
 });
 await Promise.all(runners);return out.flat();
}
async function pageRows(make,current,label){
 const rows=[],page=500;
 for(let offset=0;offset<=200000;offset+=page){
   const next=await request(make(offset,offset+page-1),current,label);
   if(!Array.isArray(next))throw Error('Respuesta inesperada consultando '+label+'.');
   rows.push(...next);if(next.length<page)return rows;
 }
 throw Error('Demasiados registros; divide el grupo y vuelve a intentar.');
}
function currentRetailer(supply,bills){
 if(domain().retailerKind(supply.currentRetailer))return supply.currentRetailer;
 const isDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
 const valid=bills.filter(b=>b.validation_status==='valid'&&!b.superseded_by&&isDate(b.billing_start)&&isDate(b.billing_end)&&b.billing_start<=b.billing_end)
   .sort((a,b)=>b.billing_end.localeCompare(a.billing_end)||b.billing_start.localeCompare(a.billing_start));
 const latest=valid[0];
 if(!latest)return supply.currentRetailer||'';
 const kind=domain().retailerKind(latest.retailer);
 const samePeriod=valid.filter(b=>b.billing_start===latest.billing_start&&b.billing_end===latest.billing_end);
 return kind&&samePeriod.every(b=>domain().retailerKind(b.retailer)===kind)?String(latest.retailer).trim():supply.currentRetailer||'';
}
async function fetchEvidence(db,supplies,current,onProgress=()=>{}){
 const ids=supplies.map(x=>x.id),idSet=new Set(ids);
 if(idSet.size!==ids.length||ids.some(x=>!x))throw Error('Suministros del grupo no identificados.');
 let completed=0;
 const head=await mapBatches(chunk(ids,40),async(batch)=>{
   const rows=await pageRows((a,b)=>db.from('invoices')
     .select('id,supply_id,invoice_number,billing_start,billing_end,billing_days,tariff,retailer,validation_status,superseded_by,consumption_kwh,energy_cost_eur,power_cost_eur')
     .in('supply_id',batch).eq('validation_status','valid').is('superseded_by',null).order('id').range(a,b),current,'facturas del grupo');
   if(rows.some(x=>!batch.includes(x.supply_id)||!x.id))throw Error('El histórico devolvió una factura ajena al lote.');
   completed+=batch.length;onProgress('Consultando histórico · '+completed+'/'+ids.length+' CUPS');
   return rows;
 },current);
 const invoiceIds=new Set(head.map(x=>x.id));
 if(invoiceIds.size!==head.length||head.some(x=>!idSet.has(x.supply_id)))throw Error('Facturas duplicadas o ajenas al grupo.');
 const bySupply=new Map();for(const bill of head){if(!bySupply.has(bill.supply_id))bySupply.set(bill.supply_id,[]);bySupply.get(bill.supply_id).push(bill);}
 const selected=[...new Map(supplies.flatMap(s=>{
   const bills=bySupply.get(s.id)||[],latest=domain().latestInvoice(bills).bill;
   return [...(domain().yearWindow(bills,s.access).bills||[]),...(latest?[latest]:[])];
 }).map(b=>[b.id,b])).values()];
 const selectedIds=selected.map(x=>x.id),selectedSet=new Set(selectedIds);
 onProgress('Leyendo periodos de '+selectedIds.length+' facturas comprobables…');
 const periodRead=(table,fields)=>mapBatches(chunk(selectedIds,80),async(batch)=>{
   const rows=await pageRows((a,b)=>db.from(table).select(fields).in('invoice_id',batch).order('invoice_id').order('period').range(a,b),current,'periodos de factura');
   if(rows.some(x=>!batch.includes(x.invoice_id)))throw Error('Periodo de factura ajeno al lote.');
   return rows;
 },current);
 // Sequence the two detail tables: at most four concurrent requests throughout.
 const energy=await periodRead('invoice_energy_periods','invoice_id,period,consumption_kwh,energy_cost_eur');
 const power=await periodRead('invoice_power_periods','invoice_id,period,contracted_kw,billed_power_eur');
 const billSupply=new Map(selected.map(b=>[b.id,b.supply_id]));
 function groupDetails(rows){const out=new Map();for(const row of rows){if(!selectedSet.has(row.invoice_id))throw Error('Periodo no solicitado.');const id=billSupply.get(row.invoice_id);if(!out.has(id))out.set(id,[]);out.get(id).push(row);}return out;}
 const en=groupDetails(energy),pw=groupDetails(power);
 return supplies.map(s=>{
   const bills=bySupply.get(s.id)||[],energyRows=en.get(s.id)||[],powerRows=pw.get(s.id)||[];
   return {...s,currentRetailer:currentRetailer(s,bills),period:domain().periodEvidence(s,bills,energyRows,powerRows),annualEligibility:domain().annualEvidence(s,bills,energyRows,powerRows)};
 });
}
function membership(groupId,master,remote){
 if(remote?.ok!==true||!Array.isArray(remote.groups)||!remote.members||typeof remote.members!=='object')throw Error('No se pudo verificar el grupo comercial central.');
 const group=remote.groups.find(x=>x.id===groupId);
 if(!group)throw Error('El grupo comercial ya no existe.');
 const remoteIds=Object.entries(remote.members).filter(([,id])=>id===groupId).map(([id])=>id).sort();
 const local=master.filter(s=>s.portfolioId===groupId),localIds=local.map(s=>s.supplyId).sort();
 if(!remoteIds.length||localIds.length!==remoteIds.length||localIds.some((id,i)=>id!==remoteIds[i]))throw Error('El maestro y el grupo central no coinciden. Recarga Clientes antes de exportar.');
 const supplies=local.map(s=>({id:s.supplyId,cups:s.cups,access:String(s.tariff||'').trim(),name:String(s.alias||s.supplyName||s.address||s.holder||s.cups),currentRetailer:String(domain().retailerKind(s.manualRetailer)?s.manualRetailer:s.retailer||'').trim(),power:[1,2,3,4,5,6].map(i=>num(s['p'+i]))}));
 if(supplies.some(s=>!adapt().cupsKey(s.cups))||new Set(supplies.map(s=>adapt().cupsKey(s.cups))).size!==supplies.length)throw Error('El grupo contiene CUPS inválidos o duplicados.');
 return {group:String(group.alias||group.name||'Grupo comercial'),supplies};
}
function membershipSignature(supplies){
 return JSON.stringify(supplies.map(s=>[s.id,s.cups,s.access,s.power,s.currentRetailer]).sort((a,b)=>a[0].localeCompare(b[0])));
}
function referenceMap(rows,date){
 const out=Object.create(null),seen=new Set();
 for(const r of rows||[]){
   if(!r?.product||seen.has(r.product)||typeof r.valid_from!=='string'||typeof r.valid_until!=='string'||r.valid_from>date||r.valid_until<date)continue;
   seen.add(r.product);
   const min=num(r.rate_min),max=num(r.rate_max),monthly=num(r.monthly_contract_eur);
   if(min===null||max===null||min!==max||max>10000||monthly===null||r.evidence_kind!=='product')continue;
   out[r.product]={min,max,monthly,kind:'product'};
 }
 return out;
}
if(common){module.exports={fetchEvidence,membership,membershipSignature,referenceMap,currentRetailer};return;}
const allowed=()=>['admin','staff'].includes(root.ibtCurrentProfile?.role)&&root.ibtCurrentProfile?.active!==false&&Boolean(root.ibtCurrentProfile?.id);
const session=()=>JSON.stringify([root.ibtCurrentProfile?.id,root.ibtCurrentProfile?.role,root.ibtCurrentProfile?.active]);
let generation=0,active=false;
function invalidate(){generation++;active=false;root.document.querySelectorAll('.group-sim-export').forEach(button=>{button.disabled=false;});}
root.addEventListener('ibt-role-changed',invalidate);
root.addEventListener('energy-master-ready',invalidate);
async function exportGroup(button){
 if(!allowed()||active||!button?.isConnected)return;
 const token=++generation,actor=session(),db=root.ibtSupabase,groupId=button.dataset.portfolioId;
 const current=()=>token===generation&&allowed()&&actor===session()&&button.isConnected;
 const status=button.parentElement.querySelector('.group-sim-export-status');
 const progress=t=>{if(current()&&status)status.textContent=t;};
 active=true;button.disabled=true;button.setAttribute('aria-busy','true');
 try{
   if(!db||!root.ExcelJS||!domain()||!groupId)throw Error('Librerías o sesión no disponibles.');
   progress('Verificando grupo comercial…');
   const remote=await request(db.rpc('get_internal_supply_portfolios'),current,'grupo comercial');
   const {group,supplies}=membership(groupId,root.EnergyMaster?.all()||[],remote);
   const initialMembership=membershipSignature(supplies);
   const now=new Date(),date=new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
   const seaNeeded=supplies.some(s=>['2.0TD','3.0TD','6.1TD'].includes(s.access)),fenieNeeded=supplies.some(s=>['2.0TD','3.0TD','3.0TDVE'].includes(s.access));
   const readCatalog=read=>request(Promise.resolve().then(read),current,'tarifario');
   progress('Consultando tarifarios privados…');
   const [sea,fenie]=await Promise.all([seaNeeded?readCatalog(()=>db.rpc('get_sea_tariff_catalog')):[],fenieNeeded?readCatalog(()=>db.from('fenie_fixed_tariff_versions').select('id,effective_from,state,offers').order('effective_from',{ascending:false})):[]]);
   if(!Array.isArray(sea)||!Array.isArray(fenie))throw Error('No se han consultado todos los tarifarios aplicables.');
   const withEvidence=await fetchEvidence(db,supplies,current,progress);
   let refs={};
   if(fenieNeeded){
     try{
       const rows=await request(db.from('fenie_variable_commission_estimates').select('product,valid_from,valid_until,rate_min,rate_max,evidence_kind,monthly_contract_eur').order('valid_from',{ascending:false}),current,'retribuciones Feníe');
       if(Array.isArray(rows))refs=referenceMap(rows,date);
     }catch(error){check(current);/* missing remuneration stays unknown, not zero */}
   }
   const finalRemote=await request(db.rpc('get_internal_supply_portfolios'),current,'composición final del grupo');
   const finalMembership=membership(groupId,root.EnergyMaster?.all()||[],finalRemote);
   if(membershipSignature(finalMembership.supplies)!==initialMembership)throw Error('El grupo o sus suministros cambiaron durante la exportación. Vuelve a intentar.');
   check(current);
   progress('Generando Excel editable · '+withEvidence.length+' CUPS…');
   await new Promise(resolve=>setTimeout(resolve,0));check(current);
   const wb=domain().buildWorkbook(root.ExcelJS,{group,date,supplies:withEvidence,sea,fenie,references:refs});
   const bytes=await wb.xlsx.writeBuffer();check(current);
   const file=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),url=URL.createObjectURL(file),a=document.createElement('a');
   a.href=url;a.download='Simulacion_general_'+group.replace(/[^\p{L}\p{N}_ -]/gu,'_').slice(0,90)+'_'+date+'.xlsx';
   document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
   progress('Excel generado · '+withEvidence.length+' CUPS. No se han guardado contratos.');
 }catch(error){if(current())progress(error.message||'No se pudo exportar.');}
 finally{if(token===generation){active=false;button.disabled=false;button.removeAttribute('aria-busy');}}
}
document.addEventListener('click',event=>{const b=event.target.closest?.('.group-sim-export');if(!b)return;event.preventDefault();event.stopPropagation();void exportGroup(b);});
})(globalThis);
