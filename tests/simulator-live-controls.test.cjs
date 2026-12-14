'use strict';
// Synthetic inputs. The draft must never turn missing data into zero or a saved quote.
const test=require('node:test');
const assert=require('node:assert/strict');
const core=require('../simulator-core.js');
const input=()=>({access:'2.0TD',offer:'ABF 3P 10',date:'2026-12-11',days:30,newSupply:false,annualConsumption:null,
 power:[{quantity:4,fee:0,currentCost:20},{quantity:4,fee:2,currentCost:30}],
 energy:[100,200,300].map((quantity,i)=>({quantity,fee:5,currentCost:20*(i+1)}))});
const tariff=()=>({access:'2.0TD',offer:'ABF 3P 10',version:'synthetic-v1',verified:true,active:true,from:'2026-01-01',powerUnit:'EUR_KW_DAY',power:[.1,.02],energy:[.2,.15,.1]});
const view=(i,t)=>{const d=core.preview(i,t);return {d,v:core.comparisonView(i,d.tariff,d.result)};};
test('live draft and strict calculation use identical row arithmetic',()=>{
 for(const days of [1,30,365,366])for(const newSupply of [false,true])for(const powerUnit of ['EUR_KW_DAY','EUR_KW_YEAR']){
   const i={...input(),days,newSupply},t=tariff();if(powerUnit==='EUR_KW_YEAR'){t.power=t.power.map(x=>x*365);t.powerUnit=powerUnit;}
   const d=core.preview(i,t);assert.equal(d.complete,true);assert.deepEqual(d.result,core.calculate(i,t));
 }
});
test('missing catalog does not erase known current costs, commissions or weighted current price',()=>{
 const {d,v}=view(input(),null);assert.equal(d.complete,false);assert.equal(v.current.period,170);
 assert.equal(v.totals.energy.commission.period,3);assert.equal(v.totals.power.commission.period,8*30/365);
 assert.equal(v.average.quantity,600);assert.equal(v.average.current,.2);assert.equal(v.proposed.period,null);assert.equal(v.difference.period,null);
});
test('editing a fee changes its live commission without prices or a prior calculation',()=>{
 const i=input(),a=core.preview(i,null);i.energy[1].fee=8;const b=core.preview(i,null);
 assert.ok(Math.abs(b.result.commission-a.result.commission-.6)<1e-12);assert.equal(b.result.current,a.result.current);
});
test('a missing current cost does not hide a known EBT cost or fee',()=>{
 const i=input();i.energy[1].currentCost=null;const {d,v}=view(i,tariff());
 assert.equal(d.complete,false);assert.equal(v.current.period,null);assert.equal(v.proposed.period,core.calculate(input(),tariff()).proposed);
 assert.equal(v.average.current,null);assert.equal(v.difference.period,null);assert.notEqual(v.commission.period,null);
});
test('incomplete consumption never produces a total over a subset disguised as complete',()=>{
 const i=input();i.energy[1].quantity=null;i.energy[1].currentCost=null;const {v}=view(i,tariff());
 assert.equal(v.average.quantity,null);assert.equal(v.average.proposed,null);assert.equal(v.totals.energy.proposed.period,null);
 assert.equal(v.commission.period,null);assert.notEqual(v.totals.power.proposed.period,null);
});
test('energy price conversion does not depend on unrelated billed days',()=>{
 assert.equal(core.costFromPrice('energy',100,.2,null),20);assert.equal(core.priceFromCost('energy',100,20,null),.2);
 assert.equal(core.costFromPrice('power',4,.1,null),null);
 const i={...input(),days:null};const {v}=view(i,tariff());
 assert.equal(v.rows.energy[0].cost.period,20.5);assert.equal(v.totals.power.proposed.period,null);assert.equal(v.current.monthly,null);
});
test('empty and invalid fees do not suppress independent actual costs or produce zero commissions',()=>{
 for(const fee of [null,undefined,-1,NaN]){const i=input();i.energy[1].fee=fee;const {v}=view(i,tariff());assert.equal(v.current.period,170);assert.equal(v.commission.period,null);assert.equal(v.proposed.period,null);}
 const i=input();i.energy.forEach(r=>{r.fee=0;r.quantity=0;r.currentCost=0;});const {v}=view(i,tariff());assert.equal(v.totals.energy.commission.period,0);assert.equal(v.average.quantity,0);assert.equal(v.average.current,null);
});
test('wrong offer, expired or unverified prices cannot leak into preview',()=>{
 for(const change of [{offer:'ABF 1P 10'},{until:'2026-01-02'},{verified:false},{active:false}]){
  const {v}=view(input(),{...tariff(),...change});assert.equal(v.proposed.period,null);assert.equal(v.rows.energy[0].basePrice,null);assert.equal(v.current.period,170);
 }
});
test('indexed preview has no invented proposed price or fixed-fee commission',()=>{
 const i={...input(),offer:'ABI'},t={...tariff(),offer:'ABI',indexed:true};const {d,v}=view(i,t);
 assert.equal(d.complete,false);assert.equal(v.proposed.period,null);assert.equal(v.commission.period,null);assert.equal(v.current.period,170);
});
test('annual projections remain explicit and inputs are immutable',()=>{
 const i={...input(),consumptionBasis:'annual',days:365},t=tariff(),before=JSON.stringify({i,t});
 const {v}=view(i,null);assert.equal(v.current.monthly,170/12);assert.equal(v.current.annual,170);assert.equal(v.evidence.kind,'declared');
 core.preview(i,t);assert.equal(JSON.stringify({i,t}),before);
 const p=view({...input(),annualConsumption:7200},null).v;assert.equal(p.current.monthly,null);assert.equal(p.commission.annual,null);
});
