const test=require('node:test');
const assert=require('node:assert/strict');
const catalog=require('../simulator-fenie-catalog.js');
const parser=require('../simulator-fenie-pdf-parser.js');
const fixture=require('./helpers/fenie-tariff-synthetic.cjs');
test('eleven geometrical fixed offers, excluding indexed sheets and tax cells',()=>{
 const pages=catalog.products.map(product=>fixture({product}));
 pages.splice(2,0,fixture({title:'INDEX FLEXIMES'}));
 const result=parser.parsePages(pages);
 assert.deepEqual(result.issues,[]);
 assert.equal(result.indexedCount,1);
 assert.equal(result.complete,true);
 for(const p of catalog.products){
   const o=result.offers.find(x=>x.offer===p.id);
   assert.equal(o.until,'2028-02-29');assert.equal(o.active,false);assert.equal(o.verified,false);
   assert.equal(o.power[0],0.01);assert.equal(o.energy[0],0.71);
   assert.equal(o.energy[1],p.mode==='single'?0.71:0.72);
 }
});
test('rejects repeated/missing periods, invalid dates and missing commercial subtype',()=>{
 assert.throws(()=>parser.parsePage(fixture({duplicate:true})),/Periodo ambiguo/);
 assert.throws(()=>parser.parsePage(fixture({missing:true})),/Número de precios/);
 assert.throws(()=>parser.parsePage(fixture({date:'29/02/2027'})),/Fecha inválida/);
 const product=catalog.products.find(x=>x.name==='Energético Comercial');
 assert.throws(()=>parser.parsePage(fixture({product,plan:false})),/Plan comercial/);
 assert.throws(()=>parser.parsePage('texto lineal sin posiciones'),/coordenadas/);
 const duplicate=parser.parsePages([...catalog.products.map(product=>fixture({product})),fixture()]);
 assert.equal(duplicate.complete,false);
 assert.equal(duplicate.issues[0].message,'Oferta duplicada');
});
const scenario=require('../simulator-fenie-scenario.js');
test('valid fixed scenario uses daily contracted power and exact consumption, with no EBT fees',()=>{
 const p=catalog.products[0], e=parser.parsePage(fixture());
 assert.equal(scenario.select([{state:'draft',effective_from:'2027-01-01',offers:[e]}],p,'2027-06-01'),null);
 const active={state:'active',effective_from:'2027-01-01',offers:[e]};
 const priced=scenario.select([active],p,e.until);
 assert.equal(scenario.select([active],p,'2028-03-01'),null);
 assert.equal(scenario.select([active,{...active,effective_from:'2027-09-01',offers:[{...e,until:'2027-12-01'}]}],p,'2028-01-01'),null);
 const input={power:[4,5],energy:[10,20,30],days:30,annualConsumption:5000,currentCost:60};
 const r=scenario.estimate(p,priced,input);
 assert.equal(r.powerCost,4.2);assert.ok(Math.abs(r.energyCost-42.6)<1e-10);
 assert.ok(Math.abs(r.difference-13.2)<1e-10);
 assert.throws(()=>scenario.estimate(p,priced,{...input,energy:[10,null,30]}),/Completa/);
 assert.throws(()=>scenario.estimate(p,priced,{...input,annualConsumption:null}),/anual pendiente/);
 assert.throws(()=>scenario.estimate(p,priced,{...input,power:[16,16]}),/máximo/);
});
test('commercial windows never consume regulated P1/P2 or use an unverified split',()=>{
 const p=catalog.products.find(x=>x.name==='Energético Comercial'),entry=parser.parsePage(fixture({product:p}));
 const input={days:33,power:[20,20,20,20,20,20],energy:[15,30],annualConsumption:40000};
 assert.throws(()=>scenario.estimate(p,entry,input),/franjas comerciales/);
 assert.ok(scenario.estimate(p,entry,{...input,commercialBreakdownVerified:true}).total>0);
 assert.throws(()=>scenario.estimate(p,entry,{...input,energy:[15,30,0,0,0,0],commercialBreakdownVerified:true}),/periodos/);
});
