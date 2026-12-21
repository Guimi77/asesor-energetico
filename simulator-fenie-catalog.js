/* Feníe fixed product definitions. Commercial prices belong in private storage. */
(function(root){
'use strict';
const products=Object.freeze([
['2.0TD','Fijo Energético 1P','single',null,10000,false],
['2.0TD','Fijo Energético 3P','regulated',null,10000,true],
['2.0TD','Fijo Uniprecio','single',1000,25000,false,0.3],
['2.0TD','Fijo 3P','regulated',1000,25000,true],
['3.0TD','Megavatio','regulated'],
['3.0TD','Plus','regulated'],
['3.0TD','Premium','regulated'],
['3.0TD','Energético Estable','single',null,50000,true],
['3.0TD','Energético Comercial','commercial',null,50000,true],
['3.0TD','Energético Descanso','commercial',null,50000,true],
['3.0TDVE','Premium','regulated']
].map(([access,name,mode,min,max,exclusive,p3])=>Object.freeze({provider:'FENIE',access,name,mode,min:min??null,max:max??null,exclusive:!!exclusive,p3:p3??null,id:access+':'+name})));
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
function eligibility(product,evidence={}){
 const issues=[];
 if(!products.includes(product))return ['Producto no soportado'];
 const q=evidence.annualConsumption;
 if((product.min!==null||product.max!==null)&&!valid(q))issues.push('Consumo anual pendiente');
 else if(valid(q)){
 if(product.min!==null&&(q<product.min||(product.name==='Fijo 3P'&&q===product.min)))issues.push('Consumo inferior al mínimo');
 if(product.max!==null&&(q>product.max||(product.exclusive&&q===product.max)))issues.push('Consumo fuera de oferta');
 }
 if(product.p3!==null&&(!valid(evidence.p3Share)||evidence.p3Share<product.p3||evidence.p3Share>1))issues.push('Reparto P3 pendiente o incompatible');
 if(product.access!=='2.0TD'&&(!valid(evidence.maxPower)||evidence.maxPower<=15))issues.push('Potencia superior a 15 kW no acreditada');
 if(product.access==='3.0TDVE'&&evidence.publicCharging!==true)issues.push('Recarga pública no acreditada');
 if(product.mode==='commercial'&&evidence.commercialBreakdownVerified!==true)issues.push('Consumo por franjas comerciales no acreditado');
 return issues;
}
function normalizePrices(product,power,energy){
 if(!products.includes(product))throw Error('Producto no soportado');
 const np=product.access==='2.0TD'?2:6,ne=product.mode==='single'?1:product.mode==='commercial'?2:product.access==='2.0TD'?3:6;
 if(!Array.isArray(power)||power.length!==np||!Array.isArray(energy)||energy.length!==ne||!power.every(valid)||!energy.every(valid))throw Error('Precios incompletos');
 return {provider:'FENIE',access:product.access,offer:product.id,power:power.slice(),energy:product.mode==='single'?Array(product.access==='2.0TD'?3:6).fill(energy[0]):energy.slice(),powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',mode:product.mode};
}
// This catalog contains fixed products only. Keep the 2.0TD workflow separate.
const separateRemuneration=product=>products.includes(product)&&['3.0TD','3.0TDVE'].includes(product.access);
const api=Object.freeze({products,eligibility,normalizePrices,separateRemuneration});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTFenieCatalog=api;
})(globalThis);
