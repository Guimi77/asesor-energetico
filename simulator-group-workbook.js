/* Internal group workbook: validated historical inputs, private fixed tariff snapshots,
   latest validated invoice quantities and editable fees, native Excel formulas. No persistence or account data. */
(function(root){
'use strict';
const common=typeof module==='object'&&module.exports;
const core=()=>common?require('./simulator-core.js'):root.EBTSimulatorCore;
const adapter=()=>common?require('./simulator-invoice-adapter.js'):root.EBTSimulatorInvoiceAdapter;
const catalog=()=>common?require('./simulator-fenie-catalog.js'):root.EBTFenieCatalog;
const scenario=()=>common?require('./simulator-fenie-scenario.js'):root.EBTFenieScenario;
const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v.trim())&&Number.isFinite(Number(v))?Number(v):null;
const text=v=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,250).trim():'';
const nsum=a=>a.reduce((s,n)=>s+n,0);
const pad=(a,n)=>Array.from({length:n},(_,i)=>a?.[i]??null);
const MS=86400000;
function span(inv){
 if(!scenario().date(inv.billing_start)||!scenario().date(inv.billing_end)||!Number.isInteger(inv.billing_days))return null;
 const start=Date.parse(inv.billing_start+'T00:00:00Z'),end=Date.parse(inv.billing_end+'T00:00:00Z');
 const diff=(end-start)/MS,days=inv.billing_days;
 return days>0&&days<=1096&&diff>=0&&(days===diff||days===diff+1)?{start,end:end+(days===diff+1?MS:0),days}:null;
}
// Generalize the existing simulator's conservative annual-history window to supported access shapes.
// Never choose an older anchor if newer valid history has a different tariff or incoherent dates.
function yearWindow(invoices,access){
 const rows=invoices.filter(x=>x?.validation_status==='valid'&&!x.superseded_by);
 if(!rows.length)return {reason:'Sin facturas válidas.'};
 if(!adapter()||!core().periods[access])return {reason:'Tarifa no soportada.'};
 if(rows.some(x=>!span(x)))return {reason:'Hay periodos de factura no verificables.'};
 rows.sort((a,b)=>span(b).end-span(a).end||span(b).start-span(a).start);
 const anchor=rows[0],end=span(anchor).end;
 if(anchor.tariff!==access)return {reason:'La última factura no coincide con la tarifa del suministro.'};
 const picked=[];let cursor=end;
 while(end-cursor<365*MS){
   const matches=rows.filter(x=>span(x).end===cursor);
   if(matches.length!==1||matches[0].tariff!==access)return {reason:'No hay un año continuo y no ambiguo de la misma tarifa.'};
   const row=matches[0];picked.push(row);cursor=span(row).start;
 }
 const result=adapter().validateStoredInvoiceRanges(picked);
 if(!result.ok||!result.continuous||![365,366].includes(result.days))return {reason:'No hay 365/366 días completos sin solapamientos.'};
 if(rows.some(row=>!picked.includes(row)&&span(row).start<end&&span(row).end>cursor))return {reason:'Hay facturas concurrentes con el año de referencia.'};
 return {bills:picked,...result};
}
function evidence(supply,invoices,energyRows,powerRows){
 const shape=core().periods[supply.access],master=pad(supply.power,6);
 const pending=reason=>({source:reason,days:null,from:'',to:'',power:master,energy:Array(6).fill(null),current:null,accredited:false});
 if(!shape)return pending('Tarifa pendiente o no soportada.');
 const win=yearWindow(invoices,supply.access);
 if(!win.bills)return pending(win.reason);
 const [np,ne]=shape,ids=new Set(win.bills.map(x=>x.id));
 const en=energyRows.filter(x=>ids.has(x.invoice_id)),pw=powerRows.filter(x=>ids.has(x.invoice_id));
 const p=Array(np).fill(null),e=Array(ne).fill(0);
 let billed=0,powerChanged=false;
 if(!adapter().validateStoredDetailTotals(win.bills,en,pw).ok)return pending('Los detalles no cuadran con las cabeceras.');
 for(const bill of win.bills){
   const ec=number(bill.energy_cost_eur),pc=number(bill.power_cost_eur),consumption=number(bill.consumption_kwh);
   if([ec,pc,consumption].some(x=>x===null))return pending('Cabeceras incompletas.');
   billed+=ec+pc;
   for(const [list,len,q,c,kind] of [[en,ne,'consumption_kwh','energy_cost_eur','e'],[pw,np,'contracted_kw','billed_power_eur','p']]){
     const detail=list.filter(x=>x.invoice_id===bill.id);
     if(detail.length!==len)return pending('Periodos de factura incompletos.');
     for(let i=0;i<len;i++){
       const m=detail.filter(x=>Number(x.period)===i+1);
       if(m.length!==1)return pending('Periodos duplicados o ausentes.');
       const qty=number(m[0][q]),cost=number(m[0][c]);
       if(qty===null||cost===null||(!qty&&cost>0))return pending('Cantidad o coste de periodo no verificable.');
       if(kind==='e')e[i]+=qty;
       else if(p[i]===null)p[i]=qty;
       else if(Math.abs(p[i]-qty)>0.0001)powerChanged=true;
     }
   }
 }
 // The historical comparison is valid only when the current contracted kW match measured kW.
 const changed=powerChanged||p.some((x,i)=>number(master[i])!==null&&Math.abs(x-master[i])>0.0001);
 return {source:changed?'Histórico anual; potencia actual distinta, coste no comparable.':'Histórico anual verificado.',
   days:win.days,from:win.from,to:win.to,power:pad(changed?master:p,6),energy:pad(e,6),
   current:changed?null:Math.round(billed*100)/100,accredited:!changed};
}
// The latest comparable invoice is independent from the annual eligibility evidence.
function latestInvoice(invoices){
 const valid=invoices.filter(x=>x?.validation_status==='valid'&&!x.superseded_by);
 if(!valid.length)return {reason:'Sin facturas válidas.'};
 if(valid.some(x=>!scenario().date(x.billing_start)||!scenario().date(x.billing_end)||x.billing_start>x.billing_end))return {reason:'Hay fechas de factura no verificables.'};
 valid.sort((a,b)=>b.billing_end.localeCompare(a.billing_end)||b.billing_start.localeCompare(a.billing_start));
 const bill=valid[0],period=span(bill);
 if(!period)return {reason:'Última factura: días de facturación incoherentes.'};
 if(valid.slice(1).some(x=>{const p=span(x);return p?p.start<period.end&&p.end>period.start:x.billing_end>=bill.billing_start;}))return {reason:'Última factura ambigua: periodos concurrentes.'};
 return {bill};
}
function periodEvidence(supply,invoices,energyRows,powerRows){
 const selected=latestInvoice(invoices),bill=selected.bill;
 const out={source:selected.reason||'',invoice:bill?.invoice_number||'',from:bill?.billing_start||'',to:bill?.billing_end||'',days:bill?.billing_days||null,access:bill?.tariff||'',
   energy:Array(6).fill(null),power:Array(6).fill(null),energyCost:Array(6).fill(null),powerCost:Array(6).fill(null),energyPrice:Array(6).fill(null),powerPrice:Array(6).fill(null),consumption:null,actual:null,complete:false};
 if(!bill)return out;
 const shape=core().periods[bill.tariff];
 if(!shape){out.source='Tarifa de factura no soportada.';return out;}
 const [np,ne]=shape;let coherent=true;
 const extract=(list,len,q,c,quantities,costs,prices,power)=>{
   const rows=list.filter(x=>x.invoice_id===bill.id);
   if(rows.length!==len||rows.some(x=>!Number.isInteger(Number(x.period))||Number(x.period)<1||Number(x.period)>len))coherent=false;
   for(let j=0;j<len;j++){
     const m=rows.filter(x=>Number(x.period)===j+1);
     if(m.length!==1){coherent=false;continue;}
     const qty=number(m[0][q]),cost=number(m[0][c]);
     quantities[j]=qty;costs[j]=cost;
     if(qty===null||cost===null||(!qty&&cost>0)){coherent=false;continue;}
     if(qty>0)prices[j]=cost/(qty*(power?out.days:1));
   }
 };
 extract(energyRows,ne,'consumption_kwh','energy_cost_eur',out.energy,out.energyCost,out.energyPrice,false);
 extract(powerRows,np,'contracted_kw','billed_power_eur',out.power,out.powerCost,out.powerPrice,true);
 const consumption=number(bill.consumption_kwh),ec=number(bill.energy_cost_eur),pc=number(bill.power_cost_eur);
 out.consumption=consumption;
 if([consumption,ec,pc].some(x=>x===null)||!coherent||Math.abs(nsum(out.energy.slice(0,ne))-consumption)>.15||
   Math.abs(nsum(out.energyCost.slice(0,ne))-ec)>.06||Math.abs(nsum(out.powerCost.slice(0,np))-pc)>.06){out.source='Última factura: detalle o cabeceras no verificables.';return out;}
 out.actual=ec+pc;
 if(supply.access!==bill.tariff){out.source='Tarifa del maestro y última factura distintas; no comparar.';return out;}
 out.complete=true;out.source='Última factura válida. Sólo potencia + energía antes de impuestos.';return out;
}
function annualEvidence(supply,invoices,energyRows,powerRows){
 const a=evidence(supply,invoices,energyRows,powerRows),ne=core().periods[supply.access]?.[1]||0;
 if(![365,366].includes(a.days)||!ne||!a.energy.slice(0,ne).every(v=>number(v)!==null))return {total:null,p3Share:null};
 const total=nsum(a.energy.slice(0,ne));
 return {total,p3Share:total>0?a.energy[2]/total:null};
}
function retailerKind(value){return adapter().retailerKind(value);}
function productOffers(access,date,sea,fenie,refs,currentRetailer){
 const variantKind=retailerKind(currentRetailer);
 const out=[],shape=core().periods[access];
 if(!shape)return out;
 const [np,ne]=shape,validList=(list,len)=>Array.isArray(list)&&list.length===len&&list.every(v=>number(v)!==null);
 for(const offer of core().seaFixedOffers[access]||[]){
   const entry=core().selectTariff(sea,access,offer,date);
   if(!entry||entry.indexed===true||!validList(entry.power,np)||!validList(entry.energy,ne)||!['EUR_KW_YEAR','EUR_KW_DAY'].includes(entry.powerUnit)||entry.energyUnit&&entry.energyUnit!=='EUR_KWH')continue;
   if(core().singleEnergyOffer(offer)&&!entry.energy.every(v=>v===entry.energy[0]))continue;
   out.push({provider:'SEA',offer,variant:'',from:entry.from,until:entry.until||'',power:entry.power.map(v=>entry.powerUnit==='EUR_KW_YEAR'?v/365:v),
     energy:entry.energy.slice(),kind:'sea',single:core().singleEnergyOffer(offer),max:core().annualLimit(access,entry),
     note:'FEE adicional editable. Sin impuestos.'});
 }
 for(const p of catalog().products.filter(x=>x.access===access)){
   for(const variant of access==='2.0TD'?(variantKind?[variantKind]:['capture','renewal']):['capture']){
     const entry=scenario().select(fenie,p,date,variant);
     if(!entry||!validList(entry.power,np)||!validList(entry.energy,p.mode==='commercial'?2:ne))continue;
     const fixed20=scenario().fixed20PriceRule(p,entry),separate=catalog().separateRemuneration(p);
     if(p.mode==='single'&&!entry.energy.every(v=>v===entry.energy[0]))continue;
     const reference=refs?.[p.id],exact=separate&&reference?.kind==='product'&&reference.min===reference.max&&[reference.min,reference.monthly].every(v=>number(v)!==null);
     out.push({provider:'Feníe',offer:p.name,variant:access==='2.0TD'?(variant==='renewal'?'Renovación':'Captación'):'',from:entry.from,until:entry.until,
       power:entry.power.slice(),energy:entry.energy.slice(),kind:fixed20?'fenie20':separate?'fenieFixed':'fenieLegacy',
       product:p,renewal:variant==='renewal',commercial:p.mode==='commercial',rate:exact?reference.min:null,monthly:exact?reference.monthly:null,
       note:p.mode==='commercial'?'Se necesitan las dos franjas reales de este producto.':fixed20?'Comisión variable 0,20–8 €/MWh; ganancia variable (sin bonus).':separate?(exact?'Retribución acreditada; no incrementa el precio.':'Retribución exacta no acreditada.'):'Sin modelo 2.0 confirmado: precio de catálogo; ganancia pendiente.'});
   }
 }
 return out;
}
const col=n=>{let s='';for(;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
const ref=(sheet,col,row)=>"'"+sheet+"'!"+col+row;
const money='#,##0.00 "€"',qtyFmt='#,##0.##',kwFmt='#,##0.###',rateFmt='0.000000';
function eligibility(entry,supply){
 const ev=supply.period||{},a=supply.annualEligibility||{},shape=core().periods[supply.access];
 if(!ev.complete||!shape)return {state:'PENDIENTE FACTURA',calc:false};
 const maxPower=Math.max(...ev.power.slice(0,shape[0]));
 if(supply.access==='2.0TD'&&maxPower>15||['3.0TD','3.0TDVE'].includes(supply.access)&&maxPower<=15)return {state:'POTENCIA NO APLICABLE',calc:false};
 if(entry.commercial)return {state:'FALTAN FRANJAS FENIE',calc:false};
 const p=entry.product,known=number(a.total)!==null,pending=[];
 if(entry.max!=null){if(!known)pending.push('consumo anual no acreditado');else if(a.total>entry.max)return {state:'PEDIR OFERTA SEA',calc:false};}
 if(p&&(p.min!==null||p.max!==null||p.p3!==null)){
   if(!known)pending.push('consumo anual no acreditado');
   else{
     if(p.min!==null&&(a.total<p.min||(a.total===p.min&&(p.name==='Fijo 3P'||entry.renewal))))return {state:'CONSUMO INFERIOR',calc:false};
     if(p.max!==null&&(a.total>p.max||(a.total===p.max&&(p.exclusive||entry.renewal))))return {state:'CONSUMO FUERA DE OFERTA',calc:false};
     if(p.p3!==null){if(number(a.p3Share)===null)pending.push('reparto anual P3 no acreditado');else if(a.p3Share<p.p3)return {state:'REPARTO P3 INCOMPATIBLE',calc:false};}
   }
 }
 if(entry.variant&&!retailerKind(supply.currentRetailer))pending.push('confirmar modalidad');
 if(p?.access==='3.0TDVE')pending.push('recarga pública no acreditada');
 return {state:pending.length?'CONSULTAR · '+[...new Set(pending)].join('; '):'OK',calc:true};
}
function buildWorkbook(ExcelJS,{group,date,supplies,sea,fenie,references={}}){
 if(!ExcelJS?.Workbook||!scenario().date(date)||!Array.isArray(supplies)||!supplies.length||!Array.isArray(sea)||!Array.isArray(fenie))throw Error('Datos o catálogos incompletos.');
 const ids=new Set(),cups=new Set();
 for(const s of supplies){if(!s.id||!adapter().cupsKey(s.cups)||ids.has(s.id)||cups.has(adapter().cupsKey(s.cups)))throw Error('Grupo con CUPS duplicados o sin identificación central.');ids.add(s.id);cups.add(adapter().cupsKey(s.cups));}
 const wb=new ExcelJS.Workbook();wb.creator='Instal·lacions BT · Energía BT';wb.calcProperties.fullCalcOnLoad=true;
 const sim=wb.addWorksheet('Simulador'),data=wb.addWorksheet('Datos'),offers=wb.addWorksheet('Ofertas'),detail=wb.addWorksheet('Periodos'),summary=wb.addWorksheet('Resumen');
 const colors={head:'006B68',light:'E8F5F1',edit:'FFF2CC',calc:'F1F4F4',white:'FFFFFF',ink:'193232'};
 const fill=(c,v)=>c.fill={type:'pattern',pattern:'solid',fgColor:{argb:v}};
 function formula(sheet,r,c,f,fmt){const v=sheet.getCell(r,c);v.value={formula:f};fill(v,colors.calc);if(fmt)v.numFmt=fmt;}
 function mirror(sheet,r,c,other,sr,sc,fmt){const a=ref(other.name,col(sc),sr);formula(sheet,r,c,'IF(ISNUMBER('+a+'),'+a+',IF('+a+'="","",'+a+'))',fmt);}
 function value(sheet,r,c,v,fmt){const x=sheet.getCell(r,c);if(v!==null&&v!==undefined)x.value=v;if(fmt)x.numFmt=fmt;}
 function editable(sheet,r,c,initial,min,max,whole=false){const x=sheet.getCell(r,c);if(initial!==null)x.value=initial;x.protection={locked:false};fill(x,colors.edit);x.font={color:{argb:'9C6500'},bold:true};x.dataValidation={type:whole?'whole':'decimal',operator:'between',formulae:[min,max],allowBlank:true,showErrorMessage:true,errorStyle:'stop',errorTitle:'Valor no válido',error:'Introduce un número dentro del rango indicado.'};}
 function band(sheet,row,start,stop,label,color=colors.light){if(stop>start)sheet.mergeCells(row,start,row,stop);const c=sheet.getCell(row,start);c.value=label;fill(c,color);c.font={bold:true,color:{argb:colors.ink}};c.alignment={wrapText:true,vertical:'middle'};}
 function header(sheet,row,h,widths,xSplit,zoom){sheet.getRow(row).values=h;sheet.getRow(row).height=35;sheet.getRow(row).eachCell(c=>{fill(c,colors.head);c.font={bold:true,color:{argb:colors.white}};c.alignment={wrapText:true,vertical:'middle'};});h.forEach((v,i)=>{sheet.getColumn(i+1).width=widths[i]||13;});sheet.views=[{state:'frozen',xSplit,ySplit:row,zoomScale:zoom,zoomScaleNormal:zoom}];}
 const periodLabels=(prefix,unit)=>Array.from({length:6},(_,i)=>prefix+' P'+(i+1)+(unit?' ('+unit+')':''));
 const simHeaders=['Elegir (1)','CUPS','Suministro','Tarifa','Periodo facturado','Días','Consumo factura (kWh)','Potencia contratada (kW)','Oferta / variante','Estado','Comisión Feníe (€/MWh)',...periodLabels('FEE E'),...periodLabels('FEE P'),...periodLabels('Coste E','€'),...periodLabels('Coste P','€'),'Fijo mensual ref. €','Nota / condiciones','Actual original €','Total propuesta €','Diferencia €','Ganancia periodo €*','Ganancia anual aprox. (€)'];
 // Datos is read-only, one exact latest invoice per supply, never annualized.
 const dataHeaders=['CUPS','Suministro','Tarifa maestro','Tarifa factura','Nº factura','Desde','Hasta','Días','Total factura (kWh)','Potencia + energía (€)','Estado / fuente','Comercializadora actual',...periodLabels('kW'),...periodLabels('Coste potencia','€'),...periodLabels('Precio potencia','€/kW/día'),...periodLabels('kWh'),...periodLabels('Coste energía','€'),...periodLabels('Precio energía','€/kWh')];
 band(data,1,1,2,'DATOS DE LA ÚLTIMA FACTURA','B9E4DE');band(data,1,3,12,'Sólo lectura. Valores del histórico validado, sin imputar.');data.getRow(1).height=28;
 band(data,2,1,2,'Alcance');band(data,2,3,12,'Sólo potencia + energía antes de impuestos; — significa sin precio verificable o no aplicable. Cantidades ausentes quedan pendientes.');data.getRow(2).height=28;
 band(data,3,1,2,'IDENTIFICACIÓN');band(data,3,3,12,'FACTURA Y PERIODO');
 for(const [start,stop,label] of [[13,18,'POTENCIA CONTRATADA (kW)'],[19,24,'COSTE POTENCIA FACTURA (€)'],[25,30,'PRECIO POTENCIA ACTUAL (€/kW/día)'],[31,36,'CONSUMO FACTURA (kWh)'],[37,42,'COSTE ENERGÍA FACTURA (€)'],[43,48,'PRECIO ENERGÍA ACTUAL (€/kWh)']])band(data,3,start,stop,label,'B9E4DE');
 data.getRow(3).height=28;
 header(data,4,dataHeaders,[25,24,12,12,17,14,14,9,16,19,45,24,...Array(36).fill(13)],2,85);
 offers.addRow(['Elegir','CUPS','Suministro','Tarifa','Comercializadora','Oferta','Variante','Desde','Hasta','Estado','Comisión Feníe','Reservado','Potencia € periodo','Energía € periodo','Total € periodo','Actual € periodo','Diferencia € periodo','Ganancia € periodo','Ganancia anual aprox. €','Fijo mensual referencia €','Notas']);
 detail.addRow(['CUPS','Comercializadora','Oferta','Variante','Concepto','Periodo','Cantidad','Precio base','FEE efectivo','Precio final','Coste € periodo','Ganancia € periodo']);
 summary.addRow(['CUPS','Selecciones','Estado','Actual','Propuesta','Diferencia','Ganancia periodo','Ganancia anual aprox.']);
 const indexed=[];
 for(const [i,s] of supplies.entries()){
   const r=i+5,ev=s.period||{},shape=core().periods[s.access],billShape=core().periods[ev.access];
   for(const [c,v,fmt] of [[1,s.cups],[2,s.name],[3,s.access],[4,ev.access],[5,ev.invoice],[6,ev.from],[7,ev.to],[8,ev.days],[9,ev.consumption,qtyFmt],[10,ev.actual,money],[11,ev.source||'Sin factura comparable.'],[12,s.currentRetailer]])value(data,r,c,typeof v==='string'?text(v):v,fmt);
   for(const [start,arr,count,fmt] of [[13,ev.power,billShape?.[0],kwFmt],[19,ev.powerCost,billShape?.[0],money],[25,ev.powerPrice,billShape?.[0],rateFmt],[31,ev.energy,billShape?.[1],qtyFmt],[37,ev.energyCost,billShape?.[1],money],[43,ev.energyPrice,billShape?.[1],rateFmt]])for(let j=0;j<6;j++){
     const c=data.getCell(r,start+j);if(j>= (count||0)){c.value='—';fill(c,colors.calc);}else if(arr?.[j]!=null)value(data,r,start+j,arr[j],fmt);
     else if(start===25||start===43){c.value='—';fill(c,colors.calc);}
   }
   indexed.push({s,r,shape,entries:productOffers(s.access,date,sea,fenie,references,s.currentRetailer)});
 }
 let detailRow=2,offerRow=2;
 function baseVisible(vr,row,s){
   const ev=s.period||{},np=core().periods[ev.access]?.[0]||0;
   for(const [c,v] of [[2,s.cups],[3,s.name],[4,s.access],[5,ev.from&&ev.to?ev.from+' – '+ev.to:'—'],[6,ev.days],[7,ev.consumption]])value(sim,vr,c,v,c===7?qtyFmt:undefined);
   const p=Array.from({length:np},(_,j)=>'P'+(j+1)+': '+(number(ev.power?.[j])===null?'—':String(Math.round(ev.power[j]*1000)/1000)));
   value(sim,vr,8,p.length?p.reduce((all,v,i)=>all+(i?(i%2?' · ':'\n'):'')+v,''):'—');
   sim.getRow(vr).height=np===6?47:36;
   for(const c of [3,5,8,9,10])sim.getCell(vr,c).alignment={wrapText:true,vertical:'middle'};
   if(ev.actual!=null)mirror(sim,vr,38,data,row,10,money);
 }
 for(const {s,r,shape,entries} of indexed){
   if(!shape)continue;
   const [np,ne]=shape;
   for(const entry of entries){
     const o=offerRow++,vr=o+6,condition=eligibility(entry,s),days=ref('Datos','H',r);
     offers.addRow([null,text(s.cups),text(s.name),s.access,entry.provider,entry.offer,entry.variant,entry.from,entry.until,null,null,null,null,null,null,null,null,null,null,entry.monthly,entry.note]);
     baseVisible(vr,r,s);
     value(sim,vr,9,[entry.provider,entry.offer,entry.variant].filter(Boolean).join(' · ')+(entry.variant&&!retailerKind(s.currentRetailer)?' ⚠ confirmar modalidad':''));
     editable(sim,vr,1,null,0,1,true);
     const pick=ref('Simulador','A',vr),commission=ref('Simulador','K',vr);
     formula(offers,o,1,'IF(ISBLANK('+pick+'),"",'+pick+')');
     if(entry.kind==='fenie20'){
       editable(sim,vr,11,.2,.2,8);
       formula(offers,o,11,'IF(ISBLANK('+commission+'),0.2,'+commission+')');
     }else fill(sim.getCell(vr,11),colors.calc);
     const first=detailRow,powerStart=detailRow;
     for(const [power,prices,count,start] of [[true,entry.power,np,13],[false,entry.energy,entry.commercial?2:ne,31]]){
       for(let j=0;j<count;j++){
         const d=detailRow++,qty=ref('Datos',col(start+j),r);
         detail.addRow([text(s.cups),entry.provider,entry.offer,entry.variant,power?'Potencia':'Energía','P'+(j+1),null,prices[j]]);
         formula(detail,d,7,entry.commercial&&!power?'""':'IF(ISNUMBER('+qty+'),'+qty+',"")');
         const effectiveCommission=ref('Ofertas','K',o),divisor=power?365:1000;
         if(entry.kind==='sea'){
           if(entry.single&&!power&&j>0){const linked='I'+(d-j);formula(detail,d,9,'IF(ISNUMBER('+linked+'),'+linked+',"")');}
           else{
             const overCol=12+(power?6:0)+j,over=ref('Simulador',col(overCol),vr);
             editable(sim,vr,overCol,null,0,10000);
             const effective='IF(ISBLANK('+over+'),0,'+over+')';
             formula(detail,d,9,'IF(AND(ISNUMBER('+effective+'),'+effective+'>=0,'+effective+'<=10000),'+effective+',"")');
           }
         }else if(entry.kind==='fenie20'&&!power)formula(detail,d,9,'IF(AND(ISNUMBER('+effectiveCommission+'),'+effectiveCommission+'>=0),'+effectiveCommission+',"")');
         else formula(detail,d,9,'0');
         const adjusted=entry.kind==='fenie20'&&!power?'ROUND(H'+d+'+(I'+d+'-3.5)*0.0030457,6)':entry.kind==='sea'?'H'+d+'+I'+d+'/'+divisor:'H'+d;
         formula(detail,d,10,'IF(ISNUMBER(I'+d+'),IF('+adjusted+'>=0,'+adjusted+',"") ,"")',rateFmt);
         formula(detail,d,11,'IF(AND(ISNUMBER(G'+d+'),G'+d+'>=0,ISNUMBER(J'+d+'),ISNUMBER('+days+'),'+days+'>0),G'+d+'*J'+d+(power?'*'+days:'')+',"")',money);
         const gain=entry.kind==='sea'||entry.kind==='fenie20'&&!power?'IF(AND(ISNUMBER(G'+d+'),ISNUMBER(I'+d+'),ISNUMBER('+days+'),'+days+'>0),G'+d+'*I'+d+'/'+divisor+(power?'*'+days:'')+',"")':entry.kind==='fenie20'?'0':'""';
         formula(detail,d,12,gain,money);
         // Show each proposed period amount (not another duplicated unit-price table).
         // Hard-ineligible or invalid fee rows do not expose partial proposed costs.
         const status=ref('Ofertas','J',o),amount=ref('Periodos','K',d);
         formula(sim,vr,24+(power?6:0)+j,'IF(AND(OR('+status+'="OK",LEFT('+status+',9)="CONSULTAR"),ISNUMBER('+amount+')),'+amount+',"")',money);
       }
     }
     const last=detailRow-1,energyStart=powerStart+np;
     let state='"'+condition.state+'"';
     if(condition.calc){
       const checks=[['COUNT(Periodos!K'+first+':K'+last+')='+(last-first+1),'PRECIO NO CALCULABLE']];
       if(entry.kind==='sea')checks.unshift(['COUNT(Periodos!I'+first+':I'+last+')='+(last-first+1),'FEE NO VÁLIDO']);
       if(entry.kind==='fenie20')checks.unshift(['AND(ISNUMBER(K'+o+'),K'+o+'>=0.2,K'+o+'<=8,K'+o+'=ROUND(K'+o+',8))','COMISIÓN NO VÁLIDA']);
       for(const [c,msg] of checks.reverse())state='IF('+c+','+state+',"'+msg+'")';
     }
     formula(offers,o,10,state);
     const comparable='OR(J'+o+'="OK",LEFT(J'+o+',9)="CONSULTAR")';
     formula(offers,o,13,'IF('+comparable+',SUM(Periodos!K'+powerStart+':K'+(energyStart-1)+'),"")',money);
     formula(offers,o,14,'IF('+comparable+',SUM(Periodos!K'+energyStart+':K'+last+'),"")',money);
     formula(offers,o,15,'IF('+comparable+',M'+o+'+N'+o+',"")',money);
     mirror(offers,o,16,data,r,10,money);
     formula(offers,o,17,'IF(AND(ISNUMBER(O'+o+'),ISNUMBER(P'+o+')),P'+o+'-O'+o+',"")',money);
     const consumption=ref('Datos','I',r);
     const annualFactor='IF(AND('+days+'>=28,'+days+'<=31),12,IF(AND('+days+'>=56,'+days+'<=62),6,365/'+days+'))';
     // Variable remuneration is exact from real consumption. Fixed monthly
     // remuneration is estimated to the invoice period and explicitly labeled.
     const gain=entry.kind==='sea'||entry.kind==='fenie20'?'SUM(Periodos!L'+first+':L'+last+')':entry.kind==='fenieFixed'&&entry.rate!==null?consumption+'*'+entry.rate+'/1000+'+entry.monthly+'*12/('+annualFactor+')':null;
     formula(offers,o,18,gain?'IF('+comparable+','+gain+',"")':'""',money);
     formula(offers,o,19,'IF(AND(ISNUMBER(R'+o+'),ISNUMBER('+days+'),'+days+'>0),R'+o+'*('+annualFactor+'),"")',money);
     if(entry.kind==='fenieFixed'&&entry.monthly!==null)value(offers,o,20,entry.monthly,money);
     const visibleState=ref('Ofertas','J',o),selection=ref('Resumen','C',r-3);
     const gainNote=entry.kind==='fenieFixed'?(entry.monthly!==null?' & " · fijo estimado"':' & " · ganancia pendiente"'):'';
     formula(sim,vr,10,'IF(AND(A'+vr+'=1,'+selection+'="ELIGE SOLO UNA"),"ELIGE SOLO UNA · "&'+visibleState+','+visibleState+')'+gainNote);
     for(const [c,source] of [[39,15],[40,17],[41,18],[42,19],[36,20]])mirror(sim,vr,c,offers,o,source,money);
     value(sim,vr,37,(entry.note||'')+(condition.state.startsWith('CONSULTAR')?' · Orientación, no oferta acreditada.':'')+(entry.kind==='fenieFixed'&&entry.monthly!==null?' · Ganancia periodo incluye fijo mensual prorrateado (estimado), no liquidación exacta.':''));
     sim.getRow(vr).eachCell({includeEmpty:true},c=>{c.alignment={...(c.alignment||{}),vertical:'middle'};});
     for(const c of [1,6,7])sim.getCell(vr,c).alignment={horizontal:'center',vertical:'middle'};
   }
 }
 // Confirmed selections only. Pending/consultable offer rows never form a confirmed subtotal.
 const end=Math.max(2,offerRow-1);
 for(const [i,{s,entries}] of indexed.entries()){
   const r=i+2,ids='Ofertas!$B$2:$B$'+end,pick='Ofertas!$A$2:$A$'+end,state='Ofertas!$J$2:$J$'+end;
   summary.addRow([text(s.cups)]);
   formula(summary,r,2,'COUNTIFS('+ids+',A'+r+','+pick+',1)');
   formula(summary,r,3,'IF(B'+r+'=0,"SIN ELEGIR",IF(B'+r+'>1,"ELIGE SOLO UNA",IF(COUNTIFS('+ids+',A'+r+','+pick+',1,'+state+',"OK")=1,"ELEGIDA","PENDIENTE O NO APLICABLE")))');
   let start=2;for(let j=0;j<i;j++)start+=indexed[j].entries.length;
   const stop=Math.max(start,start+entries.length-1),local='Ofertas!$A$'+start+':$A$'+stop,lookup='MATCH(1,'+local+',0)';
   for(const [c,k] of [[4,'P'],[5,'O'],[6,'Q'],[7,'R'],[8,'S']]){
     const range='Ofertas!$'+k+'$'+start+':$'+k+'$'+stop;
     formula(summary,r,c,entries.length?'IF(C'+r+'="ELEGIDA",IF(ISNUMBER(INDEX('+range+','+lookup+')),INDEX('+range+','+lookup+'),""),"")':'""',money);
   }
 }
 // Preserve unmatched supplies and show a missing applicable Feníe variant even if SEA is present.
 let lastVisible=offerRow+5;
 for(const {s,r,entries,shape} of indexed){
   const variant=s.access==='2.0TD'&&retailerKind(s.currentRetailer),missing=variant&&!entries.some(x=>x.provider==='Feníe');
   if(!entries.length||missing){
     const vr=++lastVisible;baseVisible(vr,r,s);
     if(missing){value(sim,vr,9,variant==='renewal'?'Feníe · Renovación':'Feníe · Captación');value(sim,vr,10,variant==='renewal'?'SIN RENOVACIÓN VIGENTE':'SIN CAPTACIÓN VIGENTE');}
     else value(sim,vr,10,shape?'SIN OFERTAS VIGENTES':'TARIFA PENDIENTE');
   }
 }
 const limit=indexed.length+1,tot=limit+2;
 for(const c of [4,5,6,7,8]){const L=col(c);formula(summary,tot,c,'IF(COUNT('+L+'2:'+L+limit+')>0,SUM('+L+'2:'+L+limit+'),"")',money);formula(summary,tot+1,c,'COUNT('+L+'2:'+L+limit+')');}
 band(sim,1,1,3,'SIMULACIÓN · ÚLTIMA FACTURA','B9E4DE');band(sim,1,4,11,text(group)+' · Precio oferta vigente '+date+' aplicado a última factura','B9E4DE');sim.getRow(1).height=27;
 band(sim,2,1,3,'Marca 1 en una oferta por CUPS');band(sim,2,4,11,'Sólo editas FEE/comisión y selección. Datos provienen de la última factura válida. No acepta contratos.');
 sim.getRow(2).height=28;
 value(sim,3,1,'CUPS');value(sim,3,2,indexed.length);value(sim,3,3,'Elegidas acreditadas');formula(sim,3,4,'COUNTIF(Resumen!$C$2:$C$'+limit+',"ELEGIDA")');
 value(sim,3,5,'Pendientes');formula(sim,3,6,'B3-D3');band(sim,3,7,11,'SUMA ÚLTIMAS FACTURAS → AL:AP (solo acreditadas)',colors.edit);
 band(sim,2,38,42,'SUMA ÚLTIMAS FACTURAS (periodos distintos; solo acreditadas)',colors.edit);
 for(const [c,source] of [[38,4],[39,5],[40,6],[41,7],[42,8]])mirror(sim,3,c,summary,tot,source,money);
 for(const a of ['B3','D3','F3']){const c=sim.getCell(a);c.alignment={horizontal:'center',vertical:'middle'};c.font={bold:true,color:{argb:colors.ink}};}
 band(sim,4,1,3,'Cobertura · CUPS');band(sim,4,4,11,'Cifras conocidas (los ausentes no cuentan como 0)');
 for(const [c,source] of [[38,4],[39,5],[40,6],[41,7],[42,8]])mirror(sim,4,c,summary,tot+1,source);
 band(sim,5,1,3,'FEE → L:W · Totales → AL:AP',colors.edit);band(sim,5,4,11,'SEA: sólo FEE por periodo L:W (blanco=0); ABF 1P sólo P1 energía. Feníe 2.0 fijo: comisión única K (blanco=0,20).');
 band(sim,5,12,23,'Edición únicamente SEA · casillas amarillas');band(sim,5,24,35,'Costes por periodo calculados · sólo lectura');band(sim,5,38,42,'Totales y ganancias al final · sólo lectura');
 band(sim,6,1,3,'Sin impuestos');band(sim,6,4,11,'CONSULTAR = orientación, no acreditada. Ganancia anual aprox.: mensual ×12 (28–31 d), bimensual ×6 (56–62 d), otro 365/días. Fijo mensual prorrateado = estimación.');
 band(sim,6,12,17,'FEE SEA energía (€/MWh)');band(sim,6,18,23,'FEE SEA potencia (€/kW/año)');band(sim,6,24,29,'COSTE PROPUESTO ENERGÍA (€ periodo)');band(sim,6,30,35,'COSTE PROPUESTO POTENCIA (€ periodo)');band(sim,6,36,37,'REFERENCIA Y CONDICIONES');band(sim,6,38,42,'TOTALES / GANANCIA');
 for(const row of [3,4,5,6])sim.getRow(row).height=row>=5?32:26;
 header(sim,7,simHeaders,[7,24,19,9,22,7,14,20,31,27,15,...Array(24).fill(13),15,46,13,13,13,14,14],3,80);
 sim.autoFilter={from:{row:7,column:1},to:{row:Math.max(7,lastVisible),column:simHeaders.length}};
 data.autoFilter={from:{row:4,column:1},to:{row:indexed.length+4,column:dataHeaders.length}};
 for(const sheet of [offers,detail,summary])sheet.state='veryHidden';
 for(const sheet of [sim,data,offers,detail,summary])sheet.protect('',{autoFilter:true,sort:false,formatColumns:true,selectLockedCells:true,selectUnlockedCells:true});
 return wb;
}
const api=Object.freeze({yearWindow,evidence,latestInvoice,periodEvidence,annualEvidence,productOffers,eligibility,buildWorkbook,retailerKind});
if(common)module.exports=api;else root.EBTGroupWorkbook=api;
})(globalThis);
