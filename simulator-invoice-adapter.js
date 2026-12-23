/* Portable invoice-read adapter for EBT simulations.
   Accepts only results from the common invoice parsers. Never reads the DOM or persists.
   Absence is null, not zero. No estimation or allocation between periods. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.EBTSimulatorInvoiceAdapter=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const SHAPES=Object.freeze({'2.0TD':[2,3],'3.0TD':[6,6],'6.1TD':[6,6]});
 const MS=86400000;
 const decimal=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
 const euro=v=>Math.round((v+Number.EPSILON)*100)/100;
 const normalizeCups=value=>{
   const full=String(value||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
   return /^ES[A-Z0-9]{18}(?:[A-Z0-9]{2})?$/.test(full)?full:'';
 };
 const cupsKey=value=>normalizeCups(value).slice(0,20);
 // Classify only the explicitly identified invoice or supply retailer, never the holder.
 function retailerKind(value){
   const key=String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
   if(!key||/^(?:COMERCIALIZADORA PENDIENTE|PENDIENTE|POR IDENTIFICAR|SIN DATOS?|DESCONOCID[OA]|UNKNOWN|NO IDENTIFICAD[OA])$/.test(key))return null;
   return /^FENIE(?: ENERGIA)?(?: S ?A(?: ?U)?)?$/.test(key)?'renewal':'capture';
 }
 function date(value){
   const s=String(value||'').trim();
   let iso=s;
   const d=s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
   if(d)iso=d[3]+'-'+d[2].padStart(2,'0')+'-'+d[1].padStart(2,'0');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))return null;
   const epoch=Date.parse(iso+'T00:00:00Z');
   if(!Number.isFinite(epoch)||new Date(epoch).toISOString().slice(0,10)!==iso)return null;
   return {iso,epoch};
 }
 function sourcePeriod(row){
   let start=date(row.billingStart),end=date(row.billingEnd);
   let days=decimal(row.billingDays);
   const label=String(row.period||'');
   if(!start||!end){
     const m=label.match(/(\d{1,2}[./]\d{1,2}[./]\d{4})\s*-\s*(\d{1,2}[./]\d{1,2}[./]\d{4})/);
     if(m){start=start||date(m[1]);end=end||date(m[2]);}
   }
   if(days===null){
     const m=label.match(/\(\s*(\d{1,4})\s*d[ií]as?\s*\)/i);
     if(m)days=Number(m[1]);
   }
   if(!start||!end||!Number.isInteger(days)||days<=0||days>1096)return null;
   const span=(end.epoch-start.epoch)/MS;
   if(span<0 || (days!==span && days!==span+1))return null;
   return {start:start.iso,end:end.iso,days,startMs:start.epoch,endExclusiveMs:end.epoch+(days===span+1?MS:0)};
 }
 function validateStoredInvoiceRanges(entries){
   if(!Array.isArray(entries)||!entries.length||entries.length>150)
     return {ok:false,reason:'Selecciona entre 1 y 150 facturas.'};
   const seenIds=new Set(),seenNumbers=new Set(),parsed=[];
   for(const inv of entries){
     if(!inv || typeof inv!=='object')return {ok:false,reason:'Factura incompleta.'};
     const key=String(inv.id||'').trim();
     const invoiceNumber=String(inv.invoice_number||'').trim().toUpperCase();
     if(!key || seenIds.has(key) || (invoiceNumber && seenNumbers.has(invoiceNumber)))
       return {ok:false,reason:'Facturas duplicadas; no se pueden sumar.'};
     seenIds.add(key);
     if(invoiceNumber)seenNumbers.add(invoiceNumber);
     const period=sourcePeriod({
       billingStart:inv.billing_start,
       billingEnd:inv.billing_end,
       billingDays:inv.billing_days
     });
     if(!period)return {ok:false,reason:'Una factura contiene fechas o días incoherentes.'};
     parsed.push({...period,id:key});
   }
   parsed.sort((a,b)=>a.startMs-b.startMs);
   if(parsed.some((row,i)=>i>0&&row.startMs<parsed[i-1].endExclusiveMs))
     return {ok:false,reason:'Periodos solapados: operación detenida.'};
   const days=parsed.reduce((sum,row)=>sum+row.days,0);
   if(days>1096)return {ok:false,reason:'Más de 1096 días; periodo no admisible.'};
   return {ok:true,days,from:parsed[0].start,to:parsed[parsed.length-1].end,
     continuous:parsed.every((row,i)=>i===0||row.startMs===parsed[i-1].endExclusiveMs)};
 }
 function validateStoredDetailTotals(invoices,energyRows,powerRows){
   if(!Array.isArray(invoices)||!Array.isArray(energyRows)||!Array.isArray(powerRows))
     return {ok:false,reason:'Detalle de facturas no disponible.'};
   const numeric=value=>{
     if(typeof value==='number')return Number.isFinite(value)&&value>=0?value:null;
     if(typeof value==='string' && /^\d+(?:\.\d+)?$/.test(value.trim())){
       const n=Number(value);
       return Number.isFinite(n)&&n>=0?n:null;
     }
     return null;
   };
   for(const inv of invoices){
     if(!inv?.id) return {ok:false,reason:'Factura sin identificador.'};
     const access=String(inv.tariff||'').trim();
     const shape=SHAPES[access];
     if(!shape)return {ok:false,reason:'Tarifa de factura no soportada.'};
     const [np,ne]=shape;
     const energy=energyRows.filter(r=>r.invoice_id===inv.id);
     const power=powerRows.filter(r=>r.invoice_id===inv.id);
     // Only compare documented period totals when all corresponding periods exist.
     // A missing breakdown remains pending; it is not interpreted as zero.
     const validPeriods=(values,count)=>values.length===count &&
       new Set(values.map(r=>Number(r.period))).size===count &&
       values.every(r=>Number.isInteger(Number(r.period))&&Number(r.period)>=1&&Number(r.period)<=count);
     if(validPeriods(energy,ne)){
       for(const [key,total,unit,limit] of [
         ['consumption_kwh','consumption_kwh','consumo',0.15],
         ['energy_cost_eur','energy_cost_eur','coste de energía',0.06]
       ]){
         const components=energy.map(r=>numeric(r[key]));
         const expected=numeric(inv[total]);
         if(expected!==null&&components.every(x=>x!==null) &&
           Math.abs(components.reduce((sum,n)=>sum+n,0)-expected)>limit)
           return {ok:false,reason:'El '+unit+' por periodos no coincide con la factura '+(inv.invoice_number||inv.id)+'.'};
       }
     }
     if(validPeriods(power,np)){
       const costs=power.map(r=>numeric(r.billed_power_eur));
       const header=numeric(inv.power_cost_eur);
       if(header!==null&&costs.every(x=>x!==null) &&
         Math.abs(costs.reduce((sum,n)=>sum+n,0)-header)>0.06)
         return {ok:false,reason:'El coste de potencia por periodos no coincide con la factura '+(inv.invoice_number||inv.id)+'.'};
     }
   }
   return {ok:true};
 }
 // Compare only invoices from the same supply's current contract, never a
 // previous tariff or retailer. The UI scopes the invoice list to one supply.
 function seasonalReferenceCandidates(anchor,invoices){
   const period=inv=>inv?.validation_status==='valid'&&!inv.superseded_by&&inv.tariff==='3.0TD'&&
     sourcePeriod({billingStart:inv.billing_start,billingEnd:inv.billing_end,billingDays:inv.billing_days});
   const base=period(anchor);
   if(!base||!anchor.retailer||!anchor.contract_type||!String(anchor.contract_number??'').trim())return [];
   return (invoices||[]).filter(inv=>{
     const span=period(inv);
     return inv.id&&inv.id!==anchor.id&&span&&span.endExclusiveMs<=base.startMs&&
       base.endExclusiveMs-span.endExclusiveMs<=366*MS&&inv.retailer===anchor.retailer&&
       inv.contract_type===anchor.contract_type&&inv.contract_number===anchor.contract_number;
   }).sort((a,b)=>b.billing_end.localeCompare(a.billing_end)||b.billing_start.localeCompare(a.billing_start));
 }
 function seasonalEnergyReferences(candidates,rows,periods){
   const pending=new Set(periods),refs=[];
   const read=x=>decimal(typeof x==='string'&&/^\d+(?:\.\d+)?$/.test(x.trim())?Number(x):x);
   for(const inv of candidates){
     if(!pending.size)break;
     const detail=rows.filter(row=>row.invoice_id===inv.id);
     if(detail.length!==6||new Set(detail.map(row=>Number(row.period))).size!==6||
       detail.some(row=>!Number.isInteger(Number(row.period))||Number(row.period)<1||Number(row.period)>6||
         read(row.consumption_kwh)===null||read(row.energy_cost_eur)===null)||
       read(inv.consumption_kwh)===null||read(inv.energy_cost_eur)===null||
       !validateStoredDetailTotals([inv],detail,[]).ok)continue;
     for(const row of detail){
       const period=Number(row.period),kwh=read(row.consumption_kwh),cost=read(row.energy_cost_eur);
       const rate=kwh>0&&cost>0?cost/kwh:null;
       if(pending.has(period)&&Number.isFinite(rate)&&rate>0){
         refs.push({period,rate,from:inv.billing_start,to:inv.billing_end});pending.delete(period);
       }
     }
   }
   return refs.sort((a,b)=>a.period-b.period);
 }
 // A measured, contiguous year of the same supply and access. Contract
 // changes are allowed here only because costs were actually billed; no old
 // contract's unit price is used to stand in for the current one.
 function annualHistoryWindow(anchor,invoices){
   const valid=inv=>inv?.validation_status==='valid'&&!inv.superseded_by&&inv.tariff==='3.0TD';
   const span=inv=>sourcePeriod({billingStart:inv.billing_start,billingEnd:inv.billing_end,billingDays:inv.billing_days});
   if(!valid(anchor)||!Array.isArray(invoices)||!invoices.includes(anchor))return null;
   const end=span(anchor);
   if(!end)return null;
   const selector=[];
   let cursor=end.endExclusiveMs;
   while(end.endExclusiveMs-cursor<365*MS){
     const matches=invoices.filter(inv=>valid(inv)&&span(inv)?.endExclusiveMs===cursor);
     if(matches.length!==1||(!selector.length&&matches[0]!==anchor))return null;
     selector.push(matches[0]);cursor=span(matches[0]).startMs;
   }
   const ranges=validateStoredInvoiceRanges(selector);
   if(!ranges.ok||!ranges.continuous||![365,366].includes(ranges.days))return null;
   // Refuse ambiguous concurrent bills, even if they do not end at a seam.
   if(invoices.some(inv=>{
     if(inv?.validation_status!=='valid'||inv.superseded_by||selector.includes(inv))return false;
     const other=span(inv);
     return other ? other.startMs<end.endExclusiveMs&&other.endExclusiveMs>cursor :
       (date(inv.billing_start)?.epoch??Infinity)<end.endExclusiveMs&&(date(inv.billing_end)?.epoch??-Infinity)>=cursor;
   }))return null;
   return {bills:selector,...ranges};
 }
 function annualHistoryAmounts(window,energyRows,powerRows,expectedPower){
   const numeric=x=>decimal(typeof x==='string'&&/^\d+(?:\.\d+)?$/.test(x.trim())?Number(x):x);
   if(!window?.bills?.length||!Array.isArray(energyRows)||!Array.isArray(powerRows)||!Array.isArray(expectedPower)||
     expectedPower.length!==6||!expectedPower.every(x=>decimal(x)!==null))return null;
   const ids=new Set(window.bills.map(inv=>inv.id));
   if([...energyRows,...powerRows].some(row=>!ids.has(row?.invoice_id))||
     !validateStoredDetailTotals(window.bills,energyRows,powerRows).ok)return null;
   const energy=Array.from({length:6},()=>({quantity:0,currentCost:0}));
   const power=expectedPower.map(quantity=>({quantity,currentCost:0}));
   const headers={energy:0,power:0};
   for(const inv of window.bills){
     if(numeric(inv.consumption_kwh)===null)return null;
     for(const [key,field] of [['energy','energy_cost_eur'],['power','power_cost_eur']]){
       const value=numeric(inv[field]);if(value===null)return null;headers[key]+=value;
     }
     for(const [rows,result,q,c] of [[energyRows,energy,'consumption_kwh','energy_cost_eur'],[powerRows,power,'contracted_kw','billed_power_eur']]){
       const detail=rows.filter(row=>row.invoice_id===inv.id);
       if(detail.length!==6)return null;
       for(let i=0;i<6;i++){
         const matches=detail.filter(row=>Number(row.period)===i+1);
         if(matches.length!==1)return null;
         const quantity=numeric(matches[0][q]),cost=numeric(matches[0][c]);
         if(quantity===null||cost===null||(!quantity&&cost>0))return null;
         if(result===power){if(Math.abs(quantity-result[i].quantity)>0.0001)return null;}
         else result[i].quantity+=quantity;
         result[i].currentCost+=cost;
       }
     }
   }
   const total=energy.reduce((sum,row)=>sum+row.quantity,0),current=euro(headers.energy+headers.power);
   return {energy,power,total,current,days:window.days,from:window.from,to:window.to,count:window.bills.length};
 }
 function validSource(row){
   return !!row&&typeof row==='object'&&row.readOk===true&&row.unsupported!==true&&
     row.balanced!==false&&row.superseded!==true&&row.ocrFallback!==true &&
     row.validation?.consumptionPeriods!==false && row.validation?.economicBalance!==false;
 }
 function fromParser(row,index=0){
   const issues=[];
   const label=String(row?.file||'PDF '+(index+1));
   if(!validSource(row))return {ok:false,issues:[label+': factura no validada o formato incompatible.']};
   const cups=normalizeCups(row.cups);
   if(!cups)return {ok:false,issues:[label+': CUPS ausente o incompatible.']};
   const access=String(row.tariff||'').toUpperCase().replace(/\s/g,'');
   const shape=SHAPES[access];
   if(!shape)return {ok:false,issues:[label+': tarifa de acceso no soportada.']};
   const period=sourcePeriod(row);
   if(!period)return {ok:false,issues:[label+': fechas o días de facturación no comprobables.']};
   const invoice=String(row.invoiceNumber||'').trim();
   if(!invoice||invoice==='—'||/por identificar/i.test(invoice))
     return {ok:false,issues:[label+': falta número de factura.']};
   const [np,ne]=shape,energy=[];
   const srcPeriods=row.periods||{};
   for(let p=1;p<=ne;p++){
     const item=srcPeriods['P'+p]||{};
     energy.push({quantity:decimal(item.consumption),currentCost:decimal(item.cost),...(decimal(item.price)!==null&&item.price>0?{currentPrice:item.price}:{})});
   }
   if(energy.every(p=>p.quantity!==null) && decimal(row.kwh)!==null){
     const total=energy.reduce((n,p)=>n+p.quantity,0);
     if(Math.abs(total-row.kwh)>0.15)
       return {ok:false,issues:[label+': los consumos por periodos no cuadran con el total impreso.']};
   }
   const reportedEnergy=decimal(row.energy);
   if(row.validation?.energyCost===false||reportedEnergy===null ||
     energy.some(p=>p.currentCost===null) ||
     Math.abs(energy.reduce((n,p)=>n+p.currentCost,0)-reportedEnergy)>0.06){
     for(const item of energy)item.currentCost=null;
     issues.push(label+': costes energéticos P1-P'+ne+' pendientes de comprobación (no se distribuye el total).');
   }
   const power=Array.from({length:np},(_,i)=>({
     quantity:decimal(row.contracted?.['P'+(i+1)]),currentCost:null
   }));
   const detail=row.powerDetail||{};
   if(detail.reliable===true && Array.isArray(detail.entries)){
     const mapped=new Map(),fallback=detail.entries.length===np &&
       detail.entries.every(e=>e?.period==null);
     for(const [i,entry] of detail.entries.entries()){
       const p=fallback?i+1:Number(entry?.period);
       if(!Number.isInteger(p)||p<1||p>np){issues.push(label+': detalle de potencia sin periodo inequívoco.');continue;}
       if(!mapped.has(p))mapped.set(p,[]);
       mapped.get(p).push(entry);
     }
     for(let p=1;p<=np;p++){
       const entries=mapped.get(p)||[];
       if(!entries.length)continue;
       const q=entries.map(e=>decimal(e.contractedKw));
       if(q.every(n=>n!==null)&&q.every(n=>Math.abs(n-q[0])<0.0001)){
         if(power[p-1].quantity!==null&&Math.abs(power[p-1].quantity-q[0])>0.0001)
           issues.push(label+': potencias contradictorias en P'+p+'.');
         else power[p-1].quantity=q[0];
       }
       const costs=entries.map(e=>decimal(e.amount));
       const rates=entries.map(e=>decimal(e.unit_price_eur_kw_day??e.dailyPrice??e.price));
       if(rates.every(v=>v!==null&&v>0&&v===rates[0]))power[p-1].currentPrice=rates[0];
       if(costs.every(n=>n!==null))power[p-1].currentCost=euro(costs.reduce((sum,n)=>sum+n,0));
     }
     if(decimal(row.power)===null||power.some(p=>p.currentCost===null) ||
       Math.abs(power.reduce((sum,p)=>sum+p.currentCost,0)-row.power)>0.06){
       power.forEach(p=>p.currentCost=null);
       issues.push(label+': coste de potencia por periodos pendiente de revisión.');
     }
   } else issues.push(label+': desglose fiable del coste de potencia no disponible.');
   const normalized=row.simulatorNormalized;
   const verifiedModel=normalized?.validation?.readOk===true&&normalized.invoice?.number===invoice&&cupsKey(normalized.supply?.cups)===cupsKey(cups)&&normalized.invoice?.tariff===access;
   if(verifiedModel){
     for(const [kind,rows,field] of [['power',power,'unit_price_eur_kw_day'],['energy',energy,'unit_price_eur_kwh']]){
       const source=normalized[kind]?.periods;
       if(normalized.validation.completeness?.[kind+'_price_components']!=='extracted'||!Array.isArray(source))continue;
       rows.forEach((v,i)=>{const matches=source.filter(x=>Number(x.period)===i+1);if(matches.length===1&&decimal(matches[0][field])!==null)v.currentPrice=matches[0][field];});
     }
   }
   // If the parser detected contradictory contracted power, it cannot be used.
   if(issues.some(t=>t.includes('potencias contradictorias')))
     return {ok:false,issues};
   const field=(...values)=>values.find(value=>typeof value==='string'&&value.trim()&&!/^(?:por identificar|sin datos?|[—-])$/iu.test(value.trim()))?.trim().slice(0,240)||'';
   const identity={name:field(verifiedModel&&normalized.parties?.holder?.name,row.company),address:field(verifiedModel&&normalized.supply?.address,row.supplyAddress)};
   const retailer=field(verifiedModel&&normalized.parties?.retailer,row.retailer,row.commercializer,row.supplier);
   return {ok:true,issues,invoice,cups,access,...period,power,energy,identity,retailer,source:{
     file:label,invoiceNumber:invoice,from:period.start,to:period.end,
     parser:row.sourceFormat||'unknown',parserRevision:row.parserRevision||row.parserVersion||'',
     consumptionKwh:decimal(row.kwh)
   }};
 }
 function aggregate(entries,{expectedCups='',expectedTariff=''}={}){
   const issues=[],sources=[];
   if(!Array.isArray(entries)||!entries.length||entries.length>40)
     return {ok:false,issues:['Selecciona entre 1 y 40 facturas para revisar.'],draft:null,sources};
   const parsed=[];
   for(const [index,row] of entries.entries()){
     const result=fromParser(row,index);
     issues.push(...result.issues);
     if(!result.ok)continue;
     parsed.push(result);
     sources.push(result.source);
   }
   if(parsed.length!==entries.length)return {ok:false,issues,draft:null,sources};
   const access=parsed[0].access,cups=parsed[0].cups,key=cupsKey(cups);
   if(parsed.some(p=>p.access!==access))issues.push('Las facturas pertenecen a distintas tarifas de acceso.');
   if(parsed.some(p=>cupsKey(p.cups)!==key))issues.push('Las facturas pertenecen a CUPS diferentes.');
   if(expectedCups && cupsKey(expectedCups)!==key)issues.push('El CUPS del PDF no coincide con el suministro seleccionado.');
   if(expectedTariff && expectedTariff!==access)issues.push('La tarifa del PDF no coincide con la del suministro seleccionado.');
   const seen=new Set(),sorted=parsed.slice().sort((a,b)=>a.startMs-b.startMs);
   for(const [index,p] of sorted.entries()){
     const id=p.invoice.toUpperCase();
     if(seen.has(id))issues.push('Factura duplicada: '+p.invoice+'.');
     seen.add(id);
     if(index && p.startMs<sorted[index-1].endExclusiveMs)
       issues.push('Hay periodos facturados solapados; no se suman.');
   }
   const critical=issues.some(x=>/distintas tarifas|CUPS diferentes|no coincide|duplicada|solapados/i.test(x));
   if(critical)return {ok:false,issues,draft:null,sources};
   const [np,ne]=SHAPES[access];
   const sumDays=parsed.reduce((sum,r)=>sum+r.days,0);
   if(sumDays>1096)return {ok:false,issues:['Más de 1096 días; periodo no admisible.'],draft:null,sources};
   const energy=Array.from({length:ne},(_,i)=>{
     const values=parsed.map(row=>row.energy[i]);
     return {
       ...(values.every(v=>v.currentPrice!==undefined&&v.currentPrice===values[0].currentPrice)?{currentPrice:values[0].currentPrice}:{}),
       quantity:values.every(x=>x.quantity!==null)?values.reduce((sum,x)=>sum+x.quantity,0):null,
       currentCost:values.every(x=>x.currentCost!==null)?euro(values.reduce((sum,x)=>sum+x.currentCost,0)):null
     };
   });
   const power=Array.from({length:np},(_,i)=>{
     const values=parsed.map(row=>row.power[i]);
     const quantities=values.map(v=>v.quantity);
     const consistent=quantities.every(x=>x!==null) &&
       quantities.every(x=>Math.abs(x-quantities[0])<=0.0001);
     if(!consistent)issues.push('Potencia P'+(i+1)+' distinta o incompleta entre facturas: revisar manualmente.');
     return {
       ...(values.every(v=>v.currentPrice!==undefined&&v.currentPrice===values[0].currentPrice)?{currentPrice:values[0].currentPrice}:{}),
       quantity:consistent?quantities[0]:null,
       currentCost:values.every(v=>v.currentCost!==null)?euro(values.reduce((sum,x)=>sum+x.currentCost,0)):null
     };
   });
   for(const [kind,values] of [['Energía',energy],['Potencia',power]]){
     values.forEach((v,i)=>{
       if(v.quantity===null)issues.push(kind+' P'+(i+1)+': cantidad pendiente.');
       if(v.currentCost===null)issues.push(kind+' P'+(i+1)+': coste actual pendiente.');
     });
   }
   return {ok:true,issues,sources,draft:{
     cups,access,days:sumDays,from:sorted[0].start,to:sorted[sorted.length-1].end,
     power,energy,retailer:sorted.at(-1).retailer,source:'shared-invoice-parsers',sourceInvoices:sources.map(({invoiceNumber,from,to,parser,parserRevision})=>({invoiceNumber,from,to,parser,parserRevision})),complete:
       power.every(x=>x.quantity!==null&&x.currentCost!==null)&&
       energy.every(x=>x.quantity!==null&&x.currentCost!==null)
   }};
 }
 return Object.freeze({fromParser,aggregate,validateStoredInvoiceRanges,validateStoredDetailTotals,seasonalReferenceCandidates,seasonalEnergyReferences,annualHistoryWindow,annualHistoryAmounts,normalizeCups,cupsKey,retailerKind});
});
