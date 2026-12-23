'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../simulator-group-workbook.js'),ui=require('../simulator-group-export-ui.js');
const supply=(i,access='2.0TD')=>({id:'s'+i,cups:'ES'+String(i).padStart(16,'0')+'AA0F',name:'Sintético '+i,access,power:access==='2.0TD'?[4,4]:[22,22,22,22,22,22]});
const annual=(s)=>({id:s.id+'-i',supply_id:s.id,invoice_number:'INV-'+s.id,billing_start:'2027-01-01',billing_end:'2027-12-31',billing_days:365,tariff:s.access,validation_status:'valid',superseded_by:null,consumption_kwh:s.access==='2.0TD'?4000:30000,energy_cost_eur:s.access==='2.0TD'?800:6000,power_cost_eur:200});
const erows=(s)=>Array.from({length:s.access==='2.0TD'?3:6},(_,i)=>({invoice_id:s.id+'-i',period:i+1,consumption_kwh:s.access==='2.0TD'?[1500,1000,1500][i]:5000,energy_cost_eur:s.access==='2.0TD'?[300,200,300][i]:1000}));
const prows=s=>Array.from({length:s.access==='2.0TD'?2:6},(_,i)=>({invoice_id:s.id+'-i',period:i+1,contracted_kw:s.access==='2.0TD'?4:22,billed_power_eur:s.access==='2.0TD'?100:200/6}));
const sea={access:'2.0TD',offer:'ABF 3P 15',verified:true,active:true,from:'2028-01-01',until:'2028-12-31',version:'SYNTHETIC',powerUnit:'EUR_KW_DAY',power:[.1,.2],energy:[.13,.14,.15]};
const fenie={state:'active',effective_from:'2028-01-01',offers:[{offer:'2.0TD:Fijo Energético 1P',until:'2028-12-31',power:[.09,.1],energy:[.14,.14,.14],pricingModel:'fixed20_reference_350_v1',renewal:{from:'2028-01-01',until:'2028-12-31',power:[.09,.1],energy:[.15,.15,.15]}}]};
test('annual evidence preserves exact measured quantities and billed cost, not projected bill',()=>{
 const s=supply(1),a=annual(s),e=api.evidence(s,[a],erows(s),prows(s));assert.equal(e.days,365);assert.deepEqual(e.energy,[1500,1000,1500,null,null,null]);assert.equal(e.current,1000);assert.equal(e.accredited,true);
 const partial={...a,billing_end:'2027-01-30',billing_days:30};const p=api.evidence(s,[partial],erows(s),prows(s));assert.equal(p.current,null);assert.equal(p.energy[0],null);
 assert.equal(api.evidence(s,[a],erows(s).slice(0,2),prows(s)).current,null);
 const concurrent={...a,id:'overlap',invoice_number:'other',billing_start:'2027-06-01',billing_end:'2027-06-30',billing_days:30};assert.equal(api.yearWindow([a,concurrent],s.access).bills,undefined);
 const changed={...s,power:[5,5]};assert.equal(api.evidence(changed,[a],erows(s),prows(s)).current,null);
 const partialPower={...s,power:[5,null]};const partiallyChanged=api.evidence(partialPower,[a],erows(s),prows(s));assert.equal(partiallyChanged.current,null);assert.deepEqual(partiallyChanged.power.slice(0,2),[5,null]);
});
test('all fixed active offers (including candidate variants) are snapshotted without changing catalogs',()=>{
 const before=structuredClone([sea,fenie]),o=api.productOffers('2.0TD','2028-02-01',[sea],[fenie],{});
 assert.equal(o.length,3);assert.equal(o[0].kind,'sea');assert.deepEqual(o.filter(x=>x.provider==='Feníe').map(x=>x.variant),['Captación','Renovación']);assert.deepEqual([sea,fenie],before);
 assert.deepEqual(api.productOffers('2.0TD','2029-01-01',[sea],[fenie],{}),[]);
});
test('portfolio identity uses exact ID set, not aliases; no private fields passed through',()=>{
 const master=[{portfolioId:'P',supplyId:'S1',cups:'ES0000000000000001AA0F',tariff:'2.0TD',alias:'uno',effectiveBankAccount:'SECRET',clientEmail:'SECRET',p1:4,p2:4},{portfolioId:'OTHER',supplyId:'S2',cups:'ES0000000000000002AA0F'}];
 const remote={ok:true,groups:[{id:'P',name:'Group'}],members:{S1:'P',S2:'OTHER'}};
 const m=ui.membership('P',master,remote);assert.equal(m.supplies.length,1);assert.equal(m.supplies[0].id,'S1');assert.doesNotMatch(JSON.stringify(m),/SECRET/);
 assert.throws(()=>ui.membership('P',master,{...remote,members:{S1:'P',S2:'P'}}),/no coinciden/);
 assert.notEqual(ui.membershipSignature(m.supplies),ui.membershipSignature([{...m.supplies[0],power:[7,7]}]));
});
test('batched extraction of 300 CUPS avoids N+1, preserves every supply and rejects foreign rows',async()=>{
 const group=Array.from({length:300},(_,i)=>supply(i+1));group[1].currentRetailer='SEA';
 const all={invoices:group.map(s=>({...annual(s),retailer:'Feníe Energía'})),invoice_energy_periods:group.flatMap(erows),invoice_power_periods:group.flatMap(prows)};
 let calls=0,maxActive=0,active=0;
 const db={from(table){let filter;const q={select(){return q},in(field,ids){filter=r=>ids.includes(r[field]);return q},eq(){return q},is(){return q},order(){return q},range(a,b){calls++;active++;maxActive=Math.max(maxActive,active);return new Promise(ok=>setTimeout(()=>{active--;ok({data:all[table].filter(filter).slice(a,b+1),error:null})},2))}};return q;}};
 const rows=await ui.fetchEvidence(db,group,()=>true);assert.equal(rows.length,300);assert.equal(rows[0].currentRetailer,'Feníe Energía');assert.equal(rows[1].currentRetailer,'SEA');assert.ok(rows.every(x=>x.period.days===365&&x.annualEligibility.total===4000));assert.ok(calls<20,'calls '+calls);assert.ok(maxActive<=4);
 console.log('GROUP 300',calls+' batched calls; concurrency '+maxActive);
});
module.exports={supply,annual,erows,prows,sea,fenie};
test('3.0 seasonal invoices combine different period sets year-round; power changes leave energy evidence intact',()=>{
 const s=supply(401,'3.0TD'),base=annual(s);
 const bills=[{...base,id:'a',invoice_number:'SEASON-A',billing_start:'2027-01-01',billing_end:'2027-06-30',billing_days:181,consumption_kwh:15000,energy_cost_eur:3000,power_cost_eur:200},{...base,id:'b',invoice_number:'SEASON-B',billing_start:'2027-07-01',billing_end:'2027-12-31',billing_days:184,consumption_kwh:15000,energy_cost_eur:3000,power_cost_eur:200}];
 const en=bills.flatMap((bill,j)=>Array.from({length:6},(_,i)=>({invoice_id:bill.id,period:i+1,consumption_kwh:(i<3)===(j===0)?5000:0,energy_cost_eur:(i<3)===(j===0)?1000:0})));
 const pw=bills.flatMap((bill,j)=>Array.from({length:6},(_,i)=>({invoice_id:bill.id,period:i+1,contracted_kw:22,billed_power_eur:200/6})));
 const v=api.evidence(s,bills,en,pw);assert.equal(v.days,365);assert.deepEqual(v.energy,Array(6).fill(5000));assert.equal(v.current,6400);
 const changed=pw.map(x=>x.invoice_id==='a'?{...x,contracted_kw:21}:x);
 const vv=api.evidence(s,bills,en,changed);assert.deepEqual(vv.energy,Array(6).fill(5000));assert.equal(vv.current,null);assert.deepEqual(vv.power,Array(6).fill(22));
});

