/* Public offer/comparison model. Internal prices, fees and commissions never cross this boundary. */
(function(root){
'use strict';
const engine=()=>root.EBTSimulatorCore||(typeof require==='function'?require('./simulator-core.js'):null);
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const clean=s=>String(s||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,240);
const key=s=>clean(s).toUpperCase().replace(/\s/g,'').slice(0,20);
const date=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&!isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
function annualEvidence(data,expected){
 if(!data||data.validationState!=='reviewed'||!data.annualConfirmed)throw Error('Falta consumo anual revisado.');
 const n=engine().periods[expected.access][1];
 if(data.access!==expected.access||(expected.cups&&key(data.cups)!==key(expected.cups)))throw Error('El consumo anual corresponde a otro suministro o tarifa.');
 if(!Array.isArray(data.energy)||data.energy.length!==n||!data.energy.every(valid)||!valid(data.total)||Math.abs(data.total-data.energy.reduce((a,b)=>a+b,0))>.01)throw Error('Consumo anual incompleto o incoherente.');
 if(data.days!=null&&![365,366].includes(data.days))throw Error('Periodo anual no válido.');
 if(data.period){const p=data.period,days=(Date.parse(p.to)-Date.parse(p.from))/86400000+1;if(!date(p.from)||!date(p.to)||![365,366].includes(days)||p.days!==days)throw Error('Periodo anual no v\u00e1lido.');}
 return {source:data.source==='wolf_sips'?'Resumen SIPS revisado':data.source==='historic_invoice_detail'?'Hist\u00f3rico anual revisado':'Consumo anual declarado',
   energy:data.energy.slice(),total:data.total,period:data.period?{from:data.period.from,to:data.period.to,days:data.period.days}:null,
   datesKnown:!!data.period,days:data.period?.days??data.days??365};
}
function invoiceEvidence(inv,expected){
 if(!inv||inv.validationState!=='reviewed'||!inv.number||!date(inv.from)||!date(inv.to)||!Number.isInteger(inv.days)||inv.days<1||inv.days>366)throw Error('Falta una factura individual revisada para comparar.');
 const diff=(Date.parse(inv.to)-Date.parse(inv.from))/86400000;
 if(![diff,diff+1].includes(inv.days))throw Error('Las fechas y los d\u00edas de la factura no coinciden.');
 if(inv.access!==expected.access||!expected.cups||key(inv.cups)!==key(expected.cups))throw Error('La factura y la propuesta deben tener el mismo CUPS y tarifa.');
 inv=structuredClone(inv);
 const shape=engine().periods[expected.access];
 for(const kind of ['power','energy'])if(Array.isArray(inv[kind]))for(const row of inv[kind])if(row&&row.currentCost==null&&valid(row.currentPrice)&&valid(row.quantity))row.currentCost=engine().costFromPrice(kind,row.quantity,row.currentPrice,inv.days);
 for(const [i,kind] of ['power','energy'].entries())if(!Array.isArray(inv[kind])||inv[kind].length!==shape[i]||!inv[kind].every(r=>valid(r.quantity)&&valid(r.currentCost)))throw Error('La factura no tiene cantidades e importes completos por periodo.');
 return inv;
}
function build({quote,identity={},annual,lastInvoice,kind='prices',validUntil=''}={}){
 if(!['prices','comparison','invoice_comparison','alta_estimate'].includes(kind))throw Error('Documento no soportado.');
 const core=engine(),input=structuredClone(quote?.input),tariff=structuredClone(quote?.tariff);
 if(!input||!tariff)throw Error('Selecciona o introduce los precios de la oferta.');
 const alta=kind==='alta_estimate',estimated=input.sourceProvenance?.type==='new_supply_estimate';
 if(alta!==estimated)throw Error('El consumo estimado solo se admite en el PDF orientativo de alta nueva.');
 if(alta&&(input.newSupply!==true||input.consumptionBasis!=='annual'||input.days!==365||!valid(input.annualConsumption)||input.annualConsumption===0))
   throw Error('Falta una estimación anual completa de alta nueva.');
 if(validUntil&&(!date(validUntil)||validUntil<input.date))throw Error('Revisa la fecha de validez de la oferta.');
 if(validUntil&&tariff.until&&date(tariff.until)&&validUntil>tariff.until)throw Error('La validez de la oferta no puede superar el vencimiento del tarifario.');
 const draft=core.preview(input,tariff),view=core.comparisonView(input,tariff,draft.result);
 if(!draft.tariff||input.offer==='ABI'||draft.issues.some(i=>i.field==='energy.fee'||i.field==='annualConsumption'||i.field.startsWith('tariff')))throw Error('Precios ofertados incompletos o no compatibles.');
 if(draft.result.authorizationRequired||core.needsAuthorization(input.access,tariff,annual?.total))
   throw Error('El consumo anual supera el límite del tarifario. Confirma la autorización antes de emitir la oferta.');
 const rates={};
 for(const k of ['power','energy']){
   if(!view.rows[k].every(r=>valid(r.proposedPrice)))throw Error('Completa los precios y m\u00e1rgenes de todos los periodos.');
   rates[k]=view.rows[k].map(r=>({period:r.period,price:r.proposedPrice}));
 }
 const cups=clean(identity.cups),model={schema:'ebt-client-offer-v1',kind,date:input.date,validUntil:validUntil||tariff.until||null,
   identity:{name:clean(identity.name),cups,address:clean(identity.address)},access:input.access,offer:clean(tariff.sourceType==='fenie_fixed'?tariff.publicOffer:input.offer),
   ...(tariff.sourceType==='fenie_fixed'?{retailer:'Feníe Energía'}:{}),
   rates,units:{power:'EUR_KW_DAY',energy:'EUR_KWH'},priceState:tariff.sourceType==='declared'?'pending_commercial_review':'catalog_validated',
   scope:'Potencia y energ\u00eda. No incluye impuestos, alquiler, servicios, excesos ni energ\u00eda reactiva.',
   notes:['Precios finales ofertados. La contrataci\u00f3n requiere confirmaci\u00f3n comercial.']};
 if(alta){
   const result=core.calculate(input,tariff);
   const detail=Object.fromEntries(['power','energy'].map(k=>[k,result[k].map((r,i)=>({period:r.period,quantity:input[k][i].quantity,offered:r.proposed}))]));
   const subtotal=k=>detail[k].reduce((sum,r)=>sum+r.offered,0);
   model.detail=detail;
   model.estimate={days:input.days,consumption:input.annualConsumption,power:subtotal('power'),energy:subtotal('energy'),offered:result.proposed};
   model.notes=['El consumo es una estimación, no una lectura ni un ahorro. El importe real dependerá del consumo. Precios, condiciones y elegibilidad sujetos a confirmación comercial.'];
   return model;
 }
 if(kind==='prices')return model; // Do not even include previous costs or consumption in a price-only report.
 const expected={cups,access:input.access},a=kind==='comparison'&&annual?annualEvidence(annual,expected):null,inv=invoiceEvidence(lastInvoice,expected);
 const rate=(kind,r)=>valid(r.currentPrice)?r.currentPrice:core.priceFromCost(kind,r.quantity,r.currentCost,inv.days);
 const monthlyInput={...input,days:inv.days,consumptionBasis:'period',newSupply:false,
   power:inv.power.map((r,i)=>({...r,fee:input.power[i].fee})),
   energy:inv.energy.map((r,i)=>({...r,fee:input.energy[i].fee}))};
 const periodResult=core.calculate(monthlyInput,tariff);
 const detail=(result)=>Object.fromEntries(['power','energy'].map(k=>[k,result[k].map((r,i)=>({period:r.period,quantity:r.quantity,currentPrice:rate(k,inv[k][i]),offeredPrice:rates[k][i].price,current:r.currentCost,offered:r.proposed}))]));
 model.detail=detail(periodResult);
 if(kind==='invoice_comparison'){
   // Only the two subtotals and the verified period cross the public boundary.
   // Do not include an annual projection, invoice metadata or a saving/difference.
   model.invoice={from:inv.from,to:inv.to,days:inv.days,current:periodResult.current,offered:periodResult.proposed};
   return model;
 }
 const amounts=r=>({current:r.current,offered:r.proposed,saving:r.difference,percent:r.current>0?r.difference/r.current*100:null});
 let annualResult=null;
 if(a){
 const annualDays=a.days;
 const annualInput={...input,days:annualDays,consumptionBasis:'annual',newSupply:false,annualConsumption:a.total,
   power:input.power.map((r,i)=>({...r,quantity:inv.power[i].quantity,currentCost:inv.power[i].quantity===0?0:core.costFromPrice('power',inv.power[i].quantity,rate('power',inv.power[i]),annualDays)})),
   energy:input.energy.map((r,i)=>({...r,quantity:a.energy[i],currentCost:a.energy[i]===0?0:core.costFromPrice('energy',a.energy[i],rate('energy',inv.energy[i]),annualDays)}))};
 if([...annualInput.power,...annualInput.energy].some(r=>r.currentCost===null)){model.notes.push('Sin precios actuales suficientes para estimar ahorro anual.');}else{
 annualResult=core.calculate(annualInput,tariff);
 model.detail=detail(annualResult);
 model.annual={...amounts(annualResult),consumption:a,days:annualDays,
   method:'Proyecci\u00f3n del consumo anual con los precios efectivos de la factura de referencia y los precios ofertados. No es el gasto anual hist\u00f3rico ni un ahorro garantizado.'};
 }}else model.notes.push('Sin reparto anual revisado: no se calcula ahorro anual.');
 model.invoice={...amounts(periodResult),number:clean(inv.number),from:inv.from,to:inv.to,days:inv.days,
   consumption:inv.energy.map(r=>r.quantity),totalKwh:inv.energy.reduce((s,r)=>s+r.quantity,0),
   method:'Mismos consumos y d\u00edas de la factura de referencia. No se calcula dividiendo el ahorro anual entre doce.'};
 model.notes.push('Los precios actuales se deducen de los importes de potencia y energ\u00eda de la factura revisada, incluidos los ajustes que contenga su desglose.');
 if(a&&!a.datesKnown)model.notes.push('Alcance anual confirmado por el asesor; fechas de cobertura no visibles en la fuente.');
 if(inv.days>35)model.notes.push('La factura de referencia cubre '+inv.days+' d\u00edas: el resultado es de ese periodo, no de un mes est\u00e1ndar.');
 if(annualResult?.difference<0||periodResult.difference<0)model.notes.push('Un resultado negativo representa un sobrecoste, no un ahorro.');
 return model;
}
const api=Object.freeze({build,annualEvidence});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTSimulatorClientReport=api;
})(globalThis);
