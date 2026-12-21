const assert=require('node:assert/strict');
const {calculate}=require('../simulator-core.js');
const tariff={access:'2.0TD',offer:'ABF',version:'synthetic-v1',verified:true,from:'2026-01-01',until:'2026-12-31',power:[36.5,36.5],energy:[.1,.1,.1]};
const row=(quantity,fee,currentCost)=>({quantity,fee,currentCost});
const input={access:'2.0TD',offer:'ABF',date:'2026-12-10',days:30,annualConsumption:30001,power:[row(4,0,12),row(4,0,12)],energy:[row(100,5,20),row(200,5,40),row(300,5,60)]};
const result=calculate(input,tariff);
assert.equal(result.authorizationRequired,true);
assert.equal(result.version,'synthetic-v1');
assert.ok(Math.abs(result.proposed-87)<1e-9);
assert.equal(result.current,144);
assert.ok(Math.abs(result.commission-3)<1e-9);
assert.equal(calculate({...input,annualConsumption:30000},tariff).authorizationRequired,false);
assert.throws(()=>calculate(input,null),/Pendiente de tarifario/);
assert.throws(()=>calculate(input,{...tariff,verified:false}),/Pendiente de tarifario/);
assert.throws(()=>calculate({...input,date:'2027-01-01'},tariff),/Pendiente de tarifario/);
assert.throws(()=>calculate({...input,energy:[row(null,5,20),...input.energy.slice(1)]},tariff),/Datos pendientes/);
assert.equal(calculate({...input,newSupply:true},tariff).current,null);
console.log('Simulator core regression cases passed');

const {comparisonView,preview}=require('../simulator-core.js');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, String(a)+' != '+String(b));
const offer={...tariff,powerUnit:'EUR_KW_DAY',power:[.117018,.043085],energy:[.147,.147,.147]};
const annual=[2910,2817,1021], billed=[211.14,207.25,72.01];
const sample={...input,days:31,annualConsumption:6748,power:[row(4.6,1,11.88),row(4.6,1,11.88)],energy:billed.map(q=>({...row(q,1,q*.148),currentPrice:.148})),sourceProvenance:{annualSupplement:{access:'2.0TD',energy:annual,total:6748,annualConfirmed:true,validationState:'reviewed'}}};
const actual=calculate(sample,offer),view=comparisonView(sample,offer,actual);
near(view.commission.period,9.2*31/365+.4904);
near(view.commission.annual,15.948);near(view.commission.monthly,1.329);
near(view.proposed.annual,4.6*365*(.117018+.043085)+9.2+6748*.148);
near(view.proposed.period,4.6*31*(.117018+.043085)+9.2*31/365+490.4*.148);
near(view.rows.energy[0].commissionView.annual,2.91);
near(view.rows.energy[0].commissionView.period,.21114);
near(view.current.period,23.76+490.4*.148);
const noAnnual={...sample,sourceProvenance:{}};
assert.equal(comparisonView(noAnnual,offer,calculate(noAnnual,offer)).commission.annual,null);
const missingPrice={...sample,energy:sample.energy.map((r,i)=>i===0?{...r,quantity:0,currentCost:0,currentPrice:null}:r)};
const missingView=comparisonView(missingPrice,offer,calculate(missingPrice,offer));
assert.equal(missingView.current.annual,null);near(missingView.commission.annual,15.948);
const invalid={...sample,sourceProvenance:{annualSupplement:{...sample.sourceProvenance.annualSupplement,total:999}}};
assert.equal(comparisonView(invalid,offer,calculate(invalid,offer)).commission.annual,null);
console.log('PASS independent billed period, SIPS annual, monthly mean, missing prices and inconsistent total');

{
 const synthetic={...offer,annualKwhMax:100000};
 const longYear={...sample,consumptionBasis:'period',sourceProvenance:{annualSupplement:{
   ...sample.sourceProvenance.annualSupplement,period:{days:366}
 }}};
 const leapView=comparisonView(longYear,synthetic,calculate(longYear,synthetic));
 assert.equal(leapView.evidence.days,366);
 near(leapView.proposed.annual,4.6*366*(.117018+.043085)+9.2*366/365+6748*.148);
 const over={...sample,days:365,consumptionBasis:'annual',annualConsumption:75000,energy:[36000,36000,36000].map(quantity=>row(quantity,0,0))};
 assert.throws(()=>calculate(over,synthetic),/total anual no coincide/);
 assert.equal(preview(over,synthetic).complete,false);
 assert.equal(calculate({...over,annualConsumption:null},synthetic).authorizationRequired,true);
 const wrongDays={...longYear,sourceProvenance:{annualSupplement:{...longYear.sourceProvenance.annualSupplement,period:{days:364}}}};
 assert.equal(comparisonView(wrongDays,synthetic,calculate(wrongDays,synthetic)).annualAvailable,false);
}
