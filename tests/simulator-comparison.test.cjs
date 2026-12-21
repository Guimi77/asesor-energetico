'use strict';
// Synthetic values only; no commercial tariff or uploaded customer data.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const core=require('../simulator-core.js');
const row=(quantity,fee,currentCost)=>({quantity,fee,currentCost});
const input=()=>({access:'2.0TD',offer:'ABF 1P 10',date:'2026-12-11',days:30,newSupply:false,annualConsumption:null,
 power:[row(4,0,20),row(4,2,30)],energy:[row(100,5,20),row(200,5,40),row(300,5,60)]});
const tariff=()=>({access:'2.0TD',offer:'ABF 1P 10',version:'synthetic-v1',verified:true,active:true,from:'2026-01-01',powerUnit:'EUR_KW_DAY',power:[.1,.02],energy:[.15,.15,.15]});
const view=(i=input(),t=tariff())=>core.comparisonView(i,t,core.calculate(i,t));
test('price-cost conversion preserves absence, explicit zero and known zero quantity',()=>{
 for(const missing of [null,undefined,NaN]){assert.equal(core.costFromPrice('energy',100,missing,30),null);assert.equal(core.costFromPrice('power',missing,.1,30),null);}
 assert.equal(core.costFromPrice('energy',100,0,30),0);assert.equal(core.costFromPrice('energy',0,.1,30),0);
 assert.equal(core.priceFromCost('energy',0,0,30),null);assert.equal(core.priceFromCost('power',4,0,30),0);
});
test('power price is per kW/day and energy price per kWh, fee units are not mixed',()=>{
 assert.equal(core.costFromPrice('power',4,.1,30),12);assert.equal(core.costFromPrice('energy',100,.1,30),10);
 assert.equal(core.priceFromCost('power',4,12,30),.1);assert.equal(core.priceFromCost('energy',100,10,30),.1);
 assert.throws(()=>core.costFromPrice('other',4,.1,30));
});
test('period quantities never create annual or monthly results from an annual total alone',()=>{
 const i=input();i.annualConsumption=12000;const v=view(i);assert.equal(v.evidence,null);
 for(const key of ['current','proposed','difference','commission']){assert.equal(v[key].monthly,null);assert.equal(v[key].annual,null);}
 assert.equal(v.rows.energy[0].cost.annual,null);assert.equal(v.totals.power.proposed.monthly,null);
});
test('manual annual breakdown is explicit and labelled declared, not accredited',()=>{
 const i={...input(),consumptionBasis:'annual',days:365};const v=view(i);
 assert.equal(v.evidence.kind,'declared');assert.equal(v.proposed.monthly,v.proposed.annual/12);
 assert.equal(v.commission.annual,core.calculate(i,tariff()).commission);
});
test('invalid annual coverage is blocked in the portable engine',()=>{
 assert.throws(()=>core.calculate({...input(),consumptionBasis:'annual'},tariff()),/Base anual/);
 assert.throws(()=>core.calculate({...input(),consumptionBasis:'invented'},tariff()),/Base de consumo/);
});
test('accredited annual detail must match days, all periods and total',()=>{
 const i={...input(),days:366,annualConsumption:600,sourceProvenance:{annualBreakdown:{days:366,energy:[100,200,300]}}};
 assert.equal(view(i).evidence.kind,'accredited');
 for(const altered of [{...i,days:365},{...i,annualConsumption:601},{...i,energy:[row(101,5,20),...i.energy.slice(1)]}])assert.equal(view(altered).evidence,null);
});
test('manual 365 days without annual origin is not accreditation',()=>{
 assert.equal(view({...input(),days:365,annualConsumption:600}).annualAvailable,false);
});
test('published annual or daily power units project the same price and fee',()=>{
 const day=tariff(),year={...day,powerUnit:'EUR_KW_YEAR',power:day.power.map(x=>x*365)};
 const a=view(input(),day),b=view(input(),year);
 assert.equal(a.rows.power[1].basePrice,b.rows.power[1].basePrice);
 assert.equal(a.rows.power[1].proposedPrice,.02+2/365);assert.equal(a.proposed.period,b.proposed.period);
});
test('weighted energy averages use measured period quantities',()=>{
 const v=view();assert.equal(v.average.quantity,600);assert.equal(v.average.current,.2);
 assert.ok(Math.abs(v.average.base-.15)<1e-12);assert.ok(Math.abs(v.average.proposed-.155)<1e-12);
});
test('zero total consumption produces no fabricated unit price',()=>{
 const i=input();i.energy=i.energy.map(r=>({...r,quantity:0,currentCost:0}));const v=view(i);
 assert.equal(v.average.quantity,0);assert.equal(v.average.current,null);assert.equal(v.average.base,null);assert.equal(v.average.proposed,null);
});
test('new supply has no former cost, saving or ratio',()=>{
 const v=view({...input(),newSupply:true,consumptionBasis:'annual',days:365});
 assert.equal(v.current.annual,null);assert.equal(v.difference.monthly,null);assert.equal(v.ratio,null);
});
test('relationship is internal metadata, never an automatic fee adjustment',()=>{
 const i=input(),t=tariff(),a=core.calculate(i,t);
 assert.deepEqual(core.calculate({...i,internalRelationship:'FAMILIAR'},t),a);
 assert.deepEqual(core.calculate({...i,internalRelationship:'ENEMIGO'},t),a);
});
test('display projections do not mutate inputs, catalog or calculation',()=>{
 const i=input(),t=tariff(),result=core.calculate(i,t),before=JSON.stringify({i,t,result});
 core.comparisonView(i,t,result);assert.equal(JSON.stringify({i,t,result}),before);
});
test('empty fee or quantity blocks a complete calculation instead of making zero',()=>{
 for(const field of ['quantity','fee','currentCost']){const i=input();i.energy[1][field]=null;assert.throws(()=>core.calculate(i,tariff()),/Datos pendientes/);}
});
test('reference columns and private-print exclusion are scoped to simulator',()=>{
 const ui=fs.readFileSync('simulator-ui.js','utf8'),css=fs.readFileSync('simulator-comparison.css','utf8');
 for(const name of ['Precio actual','Precio fee 0','Precio EBT','simCostView','simRelationship','simBasis','simPdfDrop','simCupsSearch'])assert.ok(ui.includes(name));
 assert.match(css,/@media print\s*\{#simuladorView,#simulatorMount\s*\{display:none!important\}/);
 assert.doesNotMatch(ui,/set_internal_client_classification/);
});
