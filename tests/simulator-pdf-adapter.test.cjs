const test=require('node:test');
const assert=require('node:assert/strict');
const adapter=require('../simulator-invoice-adapter.js');
const CUPS=['ES','1234567890123456','AB','0F'].join(''); // synthetic pieces, not a real supply
const invoice=(options={})=>({
 file:'demo-factura.pdf',invoiceNumber:'PRUEBA-001',cups:CUPS,tariff:'2.0TD',
 billingStart:'2026-10-01',billingEnd:'2026-11-01',billingDays:31,
 readOk:true,balanced:true,unsupported:false,sourceFormat:'synthetic',
 parserRevision:'test-1',kwh:600,energy:80,power:22,
 periods:{P1:{consumption:100,cost:20},P2:{consumption:200,cost:30},P3:{consumption:300,cost:30}},
 contracted:{P1:4,P2:5},
 powerDetail:{reliable:true,entries:[
  {period:1,contractedKw:4,amount:10},{period:2,contractedKw:5,amount:12}
 ]},
 validation:{consumptionPeriods:true,energyCost:true,power:true,economicBalance:true},
 ...options
});
test('a validated PDF becomes a periodized draft without guessing annual energy',()=>{
 const r=adapter.aggregate([invoice()],{expectedCups:CUPS.slice(0,20),expectedTariff:'2.0TD'});
 assert.equal(r.ok,true);
 assert.equal(r.draft.cups,CUPS);
 assert.equal(r.draft.days,31);
 assert.deepEqual(r.draft.energy,[{quantity:100,currentCost:20},{quantity:200,currentCost:30},{quantity:300,currentCost:30}]);
 assert.deepEqual(r.draft.power,[{quantity:4,currentCost:10},{quantity:5,currentCost:12}]);
 assert.equal(r.draft.complete,true);
 assert.equal(Object.hasOwn(r.draft,'annualConsumption'),false);
 assert.deepEqual(r.draft.sourceInvoices,[{invoiceNumber:'PRUEBA-001',from:'2026-10-01',to:'2026-11-01',parser:'synthetic',parserRevision:'test-1'}]);
 assert.equal(Object.hasOwn(r.draft.sourceInvoices[0],'file'),false);
});
test('CUPS canonical 20 and suffix 0F match; another supply is rejected',()=>{
 assert.equal(adapter.cupsKey(CUPS),CUPS.slice(0,20));
 assert.equal(adapter.aggregate([invoice()],{expectedCups:CUPS.slice(0,20)}).ok,true);
 const mismatch=adapter.aggregate([invoice()],{expectedCups:['ES','0000000000000000','ZZ','0F'].join('')});
 assert.equal(mismatch.ok,false);
 assert.match(mismatch.issues.join(' '),/CUPS/);
});
test('different PDF tariffs, different CUPS, duplicate numbers, and overlap are blocked',()=>{
 const other=invoice({invoiceNumber:'PRUEBA-002',cups:['ES','0000000000000000','ZZ','0F'].join('')});
 assert.equal(adapter.aggregate([invoice(),other]).ok,false);
 assert.equal(adapter.aggregate([invoice(),invoice({file:'repeat.pdf'})]).ok,false);
 assert.equal(adapter.aggregate([invoice(),invoice({
   invoiceNumber:'PRUEBA-002',billingStart:'2026-10-15',billingEnd:'2026-11-15',billingDays:31
 })]).ok,false);
 assert.equal(adapter.aggregate([invoice()],{expectedTariff:'3.0TD'}).ok,false);
});
test('adjacent billing ranges sum real days and energy, without averaging power',()=>{
 const next=invoice({
   file:'demo2.pdf',invoiceNumber:'PRUEBA-002',
   billingStart:'2026-11-01',billingEnd:'2026-12-01',billingDays:30,
   kwh:600,energy:80,power:22,
   contracted:{P1:5,P2:5},
   powerDetail:{reliable:true,entries:[
     {period:1,contractedKw:5,amount:10},{period:2,contractedKw:5,amount:12}
   ]}
 });
 const result=adapter.aggregate([invoice(),next]);
 assert.equal(result.ok,true);
 assert.equal(result.draft.days,61);
 assert.equal(result.draft.energy[0].quantity,200);
 assert.equal(result.draft.power[0].quantity,null);
 assert.equal(result.draft.power[0].currentCost,20);
 assert.equal(result.draft.power[1].quantity,5);
 assert.equal(result.draft.complete,false);
 assert.match(result.issues.join(' '),/Potencia P1 distinta/);
});
test('absence of energy cost is not zero or evenly allocated',()=>{
 const row=invoice({
   periods:{P1:{consumption:100,cost:null},P2:{consumption:200,cost:null},P3:{consumption:300,cost:null}},
   validation:{consumptionPeriods:true,energyCost:false,power:true,economicBalance:true}
 });
 const r=adapter.aggregate([row]);
 assert.equal(r.ok,true);
 assert.deepEqual(r.draft.energy.map(x=>x.currentCost),[null,null,null]);
 assert.equal(r.draft.complete,false);
 assert.equal(r.issues.some(x=>x.includes('no se distribuye el total')),true);
});
test('unknown power billing cost stays null even if contracted power exists',()=>{
 const row=invoice({powerDetail:{entries:[],reliable:false}});
 const r=adapter.aggregate([row]);
 assert.equal(r.ok,true);
 assert.deepEqual(r.draft.power,[{quantity:4,currentCost:null},{quantity:5,currentCost:null}]);
});
test('legacy FENIE period text and ordered unlabelled power entries are supported',()=>{
 const row=invoice({
   billingStart:undefined,billingEnd:undefined,billingDays:undefined,
   period:'01/10/2026 - 01/11/2026 (31 días)',
   powerDetail:{reliable:true,entries:[{contractedKw:4,amount:10},{contractedKw:5,amount:12}]}
 });
 const r=adapter.aggregate([row]);
 assert.equal(r.ok,true);
 assert.equal(r.draft.days,31);
 assert.equal(r.draft.power[0].currentCost,10);
});
test('invalid or unknown PDF is fail-closed and cannot be treated as zero',()=>{
 for(const bad of [
   invoice({readOk:false}),
   invoice({unsupported:true}),
   invoice({ocrFallback:true}),
   invoice({validation:{consumptionPeriods:false}}),
   invoice({billingDays:33}),
   invoice({billingStart:'2026-02-30'}),
   invoice({cups:'sin CUPS'}),
   invoice({invoiceNumber:'Por identificar'}),
   invoice({kwh:900})
 ]){
   const result=adapter.aggregate([bad]);
   assert.equal(result.ok,false,JSON.stringify(bad));
   assert.equal(result.draft,null);
 }
});
test('explicit source zero reading remains numeric zero, not missing',()=>{
 const row=invoice({kwh:300,energy:50,periods:{
   P1:{consumption:100,cost:20},P2:{consumption:200,cost:30},P3:{consumption:0,cost:0}
 }});
 const r=adapter.aggregate([row]);
 assert.equal(r.ok,true);
 assert.equal(r.draft.energy[2].quantity,0);
 assert.equal(r.draft.energy[2].currentCost,0);
});

