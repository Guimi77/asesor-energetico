'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const core=require('../simulator-core.js');
const ranker=require('../simulator-best-offer.js');
const rows=(n,quantity,rate)=>Array.from({length:n},()=>({quantity,fee:0,currentPrice:rate,currentCost:1}));
const t=(access,offer,rest={})=>({access,offer,version:'synthetic-vnext',active:true,verified:true,from:'2026-12-16',until:'2027-12-31',powerUnit:'EUR_KW_DAY',power:Array(6).fill(.08),energy:Array(6).fill(.17),annualKwhMax:100000,...rest});
const input=(access,offer,annualConsumption)=>({access,offer,annualConsumption,date:'2027-06-01',days:365,consumptionBasis:'annual',power:rows(6,23,.09),energy:rows(6,annualConsumption/6,.27)});
test('versioned annual cap and all new P0 products enter the annual recommendation',()=>{
 const single=t('3.0TD','ABF 1P P0'),multi=t('3.0TD','ABF 6P P0'),higher=t('6.1TD','ABF 6P P0');
 assert.equal(ranker.rank({input:input('3.0TD','ABF 1P P0',100000),seaCatalog:[single,multi]}).offers.length,2);
 assert.equal(ranker.rank({input:input('3.0TD','ABF 1P P0',100001),seaCatalog:[single,multi]}).offers.length,0);
 assert.equal(ranker.rank({input:input('6.1TD','ABF 6P P0',90000),seaCatalog:[higher]}).best.offer,'ABF 6P P0');
 assert.equal(core.calculate(input('6.1TD','ABF 6P P0',100001),higher).authorizationRequired,true);
});
test('P0 1P links rates and fee in all six periods',()=>{
 const single=t('3.0TD','ABF 1P P0'),i=input('3.0TD',single.offer,60000);
 assert.ok(core.calculate(i,single).proposed>0);
 const extra=structuredClone(i);extra.energy[5].fee=1;
 assert.throws(()=>core.calculate(extra,single),/FEE de energía ABF 1P/);
 const split=structuredClone(single);split.energy[5]+=.01;
 assert.throws(()=>core.calculate(i,split),/Precio base ABF 1P/);
});
test('legacy versions remain selectable for old dates but no old name or value revives after supersession',()=>{
 const legacy=t('3.0TD','ABF 6P',{from:'2026-01-01',until:null,annualKwhMax:null});
 const modern=t('3.0TD','ABF 6P P0');
 assert.equal(core.selectTariff([legacy,modern],'3.0TD',legacy.offer,'2026-12-15'),legacy);
 assert.equal(core.selectTariff([legacy,modern],'3.0TD',legacy.offer,'2026-12-16'),null);
 assert.equal(core.selectTariff([legacy,modern],'3.0TD',modern.offer,'2027-12-31'),modern);
 assert.equal(core.selectTariff([legacy,modern],'3.0TD',modern.offer,'2028-01-01'),null);
 const oldSame=t('3.0TD',modern.offer,{from:'2026-01-01',until:null,annualKwhMax:null});
 assert.equal(core.selectTariff([oldSame,modern],'3.0TD',modern.offer,'2028-01-01'),null);
});
