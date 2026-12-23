'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../simulator-sips-api-contract.js');
const core=require('../simulator-core.js');
const ID='ES0000000000000001AA0F';
const requested={provider:'sea',cups:ID,access:'2.0TD',today:'2026-12-23'};
const fixture=(extra={})=>({schema:'ebt-sips-api-snapshot-v1',provider:'sea',cups:ID,access:'2.0TD',
  energyUnit:'kWh',powerUnit:'kW',from:'2025-12-01',to:'2026-11-30',asOf:'2026-12-15',complete:true,
  energy:[1000,900,0],total:1900,contracted:[4,4],demanded:[null,2],...extra});
test('2.0 review with explicit zero, separate power and source dates',()=>{
 const r=S.inspect(fixture(),requested);
 assert.deepEqual(r.energy,[1000,900,0]);assert.equal(r.validationState,'pending_review');
 assert.deepEqual(r.contracted,[4,4]);assert.deepEqual(r.demanded,[null,2]);
 assert.equal(r.period.days,365);assert.equal(r.daysSinceCoverage,23);
 assert.throws(()=>S.confirm(fixture(),requested,false),/confirmación/);
});
test('confirmed 2.0 consumption remains a supplement to core, not a replacement invoice',()=>{
 const x=S.confirm(fixture(),requested,true);
 assert.equal(x.annualSupplement.source,'sips_api');
 assert.deepEqual(core.annualSupplementEvidence({access:'2.0TD',sourceProvenance:x}),{kind:'supplement',days:365,total:1900,energy:[1000,900,0]});
 assert.equal(core.annualSupplementEvidence({access:'3.0TD',sourceProvenance:x}),null);
});
for(const access of ['3.0TD','6.1TD']){
 test(access+' six periods and leap-year coverage',()=>{
  const snap=fixture({access,from:'2024-01-01',to:'2024-12-31',asOf:'2025-01-01',energy:[10,20,30,40,50,60],total:210,
    contracted:[15,15,20,20,25,30],demanded:[null,2,3,4,5,6]});
  const result=S.confirm(snap,{...requested,access},true);
  assert.equal(core.annualSupplementEvidence({access,sourceProvenance:result}).days,366);
  assert.deepEqual(result.annualSupplement.energy,[10,20,30,40,50,60]);
 });
}
test('missing period, invalid quantity, wrong total or unexpected unit cannot be imported',()=>{
 for(const bad of [{energy:[1000,900]}, {energy:[1000,,900]}, {energy:[1000,900,null]}, {energy:[1000,900,'0']},
  {energy:[1000,900,-1]}, {energy:[1000,900,NaN]}, {energy:[1000,900,Infinity]}, {total:1901},
  {energyUnit:'MWh'}, {powerUnit:'W'}, {energy:[1000,900,0,0]}]){
  assert.throws(()=>S.confirm(fixture(bad),requested,true));
 }
});
test('missing power stays unknown rather than copying contracted power or zero',()=>{
 const r=S.confirm(fixture({contracted:undefined,demanded:undefined}),requested,true);
 assert.deepEqual(r.contracted,[null,null]);assert.deepEqual(r.demanded,[null,null]);
 assert.throws(()=>S.inspect(fixture({contracted:[4]}),requested),/periodos/);
});
test('mismatched provider, tariff, CUPS or suffix fails and context is rechecked at confirmation',()=>{
 for(const bad of [{provider:'fenie'},{access:'3.0TD'},{cups:'ES0000000000000002AA0F'},{cups:'ES0000000000000001AA1F'}]){
  assert.throws(()=>S.confirm(fixture(bad),requested,true),/coincide/);
 }
 assert.throws(()=>S.confirm(fixture(),{...requested,cups:'ES0000000000000002AA'},true),/CUPS/);
 assert.equal(S.inspect(fixture(),{...requested,cups:ID.slice(0,20)}).cups,ID);
 assert.equal(S.inspect(fixture({provider:'fenie'}),{...requested,provider:'fenie'}).provider,'fenie');
});
test('coverage dates are required, valid, complete and not in the future',()=>{
 for(const bad of [{complete:false},{from:null},{from:'2025-12-02'},{to:'2026-11-29'},
  {to:'2026-02-30'},{asOf:'2026-11-29'},{asOf:'2027-01-01'}]){
  assert.throws(()=>S.confirm(fixture(bad),requested,true));
 }
});
test('only allowlisted technical fields leave the adapter; raw sensitive details never returned',()=>{
 const r=S.confirm(fixture({holder:'SYNTHETIC',iban:'NOT A REAL ACCOUNT',raw:{secret:'SYNTHETIC'}}),requested,true);
 assert.doesNotMatch(JSON.stringify(r),/holder|iban|secret|SYNTHETIC|ACCOUNT/);
});
