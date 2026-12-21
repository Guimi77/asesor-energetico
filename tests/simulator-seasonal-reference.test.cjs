'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {seasonalReferenceCandidates,seasonalEnergyReferences}=require('../simulator-invoice-adapter');
const base={tariff:'3.0TD',retailer:'Synthetic',contract_type:'Indexado',contract_number:'fictional',validation_status:'valid',superseded_by:null};
const bill=(id,m,end,usage,total)=>({...base,id,billing_start:'2026-'+m+'-01',billing_end:'2026-'+m+'-'+end,billing_days:end,consumption_kwh:usage,energy_cost_eur:total});
const nov=bill('nov','11',30,100,10),oct=bill('oct','10',31,30,6),sep=bill('sep','09',30,30,9);
const detail=(id,kwh,cost)=>kwh.map((n,i)=>({invoice_id:id,period:i+1,consumption_kwh:n,energy_cost_eur:cost[i]}));
test('seasonal references require earlier compatible non-replaced 3.0TD invoices, within a year',()=>{
 const wrong=[
  {...oct,id:'other-contract',contract_number:'other'}, {...oct,id:'other-retailer',retailer:'other'},
  {...oct,id:'fixed',contract_type:'Fijo'}, {...oct,id:'replaced',superseded_by:'oct'},
  {...oct,id:'unvalidated',validation_status:'review'}, {...oct,id:'2td',tariff:'2.0TD'},
  {...nov,id:'overlapping'}, {...sep,id:'old',billing_start:'2025-09-01',billing_end:'2025-09-30'}
 ];
 assert.deepEqual(seasonalReferenceCandidates(nov,[sep,...wrong,nov,oct]).map(x=>x.id),['oct','sep']);
 assert.deepEqual(seasonalReferenceCandidates({...nov,contract_type:null},[oct,sep]),[]);
 assert.deepEqual(seasonalReferenceCandidates({...nov,contract_number:null},[{...oct,contract_number:null}]),[]);
});
test('newest billed rate per requested period skips zero, duplicate and unbalanced detail',()=>{
 const bad=bill('bad','10',31,50,5);
 const rows=[
  ...detail('bad',[1,10,20,0,0,0],[.1,2,4,0,0,0]),
  ...detail('oct',[0,10,20,0,0,0],[0,2,4,0,0,0]),
  ...detail('sep',[10,20,0,0,0,0],[3,6,0,0,0,0])
 ];
 const results=seasonalEnergyReferences([bad,oct,sep],rows,[1,2,3,6]);
 assert.deepEqual(results.map(x=>[x.period,x.rate,x.to]),[[1,.3,sep.billing_end],[2,.2,oct.billing_end],[3,.2,oct.billing_end]]);
 assert.deepEqual(seasonalEnergyReferences([oct],rows.concat(rows.find(x=>x.invoice_id==='oct')),[2]),[]);
});

test('fallback uses one contiguous billed year even across contract changes, never missing, duplicate or overlapping invoices',()=>{
 const {annualHistoryWindow,annualHistoryAmounts}=require('../simulator-invoice-adapter');
 const bills=Array.from({length:12},(_,i)=>{
   const m=String(i+1).padStart(2,'0'),days=new Date(Date.UTC(2026,i+1,0)).getUTCDate();
   return {...bill('m'+m,m,days,12,3),power_cost_eur:12,contract_number:i<9?'older-fixture':'fixture'};
 }).reverse();
 const window=annualHistoryWindow(bills[0],bills);
 assert.equal(window.days,365);assert.equal(window.from,'2026-01-01');assert.equal(window.to,'2026-12-31');
 const e=bills.flatMap((b,i)=>detail(b.id,Array.from({length:6},(_,j)=>j===i%6?12:0),Array.from({length:6},(_,j)=>j===i%6?3:0)));
 const p=bills.flatMap(b=>Array.from({length:6},(_,i)=>({invoice_id:b.id,period:i+1,contracted_kw:16,billed_power_eur:2})));
 const power=Array(6).fill(16),a=annualHistoryAmounts(window,e,p,power);
 assert.equal(a.current,180);assert.equal(a.total,144);assert.deepEqual(a.energy.map(x=>x.quantity),Array(6).fill(24));
 assert.equal(annualHistoryWindow(bills[0],bills.filter((_,i)=>i!==3)),null);
 assert.equal(annualHistoryWindow(bills[0],[...bills,{...bills[2],id:'duplicate'}]),null);
 assert.equal(annualHistoryWindow(bills[0],[...bills,{...bills[2],id:'overlap',billing_end:'2026-10-30',billing_days:30}]),null);
 assert.equal(annualHistoryAmounts(window,e.slice(1),p,power),null);
 assert.equal(annualHistoryAmounts(window,e,[...p,{...p[0],invoice_id:'out-of-scope'}],power),null);
 assert.equal(annualHistoryAmounts(window,e,p,Array(6).fill(17)),null);
});