test('current known retailer determines only Feníe capture or renewal; unknown preserves both and absent renewal never falls back',()=>{
 const candidates=(issuer,versions=[fenie])=>api.productOffers('2.0TD','2028-02-01',[sea],versions,{},issuer).filter(x=>x.provider==='Feníe').map(x=>x.variant);
 assert.deepEqual(candidates('Feníe Energía S.A.U.'),['Renovación']);assert.deepEqual(candidates('SEA'),['Captación']);assert.deepEqual(candidates('Comercializadora pendiente'),['Captación','Renovación']);
 const noRenewal=structuredClone(fenie);delete noRenewal.offers[0].renewal;assert.deepEqual(candidates('Fenie',[noRenewal]),[]);
});

test('current retailer uses manual/master before latest valid invoice; unknown stays unknown',()=>{
 const base={...annual(supply(1)),retailer:'SEA'},latest={...base,id:'new',billing_start:'2028-01-01',billing_end:'2028-01-31',retailer:'Feníe Energía'};
 const get=(currentRetailer,bills)=>ui.currentRetailer({currentRetailer},bills);
 const found=get('Comercializadora pendiente',[latest,base]);assert.equal(found,'Feníe Energía');
 assert.deepEqual(api.productOffers('2.0TD','2028-02-01',[sea],[fenie],{},found).filter(x=>x.provider==='Feníe').map(x=>x.variant),['Renovación']);
 assert.equal(get('SEA',[latest,base]),'SEA');
 assert.equal(get('',[{...latest,validation_status:'error'},base]),'SEA');
 assert.equal(get('',[latest,{...latest,id:'other',retailer:'SEA'}]),'');
 assert.equal(get('',[{...latest,retailer:''},base]),'');
 const master=[{portfolioId:'P',supplyId:'S1',cups:'ES0000000000000001AA0F',tariff:'2.0TD',manualRetailer:'Feníe Energía',retailer:'SEA'}];
 const m=ui.membership('P',master,{ok:true,groups:[{id:'P',name:'Group'}],members:{S1:'P'}});assert.equal(m.supplies[0].currentRetailer,'Feníe Energía');
});
test('last valid invoice is independent of 365-day eligibility, does not use older or superseded invoice',()=>{
 const s=supply(1),older={...annual(s),id:'old',invoice_number:'OLD'},latest={...older,id:'now',invoice_number:'NOW',billing_start:'2028-01-01',billing_end:'2028-01-30',billing_days:30,consumption_kwh:157,energy_cost_eur:31.4,power_cost_eur:36};
 const er=[41,43,73].map((k,i)=>({invoice_id:'now',period:i+1,consumption_kwh:k,energy_cost_eur:k*.2}));
 const pw=[.1,.2].map((v,i)=>({invoice_id:'now',period:i+1,contracted_kw:4,billed_power_eur:4*30*v}));
 const ev=api.periodEvidence(s,[older,latest],er,pw);assert.equal(ev.complete,true);assert.equal(ev.invoice,'NOW');assert.equal(ev.days,30);assert.equal(ev.actual,67.4);assert.deepEqual(ev.energy.slice(0,3),[41,43,73]);assert.deepEqual(ev.powerPrice.slice(0,2),[.1,.2]);
 assert.equal(api.annualEvidence(s,[latest],er,pw).total,null);
 assert.equal(api.periodEvidence(s,[older,{...latest,superseded_by:'X'}],er,pw).invoice,'OLD');
 assert.equal(api.periodEvidence(s,[latest,{...latest,id:'dup'}],er,pw).complete,false);
 assert.equal(api.periodEvidence({...s,access:'3.0TD'},[latest],er,pw).complete,false);
 assert.equal(api.periodEvidence(s,[latest],er.slice(0,2),pw).actual,null);
});
test('seasonal 3.0 price undefined for explicit zero use but costs comparable, and annual eligibility never inferred',()=>{
 const s=supply(3,'3.0TD'),b={...annual(s),billing_start:'2028-01-01',billing_end:'2028-01-30',billing_days:30,consumption_kwh:1000,energy_cost_eur:200,power_cost_eur:396};
 const es=[0,0,500,0,300,200].map((k,i)=>({invoice_id:b.id,period:i+1,consumption_kwh:k,energy_cost_eur:k*.2}));
 const ps=Array.from({length:6},(_,i)=>({invoice_id:b.id,period:i+1,contracted_kw:22,billed_power_eur:66}));
 const ev=api.periodEvidence(s,[b],es,ps);assert.equal(ev.complete,true);assert.equal(ev.actual,596);assert.deepEqual(ev.energyPrice,[null,null,.2,null,.2,.2]);
 const entry={max:8000,kind:'sea'};
 assert.equal(api.eligibility(entry,{...s,period:ev,annualEligibility:{total:null}}).state,'CONSULTAR · consumo anual no acreditado');
 assert.equal(api.eligibility(entry,{...s,period:ev,annualEligibility:{total:10000}}).calc,false);
});
