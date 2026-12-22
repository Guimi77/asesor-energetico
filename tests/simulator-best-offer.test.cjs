'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {rank}=require('../simulator-best-offer.js');

const row=(quantity,currentPrice,fee=null,currentCost=1)=>({quantity,currentPrice,fee,currentCost});
const dated={from:'2028-01-01',until:'2028-12-31',version:'SYNTHETIC-CATALOG'};
const active=(access,offer,power,energy,extra={})=>({...dated,access,offer,power,energy,
 verified:true,active:true,indexed:false,powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',...extra});
const fenieRate=(offer,power,energy,until='2028-12-31')=>({offer,power,energy,until});
const fenieBook=(offers,effective_from='2028-01-01',state='active')=>({offers,effective_from,state});
const base2=()=>({access:'2.0TD',date:'2028-02-01',days:366,consumptionBasis:'annual',
 annualConsumption:4000,power:[row(4,.2,3),row(5,.1,6)],energy:[row(1500,.2,2),row(1000,.3,2),row(1500,.4,2)]});
const base3=(access='3.0TD')=>({access,date:'2028-02-01',days:365,consumptionBasis:'annual',
 annualConsumption:30000,power:Array.from({length:6},()=>row(22,.11)),energy:Array.from({length:6},()=>row(5000,.21))});
const eq=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);

test('same explicit annual quantities/days, SEA fee units and Feníe rates give a comparable order',()=>{
 const input=base2();
 const sea=active(input.access,'ABF 3P 15',[.1,.2],[.13,.14,.15]);
 const f=fenieRate('2.0TD:Fijo Energético 1P',[.09,.1],[.12,.12,.12]);
 const before=structuredClone(input);
 const result=rank({input,seaCatalog:[sea],fenieVersions:[fenieBook([f])]});
 assert.deepEqual(input,before);
 assert.equal(result.days,366);assert.equal(result.total,4000);assert.equal(result.basis,'declared');
 assert.equal(result.best.provider,'FENIE');
 eq(result.baseline,(4*.2+5*.1)*366+1500*.2+1000*.3+1500*.4);
 const [first,second]=result.offers;
 eq(first.powerCost,(4*.09+5*.1)*366);eq(first.energyCost,480);
 eq(second.powerCost,(4*.1+5*.2)*366+(4*3+5*6)*366/365);
 eq(second.energyCost,1500*.13+1000*.14+1500*.15+8);
 eq(second.annualSavings,result.baseline-second.total);
 assert.equal(result.seaFeesDefaulted,false);
});

test('SEA only ranks supported fixed dated versions, and blank margin is explicitly tagged',()=>{
 const input=base2();input.power.forEach(r=>r.fee=null);
 const expired=active(input.access,'ABF 3P 15',[],[],{from:'2027-01-01',until:'2027-12-31'});
 const inactive=active(input.access,'ABF 3P 10',[0,0],[0,0,0],{active:false});
 const indexed=active(input.access,'ABI',[0,0],[0,0,0],{indexed:true});
 const ok=active(input.access,'ABF 3P 4',[36.5,73],[.2,.2,.2],{powerUnit:'EUR_KW_YEAR'});
 const unverified=active(input.access,'ABF 3P 4',[0,0],[0,0,0],{verified:false,from:'2028-01-15'});
 const result=rank({input,seaCatalog:[expired,inactive,indexed,ok,unverified]});
 assert.deepEqual(result.offers.map(x=>x.offer),['ABF 3P 4']);
 assert.equal(result.seaFeeMode,'partial');assert.equal(result.seaFeesDefaulted,true);
 assert.equal(result.best.seaFeesDefaulted,true);
 eq(result.best.powerCost,(4*.1+5*.2)*366);
});

test('Feníe validity does not revive older catalog, and Uniprecio needs at least 30% P3',()=>{
 const input=base2();
 const target='2.0TD:Fijo Uniprecio';
 const good=fenieRate(target,[.1,.1],[.2,.2,.2]);
 const old=fenieBook([good],'2027-01-01');
 const obsolete=fenieBook([fenieRate(target,[.1,.1],[.2,.2,.2],'2028-01-31')]);
 const draft=fenieBook([good],'2028-02-01','draft');
 assert.equal(rank({input,fenieVersions:[old,obsolete,draft]}).best,null);
 input.energy[1].quantity=1400;input.energy[2].quantity=1100;
 const r=rank({input,fenieVersions:[fenieBook([good])]});
 assert.equal(r.best,null);
 assert.match(r.excluded.find(x=>x.offer===target).reason,/P3/);
});

test('a reviewed annual supplement uses invoice unit rates but never multiplies invoice amount or quantity',()=>{
 const input=base2();
 input.days=31;delete input.consumptionBasis;
 input.power.forEach(r=>r.currentCost=9900);
 input.energy.forEach(r=>{r.quantity=11;r.currentCost=7700;});
 input.sourceProvenance={annualSupplement:{access:input.access,validationState:'reviewed',annualConfirmed:true,total:4000,
  energy:[1500,1000,1500],period:{days:366}}};
 const offer=fenieRate('2.0TD:Fijo Energético 1P',[.1,.1],[.1,.1,.1]);
 eq(rank({input,fenieVersions:[fenieBook([offer])]}).baseline,1675.8);
 const r=rank({input});
 assert.equal(r.basis,'supplement');assert.equal(r.days,366);
 input.energy[1].currentPrice=null;
 assert.equal(rank({input}).baseline,null);
 input.sourceProvenance.annualSupplement.energy=[1500,0,2500];
 assert.notEqual(rank({input}).baseline,null);
 input.sourceProvenance.annualSupplement.validationState='pending_review';
 assert.throws(()=>rank({input}),/consumo anual por periodos/);
});

test('invoice and annual total alone do not form an annual breakdown',()=>{
 const data=base2();data.days=30;delete data.consumptionBasis;
 assert.throws(()=>rank({input:data}),/consumo anual por periodos/);
 data.days=365;data.sourceProvenance={annualBreakdown:{days:365,energy:[1500,1000,1490]}};
 assert.throws(()=>rank({input:data}),/consumo anual por periodos/);
 data.sourceProvenance.annualBreakdown.energy[2]=1500;
 assert.equal(rank({input:data}).basis,'accredited');
 data.power[0].quantity=null;
 assert.throws(()=>rank({input:data}),/potencia contratada/);
});

test('3.0TD commercial bands need a reviewed matching split; 3.0TD SEA above limit is not ranked',()=>{
 const data=base3(), offer='3.0TD:Energético Comercial';
 const f=fenieRate(offer,Array(6).fill(.11),[.11,.22]);
 const s=active('3.0TD','ABF 6P',Array(6).fill(.11),Array(6).fill(.2));
 const supplied={input:data,seaCatalog:[s],fenieVersions:[fenieBook([f])]};
 assert.deepEqual(rank(supplied).offers.map(x=>x.provider),['SEA']);
 data.energy[0].quantity+=100;data.annualConsumption+=100;
 assert.equal(rank(supplied).best,null);
 const proved={commercialEnergyByOffer:{[offer]:{energy:[10000,20100],verified:true}}};
 const without=rank({...supplied,fenieEvidence:proved}).best;
 assert.equal(without.provider,'FENIE');
 const withCommission=rank({...supplied,fenieEvidence:{...proved,commissionByOffer:{[offer]:2.5}}}).best;
 assert.deepEqual(withCommission,without);
 assert.equal(withCommission.commissionRate,null);
 proved.commercialEnergyByOffer[offer].energy=[10000,17000];
 assert.equal(rank({...supplied,fenieEvidence:proved}).best,null);
});

test('3.0TDVE only yields a fixed Feníe product when public charging is acknowledged',()=>{
 const input=base3('3.0TDVE'), offer='3.0TDVE:Premium';
 const f=fenieRate(offer,Array(6).fill(.11),Array(6).fill(.21));
 assert.equal(rank({input,fenieVersions:[fenieBook([f])]}).best,null);
 assert.equal(rank({input,fenieVersions:[fenieBook([f])],fenieEvidence:{publicCharging:true}}).best.offer,offer);
});

test('SEA invalid fees or unequal single-rate energy fee excludes only affected offers',()=>{
 const input=base2(),fixed=active(input.access,'ABF 1P 15',[.1,.1],[.2,.2,.2]),regular=active(input.access,'ABF 3P 4',[.1,.1],[.2,.25,.2]);
 input.energy[1].fee=3;
 const r=rank({input,seaCatalog:[regular,fixed]});
 assert.deepEqual(r.offers.map(x=>x.offer),['ABF 3P 4']);
 assert.match(r.excluded.find(x=>x.offer===fixed.offer).reason,/FEE.*único/);
 input.energy[1].fee=-1;
 assert.equal(rank({input,seaCatalog:[regular,fixed]}).best,null);
});

test('declared annual total cannot contradict the selected period details',()=>{
 const input=base2();
 input.annualConsumption=4001;
 assert.throws(()=>rank({input}),/no coincide/);
});

test('Feníe variable commission changes energy for the selected fixed offer only',()=>{
 const input=base2();
 const first=fenieRate('2.0TD:Fijo Energético 1P',[.09,.1],[.12,.12,.12]);
 const second=fenieRate('2.0TD:Fijo 3P',[.09,.1],[.10,.12,.15]);
 const result=rank({input,fenieVersions:[fenieBook([first,second])],fenieEvidence:{commissionByOffer:{[first.offer]:2}}});
 const applied=result.offers.find(x=>x.offer===first.offer);
 const other=result.offers.find(x=>x.offer===second.offer);
 eq(applied.energyCost,488); eq(other.energyCost,495);
 eq(applied.powerCost,other.powerCost);
 assert.equal(applied.commissionRate,2);
 assert.equal(other.commissionRate,null);
 assert.deepEqual(applied.entry.energy,first.energy);
 const invalid=rank({input,fenieVersions:[fenieBook([first,second])],fenieEvidence:{commissionByOffer:{[first.offer]:NaN}}});
 assert.equal(invalid.best.offer,second.offer);
 assert.match(invalid.excluded.find(x=>x.offer===first.offer).reason,/comisión variable válida/);
});

test('energy-only commission can safely change the cheapest offer',()=>{
 const input=base2();
 input.annualConsumption=3367;
 input.energy[2].quantity=867;
 for(const row of [...input.power,...input.energy])row.fee=0;
 const f=fenieRate('2.0TD:Fijo Energético 1P',[.09,.1],[.12,.12,.12]);
 const s=active(input.access,'ABF 3P 15',f.power,Array(3).fill(.12+10/3367));
 const compare=commissionRate=>rank({input,seaCatalog:[s],fenieVersions:[fenieBook([f])],
  fenieEvidence:{commissionByOffer:{[f.offer]:commissionRate}}});
 assert.equal(compare(2).best.provider,'FENIE');
 assert.equal(compare(8).best.provider,'SEA');
 eq(compare(8).offers[1].energyCost-compare(2).offers[0].energyCost,20.202);
});

test('SEA exposes the actual catalogue cap only for offers excluded by annual consumption',()=>{
 const input=base3(), rates=Object.assign(active('3.0TD','ABF 6P P0',Array(6).fill(.1),Array(6).fill(.2)),{annualKwhMax:100000});
 input.energy[0].quantity+=70000;input.annualConsumption=100000;
 assert.equal(rank({input,seaCatalog:[rates]}).offers[0].offer,rates.offer);
 input.energy[0].quantity+=1;input.annualConsumption++;
 const above=rank({input,seaCatalog:[rates]});
 assert.equal(above.offers.length,0);
 assert.equal(above.excluded.find(x=>x.offer===rates.offer).annualKwhMax,100000);
 assert.ok(rank({input,seaCatalog:[]}).excluded.every(x=>x.annualKwhMax===undefined));
});

test('fixed 2.0 ranking uses the minimum for both tariff variants, even with a manual trial',()=>{
 const input=base2();
 input.power.forEach(r=>r.fee=0);
 input.energy.forEach(r=>r.fee=0);
 const product='2.0TD:Fijo Energético 1P';
 const offer={...fenieRate(product,[.1,.1],[.2,.2,.2]),pricingModel:'fixed20_reference_350_v1',
  renewal:{from:'2028-01-01',until:'2028-12-31',power:[.1,.1],energy:[.202,.202,.202]}};
 const sea=active(input.access,'ABF 3P 15',[.1,.1],[.195,.195,.195]);
 for(const [tariffVariant,net] of [['capture',.189949],['renewal',.191949]]){
   const result=rank({input,seaCatalog:[sea],fenieVersions:[fenieBook([offer])],
    fenieEvidence:{tariffVariant,commissionByOffer:{[product]:8}}});
   assert.equal(result.best.provider,'FENIE');
   assert.equal(result.best.commissionRate,.2);
   assert.equal(result.best.entry.tariffVariant??'capture',tariffVariant);
   eq(result.best.energyCost,4000*net);
 }
});
