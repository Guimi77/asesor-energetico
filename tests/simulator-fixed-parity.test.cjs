'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate } = require('../simulator-core.js');
// Independent arithmetic from the reviewed fixed-offer reference formulas.
// All values are invented fixtures. No commercial price or private file is published.
// This compares energy/power terms, not taxes, total bills or WOLF import behavior.
const variants = [
  ...['15','10','4'].flatMap(n => [['2.0TD','ABF 1P '+n],['2.0TD','ABF 3P '+n]]),
  ['3.0TD','ABF 6P']
];
for (const [access,offer] of variants) for (const days of [1,30,365,366]) {
  test('fixed arithmetic parity '+access+' '+offer+' '+days+' days', () => {
    const np=access==='2.0TD'?2:6, ne=access==='2.0TD'?3:6;
    const annualPower=Array.from({length:np},(_,i)=>18.25+(i*3.65));
    const power=annualPower.map(p=>p/365);
    const energy=Array.from({length:ne},(_,i)=>offer.includes('1P')?.123:.101+i*.013);
    const data={access,offer,date:'2026-12-10',days,newSupply:false,annualConsumption:null,
      power:power.map((_,i)=>({quantity:3.3+i,fee:10+i*2,currentCost:12+i})),
      energy:energy.map((_,i)=>({quantity:70+i*31,fee:offer.includes('1P')?7:2+i,currentCost:25+i}))};
    const tariff={access,offer,version:'synthetic-parity',verified:true,active:true,
      from:'2026-01-01',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power,energy};
    const actual=calculate(data,tariff);
    const expectedPower=data.power.reduce((s,r,i)=>s+r.quantity*days*(annualPower[i]+r.fee)/365,0);
    const expectedEnergy=data.energy.reduce((s,r,i)=>s+r.quantity*(energy[i]+r.fee/1000),0);
    assert.ok(Math.abs(actual.proposed-expectedPower-expectedEnergy)<1e-8);
    const expectedFee=data.power.reduce((s,r)=>s+r.quantity*r.fee*days/365,0)
      +data.energy.reduce((s,r)=>s+r.quantity*r.fee/1000,0);
    assert.ok(Math.abs(actual.commission-expectedFee)<1e-8);
    assert.ok(Math.abs(actual.difference-(actual.current-expectedPower-expectedEnergy))<1e-8);
  });
}
const base={access:'2.0TD',offer:'ABF 3P 15',version:'synthetic',verified:true,active:true,
  from:'2026-01-01',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',power:[.1,.2],energy:[.1,.2,.3]};
const data={access:base.access,offer:base.offer,date:'2026-12-10',days:30,newSupply:true,
  power:[1,2].map(()=>({quantity:1,fee:0})),energy:[1,2,3].map(()=>({quantity:1,fee:0}))};
test('ABI is blocked in the portable core even without optional indexed flags',()=>{
  assert.throws(()=>calculate({...data,offer:'ABI'},{...base,offer:'ABI'}),/indexado/);
});
test('core and persistence agree on the maximum reviewed period',()=>{
  assert.doesNotThrow(()=>calculate({...data,days:1096},base));
  assert.throws(()=>calculate({...data,days:1097},base),/Periodo/);
});
