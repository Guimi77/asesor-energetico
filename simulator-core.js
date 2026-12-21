/* EBT simulation domain engine. No DOM, storage, network or commercial data. */
(function (root) {
"use strict";
const periods = Object.freeze({"2.0TD":[2,3],"3.0TD":[6,6],"3.0TDVE":[6,6],"6.1TD":[6,6]});
const valid = n => typeof n === "number" && Number.isFinite(n) && n >= 0;
const dateOK = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s+"T00:00:00Z").toISOString().slice(0,10) === s;
const singleEnergyOffer=offer=>/^ABF 1P (?:15|10|4|P0)$/.test(offer);
const seaFixedOffers=Object.freeze({
 '2.0TD':Object.freeze(['ABF 1P 15','ABF 1P 10','ABF 1P 4','ABF 3P 15','ABF 3P 10','ABF 3P 4']),
 '3.0TD':Object.freeze(['ABF 6P','ABF 1P P0','ABF 6P P0']),
 '6.1TD':Object.freeze(['ABF 6P P0'])
});
function annualLimit(access,tariff){
 if(tariff?.sourceType==='fenie_fixed')return null;
 const n=tariff?.annualKwhMax;
 if(Number.isSafeInteger(n)&&n>0)return n;
 return ['2.0TD','3.0TD'].includes(access)?30000:null;
}
function needsAuthorization(access,tariff,consumption){
 const limit=annualLimit(access,tariff);
 return limit!==null&&valid(consumption)&&consumption-limit>1e-9;
}
const annualTotalMessage='El total anual no coincide con la suma de los periodos.';
function inconsistentAnnualTotal(input){
 const rows=input.energy;
 if(input.consumptionBasis!=='annual'||!valid(input.annualConsumption)||!Array.isArray(rows)||
    rows.length!==periods[input.access]?.[1]||!rows.every(r=>valid(r?.quantity)))return false;
 return Math.abs(rows.reduce((sum,r)=>sum+r.quantity,0)-input.annualConsumption)>0.01;
}
function annualSupplementEvidence(input){
 const p=input.sourceProvenance?.annualSupplement,n=periods[input.access]?.[1];
 if(p?.access!==input.access||p.annualConfirmed!==true||p.validationState!=='reviewed'||
    !Array.isArray(p.energy)||p.energy.length!==n||!Array.from(p.energy).every(valid)||!valid(p.total))return null;
 const total=p.energy.reduce((sum,n)=>sum+n,0),days=p.period?.days??365;
 return Number.isFinite(total)&&Math.abs(total-p.total)<=0.01&&[365,366].includes(days)?
  {kind:'supplement',days,total,energy:p.energy.slice()}:null;
}
function checkTariff(input, tariff) {
 // A declared price is a working proposal, not an activated catalog version.
 // It is explicitly tagged in the input and result, and never enables catalog saving.
 if(input?.priceSource==='declared' && tariff?.sourceType==='declared'){
   const fixed=seaFixedOffers[input.access]?.includes(input.offer);
   if(!fixed||tariff.access!==input.access||tariff.offer!==input.offer||!tariff.version||
       !dateOK(input.date)||tariff.asOf!==input.date||tariff.indexed===true||
       !['EUR_KW_DAY','EUR_KW_YEAR'].includes(tariff.powerUnit)||tariff.energyUnit!=='EUR_KWH')
     throw Error('Precios declarados incompletos o incompatibles con la propuesta.');
   return;
 }

 if (!tariff || tariff.access !== input.access || tariff.offer !== input.offer ||
     !tariff.version || tariff.verified !== true || tariff.active === false ||
     !dateOK(tariff.from) || !dateOK(input.date) ||
     (tariff.until != null && (!dateOK(tariff.until) || tariff.until < tariff.from)) ||
     input.date < tariff.from || (tariff.until && input.date > tariff.until))
   throw Error("Pendiente de tarifario");
 if (!["EUR_KW_DAY","EUR_KW_YEAR"].includes(tariff.powerUnit || "EUR_KW_YEAR"))
   throw Error("Unidad de potencia del tarifario desconocida");
 if (tariff.energyUnit && tariff.energyUnit !== "EUR_KWH")
   throw Error("Unidad de energía del tarifario desconocida");
}
// Shared row arithmetic for both the live draft and the validated calculation.
// A missing dependency invalidates only the value that needs it, never other rows.
function lineValues(kind, row, base, tariff, days, newSupply) {
 const {quantity,fee,currentCost}=row||{};
 const hasDays=Number.isInteger(days)&&days>0&&days<=1096;
 const baseFactor=kind==='power'?(hasDays?(tariff?.powerUnit==='EUR_KW_DAY'?days:days/365):null):1;
 const feeFactor=kind==='power'?(hasDays?days/365:null):1/1000;
 const finite=n=>Number.isFinite(n)?n:null;
 const commission=valid(quantity)&&valid(fee)&&feeFactor!==null?finite(quantity*fee*feeFactor):null;
 const proposed=valid(base)&&valid(quantity)&&baseFactor!==null&&commission!==null?finite(quantity*base*baseFactor+commission):null;
 return {quantity:valid(quantity)?quantity:null,base:valid(base)?base:null,fee:valid(fee)?fee:null,
   proposed,commission,currentCost:newSupply?null:valid(currentCost)?currentCost:null};
}
const sumKnown=values=>values.length&&values.every(valid)&&Number.isFinite(values.reduce((a,b)=>a+b,0))?values.reduce((a,b)=>a+b,0):null;
function preview(input, tariff) {
 if(!input||!Object.hasOwn(periods,input.access))throw Error('Tarifa no soportada');
 const issues=[];
 const add=(field,message)=>issues.push({field,message});
 let applicable=tariff;
 try{checkTariff(input,tariff);}catch(error){applicable=null;add('tariff',error.message);}
 const indexed=input.offer==='ABI'||input.offerType==='indexed'||tariff?.indexed===true;
 if(indexed){applicable=null;add('offer','Faltan componentes reales del contrato indexado');}
 if(!Number.isInteger(input.days)||input.days<1||input.days>1096)add('days','Indica los d\u00edas reales del periodo (1 a 1096).');
 if(input.consumptionBasis && !['annual','period'].includes(input.consumptionBasis))add('consumptionBasis','Base de consumo no soportada');
 if(input.consumptionBasis==='annual'&&![365,366].includes(input.days))add('days','Base anual pendiente de revisi\u00f3n');
 if(input.annualConsumption!=null&&!valid(input.annualConsumption))add('annualConsumption','Consumo anual pendiente de revisi\u00f3n');
 if(inconsistentAnnualTotal(input))add('annualConsumption',annualTotalMessage);
 const result={version:applicable?.version||null,days:input.days,power:[],energy:[]};
 for(const [index,kind] of ['power','energy'].entries()){
   const n=periods[input.access][index],rows=input[kind],prices=applicable?.[kind];
   if(!Array.isArray(rows)||rows.length!==n)add(kind,'Periodos incompletos: '+kind);
   if(applicable&&(!Array.isArray(prices)||prices.length!==n))add('tariff.'+kind,'Precios base incompletos: '+kind);
   for(let i=0;i<n;i++){
     const row=rows?.[i]||{};
     for(const [field,label] of [['quantity',kind==='power'?'potencia':'consumo'],['fee','FEE'],['currentCost','coste actual']]){
       if(field==='currentCost'&&input.newSupply)continue;
       if(!valid(row[field]))add(kind+'.'+i+'.'+field,(kind==='power'?'Potencia':'Energ\u00eda')+' P'+(i+1)+': '+label+' pendiente o no v\u00e1lido.');
     }
     if(applicable&&!valid(prices?.[i]))add('tariff.'+kind+'.'+i,'Precio base pendiente: '+kind+' P'+(i+1));
     const value=lineValues(kind,row,prices?.[i],applicable,input.days,input.newSupply);
     if(indexed)value.commission=null; // Indexed fees require the actual contract formula.
     result[kind].push({period:i+1,...value});
   }
 }
 if(singleEnergyOffer(input.offer)){
   const rows=result.energy;
   if(rows.some(r=>r.fee!==rows[0].fee)){
     add('energy.fee','FEE de energ\u00eda ABF 1P debe ser \u00fanico para todos los periodos');
     rows.forEach(r=>{r.proposed=null;r.commission=null;});
   }
   if(applicable&&result.energy.some(r=>r.base!==result.energy[0].base)){
     add('tariff.energy','Precio base ABF 1P debe ser \u00fanico para todos los periodos');
     rows.forEach(r=>{r.base=null;r.proposed=null;});
   }
 }
 const all=[...result.power,...result.energy];
 result.current=input.newSupply?null:sumKnown(all.map(r=>r.currentCost));
 result.proposed=sumKnown(all.map(r=>r.proposed));result.commission=sumKnown(all.map(r=>r.commission));
 result.difference=result.current===null||result.proposed===null?null:result.current-result.proposed;
 result.authorizationRequired=needsAuthorization(input.access,applicable,annualEvidence(input)?.total??input.annualConsumption);
 return {result,issues,complete:issues.length===0&&result.proposed!==null&&(input.newSupply||result.current!==null),tariff:applicable};
}
function calculate(input, tariff) {
 if (!input || !Object.hasOwn(periods,input.access)) throw Error("Tarifa no soportada");
 checkTariff(input, tariff);
 const shape=periods[input.access],days=input.days;
 if (!Number.isInteger(days) || days<=0 || days>1096) throw Error("Periodo pendiente de revisión");
 if (input.consumptionBasis && !['annual','period'].includes(input.consumptionBasis)) throw Error('Base de consumo no soportada');
 if (input.consumptionBasis==='annual' && ![365,366].includes(days)) throw Error('Base anual pendiente de revisi\u00f3n');
 if (input.annualConsumption != null && !valid(input.annualConsumption))
   throw Error("Consumo anual pendiente de revisión");
 if(inconsistentAnnualTotal(input))throw Error(annualTotalMessage);
 if (input.offer === "ABI" || input.offerType === "indexed" || tariff.indexed === true)
   throw Error("Faltan componentes reales del contrato indexado");
 const result={version:tariff.version,days,power:[],energy:[],current:input.newSupply?null:0,proposed:0,commission:0};
 for (const [index,kind] of ["power","energy"].entries()) {
   const rows=input[kind],prices=tariff[kind];
   if (!Array.isArray(rows) || rows.length!==shape[index] ||
       !Array.isArray(prices) || prices.length!==shape[index]) throw Error("Periodos incompletos");
   rows.forEach((row,i)=>{
     if (!row || typeof row !== "object") throw Error("Datos pendientes: "+kind+" P"+(i+1));
     const {quantity,fee,currentCost}=row,base=prices[i];
     if (![base,quantity,fee].every(valid) || (!input.newSupply&&!valid(currentCost)))
       throw Error("Datos pendientes: "+kind+" P"+(i+1));
     // Official SEA power prices are EUR/kW/day. Legacy synthetic tariffs without
     // powerUnit keep EUR/kW/year for backward compatibility only.
     const line=lineValues(kind,row,base,tariff,days,input.newSupply);
     const {proposed,commission}=line;
     if(proposed===null||commission===null)throw Error('Resultado fuera de rango');
     result[kind].push({period:i+1,...line});
     result.proposed+=proposed;
     result.commission+=commission;
     if (!input.newSupply) result.current+=currentCost;
   });
 }
 if (singleEnergyOffer(input.offer)) {
   if (result.energy.some(row=>row.fee!==result.energy[0].fee))
     throw Error("FEE de energía ABF 1P debe ser único para todos los periodos");
   if (tariff.energy.some(price=>price!==tariff.energy[0]))
     throw Error("Precio base ABF 1P debe ser único para todos los periodos");
 }
 if(tariff.sourceType==='declared')result.priceSource='declared';
 result.difference=result.current===null?null:result.current-result.proposed;
 result.authorizationRequired=needsAuthorization(input.access,tariff,annualEvidence(input)?.total??input.annualConsumption);
 return result;
}
function selectTariff(tariffs, access, offer, date) {
 if (!Array.isArray(tariffs)||!dateOK(date)) return null;
 const versions=tariffs.filter(t=>t&&t.access===access&&t.verified===true&&t.active===true&&dateOK(t.from)&&t.from<=date);
 // January's P0 replaces the legacy six-period name; it remains available for earlier dates only.
 if(access==='3.0TD'&&offer==='ABF 6P'&&versions.some(t=>t.offer==='ABF 6P P0'&&Number.isSafeInteger(t.annualKwhMax)))return null;
 const matches=versions.filter(t=>t.offer===offer).sort((a,b)=>b.from.localeCompare(a.from)||String(b.version).localeCompare(String(a.version)));
 const inForce=t=>!t.until||(dateOK(t.until)&&t.until>=date);
 // The new agent sheet supersedes rates with the same name; do not revive its predecessor after expiry.
 if(Number.isSafeInteger(matches[0]?.annualKwhMax)&&!inForce(matches[0]))return null;
 return matches.find(inForce)||null;
}
// Display and price conversions share the domain module, never the DOM or exports.
function costFromPrice(kind, quantity, price, days) {
 if (!['power','energy'].includes(kind)) throw Error('Término no soportado');
 if (!valid(quantity) || !valid(price) || (kind==='power'&&(!Number.isInteger(days) || days < 1))) return null;
 const result=quantity*price*(kind==='power'?days:1);
 return Number.isFinite(result)?result:null;
}
function priceFromCost(kind, quantity, cost, days) {
 if (!['power','energy'].includes(kind)) throw Error('Término no soportado');
 if (!valid(quantity) || quantity===0 || !valid(cost) || (kind==='power'&&(!Number.isInteger(days) || days<1))) return null;
 return cost/(quantity*(kind==='power'?days:1));
}
function annualEvidence(input) {
 if (!input || ![365,366].includes(input.days) || !Array.isArray(input.energy) ||
     !input.energy.length || !input.energy.every(r=>r && valid(r.quantity))) return null;
 const total=input.energy.reduce((sum,r)=>sum+r.quantity,0);
 if(input.consumptionBasis==='annual') return {kind:'declared',days:input.days,total};
 const proof=input.sourceProvenance?.annualBreakdown;
 if (!proof || proof.days!==input.days || !Array.isArray(proof.energy) ||
     proof.energy.length!==input.energy.length || !valid(input.annualConsumption) ||
     Math.abs(input.annualConsumption-total)>0.000001 ||
     !proof.energy.every((q,i)=>valid(q) && q===input.energy[i].quantity)) return null;
 return {kind:'accredited',days:input.days,total};
}
function comparisonView(input, tariff, result) {
 // This is a projection of the SAME calculation, not a second billing engine.
 const evidence=annualEvidence(input)||(input.consumptionBasis==='annual'&&[365,366].includes(input.days)?{kind:'declared',days:input.days,total:null,partial:true}:null),annual=!!evidence;
 const money=value=>({period:value,monthly:annual&&value!==null?value/12:null,annual:annual?value:null});
 const view={evidence,annualAvailable:annual,days:input.days,rows:{},totals:{}};
 for(const kind of ['power','energy']) {
   const rows=result[kind];
   view.rows[kind]=rows.map(r=>{
     const base=valid(r.base)?(kind==='power' && (tariff?.powerUnit||'EUR_KW_YEAR')==='EUR_KW_YEAR'?r.base/365:r.base):null;
     return {...r,basePrice:base,proposedPrice:base!==null&&valid(r.fee)?base+r.fee/(kind==='power'?365:1000):null,
       currentPrice:priceFromCost(kind,r.quantity,r.currentCost,input.days),
       current:money(r.currentCost),cost:money(r.proposed),commissionView:money(r.commission)};
   });
   const current=input.newSupply?null:sumKnown(rows.map(r=>r.currentCost));
   view.totals[kind]={current:money(current),proposed:money(sumKnown(rows.map(r=>r.proposed))),
     commission:money(sumKnown(rows.map(r=>r.commission)))};
 }
 const quantity=sumKnown(result.energy.map(r=>r.quantity));
 const baseTotal=sumKnown(result.energy.map(r=>valid(r.quantity)&&valid(r.base)?r.quantity*r.base:null));
 view.average={quantity,current:input.newSupply||!quantity||view.totals.energy.current.period===null?null:view.totals.energy.current.period/quantity,
   base:quantity&&baseTotal!==null?baseTotal/quantity:null,
   proposed:quantity&&view.totals.energy.proposed.period!==null?view.totals.energy.proposed.period/quantity:null};
 view.current=money(result.current);view.proposed=money(result.proposed);
 view.difference=money(result.difference);view.commission=money(result.commission);
 const supplement=input.consumptionBasis==='annual'?null:annualSupplementEvidence(input);
 if(!annual&&supplement){
   const {days,total,energy}=supplement;
   const annualInput={...input,days,consumptionBasis:'annual',annualConsumption:total};
   for(const kind of ['power','energy'])annualInput[kind]=input[kind].map((r,i)=>{
     const quantity=kind==='energy'?energy[i]:r.quantity;
     const price=valid(r.currentPrice)?r.currentPrice:priceFromCost(kind,r.quantity,r.currentCost,input.days);
     return {...r,quantity,currentCost:quantity===0?0:costFromPrice(kind,quantity,price,days)};
   });
   const projected=preview(annualInput,tariff).result;
   const merge=(target,value)=>{target.annual=value;target.monthly=value===null?null:value/12;};
   view.evidence={kind:'supplement',days,total};view.annualAvailable=true;
   for(const kind of ['power','energy']){
     projected[kind].forEach((r,i)=>{merge(view.rows[kind][i].current,r.currentCost);merge(view.rows[kind][i].cost,r.proposed);merge(view.rows[kind][i].commissionView,r.commission);});
     for(const [key,field] of [['current','currentCost'],['proposed','proposed'],['commission','commission']])merge(view.totals[kind][key],sumKnown(projected[kind].map(r=>r[field])));
   }
   for(const key of ['current','proposed','difference','commission'])merge(view[key],projected[key]);
 }
 view.ratio=result.current>0&&result.difference!==null?result.difference/result.current:null;
 return view;
}
const api=Object.freeze({calculate,preview,periods,selectTariff,costFromPrice,priceFromCost,annualEvidence,annualSupplementEvidence,comparisonView,seaFixedOffers,annualLimit,needsAuthorization,singleEnergyOffer});
if (typeof module!=="undefined"&&module.exports) module.exports=api;
else root.EBTSimulatorCore=api;
})(globalThis);
