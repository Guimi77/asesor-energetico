'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const catalog=require('../simulator-fenie-catalog.js');
const scenario=require('../simulator-fenie-scenario.js');
const model=scenario.fixed20PricingModel;
const stub=(product)=>({offer:product.id,pricingModel:model,until:'2027-01-31',
  power:product.access==='2.0TD'?[.1,.2]:Array(6).fill(.1),energy:[.2,.2,.2]});
const args={days:30,power:[4,4],energy:[500,500,700],annualConsumption:1700,p3Share:7/17};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b);
test('all fixed 2.0 products replace the reference effect, never changing power',()=>{
  const models=catalog.products.filter(p=>p.access==='2.0TD');
  assert.equal(models.length,4);
  for(const p of models){
    const original=stub(p);
    if(p.mode==='regulated')original.energy=[.2,.21,.22];
    const e=scenario.select([{effective_from:'2027-01-01',state:'active',offers:[original]}],p,'2027-01-02');
    assert.equal(e.pricingModel,model);
    for(const baseline of [undefined,3.5]){
      assert.deepEqual(scenario.customerEnergyPrices(p,e,baseline),original.energy);
      close(scenario.estimate(p,e,{...args,commissionRate:baseline}).powerCost,36);
    }
    for(const [rate,delta] of [[.2,-.010051],[6,.007614],[8,.013706]]) {
      const proposed=scenario.customerEnergyPrices(p,e,rate);
      proposed.forEach((v,i)=>close(v,original.energy[i]+delta));
      const q=scenario.estimate(p,e,{...args,commissionRate:rate});
      close(q.energyCost,proposed.reduce((a,v,i)=>a+v*args.energy[i],0));
      close(q.powerCost,36);
    }
    for(const rate of [0,.19,8.01,NaN])assert.throws(()=>scenario.customerEnergyPrices(p,e,rate),/0,20 y 8/);
    assert.deepEqual(e.energy,original.energy);
  }
  const p=catalog.products[0];
  const old=stub(p);delete old.pricingModel;
  close(scenario.estimate(p,old,{...args,commissionRate:6}).energyCost,350.2);
  assert.equal(scenario.fixed20PriceRule(catalog.products[4],stub(catalog.products[4])),false);
});

test('capture and renewal are independent; renewal validity never falls back to capture',()=>{
 const p=catalog.products[0], e=stub(p);
 e.renewal={from:'2027-01-03',until:'2027-01-27',power:[.1,.2],energy:[.204,.204,.204]};
 const vs=[{state:'active',effective_from:'2027-01-01',offers:[e]}];
 assert.equal(scenario.select(vs,p,'2027-01-02','renewal'),null);
 assert.equal(scenario.select(vs,p,'2027-01-28','renewal'),null);
 const capture=scenario.select(vs,p,'2027-01-03');
 const renewal=scenario.select(vs,p,'2027-01-03','renewal');
 assert.equal(renewal.catalogFrom,'2027-01-01');
 assert.equal(renewal.from,'2027-01-03');
 assert.equal(renewal.tariffVariant,'renewal');
 assert.deepEqual(scenario.customerEnergyPrices(p,capture),[.2,.2,.2]);
 assert.deepEqual(scenario.customerEnergyPrices(p,renewal),[.204,.204,.204]);
 assert.deepEqual(scenario.customerEnergyPrices(p,renewal,.2),[.193949,.193949,.193949]);
 assert.equal(scenario.renewalLimit(p,10000),false);
 assert.equal(scenario.renewalLimit(catalog.products[2],1000),false);
 assert.equal(scenario.renewalLimit(catalog.products[2],24999),true);
 assert.equal(scenario.renewalLimit(catalog.products[2],25000),false);
 assert.equal(scenario.select([...vs,{state:'active',effective_from:'2027-01-10',offers:[stub(p)]}],p,'2027-01-11','renewal'),null);
});
