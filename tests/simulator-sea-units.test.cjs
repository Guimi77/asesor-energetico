const assert = require('node:assert/strict');
const test = require('node:test');
const {calculate,selectTariff} = require('../simulator-core.js');
const row=(quantity,fee,currentCost)=>({quantity,fee,currentCost});
const tariff={
 access:'2.0TD',offer:'ABF 3P 15',version:'synthetic-2026-12',verified:true,active:true,
 from:'2026-12-01',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',
 power:[.1,.2],energy:[.11,.12,.13]
};
const input={
 access:'2.0TD',offer:'ABF 3P 15',date:'2026-12-10',days:30,
 annualConsumption:30001,power:[row(4,36.5,20),row(4,73,30)],
 energy:[row(100,5,20),row(200,5,40),row(300,5,60)]
};
test('SEA base power EUR/kW/day, fee EUR/kW/year, energy fee EUR/MWh',()=>{
 const r=calculate(input,tariff);
 assert.ok(Math.abs(r.power[0].proposed-(4*.1*30+4*36.5*30/365))<1e-10);
 assert.ok(Math.abs(r.power[1].proposed-(4*.2*30+4*73*30/365))<1e-10);
 assert.ok(Math.abs(r.energy[0].commission-.5)<1e-10);
 assert.ok(Math.abs(r.proposed-(r.power.reduce((s,x)=>s+x.proposed,0)+r.energy.reduce((s,x)=>s+x.proposed,0)))<1e-10);
 assert.equal(r.current,170);
 assert.equal(r.authorizationRequired,true);
});
test('authorization only over 30000 and not on 6.1TD',()=>{
 for(const [annual,expected] of [[29999,false],[30000,false],[30001,true]]) {
  assert.equal(calculate({...input,annualConsumption:annual},tariff).authorizationRequired,expected);
 }
 const t={...tariff,access:'6.1TD',power:Array(6).fill(.1),energy:Array(6).fill(.1)};
 const i={...input,access:'6.1TD',power:Array(6).fill(row(1,1,1)),energy:Array(6).fill(row(1,1,1))};
 assert.equal(calculate(i,t).authorizationRequired,false);
});
test('latest active valid tariff selected by effective date, never expired',()=>{
 const earlier={...tariff,version:'v1',from:'2026-09-01',until:'2026-11-30'};
 const newest={...tariff,version:'v2'};
 const draft={...tariff,version:'v3',from:'2026-12-09',active:false};
 assert.equal(selectTariff([draft,earlier,newest],'2.0TD','ABF 3P 15','2026-12-10').version,'v2');
 assert.equal(selectTariff([earlier],'2.0TD','ABF 3P 15','2026-12-10'),null);
});
test('fail closed for missing data, invalid dates and unavailable indexed components',()=>{
 assert.throws(()=>calculate({...input,power:[row(4,36.5,20),row(4,73,null)]},tariff),/Datos pendientes/);
 assert.throws(()=>calculate({...input,date:'2026-02-31'},tariff),/Pendiente de tarifario/);
 assert.throws(()=>calculate({...input,offerType:'indexed'},tariff),/indexado/);
 assert.throws(()=>calculate(input,{...tariff,powerUnit:'EUR_MWH'}),/Unidad de potencia/);
 assert.throws(()=>calculate(input,{...tariff,active:false}),/Pendiente de tarifario/);
 assert.equal(calculate({...input,newSupply:true},tariff).current,null);
});

test('ABF 1P requires unique base energy price and linked fee for P1-P3',()=>{
 const t={...tariff,offer:'ABF 1P 15',energy:[.11,.11,.11]};
 const i={...input,offer:'ABF 1P 15'};
 assert.doesNotThrow(()=>calculate(i,t));
 assert.throws(()=>calculate({...i,energy:[...i.energy.slice(0,2),row(300,6,60)]},t),/FEE de energía ABF 1P/);
 assert.throws(()=>calculate(i,{...t,energy:[.11,.12,.11]}),/Precio base ABF 1P/);
});
