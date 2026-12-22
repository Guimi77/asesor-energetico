/* Rank private, applicable fixed offers on one shared annual consumption basis. */
(function(root){
'use strict';
const common=typeof module==='object'&&module.exports;
const core=common?require('./simulator-core.js'):root.EBTSimulatorCore;
const products=common?require('./simulator-fenie-catalog.js'):root.EBTFenieCatalog;
const fenie=common?require('./simulator-fenie-scenario.js'):root.EBTFenieScenario;
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const sum=values=>values.reduce((a,b)=>a+b,0);
const vector=(values,n)=>Array.isArray(values)&&values.length===n&&Array.from(values).every(valid);
const sameTotal=(a,b)=>Math.abs(a-b)<=0.01;
const fixedSEA=core.seaFixedOffers;

function annualBasis(input,ne){
 const direct=core.annualEvidence(input);
 if(direct&&valid(direct.total)&&vector(input.energy.map(row=>row.quantity),ne)){
  if(input.annualConsumption!=null&&(!valid(input.annualConsumption)||!sameTotal(input.annualConsumption,direct.total)))
   throw Error('El total anual no coincide con la suma de los periodos.');
  return {...direct,energy:input.energy.map(row=>row.quantity)};
 }
 // A partly entered annual mode must not be completed with stale period data.
 if(input.consumptionBasis!=='annual'){
  const supplement=core.annualSupplementEvidence(input);
  if(supplement)return supplement;
 }
 throw Error('Indica el consumo anual por periodos. Una factura parcial o un total anual sin reparto no bastan.');
}

function compareCurrent(input,power,energy,days){
 if(input.newSupply)return null;
 const terms=[];
 for(const [kind,quantities] of [['power',power],['energy',energy]]){
  for(const [i,quantity] of quantities.entries()){
   const rate=input[kind]?.[i]?.currentPrice;
   // A zero entered as a measured annual quantity contributes no cost
   // even when a unit rate is not present on the reference bill.
   const cost=quantity===0?0:core.costFromPrice(kind,quantity,rate,days);
   if(cost===null)return null;
   terms.push(cost);
  }
 }
 const total=sum(terms);
 return Number.isFinite(total)?total:null;
}

function rank({input,seaCatalog=[],fenieVersions=[],fenieEvidence={},historicalCurrent=null}={}){
 const access=input?.access;
 const [np,ne]=({ '2.0TD':[2,3], '3.0TD':[6,6], '3.0TDVE':[6,6], '6.1TD':[6,6] })[access]||[];
 if(!np)throw Error('Esta tarifa de acceso no tiene ofertas fijas comparables.');
 if(!fenie.date(input.date))throw Error('Indica una fecha de oferta válida.');
 if(!Array.isArray(input.power)||!vector(input.power.map(row=>row?.quantity),np))throw Error('Completa la potencia contratada de todos los periodos.');
 const power=input.power.map(row=>row.quantity), maxPower=Math.max(...power);
 if((access==='2.0TD'&&maxPower>15)||(access!=='2.0TD'&&maxPower<=15&&!(access==='6.1TD'&&input.newSupply&&input.sourceProvenance?.type==='new_supply_estimate')))
  throw Error('Las potencias contratadas no son compatibles con la tarifa de acceso indicada.');
 const {energy,days,total,kind:basis}=annualBasis(input,ne);
 const baseline=historicalCurrent===null?compareCurrent(input,power,energy,days):historicalCurrent;
 if(historicalCurrent!==null&&(input.newSupply||access!=='3.0TD'||input.consumptionBasis!=='annual'||!valid(historicalCurrent)))
  throw Error('Coste anual histórico no válido.');
 const offers=[],excluded=[];
 function skip(provider,offer,name,reason,extras={}){excluded.push({provider,offer,name,reason,...extras});}
 function add(provider,offer,name,entry,powerCost,energyCost,extras={}){
  const total=powerCost+energyCost;
  if(![powerCost,energyCost,total].every(valid))return skip(provider,offer,name,'Resultado fuera de rango.');
  offers.push({provider,offer,name,total,powerCost,energyCost,annualSavings:baseline===null?null:baseline-total,entry,...extras});
 }
 const feeAmounts={power:power.map((_,i)=>input.power[i]?.fee),energy:energy.map((_,i)=>input.energy?.[i]?.fee)};
 const fees=[...feeAmounts.power,...feeAmounts.energy];
 const emptyFees=fees.filter(x=>x==null||x==='').length;
 const seaFeesDefaulted=emptyFees>0;
 const seaFeeMode=emptyFees===0?'entered':emptyFees===fees.length?'base-only':'partial';
 for(const offer of fixedSEA[access]||[]){
  const name=offer;
  const entry=core.selectTariff(seaCatalog,access,offer,input.date);
  if(!entry||entry.indexed===true){skip('SEA',offer,name,'Sin una versión fija activa y vigente.');continue;}
  // Keep the existing conservative internal caution for 2.0TD, and the
  // documented 3.0TD restriction. A quote requiring approval isn't a winner.
  if(core.needsAuthorization(access,entry,total)&&fenieEvidence.seaAuthorized!==true){
   const limit=core.annualLimit(access,entry);
   skip('SEA',offer,name,'Más de '+limit.toLocaleString('es-ES')+' kWh/año: consultar autorización a SEA para el consumo o agrupación.',
     {annualKwhMax:limit});continue;
  }
  if(fees.some(x=>x!=null&&x!==''&&!valid(x))){skip('SEA',offer,name,'FEE indicado no válido.');continue;}
  try{
   const rows=(kind,values)=>values.map((quantity,i)=>({quantity,fee:feeAmounts[kind][i]||0}));
   const res=core.calculate({access,offer,date:input.date,days,consumptionBasis:'annual',annualConsumption:total,
    newSupply:true,power:rows('power',power),energy:rows('energy',energy)},entry);
   add('SEA',offer,name,structuredClone(entry),sum(res.power.map(r=>r.proposed)),sum(res.energy.map(r=>r.proposed)),{seaFeesDefaulted});
  }catch(error){skip('SEA',offer,name,error.message);}
 }
 for(const p of products.products.filter(p=>p.access===access)){
  try{
   const variant=access==='2.0TD'&&fenieEvidence.tariffVariant==='renewal'?'renewal':'capture';
   const entry=fenie.select(fenieVersions,p,input.date,variant);
   if(!entry){skip('FENIE',p.id,p.name,variant==='renewal'?'Sin precios de renovación vigentes.':'Sin una versión fija activa y vigente.');continue;}
   const consumption=fenieEvidence.commercialEnergyByOffer?.[p.id];
   const commercial=p.mode==='commercial';
   const reviewed=commercial&&consumption?.verified===true&&vector(consumption.energy,2)&&sameTotal(sum(consumption.energy),total);
   const scenarios=commercial?(reviewed?consumption.energy:[]):energy;
   if(commercial&&!reviewed){skip('FENIE',p.id,p.name,'Falta el reparto anual acreditado en las dos franjas Feníe.');continue;}
   const pricingModel=fenie.fixed20PriceRule(p,entry)?entry.pricingModel:null;
   const commissionRate=products.separateRemuneration(p)?null:(fenieEvidence.commissionByOffer?.[p.id]??(pricingModel?fenie.fixed20Default:null));
   const res=fenie.estimate(p,entry,{days,power,energy:scenarios,annualConsumption:total,
    p3Share:access==='2.0TD'&&total>0?energy[2]/total:null,publicCharging:fenieEvidence.publicCharging,
    commercialBreakdownVerified:reviewed,currentCost:baseline,commissionRate});
   add('FENIE',p.id,p.name,entry,res.powerCost,res.energyCost,{commissionRate,...(pricingModel?{pricingModel}:{})});
  }catch(error){skip('FENIE',p.id,p.name,error.message);}
 }
 offers.sort((a,b)=>a.total-b.total||a.provider.localeCompare(b.provider)||a.offer.localeCompare(b.offer,'es'));
 return {offers,best:offers[0]??null,excluded,baseline,baselineKind:baseline===null?null:historicalCurrent===null?'projection':'historical',days,total,basis,seaFeesDefaulted,seaFeeMode};
}
const api=Object.freeze({rank});
if(common)module.exports=api;else root.EBTBestOffer=api;
})(globalThis);