test('historic stored invoices respect inclusive and exclusive billing date semantics',()=>{
 const invoiceRow=(id,invoice_number,billing_start,billing_end,billing_days)=>({id,invoice_number,billing_start,billing_end,billing_days});
 const compatible=[
   invoiceRow('syn-1','FACT-S1','2026-10-01','2026-11-01',31),
   invoiceRow('syn-2','FACT-S2','2026-11-01','2026-12-01',30)
 ];
 const valid=adapter.validateStoredInvoiceRanges(compatible);
 assert.equal(valid.ok,true);
 assert.equal(valid.days,61);
 assert.equal(valid.from,'2026-10-01');
 assert.equal(valid.continuous,true);
 const overlap=[
   invoiceRow('syn-3','FACT-S3','2026-10-01','2026-10-31',31),
   invoiceRow('syn-4','FACT-S4','2026-10-31','2026-11-29',30)
 ];
 const blocked=adapter.validateStoredInvoiceRanges(overlap);
 assert.equal(blocked.ok,false);
 assert.match(blocked.reason,/solapados/i);
 const oneDay=adapter.validateStoredInvoiceRanges([
   invoiceRow('syn-5','FACT-S5','2026-11-30','2026-11-30',1)
 ]);
 assert.equal(oneDay.ok,true);
 assert.equal(oneDay.days,1);
});
test('historic stored invoices fail closed on duplicate IDs, numbers and incoherent dates',()=>{
 const row=(id,number,start,end,days)=>({id,invoice_number:number,billing_start:start,billing_end:end,billing_days:days});
 const a=row('test-a','SYN-001','2026-09-01','2026-10-01',30);
 for(const invalid of [
  [a,{...a}],
  [a,row('test-b','SYN-001','2026-10-01','2026-11-01',31)],
  [row('test-c','SYN-002','2026-02-31','2026-03-31',28)],
  [row('test-d','SYN-003','2026-11-01','2026-12-01',33)],
  [row('test-e','SYN-004','2026-11-01','2026-10-01',30)]
 ]){
  assert.equal(adapter.validateStoredInvoiceRanges(invalid).ok,false);
 }
});

