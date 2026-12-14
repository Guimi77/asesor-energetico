'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const core=require('../simulator-core.js'),offers=require('../simulator-offer-input.js');
const fixture=()=>({access:'2.0TD',offer:'ABF 1P 10',date:'2026-12-14',days:365,newSupply:true,purpose:'contract_proposal',consumptionBasis:'annual',priceSource:'declared',annualConsumption:6000,
 power:[{quantity:4,fee:0,currentCost:null},{quantity:4,fee:2,currentCost:null}],energy:[1000,2000,3000].map(quantity=>({quantity,fee:10,currentCost:null}))});
const tariff=i=>offers.declaredOffer(i.access,i.offer,i.date,{power:[.1,.02],energy:[.15,.15,.15]});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const html=()=>`const powerPrices20 = {
15: [40, 12], 10: [36, 8], 4: [30, 2],
};
const offerPrices20 = {
${[15,10,4].flatMap(n=>['1P','3P'].map(k=>`"ABF ${k} ${n}": {power: powerPrices20[${n}], energy: [${k==='1P'?'.15,.15,.15':'.2,.15,.1'}]},`)).join('\n')}
};
const offerPrices30 = {
"ABF 6P": {power: [20,10,8,6,4,2], energy: [.2,.18,.16,.14,.12,.1]},
};`;
test('contract proposal computes before/after energy and power prices and monthly income without previous invoice',()=>{
 const i=fixture(),t=tariff(i),r=core.calculate(i,t),v=core.comparisonView(i,t,r);
 assert.equal(r.priceSource,'declared');assert.equal(r.current,null);assert.equal(r.difference,null);
 near(v.rows.energy[0].basePrice,.15);near(v.rows.energy[0].proposedPrice,.16);
 near(v.rows.power[1].proposedPrice,.02+2/365);near(v.commission.annual,68);near(v.commission.monthly,68/12);
 near(v.proposed.annual,4*.1*365+4*.02*365+8+6000*.16);near(v.proposed.monthly,v.proposed.annual/12);
 near(v.average.base,.15);near(v.average.proposed,.16);
});
test('fee is included exactly once, changes both customer payment and EBT income',()=>{
 const i=fixture(),t=tariff(i),a=core.calculate(i,t);i.energy.forEach(r=>r.fee=15);i.power[1].fee=3;
 const b=core.calculate(i,t);near(b.proposed-a.proposed,34);near(b.commission-a.commission,34);
});
test('declared offers do not masquerade as catalog versions or unlock strict catalog input',()=>{
 const i=fixture(),t=tariff(i);assert.equal(t.verified,false);assert.equal(t.active,false);assert.equal(t.id,undefined);
 assert.throws(()=>core.calculate({...i,priceSource:undefined},t),/tarifario/);
 assert.throws(()=>core.calculate(i,{...t,asOf:'2025-01-01'}),/declarados/);
 assert.throws(()=>core.calculate(i,{...t,offer:'ABF 3P 10'}),/declarados/);
});
test('partial annual proposal shows known power income without inventing unknown energy',()=>{
 const i=fixture();i.energy[0].quantity=null;const t=tariff(i),p=core.preview(i,t),v=core.comparisonView(i,t,p.result);
 assert.equal(p.complete,false);near(v.totals.power.commission.monthly,8/12);assert.equal(v.commission.monthly,null);
 assert.equal(v.proposed.annual,null);assert.equal(v.evidence.kind,'declared');
});
test('zero fee, zero usage and missing values stay distinct',()=>{
 const i=fixture();i.energy.forEach(r=>{r.quantity=0;r.fee=0});i.annualConsumption=0;
 let v=core.comparisonView(i,tariff(i),core.calculate(i,tariff(i)));assert.equal(v.average.base,null);assert.equal(v.totals.energy.commission.annual,0);
 i.energy[0].fee=null;assert.throws(()=>core.calculate(i,tariff(i)),/pendientes/);
});
test('HTML parser extracts exactly seven fixed offers without execution',()=>{
 const rows=offers.referenceFromHtml(html()+'\n<script>globalThis.leaked=true</script>');assert.equal(rows.length,7);assert.equal(globalThis.leaked,undefined);
 assert.deepEqual(rows[0].power,[40,12]);assert.equal(rows[0].powerUnit,'EUR_KW_YEAR');
});
test('HTML parser fails closed on scripts in price expressions, duplicated or incomplete data',()=>{
 for(const source of [html().replace('[40, 12]','[fetch("https://example.test"),12]'),html().replace('powerPrices20[15]','powerPrices20[4]'),html().replace('15: [40, 12]','15: [40]'),html()+html(),html().replace('.15,.15,.15','.15,.16,.15')])
  assert.throws(()=>offers.referenceFromHtml(source));
 assert.throws(()=>offers.referenceFromHtml('x'.repeat(1024*1024+1)));
});
test('declared prices cannot turn an indexed offer into an invented fixed quote',()=>{
 assert.throws(()=>offers.declaredOffer('6.1TD','ABI','2026-12-14',{}));
 const i=fixture();assert.throws(()=>core.calculate({...i,offer:'ABI'},{...tariff(i),offer:'ABI'}));
});
test('annual-reference power preserves exact values and never adds fee twice',()=>{
 const i=fixture(),entry=offers.referenceFromHtml(html())[2];i.offer=entry.offer;
 const t=offers.declaredOffer(i.access,i.offer,i.date,entry,{source:'HTML local',powerUnit:entry.powerUnit});
 const r=core.calculate(i,t),v=core.comparisonView(i,t,r);
 near(v.rows.power[0].basePrice,entry.power[0]/365);near(r.power[1].proposed,4*(entry.power[1]+2));
});
