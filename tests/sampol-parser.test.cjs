'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const parser=require('../sampol-parser.js');
const fixture=require('./fixtures/sampol-20td-synthetic.json');
const data=()=>structuredClone(fixture);
const text=d=>d.pages.flat().join('\n');
const replace=(before,after)=>text(data()).replace(before,after);
const fail=(input,code)=>{
  const row=parser.parse(input);
  assert(row,'Recognised incomplete invoices must return diagnostics');
  assert.equal(row.readOk,false);
  if(code)assert(row.issues.some(i=>i.code===code),JSON.stringify(row.issues.map(i=>i.code)));
  return row;
};

test('synthetic fixture uses invented identifiers and hand-checked financial expectations',()=>{
  assert.equal(fixture.synthetic,true);
  // Check decoded fixture text too; JSON escapes must not hide identifiers.
  assert.deepEqual(require('../tools/scan-test-pii.js').scanText(text(fixture)),[]);
  const r=parser.parse(data(),{name:'synthetic-sampol.pdf'},{parserVersion:'test'});
  assert.equal(r.readOk,true,JSON.stringify(r.issues));
  assert.equal(r.balanced,true);
  assert.equal(r.invoiceNumber,'TEST2025001');
  assert.equal(r.company,'EMPRESA SINTETICA DE PRUEBA SL');
  assert.equal(r.taxId,'B00000000');
  assert.equal(r.cups,'ES0000000000000001AA');
  assert.equal(r.contract,'600000001');
  assert.equal(r.accessContract,'600000002');
  assert.equal(r.meterNumber,'300000001');
  assert.equal(r.supplyCity,'Localidad Ficticia');
  assert.equal(r.supplyProvince,'Provincia Ficticia');
  assert.equal(r.billingStart,'2025-04-01');
  assert.equal(r.billingEnd,'2025-05-01');
  assert.equal(r.billingDays,30);
  assert.equal(r.kwh,270);
  assert.equal(r.energy,43.2);
  assert.equal(r.power,17.52);
  assert.equal(r.social,.9);
  assert.equal(r.rental,3);
  assert.equal(r.tax,3.15);
  assert.equal(r.vat,14.23);
  assert.equal(r.total,82);
  assert.equal(r.accounted,82);
  assert.equal(r.diff,0);
  assert.equal(r.other,3.9);
  assert.equal(r.parserVersion,'test');
  assert.equal(r.sourceFormat,'sampol');
  assert.equal(r.parserRevision,parser.revision);
  assert.equal(r.provenance.energy.page,2);
  assert.equal(r.provenance.cups.page,1);
  assert.deepEqual(r.periods,{P1:{consumption:83,price:.16,cost:13.28},P2:{consumption:64,price:.16,cost:10.24},P3:{consumption:123,price:.16,cost:19.68}});
  assert.deepEqual(r.contracted,{P1:4,P2:4.6});
});

test('included tolls are retained as evidence, never billed twice',()=>{
  const r=parser.parse(data());
  assert.equal(r.regulatedBreakdown.entries.length,5);
  assert(r.regulatedBreakdown.entries.every(e=>e.included));
  assert.equal(r.validation.includedBreakdown,true);
  assert.equal(r.energy,43.2);assert.equal(r.power,17.52);assert.equal(r.total,82);
});

test('monthly and annual maxima remain separate and missing is not zero',()=>{
  const r=parser.parse(data());
  assert.equal(r.maximeters.P1,1.5);assert.equal(r.maximeters.P2,2.1);
  assert.deepEqual(r.maximeters._annualMax,{P1:2.6,P2:3.8});
  const missing=parser.parse(text(data()).replace(/^Max.*\n?/m,''));
  assert.equal(missing.readOk,true);assert.equal(missing.maximeters.P1,undefined);
  assert.equal(missing.maximeters._reliable,undefined);
  assert(missing.issues.some(i=>i.code==='missing_maximeters'));
});

test('reactive meter readings are not reactive charges; absent monetary fields remain null',()=>{
  const r=parser.parse(data());
  assert.deepEqual(r.readings.reactive.consumption,[1,2,3,0,0,0]);
  for(const field of ['reactive','excess','compensation','discounts','serviceTotal'])assert.equal(r[field],null,field);
});

test('recipient spelling does not overwrite contractual holder',()=>{
  const r=parser.parse(data());
  assert.equal(r.recipient,'EMPRESA SINTETICA DE PRUEBAS S.L.');
  assert.equal(r.company,'EMPRESA SINTETICA DE PRUEBA SL');
  assert(r.issues.some(i=>i.code==='recipient_holder_difference'&&i.severity==='warning'));
});

test('20 and 22 character CUPS are supported without inventing suffixes',()=>{
  const short=parser.parse(data());
  const long=parser.parse(replace('ES0000000000000001AA','ES0000000000000001AA0F'));
  assert.equal(short.readOk,true);assert.equal(short.cups.length,20);
  assert.equal(long.readOk,true);assert.equal(long.cups.length,22);
  assert.equal(long.cups,'ES0000000000000001AA0F');
});