test('historic invoice breakdown matches documented totals before preload',()=>{
 const invoice={id:'synthetic-inv-1',invoice_number:'SYN-TOT',tariff:'2.0TD',
  consumption_kwh:600,energy_cost_eur:60,power_cost_eur:20};
 const energy=[
  {invoice_id:invoice.id,period:1,consumption_kwh:100,energy_cost_eur:10},
  {invoice_id:invoice.id,period:2,consumption_kwh:200,energy_cost_eur:20},
  {invoice_id:invoice.id,period:3,consumption_kwh:300,energy_cost_eur:30}
 ];
 const power=[
  {invoice_id:invoice.id,period:1,billed_power_eur:5},
  {invoice_id:invoice.id,period:2,billed_power_eur:15}
 ];
 assert.equal(adapter.validateStoredDetailTotals([invoice],energy,power).ok,true);
 const wrongKwh={...invoice,consumption_kwh:650};
 assert.match(adapter.validateStoredDetailTotals([wrongKwh],energy,power).reason,/consumo/);
 const wrongEnergy={...invoice,energy_cost_eur:95};
 assert.match(adapter.validateStoredDetailTotals([wrongEnergy],energy,power).reason,/coste de energía/);
 const wrongPower={...invoice,power_cost_eur:99};
 assert.match(adapter.validateStoredDetailTotals([wrongPower],energy,power).reason,/coste de potencia/);
 const missing=[energy[0],energy[1]];
 assert.equal(adapter.validateStoredDetailTotals([invoice],missing,power).ok,true);
 assert.equal(adapter.validateStoredDetailTotals([invoice],energy.map((x,i)=>i===1?{...x,consumption_kwh:null}:x),power).ok,true);
 assert.equal(adapter.validateStoredDetailTotals([invoice],[...energy,{...energy[0]}],power).ok,true);
 assert.equal(adapter.validateStoredDetailTotals([invoice],energy,power.map(x=>({...x,billed_power_eur:null}))).ok,true);
});

test('historic annual coverage requires a complete continuous measured year',()=>{
 const make=(id,start,end,days)=>({id,invoice_number:'SYN-'+id,billing_start:start,billing_end:end,billing_days:days});
 const year=adapter.validateStoredInvoiceRanges([
   make('annual','2026-01-01','2027-01-01',365)
 ]);
 assert.equal(year.ok,true);
 assert.equal(year.days,365);
 assert.equal(year.continuous,true);
 const leap=adapter.validateStoredInvoiceRanges([
   make('leap','2024-01-01','2025-01-01',366)
 ]);
 assert.equal(leap.ok,true);
 assert.equal(leap.continuous,true);
 const gap=adapter.validateStoredInvoiceRanges([
   make('gap1','2026-01-01','2026-07-01',181),
   make('gap2','2026-07-03','2027-01-03',184)
 ]);
 assert.equal(gap.ok,true);
 assert.equal(gap.days,365);
 assert.equal(gap.continuous,false);
});

// The issuer, not the holder's name, determines the applicable Feníe tariff version.
test('current retailer classification and most recent reviewed PDF issuer',()=>{
 for(const name of ['FENIE ENERGIA','Feníe Energía, S.A.','FENIE'])assert.equal(adapter.retailerKind(name),'renewal');
 for(const name of ['ENDESA ENERGIA','ENERGIA BT'])assert.equal(adapter.retailerKind(name),'capture');
 for(const name of ['',null,'COMERCIALIZADORA PENDIENTE','Por identificar'])assert.equal(adapter.retailerKind(name),null);
 const old=invoice({retailer:'ENDESA ENERGIA'});
 const latest=invoice({invoiceNumber:'PRUEBA-002',billingStart:'2026-11-01',billingEnd:'2026-12-01',billingDays:30,retailer:'FENIE ENERGIA'});
 assert.equal(adapter.aggregate([latest,old]).draft.retailer,'FENIE ENERGIA');
 assert.equal(adapter.aggregate([invoice({company:'FENIE ENERGIA',retailer:'ENDESA ENERGIA'})]).draft.retailer,'ENDESA ENERGIA');
});
