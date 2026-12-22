/* Fixed Feníe scenario, separate from EBT fees, quotes and historical writes. */
(function(root){
'use strict';
const catalog=typeof module==='object'&&module.exports?require('./simulator-fenie-catalog.js'):root.EBTFenieCatalog;
const number=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const fixed20PricingModel='fixed20_reference_350_v1';
const fixed20Default=3.5; // Included in the tariff; not the simulation starting rate.
const fixed20Minimum=0.2,fixed20Maximum=8;
const fixed20PriceRule=(product,entry)=>catalog.products.includes(product)&&product.access==='2.0TD'&&entry?.offer===product.id&&entry.pricingModel===fixed20PricingModel;
const stored=entry=>({offer:entry.offer,until:entry.until,power:entry.power.slice(),energy:entry.energy.slice(),
 ...(entry.pricingModel===fixed20PricingModel?{pricingModel:fixed20PricingModel}:{})});
function customerEnergyPrices(product,entry,commissionRate){
 if(!fixed20PriceRule(product,entry))return entry.energy;
 const rate=commissionRate??fixed20Default;
 if(!number(rate)||rate<fixed20Minimum||rate>fixed20Maximum||rate!==Number(rate.toFixed(8)))throw Error('Indica una comisión entre 0,20 y 8 €/MWh.');
 // Published reference includes the default; replace its effect, not the remuneration itself.
 const decimal8=n=>BigInt(n.toFixed(8).replace('.',''));
 const delta=(decimal8(rate)-decimal8(fixed20Default))*30457n;
 // Integer decimals match PostgreSQL round(numeric, 6), including half units.
 const prices=entry.energy.map(price=>{
   const net=decimal8(price)*10000000n+delta;
   const rounded=net>=0n?(net+500000000n)/1000000000n:-((-net+500000000n)/1000000000n);
   return Number(rounded)/1000000;
 });
 if(!prices.every(number))throw Error('El precio calculado no es válido.');
 return prices;
}
function select(versions,product,when,variant='capture'){
 if(!catalog.products.includes(product)||!date(when)||!['capture','renewal'].includes(variant))return null;
 if(variant==='renewal'&&product.access!=='2.0TD')return null;
 const eligible=versions.filter(v=>v.state==='active'&&date(v.effective_from)&&when>=v.effective_from)
  .sort((a,b)=>b.effective_from.localeCompare(a.effective_from));
 // Never revive an older tariff if the newest applicable publication has expired.
 const found=eligible[0]?.offers?.find(e=>e.offer===product.id);
 if(!found||!date(found.until)||when>found.until)return null;
 if(variant==='capture')return {...stored(found),from:eligible[0].effective_from};
 const quote=found.renewal,validRates=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(number);
 if(found.pricingModel!==fixed20PricingModel||!date(quote?.from)||!date(quote?.until)||
    quote.from<eligible[0].effective_from||quote.until>found.until||when<quote.from||when>quote.until||
    !validRates(quote.power,2)||!validRates(quote.energy,3)||
    (product.mode==='single'&&!quote.energy.every(x=>x===quote.energy[0])))return null;
 return {...stored({...found,...quote}),from:quote.from,catalogFrom:eligible[0].effective_from,tariffVariant:'renewal'};
}
function renewalLimit(product,kwh){
 if(product.access!=='2.0TD'||!number(kwh))return false;
 return product.min===null?kwh<10000:kwh>1000&&kwh<25000;
}
function estimate(product,entry,input){
 if(!catalog.products.includes(product)||!entry||entry.offer!==product.id)throw Error('Tarifa fija vigente no disponible.');
 const {days,power,energy,annualConsumption,p3Share,publicCharging,currentCost}=input;
 const expectedPower=product.access==='2.0TD'?2:6;
 const expectedEnergy=product.mode==='commercial'?2:product.access==='2.0TD'?3:6;
 const prices=[entry.power,entry.energy], quantities=[power,energy];
 const validList=(a,n)=>Array.isArray(a)&&a.length===n&&Array.from(a).every(number);
 for(const a of [prices,quantities]){
  if(!validList(a[0],expectedPower)||!validList(a[1],expectedEnergy))throw Error('Completa todos los periodos sin sustituir datos ausentes por cero.');
 }
 if(!Number.isInteger(days)||days<1||days>1096)throw Error('Indica los días del periodo (1 a 1096).');
 const issues=catalog.eligibility(product,{
   annualConsumption,p3Share,publicCharging,maxPower:Math.max(...power),
   commercialBreakdownVerified:input.commercialBreakdownVerified===true
 });
 if(product.access==='2.0TD'&&Math.max(...power)>15)issues.push('La potencia supera el máximo aplicable en 2.0TD.');
 if(entry.tariffVariant==='renewal'&&!renewalLimit(product,annualConsumption))issues.push('Consumo fuera del tarifario de renovación.');
 if(issues.length)throw Error(issues.join('. '));
 const sum=(q,r)=>q.reduce((total,x,i)=>total+x*r[i],0);
 const commissionRate=catalog.separateRemuneration(product)?0:(input.commissionRate??0);
 if(!number(commissionRate))throw Error('Introduce una comisión variable válida en €/MWh.');
 const adjusted=fixed20PriceRule(product,entry);
 const commission=adjusted?0:energy.reduce((total,x)=>total+x,0)*commissionRate/1000;
 const powerCost=sum(power,entry.power)*days,energyCost=sum(energy,customerEnergyPrices(product,entry,input.commissionRate))+commission,total=powerCost+energyCost;
 if(!Number.isFinite(total))throw Error('El importe supera el rango admitido.');
 return {powerCost,energyCost,total,difference:number(currentCost)?currentCost-total:null};
}
function annualRemuneration(product,reference,kwh){
 if(!catalog.separateRemuneration(product)||reference?.kind!=='product'||reference.min!==reference.max||
    ![reference.min,reference.monthly,kwh].every(number))return null;
 const fixed=reference.monthly*12,consumption=kwh*reference.min/1000;
 return Number.isFinite(fixed+consumption)?{fixed,consumption,total:fixed+consumption}:null;
}
const api=Object.freeze({estimate,select,date,stored,annualRemuneration,fixed20PricingModel,fixed20Default,fixed20Minimum,fixed20Maximum,fixed20PriceRule,customerEnergyPrices,renewalLimit});
if(typeof module==='object'&&module.exports)module.exports=api;else root.EBTFenieScenario=api;
})(globalThis);
