'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {build}=require('../simulator-general-pdf.js');
const row=(quantity,fee=8,currentPrice=.2)=>({quantity,fee,currentPrice,currentCost:1});
const input=()=>({access:'2.0TD',date:'2028-02-01',days:366,consumptionBasis:'annual',annualConsumption:4000,
 power:[row(4,20),row(5,30)],energy:[row(1500),row(1000),row(1500)]});
const sea={access:'2.0TD',offer:'ABF 3P 15',verified:true,active:true,from:'2028-01-01',until:'2028-12-31',version:'SYNTHETIC',powerUnit:'EUR_KW_DAY',power:[.1,.2],energy:[.13,.14,.15]};
const fenie={state:'active',effective_from:'2028-01-01',offers:[{offer:'2.0TD:Fijo Energético 1P',until:'2028-12-31',power:[.09,.1],energy:[.14,.14,.14],pricingModel:'fixed20_reference_350_v1',renewal:{from:'2028-01-01',until:'2028-12-31',power:[.09,.1],energy:[.15,.15,.15]}}]};
const eq=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b);
test('general simulation uses the same annual quantities, zero SEA fees and confirmed Feníe minimum',()=>{
 const data=input(),original=structuredClone(data);
 const model=build({input:data,seaCatalog:[sea],fenieVersions:[fenie],fenieEvidence:{commissionByOffer:{'2.0TD:Fijo Energético 1P':8}},identity:{name:'Example',cups:'SYNTHETIC',iban:'DO NOT EXPORT'}});
 assert.deepEqual(data,original);
 assert.equal(model.days,366);assert.equal(model.total,4000);
 assert.equal(model.offers.length,2);
 const s=model.offers.find(x=>x.provider==='SEA'),f=model.offers.find(x=>x.provider==='FENIE');
 eq(s.annualPower,(4*.1+5*.2)*366);eq(s.annualEnergy,560);eq(s.monthly,s.annualTotal/12);
 eq(f.annualEnergy,4000*.129949);eq(f.minimum,.2);assert.deepEqual(f.energyRates,[.129949,.129949,.129949]);assert.deepEqual(s.powerRates,[.1,.2]);
 assert.equal(model.offers[0].annualTotal,Math.min(s.annualTotal,f.annualTotal));
 assert.equal(JSON.stringify(model).includes('DO NOT EXPORT'),false);
 assert.equal('entry' in s,false);
 const renew=build({input:data,seaCatalog:[sea],fenieVersions:[fenie],fenieEvidence:{tariffVariant:'renewal'}});
 const r=renew.offers.find(x=>x.provider==='FENIE');assert.equal(r.variant,'Renovación');eq(r.annualEnergy,4000*.139949);
});
test('unknown or noncomparable offers and missing quantities are not invented',()=>{
 const data=input();
 assert.throws(()=>build({input:data,seaCatalog:[],fenieVersions:[]}),/No hay ofertas/);
 assert.throws(()=>build({input:data,seaCatalog:null,fenieVersions:[]}),/catálogos/);
 data.energy[0].quantity=null;assert.throws(()=>build({input:data,seaCatalog:[sea],fenieVersions:[fenie]}),/consumo anual/i);
});
test('annual report excludes unauthorized high consumption and expired catalog offers',()=>{
 const data=input();data.annualConsumption=40000;data.energy[0].quantity=37500;
 const limited={...sea,annualKwhMax:30000};
 assert.throws(()=>build({input:data,seaCatalog:[limited],fenieVersions:[fenie]}),/No hay ofertas/);
 const expired={...sea,until:'2028-01-01'};
 assert.throws(()=>build({input:input(),seaCatalog:[expired],fenieVersions:[]}),/No hay ofertas/);
});
test('partial bill without annual evidence is not extrapolated; reviewed supplement is used exactly',()=>{
 const data=input();data.days=30;delete data.consumptionBasis;
 assert.throws(()=>build({input:data,seaCatalog:[sea],fenieVersions:[fenie]}),/consumo anual/i);
 data.sourceProvenance={annualSupplement:{access:'2.0TD',validationState:'reviewed',annualConfirmed:true,total:4000,energy:[1500,1000,1500],period:{days:366}}};
 const model=build({input:data,seaCatalog:[sea],fenieVersions:[fenie]});assert.equal(model.days,366);assert.equal(model.total,4000);
});