test('another retailer with SAMPOL only as distributor is not claimed',()=>{
  const t=text(data()).replaceAll('SAMPOL INGENIERIA Y OBRAS, S.A.','OTRA COMERCIALIZADORA S.A.');
  assert.equal(parser.detect(t),false);assert.equal(parser.parse(t),null);
});

test('unsupported 3.0TD and unknown templates are not claimed',()=>{
  for(const input of [replace('2.0TD','3.0TD'),'SAMPOL INGENIERIA Y OBRAS, S.A. 2.0TD','',null,{}]){
    assert.equal(parser.detect(input),false);assert.equal(parser.parse(input),null);
  }
});

test('recognized but truncated detail does not become a valid invoice',()=>{
  const d=data();d.pages[1]=d.pages[1].slice(0,7);fail(d,'missing_detail');
});

test('missing P3 energy, duplicated P1, and changed line prices fail closed',()=>{
  const d=data(),row=d.pages[1].find(s=>s.startsWith('P3 123,000 kWh * 0,160000'));
  fail(text(d).replace(row,''),'energy_mismatch');
  const p1=d.pages[1].find(s=>s.startsWith('P1 83,000 kWh * 0,160000'));
  fail(text(d).replace(p1,p1+'\n'+p1),'energy_mismatch');
  fail(text(d).replace(p1,p1.replace('0,160000','0,260000')),'energy_mismatch');
});

test('power formulas and contracted quantities must reconcile',()=>{
  fail(replace('P1: 4,000 kW','P1: 5,000 kW'),'contracted_mismatch');
  fail(replace('P1 4,000 kW * 0,100000','P1 4,000 kW * 0,200000'),'power_mismatch');
});

test('summary and detail disagreement is not silently resolved',()=>{
  fail(replace('Potencia contratada 17,52','Potencia contratada 18,52'),'summary_mismatch');
  fail(replace('IMPORTE FACTURA: 82,00','IMPORTE FACTURA: 83,00'),'header_total_mismatch');
});

test('missing tax, rental or social charge is not converted into zero',()=>{
  const d=data();
  for(const [re,field] of [[/^Impuesto de Electricidad.*$/m,'tax'],[/^30 d.*$/m,'rental'],[/^Bono Social.*: 0,90.*$/m,'social']]){
    const r=fail(text(d).replace(re,''));assert.equal(r[field],null,field);assert.equal(r.accounted,null);
  }
});

test('tax bases and rates are read from the invoice, not current legal assumptions',()=>{
  const r=parser.parse(data());assert.equal(r.validation.taxBase,61.62);assert.equal(r.validation.vatBase,67.77);
  fail(replace('s/61,62','s/60,62'),'tax_mismatch');
  fail(replace('IVA: (21%','IVA: (10%'),'vat_mismatch');
});

test('unknown monetary lines are not hidden in other, even with zero net amount',()=>{
  const r=fail(replace('Alquiler de contador','Servicio desconocido 2,00 \u20ac\nDescuento desconocido -2,00 \u20ac\nAlquiler de contador'),'unknown_detail_line');
  assert.equal(r.other,3.9);assert.equal(r.balanced,true);assert.equal(r.readOk,false);
});

