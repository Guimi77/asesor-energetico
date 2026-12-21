/* Fixed Feníe scenario, separate from EBT fees, quotes and historical writes. */
(function(root){
'use strict';
const catalog=typeof module==='object'&&module.exports?require('./simulator-fenie-catalog.js'):root.EBTFenieCatalog;
const number=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const stored=entry=>({offer:entry.offer,until:entry.until,power:entry.power.slice(),energy:entry.energy.slice()});
function select(versions,product,when){
 if(!catalog.products.includes(product)||!date(when))return null;
 const eligible=versions.filter(v=>v.state==='active'&&date(v.effective_from)&&when>=v.effective_from)
  .sort((a,b)=>b.effective_from.localeCompare(a.effective_from));
 // Never revive an older tariff if the newest applicable publication has expired.
 const found=eligible[0]?.offers?.find(e=>e.offer===product.id);
 return found&&date(found.until)&&when<=found.until?{...stored(found),from:eligible[0].effective_from}:null;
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
 if(issues.length)throw Error(issues.join('. '));
 const sum=(q,r)=>q.reduce((total,x,i)=>total+x*r[i],0);
 const commissionRate=catalog.separateRemuneration(product)?0:(input.commissionRate??0);
 if(!number(commissionRate))throw Error('Introduce una comisión variable válida en €/MWh.');
 const commission=energy.reduce((total,x)=>total+x,0)*commissionRate/1000;
 const powerCost=sum(power,entry.power)*days,energyCost=sum(energy,entry.energy)+commission,total=powerCost+energyCost;
 if(!Number.isFinite(total))throw Error('El importe supera el rango admitido.');
 return {powerCost,energyCost,total,difference:number(currentCost)?currentCost-total:null};
}
function annualRemuneration(product,reference,kwh){
 if(!catalog.separateRemuneration(product)||reference?.kind!=='product'||reference.min!==reference.max||
    ![reference.min,reference.monthly,kwh].every(number))return null;
 const fixed=reference.monthly*12,consumption=kwh*reference.min/1000;
 return Number.isFinite(fixed+consumption)?{fixed,consumption,total:fixed+consumption}:null;
}
const api=Object.freeze({estimate,select,date,stored,annualRemuneration});
if(typeof module==='object'&&module.exports)module.exports=api;else root.EBTFenieScenario=api;
})(globalThis);
