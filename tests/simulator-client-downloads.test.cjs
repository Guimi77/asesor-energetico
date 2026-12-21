'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const sips=require('../simulator-sips-parser.js'),reports=require('../simulator-client-report.js');
const cups='ES0000000000000000AA';
const source=()=>`Consulta SIPS\nCUPS ${cups}0F\nTarifa 2.0TD\nPotencia Max BIE 99\nConsumo (kWh)\nP1 800\nP2 1200\nP3 4000\nP4 0\nP5 0\nP6 0\nTotal 6000\nLecturas de activa (ultimas 20)\nP1 999999\nP2 999999\nTotal 2999997`;
function annual(){return sips.review({...sips.parse(source()),annualConfirmed:true},{cups,access:'2.0TD'});}
function quote(){const input={access:'2.0TD',offer:'ABF 1P 10',date:'2026-12-14',priceSource:'declared',days:30,newSupply:false,
 power:[{quantity:4,fee:2,currentCost:12},{quantity:4,fee:2,currentCost:3}],energy:[100,200,300].map((q,i)=>({quantity:q,fee:10,currentCost:[20,30,30][i]}))};
 return {input,tariff:{sourceType:'declared',access:input.access,offer:input.offer,asOf:input.date,version:'synthetic-working',power:[.1,.02],energy:[.1,.1,.1],powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH'}};
}
function invoice(){return {validationState:'reviewed',cups,access:'2.0TD',number:'SYNTHETIC-REF',from:'2026-10-01',to:'2026-10-31',days:30,
 power:[{quantity:4,currentCost:12},{quantity:4,currentCost:3}],energy:[100,200,300].map((q,i)=>({quantity:q,currentCost:[20,30,30][i]}))};}
const opts=()=>({quote:quote(),annual:annual(),lastInvoice:invoice(),identity:{cups,name:'Synthetic customer',address:'Synthetic address'},kind:'comparison'});
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} != ${y}`);
test('SIPS summary excludes paginated readings and does not infer a period or contracted power',()=>{
 const p=sips.parse(source());assert.deepEqual(p.energy,[800,1200,4000,0,0,0]);assert.equal(p.total,6000);assert.equal(p.annualConfirmed,false);assert.equal(p.power,undefined);assert.equal(p.from,undefined);
});
test('annual scope is explicit and the year is never deduced from the last reading',()=>{
 const p=sips.parse(source());assert.throws(()=>sips.review(p),/Confirma/);const a=annual();assert.equal(a.period,null);assert.equal(a.coverage,'annual_scope_confirmed_dates_unknown');
});
test('same supply with optional suffix is accepted; a different supply or access is rejected',()=>{
 assert.equal(annual().cups,cups+'0F');assert.throws(()=>sips.review({...sips.parse(source()),annualConfirmed:true},{cups:'ES0000000000000001AA'}),/CUPS/);
 assert.throws(()=>sips.review({...sips.parse(source()),annualConfirmed:true},{access:'3.0TD'}),/tarifa/);
});
test('missing periods, total mismatch and positive inactive periods are rejected',()=>{
 for(const change of [{energy:[800,null,4000]},{total:5999},{energy:[800,1200,4000,1]}])assert.throws(()=>sips.review({...sips.parse(source()),annualConfirmed:true,...change}));
 assert.equal(sips.numeric(''),null);assert.equal(sips.numeric('0'),0);assert.equal(sips.numeric('1.234,50'),1234.5);assert.equal(sips.numeric('12x'),null);
});
test('reviewed coverage requires a real year; unknown dates stay unknown',()=>{
 const p={...sips.parse(source()),annualConfirmed:true};assert.equal(sips.review({...p,from:'2024-01-01',to:'2024-12-31'}).period.days,366);
 assert.throws(()=>sips.review({...p,from:'2026-01-01',to:'2026-09-30'}));assert.throws(()=>sips.review({...p,from:'2026-02-30',to:'2027-02-28'}));
});
test('unknown summary, duplicate rows and mixed identities fail closed',()=>{
 assert.throws(()=>sips.parse('Lecturas de activa\nP1 100\nTotal 100'));
 assert.throws(()=>sips.parse(source().replace('P1 800','P1 800\nP1 800')));
 assert.throws(()=>sips.parse(source()+'\nES0000000000000001AA'));
});
test('annual and last-invoice savings use separate actual quantity bases, not annual divided by twelve',()=>{
 const m=reports.build(opts());near(m.annual.current,922.5);near(m.annual.offered,851.2);near(m.annual.saving,71.3);
 near(m.invoice.current,95);near(m.invoice.offered,66+191.2*30/365);assert.notEqual(m.invoice.saving,m.annual.saving/12);
 assert.equal(m.invoice.days,30);assert.equal(m.invoice.totalKwh,600);assert.equal(m.annual.consumption.total,6000);
});
test('public model includes final offered rates and no internal price/margin/relationship properties',()=>{
 const o=opts();o.quote.input.internalRelationship='ENEMIGO';o.quote.tariff.extraSecret='private';const m=reports.build(o);
 near(m.rates.energy[0].price,.11);near(m.rates.power[0].price,.1+2/365);
 assert.doesNotMatch(JSON.stringify(m),/commission|"fee"|"base"|ENEMIGO|extraSecret|sourceProvenance|private/);
});
test('price-only document requires neither invoice, annual consumption nor power quantities',()=>{
 const o=opts();o.kind='prices';delete o.annual;delete o.lastInvoice;o.quote.input.days=null;
 for(const k of ['power','energy'])o.quote.input[k].forEach(r=>{r.quantity=null;r.currentCost=null;});
 const m=reports.build(o);assert.equal(m.invoice,undefined);assert.equal(m.annual,undefined);assert.doesNotMatch(JSON.stringify(m),/saving|ahorro|current|consumption|commission|"fee"/);
});
test('missing annual evidence permits invoice-only comparison',()=>{const m=reports.build({...opts(),annual:null});assert.equal(m.annual,undefined);near(m.invoice.current,95);near(m.invoice.offered,66+191.2*30/365);assert.match(m.notes.join(' '),/Sin reparto anual/);});
test('incomplete/mismatched evidence blocks savings but not the price-only offer',()=>{
 for(const change of [{annual:{validationState:'pending'}},{lastInvoice:null},{identity:{cups:'ES0000000000000001AA'}}])assert.throws(()=>reports.build({...opts(),...change}));
 const o=opts();o.lastInvoice.energy[1].currentCost=null;assert.throws(()=>reports.build(o));assert.equal(reports.build({...o,kind:'prices'}).kind,'prices');
});
test('no annual current price is invented from a zero-consumption invoice period',()=>{
 const o=opts();o.lastInvoice.energy[1]={quantity:0,currentCost:0};const partial=reports.build(o);assert.equal(partial.annual,undefined);assert.ok(partial.invoice);assert.match(partial.notes.join(' '),/precios actuales/);
 o.annual.energy[1]=0;o.annual.total=4800;assert.ok(reports.build(o));
});
test('negative savings remain a surcharge and longer invoices retain their own duration',()=>{
 const o=opts();o.quote.tariff.energy=[.5,.5,.5];o.lastInvoice.days=61;o.lastInvoice.to='2026-12-01';const m=reports.build(o);
 assert.ok(m.annual.saving<0);assert.ok(m.invoice.saving<0);assert.equal(m.invoice.days,61);assert.ok(m.notes.some(n=>n.includes('sobrecoste')));assert.ok(m.notes.some(n=>n.includes('61')));
});
test('invalid fees, inconsistent single-rate offer and indexed formula cannot be exported as fixed prices',()=>{
 for(const edit of [o=>o.quote.input.energy[0].fee=null,o=>o.quote.input.energy[1].fee=5,o=>o.quote.input.offer='ABI']){const o=opts();edit(o);assert.throws(()=>reports.build({...o,kind:'prices'}));}
});
test('source evidence, invoice amounts and quote remain immutable',()=>{const o=opts(),before=JSON.stringify(o);reports.build(o);assert.equal(JSON.stringify(o),before);});
test('new code does not upload images or write any historical data',()=>{
 for(const file of ['simulator-sips-parser.js','simulator-client-report.js','simulator-client-pdf.js','simulator-documents-ui.js']){
 const text=fs.readFileSync(require('node:path').join(__dirname,'..',file),'utf8');assert.doesNotMatch(text,/localStorage|sessionStorage|\.rpc\(|\.from\(\s*[\x27\x22]|\.upload\(|sendBeacon|XMLHttpRequest/);
 }
});
test('the new modules have exact content-based cache versions',()=>{
 const crypto=require('node:crypto'),path=require('node:path'),index=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 for(const file of ['simulator-sips-parser.js','simulator-client-report.js','simulator-client-pdf.js','simulator-documents-ui.js']){
 const b=fs.readFileSync(path.join(__dirname,'..',file)),h=crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex').slice(0,12);assert.ok(index.includes(file+'?v='+h));
 }
});

test('missing invoice amount is derived from explicit rate without mutating source',()=>{const o=opts();o.lastInvoice.energy[0].currentCost=null;o.lastInvoice.energy[0].currentPrice=.2;const before=JSON.stringify(o);const m=reports.build(o);near(m.invoice.current,95);assert.equal(JSON.stringify(o),before);});

test('client PDF cannot give the catalog price a later expiry; omitted validity follows the catalog',()=>{
 const o={...opts(),kind:'prices'};
 delete o.quote.input.priceSource;
 o.quote.tariff={...o.quote.tariff,sourceType:'catalog',verified:true,active:true,from:'2026-01-01',until:'2026-12-31'};
 assert.throws(()=>reports.build({...o,validUntil:'2027-01-01'}),/vencimiento/);
 assert.equal(reports.build(o).validUntil,'2026-12-31');
 assert.equal(reports.build({...o,validUntil:'2026-12-31'}).validUntil,'2026-12-31');
});

test('projected comparison keeps 366-day annual basis separate from the 30-day invoice',()=>{
 const o=opts();o.annual={...o.annual,days:366};
 const m=reports.build(o);
 assert.equal(m.invoice.days,30);assert.equal(m.annual.days,366);
 near(m.annual.offered,660+191.2*366/365);
});

test('customer documents are not issued using an unapproved above-limit annual consumption',()=>{
 const o=opts();
 o.annual={...o.annual,energy:[10000,10000,10001],total:30001};
 assert.throws(()=>reports.build(o),/autorización/);
 assert.throws(()=>reports.build({...o,kind:'prices'}),/autorización/);
});

test('neutral invoice comparison uses the reviewed invoice, not the annual grid, and exposes no difference',()=>{
 const o={...opts(),kind:'invoice_comparison'};
 o.quote.input.power.forEach(r=>{r.quantity=99;r.currentCost=1000;});
 o.quote.input.energy.forEach(r=>{r.quantity=1000;r.currentCost=900;});
 o.lastInvoice.number='PRIVATE-NUMBER';
 o.lastInvoice.bankAccount='PRIVATE-BANK';
 o.lastInvoice.energy[1]={quantity:0,currentCost:0};
 o.lastInvoice.days=61;o.lastInvoice.to='2026-12-01';
 const m=reports.build(o);
 assert.deepEqual(Object.keys(m.invoice).sort(),['current','days','from','offered','to']);
 assert.equal(m.invoice.from,'2026-10-01');assert.equal(m.invoice.to,'2026-12-01');
 assert.equal(m.invoice.days,61);near(m.invoice.current,65);near(m.invoice.offered,44+191.2*61/365);
 assert.deepEqual(m.detail.power.map(r=>r.quantity),[4,4]);
 assert.deepEqual(m.detail.energy.map(r=>r.quantity),[100,0,300]);
 assert.equal(m.detail.energy[1].currentPrice,null);
 assert.doesNotMatch(JSON.stringify(m),/PRIVATE|ahorro|saving|difference|percent|annual|comisi[oó]n/i);
 assert.deepEqual(m,reports.build({...o,annual:null}));
});

test('neutral invoice comparison rejects missing, mismatched and incomplete invoices without affecting price-only output',()=>{
 const o={...opts(),kind:'invoice_comparison'};
 assert.throws(()=>reports.build({...o,lastInvoice:null}),/factura individual/);
 assert.throws(()=>reports.build({...o,lastInvoice:{...o.lastInvoice,cups:'ES0000000000000001AA'}}),/mismo CUPS y tarifa/);
 assert.throws(()=>reports.build({...o,lastInvoice:{...o.lastInvoice,energy:[]}}),/cantidades e importes completos/);
 assert.equal(reports.build({...o,kind:'prices',lastInvoice:null}).kind,'prices');
 assert.throws(()=>reports.build({...o,annual:{...o.annual,total:30001}}),/autorización/);
});

test('new supply estimate exports annual final prices and cost without an invoice or internal fields',()=>{
 const o=opts(),d=o.quote.input;
 Object.assign(d,{newSupply:true,days:365,consumptionBasis:'annual',annualConsumption:2000,sourceProvenance:{type:'new_supply_estimate',internal:'private'}});
 d.internalRelationship='ENEMIGO';
 d.energy.forEach((r,i)=>r.quantity=[520,560,920][i]);
 const m=reports.build({...o,kind:'alta_estimate'});
 assert.equal(m.kind,'alta_estimate');near(m.estimate.offered,411.2);
 assert.deepEqual(m.detail.energy.map(r=>r.quantity),[520,560,920]);
 assert.doesNotMatch(JSON.stringify(m),/SYNTHETIC-REF|ENEMIGO|private|saving|current|commission|"fee"|sourceProvenance/);
 for(const kind of ['prices','comparison','invoice_comparison'])assert.throws(()=>reports.build({...o,kind}),/orientativo/);
 for(const invalid of [{annualConsumption:1999},{annualConsumption:0},{newSupply:false},{days:30},{sourceProvenance:null}])
   assert.throws(()=>reports.build({...o,quote:{...o.quote,input:{...d,...invalid}},kind:'alta_estimate'}));
});
