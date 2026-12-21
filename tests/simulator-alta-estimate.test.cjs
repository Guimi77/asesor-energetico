'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {estimate,rule}=require('../simulator-alta-estimate.js');
const sumCents=(result)=>result.energy.reduce((a,b)=>a+Math.round(b*100),0);
test('approved 2.0TD household and occasional storage scenarios reconcile exactly',()=>{
 const low=estimate({access:'2.0TD',profile:'homeLow',powers:[3.45,3.45]});
 assert.deepEqual(low.energy,[520,560,920]);
 assert.equal(estimate({access:'2.0TD',profile:'homeHigh',powers:[5.75,7]}).total,5000);
 assert.equal(estimate({access:'2.0TD',profile:'homeLow',powers:[8,8]}).total,2000);
 assert.equal(estimate({access:'2.0TD',profile:'storage'}).total,170);
 assert.equal(estimate({access:'2.0TD',profile:'businessLow',powers:[6,6]}).total,4800);
 assert.equal(estimate({access:'2.0TD',profile:'businessHigh',powers:[12,12]}).total,14400);
});
test('3.0TD power reference is explicit if contracted powers differ; no summing',()=>{
 const shared={access:'3.0TD',profile:'businessHigh'};
 const powers=[20,22,25,25,25,30];
 assert.equal(estimate({...shared,powers}).ok,false);
 assert.equal(estimate({...shared,powers,period:2}).total,60000);
 assert.equal(estimate({...shared,powers,period:5}).total,72000);
 assert.equal(estimate({access:'3.0TD',profile:'businessLow',powers:Array(6).fill(25)}).total,25000);
 assert.equal(estimate({...shared,powers:[20,18,25,25,25,30],period:0}).ok,false);
 assert.equal(estimate({...shared,powers:Array(6).fill(15),period:0}).ok,false);
});
test('6.1TD and uncalibrated profiles do not auto-fill, but allow a valid input',()=>{
 for(const profile of ['homeLow','homeHigh','businessLow','businessHigh','storage']){
   assert.equal(rule('6.1TD',profile).kind,'manual');
   assert.equal(estimate({access:'6.1TD',profile,powers:Array(6).fill(300)}).ok,false);
 }
 for(const [access,profile] of [['6.1TD','storage'],['3.0TD','homeHigh']]){
   const total=1234567.89,result=estimate({access,profile,method:'total',total});
   assert.equal(result.energy.length,6);
   assert.equal(sumCents(result),Math.round(total*100));
   assert.equal(result.total,total);
 }
 const loads=estimate({access:'6.1TD',profile:'businessHigh',method:'load',load:20,hours:2500});
 assert.equal(loads.total,50000);
 assert.equal(sumCents(loads),5000000);
});
test('invalid inputs never invent data, zero is explicit and cent allocation is exact',()=>{
 const base={access:'6.1TD',profile:'businessLow'};
 assert.equal(estimate({...base,method:'load',load:20,hours:9000}).ok,false);
 assert.equal(estimate({...base,method:'total',total:NaN}).ok,false);
 assert.equal(estimate({...base,access:'3.0TDVE',method:'total',total:500}).ok,false);
 const zero=estimate({...base,method:'total',total:0});
 assert.deepEqual(zero.energy,[0,0,0,0,0,0]);
 assert.equal(sumCents(estimate({...base,method:'total',total:0.01})),1);
});
test('estimated 6.1TD does not use 15 kW as a voltage proxy in ranking',()=>{
 const {rank}=require('../simulator-best-offer.js');
 const input={access:'6.1TD',date:'2027-01-03',days:365,consumptionBasis:'annual',annualConsumption:600,newSupply:true,
   sourceProvenance:{type:'new_supply_estimate'},power:Array.from({length:6},()=>({quantity:10})),
   energy:Array.from({length:6},()=>({quantity:100}))};
 assert.equal(rank({input}).total,600);
 assert.throws(()=>rank({input:{...input,sourceProvenance:null}}),/potencias contratadas/);
});
