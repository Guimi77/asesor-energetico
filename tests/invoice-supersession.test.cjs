'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=require('../invoice-supersession.js');

function invoice(number,issueDate,total=1995.14){
  return {
    invoiceNumber:number,
    issueDate,
    cups:'ES0000000000000008AA0F',
    period:'18/06/2026 - 30/06/2026 (13 días)',
    tariff:'3.0TD',
    kwh:11048,
    total,
    readOk:true,
    balanced:true,
    periods:{
      P1:{consumption:0},P2:{consumption:0},P3:{consumption:4420},
      P4:{consumption:2931},P5:{consumption:0},P6:{consumption:3697},
    }
  };
}

test('XTRA FENIE refacturation keeps only the later invoice active',()=>{
  const old=invoice('2026070411734','2026-07-04',2043.91);
  const newer=invoice('2026073102923','2026-07-31',1995.14);
  const result=api.reconcile([old,newer]);
  assert.equal(result.active.length,1);
  assert.equal(result.active[0].invoiceNumber,'2026073102923');
  assert.equal(old.superseded,true);
  assert.equal(old.supersededBy,'2026073102923');
  assert.equal(result.active.reduce((s,r)=>s+r.kwh,0),11048);
  assert.equal(result.active.reduce((s,r)=>s+r.total,0),1995.14);
});

test('zero-consumption periods omitted by one PDF are equivalent only when known periods still sum to invoice total',()=>{
  const old=invoice('2026070411734','2026-07-04',2043.91);
  const newer=invoice('2026073102923','2026-07-31',1995.14);
  delete newer.periods.P5;
  assert.deepEqual(api.canonicalProfile(newer),[[1,0],[2,0],[3,4420],[4,2931],[5,0],[6,3697]]);
  assert.equal(api.samePhysicalPeriod(old,newer),true);
  const result=api.reconcile([old,newer]);
  assert.equal(result.active.length,1);
  assert.equal(result.active[0].invoiceNumber,'2026073102923');
  assert.equal(old.superseded,true);
});

test('a genuinely missing non-zero period is never guessed as zero',()=>{
  const a=invoice('2026070411734','2026-07-04');
  const b=invoice('2026073102923','2026-07-31');
  delete b.periods.P6;
  assert.equal(api.canonicalProfile(b),null);
  assert.equal(api.samePhysicalPeriod(a,b),false);
  assert.equal(api.reconcile([a,b]).active.length,2);
});

test('invoice date can be recovered from a FENIE numeric invoice number',()=>{
  const row=invoice('2026073102923','');
  assert.equal(api.invoiceDate(row),'2026-07-31');
});

test('FENIE supersession does not require changing the locked parser to expose issueDate',()=>{
  const old=invoice('2026070411734','',2043.91);
  const newer=invoice('2026073102923','',1995.14);
  const result=api.reconcile([old,newer]);
  assert.equal(result.active.length,1);
  assert.equal(result.active[0].invoiceNumber,'2026073102923');
  assert.equal(old.superseded,true);
});

test('same period with different total consumption is never auto-superseded',()=>{
  const a=invoice('2026070411734','2026-07-04');
  const b=invoice('2026073102923','2026-07-31');
  b.kwh=11049;
  assert.equal(api.reconcile([a,b]).active.length,2);
  assert.equal(a.superseded,undefined);
});

test('same period and kWh with a different P1-P6 profile is not treated as the same physical billing',()=>{
  const a=invoice('2026070411734','2026-07-04');
  const b=invoice('2026073102923','2026-07-31');
  b.periods.P3.consumption=4421;
  b.periods.P6.consumption=3696;
  assert.equal(api.samePhysicalPeriod(a,b),false);
  assert.equal(api.reconcile([a,b]).active.length,2);
});

test('an invalid replacement cannot displace a valid invoice',()=>{
  const a=invoice('2026070411734','2026-07-04');
  const b=invoice('2026073102923','2026-07-31');
  b.readOk=false;
  assert.equal(api.reconcile([a,b]).active.length,2);
  assert.equal(a.superseded,undefined);
});

test('ambiguous recency warns but never silently discards either invoice',()=>{
  const a=invoice('A-100','');
  const b=invoice('B-100','');
  const result=api.reconcile([a,b]);
  assert.equal(result.active.length,2);
  assert.equal(a.possibleSupersession,true);
  assert.equal(b.possibleSupersession,true);
  assert.equal(result.ambiguous,2);
});

test('one known issue date and one unknown date is still ambiguous',()=>{
  const dated=invoice('A-100','2026-07-31');
  const unknown=invoice('B-100','');
  const result=api.reconcile([dated,unknown]);
  assert.equal(result.active.length,2);
  assert.equal(dated.possibleSupersession,true);
  assert.equal(unknown.possibleSupersession,true);
  assert.equal(result.ambiguous,2);
});

const importExample=(extra={})=>({
  invoiceNumber:'SYNTH-42',sourceFormat:'fenie',cups:'ES0000000000000001AA',
  period:'01/11/2026 - 30/11/2026 (30 días)',readOk:true,balanced:true,
  kwh:100,energy:12,power:4,excess:0,reactive:0,total:18,...extra
});
test('la carga conserva números de factura repetidos de suministros y comercializadoras distintos',()=>{
  const rows=[];
  const base=importExample(), second=importExample({cups:'ES0000000000000002AA'});
  const third=importExample({sourceFormat:'sea'});
  for(const row of [base,second,third,importExample()])api.addImportRow(rows,row);
  assert.deepEqual(rows,[base,second,third]);
});
test('una lectura válida puede sustituir una lectura fallida de la misma factura, no al revés',()=>{
  const rows=[];
  const failed=importExample({readOk:false,total:null}), good=importExample();
  api.addImportRow(rows,failed); api.addImportRow(rows,good); api.addImportRow(rows,failed);
  assert.deepEqual(rows,[good]);
});
test('el histórico identifica la factura concreta sin depender del idioma ni del primero en la tabla',()=>{
  const first=importExample({invoiceNumber:'SYNTH-41',kwh:123});
  const correction=importExample({kwh:137});
  const history=importExample({sourceFormat:undefined,retailer:'FENÍE ENERGÍA S.A.',period:{start:'2026-11-01',end:'2026-11-30'}});
  const result=api.historySnapshot([first,correction],history,correction);
  assert.equal(result.matched,true);assert.equal(result.readOk,true);assert.equal(result.kwh,137);
  assert.equal(api.historySnapshot([first,correction],history,first).matched,false);
  assert.equal(api.historySnapshot([first,correction],{...history,retailer:'SEA'},correction).matched,false);
});
test('el histórico bloquea una lectura sustituida, ambigua o incompatible con la copia de referencia',()=>{
  const base=importExample();
  for(const extra of [{superseded:true},{possibleSupersession:true}]){
    const row=importExample(extra);
    assert.equal(api.historySnapshot([row],base,row).blocked,true);
  }
  assert.equal(api.historySnapshot([base],base,importExample({kwh:99})).blocked,true);
});
test('los indicadores suman únicamente lecturas válidas sin confundir ausencias con ceros',()=>{
  const valid=importExample({kwh:0,total:'12.50'}), noAmount=importExample({kwh:null,total:'  '});
  const error=importExample({readOk:false,kwh:200,total:50}), mismatch=importExample({balanced:false});
  assert.deepEqual(api.validatedTotals([valid,noAmount,error,mismatch,importExample({possibleSupersession:true})]),{kwh:0,total:12.5});
  assert.deepEqual(api.validatedTotals([noAmount,error]),{kwh:null,total:null});
});