test('missing or inconsistent included breakdown is rejected',()=>{
  fail(replace('0,030000 \u20ac/kWh + 0,040000','0,130000 \u20ac/kWh + 0,040000'),'included_breakdown_mismatch');
  fail(text(data()).replace(/^P3 123,000 kWh \* \(.*$/m,''),'included_breakdown_mismatch');
});

test('impossible dates, reversed periods and different billed days fail',()=>{
  fail(replace('Emitida: 08/05/2025','Emitida: 31/04/2025'),'invalid_issue_date');
  fail(replace('Periodo consumo: 01/04/2025 - 01/05/2025','Periodo consumo: 01/05/2025 - 01/04/2025'),'invalid_period');
  fail(replace('(30) d','(29) d'),'power_mismatch');
  fail(replace('30 d\u00edas * 0,100000','29 d\u00edas * 0,100000'),'rental_mismatch');
});

test('active readings reconcile with differences, dates and billed consumption',()=>{
  fail(replace('10.083,000','10.084,000'),'readings_mismatch');
  fail(replace('Cons. kWh 83,000','Cons. kWh 84,000'),'readings_mismatch');
  fail(replace('ha sido 270,000','ha sido 271,000'),'consumption_mismatch');
});

test('reactive reading mismatches remain visible without inventing a charge',()=>{
  const r=fail(replace('REAL 11,000 22,000','REAL 12,000 22,000'),'reactive_readings_mismatch');
  assert.equal(r.reactive,null);
});

test('estimated readings cannot be labelled actual',()=>{
  const r=parser.parse(text(data()).replaceAll(' REAL ',' ESTIMADA '));
  assert.equal(r.readOk,true);assert.equal(r.readingStatus,'estimated');
});

test('a zero monthly maximum remains an explicit zero and invalid max dates are rejected',()=>{
  const t=replace('1,500 2,100','0,000 2,100');
  assert.equal(parser.parse(t).maximeters.P1,0);
  fail(replace('Max\u00edmetro (kW) 01/05/2025','Max\u00edmetro (kW) 01/06/2025'),'maximeter_mismatch');
});

test('multiple invoices or supplies cannot masquerade as one',()=>{
  fail(text(data())+'\nDatos de su factura','ambiguous_section');
  fail(text(data())+'\nCUPS: ES0000000000000002AA','ambiguous_section');
});

test('rectifications and self-consumption variants fail closed',()=>{
  fail(text(data())+'\nFactura rectificativa','unsupported_variant');
  fail(text(data())+'\nCompensaci\u00f3n de excedentes','unsupported_variant');
});

test('spaces and NBSP do not alter amounts; parser is deterministic and does not mutate input',()=>{
  const d=data(),before=JSON.stringify(d),r=parser.parse(d);
  assert.deepEqual(parser.parse(d),r);assert.equal(JSON.stringify(d),before);
  const alternate=text(d).replaceAll(' ','\u00a0  ');
  assert.equal(parser.parse(alternate).readOk,true);
  assert.equal(parser.parse({text:text(d)}).total,82);
});

test('Spanish decimal parser preserves signs and rejects malformed or missing numbers',()=>{
  const n=parser._test.number;
  assert.equal(n('1.234,567'),1234.567);assert.equal(n('-1,25'),-1.25);
  for(const v of ['',null,undefined,'garbage','12.34','1,2,3'])assert.equal(n(v),null);
  assert.equal(n('0,000'),0);
});

test('browser UMD export works without DOM, storage, network or Node globals',()=>{
  const sandbox={};vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../sampol-parser.js'),'utf8'),sandbox);
  assert(sandbox.IBTSampolParser);assert.equal(sandbox.IBTSampolParser.parse(text(data())).total,82);
  assert.equal(sandbox.IBTSampolParser.parse(text(data())).readOk,true);
});

test('unknown summary lines and incomplete reactive tables also fail closed',()=>{
  fail(replace('Datos del contrato','Servicio nuevo 0,00 \u20ac\nDatos del contrato'),'unknown_summary_line');
  const d=data();d.pages[1]=d.pages[1].filter(s=>!/^01\/05\/2025 REAL 11,000/.test(s));
  fail(d,'reactive_readings_mismatch');
});

test('duplicate monthly maxima are not silently selected',()=>{
  const d=data(),line=d.pages[1].find(s=>s.startsWith('Max'));
  d.pages[1].push(line);fail(d,'duplicate_maximeters');
});

test('explicit zero consumption remains an actual reading, not an absent one',()=>{
  const d=data();
  d.pages=d.pages.map(page=>page.map(s=>{
    s=s.replaceAll('43,20','0,00').replaceAll('82,00','27,06').replaceAll('3,15','0,94')
      .replaceAll('14,23','4,70').replaceAll('61,62','18,42').replaceAll('67,77','22,36')
      .replace('ha sido 270,000','ha sido 0,000');
    if(/^P[123] .*kWh/.test(s))s=s.replace(/^(P[123]) \d+,000/,'$1 0,000').replace(/[\d,]+ \u20ac$/,'0,00 \u20ac');
    if(/^01\/05\/2025 REAL 10\.083/.test(s))s=s.replace('10.083,000','10.000,000').replace('20.064,000','20.000,000').replace('30.123,000','30.000,000');
    if(/^Cons\. kWh /.test(s))s='Cons. kWh 0,000 0,000 0,000 0,000 0,000 0,000';
    return s;
  }));
  const r=parser.parse(d);assert.equal(r.readOk,true,JSON.stringify(r.issues));
  assert.equal(r.kwh,0);assert.equal(r.readingStatus,'actual');assert.equal(r.energy,0);
  assert.equal(r.avg,null);assert.equal(r.total,27.06);
});

test('a recognised rotated legal footer can occur inside the detail without changing amounts',()=>{
  const footer='SAMPOL INGENIERIA Y OBRAS, S.A. A00000000. Domicilio editorial ficticio. Sociedad inscrita en el Registro Mercantil de prueba.';
  const input=replace('Desglose de su factura','Desglose de su factura\n'+footer);
  assert.equal(parser.parse(input).readOk,true);assert.equal(parser.parse(input).total,82);
  fail(input.replace(footer,footer+' Servicio 1,00 \u20ac'),'unknown_detail_line');
});

test('valid month-end and leap dates remain exact calendar dates',()=>{
  assert.equal(parser._test.iso('31/01/2025'),'2025-01-31');
  assert.equal(parser._test.iso('29/02/2024'),'2024-02-29');
  assert.equal(parser._test.iso('29/02/2025'),'');
  assert.equal(parser._test.iso('31/04/2025'),'');
  assert.equal(parser._test.iso('31/12/2025'),'2025-12-31');
});
