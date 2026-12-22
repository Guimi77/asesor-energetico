'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const parser=require('../repsol-parser.js');

// Entirely synthetic identifiers, dates and amounts. No customer PDF or audit data.
function fixture(excess=true){
  const total=excess?'303,01':'283,95',subtotal=excess?'237,35':'222,35';
  const tax=excess?'11,87':'11,12',base=excess?'250,42':'234,67',vat=excess?'52,59':'49,28';
  const pages=[[
    'Tu factura de la luz','DATOS DEL CLIENTE Y DEL PUNTO DE SUMINISTRO',
    'Titular: DEMO REPSOL EMPRESA','CIF/NIF: 00000000T','Direcci\u00f3n de CL DEMO 1','Suministro: 07001 PALMA (BALEARES)',
    'Tipo: Mercado libre N\u00ba Contrato: 6000000001','CUPS: ES0000000000000003AA0F',
    'Comercializadora: Repsol Comercializadora de Electricidad y Gas, S.L.U.',
    'TOTAL FACTURA '+total+' \u20ac','Periodo de Facturaci\u00f3n: del 01.04.2026 al 01.05.2026',
    'RESUMEN FACTURA Consumos hist\u00f3ricos anteriores en kWh','20,000','T\u00e9rmino fijo 111,60 \u20ac',
    ...(excess?['Excesos de potencia 15,00 \u20ac']:[]),'Consumo 110,00 \u20ac','Financiaci\u00f3n Bono Social 0,75 \u20ac',
    'Impuesto El\u00e9ctrico '+tax+' \u20ac','Alquiler de contador 1,20 \u20ac mar-26 abr-26','P1 P2 P3 P4 P5 P6',
    'IVA (21 %) de '+base+' '+vat+' \u20ac Media Real','Estimado','TOTAL '+total+' \u20ac',
    'INFORMACI\u00d3N T\u00c9CNICA','Peaje de transporte y distribuci\u00f3n:3.0TD Segmento de cargos: 2',
    'Potencias Contratadas: P1=20kW; P2=20kW; P3=20kW;','P4=20kW; P5=20kW; P6=20kW',
    'N\u00ba de contador: 300000005','Distribuidora: DISTRIBUIDORA DEMO','Contrato de acceso: 500000000010',
    'Fecha final contrato: 01.06.2027','Fecha y N\u00ba Factura: 15.05.2026 / 60000000008',
    'INFORMACI\u00d3N DE CONSUMO EL\u00c9CTRICO','Periodo1 Periodo2 Periodo3 Periodo4 Periodo5 Periodo6',
    'Activa - Consumo del periodo 100 kWh 200 kWh 0 kWh 0 kWh 0 kWh 300 kWh',
    'Reactiva - Consumo del periodo 10 KVArh 20 KVArh 0 KVArh 0 KVArh 0 KVArh 30 KVArh',
    'Potencia Registrada 24000 W 22000 W 0 W 0 W 0 W 10000 W','INFORMACI\u00d3N AL CLIENTE'
  ],[
    'DETALLE FACTURA','CONCEPTO C\u00c1LCULOS IMPORTES/\u20ac',
    'T\u00e9rmino fijo (P1) 20 kW x 30 d\u00edas x 36,5 \u20ac/kWa\u00f1o 60,00',
    'T\u00e9rmino fijo (P2) 20 kW x 30 d\u00edas x 18,25 \u20ac/kWa\u00f1o 30,00',
    'T\u00e9rmino fijo (P3) 20 kW x 30 d\u00edas x 7,3 \u20ac/kWa\u00f1o 12,00',
    'T\u00e9rmino fijo (P4) 20 kW x 30 d\u00edas x 3,65 \u20ac/kWa\u00f1o 6,00',
    'T\u00e9rmino fijo (P5) 20 kW x 30 d\u00edas x 1,825 \u20ac/kWa\u00f1o 3,00',
    'T\u00e9rmino fijo (P6) 20 kW x 30 d\u00edas x 0,365 \u20ac/kWa\u00f1o 0,60',
    ...(excess?['Excesos de potencia (P1) 4 kW x 0,1 \u20ac/kW d\u00eda x 30 d\u00edas 12,00',
      'Excesos de potencia (P2) 2 kW x 0,05 \u20ac/kW d\u00eda x 30 d\u00edas 3,00']:[]),
    'Consumo (P1) 100 kWh x 0,2 \u20ac/kWh 20,00','Consumo (P2) 200 kWh x 0,3 \u20ac/kWh 60,00',
    'Consumo (P6) 300 kWh x 0,1 \u20ac/kWh 30,00','Financiaci\u00f3n Bono Social 30 d\u00edas x 0,025 \u20ac/d\u00eda 0,75',
    'Subtotal '+subtotal,'Impuesto El\u00e9ctrico '+subtotal+' x 5% '+tax,'Alquiler de contador 1,20',
    'Base Imponible '+base,'IVA (21 %) de '+base+' '+vat,'TOTAL '+total,
    'IMPORTES CORRESPONDIENTES A PEAJES DE TRANSPORTES Y DISTRIBUCI\u00d3N Y CARGOS',
    'POR POTENCIA: 999,00\u20ac','POR ENERG\u00cdA: 888,00\u20ac','Cuota de comercializaci\u00f3n 77,00 \u20ac'
  ]];
  return {pages,text:pages.flat().join('\n')};
}
const parse=d=>parser.parse({...d,text:d.pages.flat().join('\n')},{name:'synthetic-repsol-30td.pdf'});
function replace(d,from,to){let count=0;d.pages=d.pages.map(p=>p.map(l=>{if(l.includes(from)){count++;return l.replace(from,to);}return l;}));assert.ok(count,'mutation must match');}
function remove(d,page,re){const old=d.pages[page].length;d.pages[page]=d.pages[page].filter(l=>!re.test(l));assert.ok(d.pages[page].length<old);}

test('3.0TD isolates the supported layout and preserves six periods, costs and units',()=>{
 const d=fixture(),before=JSON.stringify(d),r=parse(d);
 assert.equal(r.sourceVariant,'legacy-30td');assert.equal(r.readOk,true,r.readMessage);assert.equal(r.balanced,true);
 assert.equal(r.total,303.01);assert.equal(r.accounted,303.01);assert.equal(r.diff,0);assert.equal(r.kwh,600);
 assert.equal(r.energy,110);assert.equal(r.power,111.6);assert.equal(r.excess,15);assert.equal(r.other,1.95);
 assert.deepEqual(Object.keys(r.periods),['P1','P2','P3','P4','P5','P6']);
 assert.deepEqual(r.periods.P6,{consumption:300,cost:30,price:0.1});
 assert.deepEqual(r.periods.P3,{consumption:0,cost:0,price:null});
 assert.equal(r.powerDetail.entries.length,6);assert.equal(r.contracted.P6,20);
 assert.equal(r.powerDetail.entries[0].priceAnnual,36.5);assert.equal(r.powerDetail.entries[0].price,0.1);
 assert.equal(r.powerDetail.entries[0].annualDivisor,365);
 assert.equal(r.maximeters.P1,24);assert.equal(r.maximeters.P6,10);assert.equal(r.maximeters._source,'billing_period_registered_power');
 assert.equal(r.reactivePeriods.P6,30);assert.equal(r.reactive,0);assert.equal(r.reactiveUnit,'kVArh');
 assert.equal(r.excessDetail.entries.length,2);assert.equal(r.excessDetail.status,'billed');
 assert.equal(r.readingStatus,'unknown');assert.equal(r.opportunity,'Sin alertas');
 assert.equal(before,JSON.stringify(d),'must not mutate original extraction');
});
test('3.0TD without a billed excess distinguishes absence from measured power',()=>{
 const r=parse(fixture(false));assert.equal(r.readOk,true,r.readMessage);assert.equal(r.total,283.95);
 assert.equal(r.excess,0);assert.equal(r.excessDetail.status,'not_billed');assert.deepEqual(r.excessDetail.entries,[]);
 assert.equal(r.maximeters.P1,24);
});
test('3.0TD supports other active periods without assuming a season',()=>{
 const d=fixture();replace(d,'100 kWh 200 kWh 0 kWh 0 kWh 0 kWh 300 kWh','0 kWh 0 kWh 100 kWh 200 kWh 0 kWh 300 kWh');
 replace(d,'Consumo (P1)','Consumo (P3)');replace(d,'Consumo (P2)','Consumo (P4)');
 const r=parse(d);assert.equal(r.readOk,true,r.readMessage);assert.equal(r.periods.P4.consumption,200);assert.equal(r.periods.P1.price,null);
});
test('CUPS with 20 or 22 characters is accepted without changing the source',()=>{
 const d=fixture();replace(d,'ES0000000000000003AA0F','ES0000000000000003AA');
 const r=parse(d);assert.equal(r.readOk,true,r.readMessage);assert.equal(r.cups,'ES0000000000000003AA');
});
const invalid={
 'missing active P6':d=>replace(d,'0 kWh 300 kWh','0 kWh'),
 'missing explicit zero':d=>replace(d,'0 kWh 0 kWh 0 kWh','0 kWh 0 kWh'),
 'wrong consumption':d=>replace(d,'Activa - Consumo del periodo 100','Activa - Consumo del periodo 101'),
 'negative consumption':d=>replace(d,'Activa - Consumo del periodo 100','Activa - Consumo del periodo -100'),
 'misordered columns':d=>replace(d,'Periodo1 Periodo2','Periodo2 Periodo1'),
 'missing billed energy':d=>remove(d,1,/^Consumo \(P6\)/),
 'duplicate energy period':d=>d.pages[1].splice(2,0,'Consumo (P1) 100 kWh x 0,2 \u20ac/kWh 20,00'),
 'wrong energy unit price':d=>replace(d,'200 kWh x 0,3','200 kWh x 0,4'),
 'missing contracted P6':d=>replace(d,'; P6=20kW',''),
 'contradictory contracted P6':d=>replace(d,'P6=20kW','P6=21kW'),
 'missing power detail':d=>remove(d,1,/^T\u00e9rmino fijo \(P6\)/),
 'duplicate power period':d=>replace(d,'T\u00e9rmino fijo (P6)','T\u00e9rmino fijo (P5)'),
 'wrong annual power unit price':d=>replace(d,'x 36,5 \u20ac/kWa\u00f1o','x 46,5 \u20ac/kWa\u00f1o'),
 'wrong billed days':d=>replace(d,'x 30 d\u00edas x 36,5','x 31 d\u00edas x 36,5'),
 'missing excess detail':d=>remove(d,1,/^Excesos de potencia/),
 'wrong excess rate':d=>replace(d,'4 kW x 0,1','4 kW x 0,2'),
 'duplicate excess period':d=>replace(d,'Excesos de potencia (P2)','Excesos de potencia (P1)'),
 'missing summary excess':d=>remove(d,0,/^Excesos de potencia/),
 'missing rental':d=>remove(d,0,/^Alquiler de contador/),
 'inconsistent detail rental':d=>{d.pages[1]=d.pages[1].map(l=>l==='Alquiler de contador 1,20'?'Alquiler de contador 2,20':l);},
 'wrong subtotal':d=>replace(d,'Subtotal 237,35','Subtotal 238,35'),
 'wrong tax rate':d=>replace(d,'x 5%','x 6%'),
 'wrong VAT rate':d=>replace(d,'IVA (21 %)','IVA (22 %)'),
 'missing registered power':d=>remove(d,0,/^Potencia Registrada/),
 'missing reactive measurement':d=>remove(d,0,/^Reactiva -/),
 'unknown offsetting concepts':d=>d.pages[1].splice(2,0,'Servicio no soportado 5,00','Descuento no soportado -5,00'),
 'unknown summary concepts':d=>d.pages[0].splice(d.pages[0].indexOf('Consumo 110,00 \u20ac'),0,'Servicio no soportado 5,00 \u20ac','Abono no soportado -5,00 \u20ac'),
 'invalid date':d=>replace(d,'01.04.2026','31.02.2026'),
 'unsupported tariff':d=>replace(d,'3.0TD','6.1TD'),
 'missing detail boundary':d=>remove(d,1,/^IMPORTES CORRESPONDIENTES/),
 'two invoices in one extraction':d=>d.pages.push(...fixture().pages)
};
for(const [name,mutate] of Object.entries(invalid))test('fail closed: '+name,()=>{
 const d=fixture();mutate(d);const r=parse(d);assert.ok(r);assert.equal(r.readOk,false,r.readMessage);
});
test('missing values remain null instead of becoming valid measured zeros',()=>{
 const d=fixture();replace(d,'0 kWh 300 kWh','0 kWh');const r=parse(d);
 assert.equal(r.periods.P6.consumption,null);assert.equal(r.readOk,false);
});
test('portable browser export requires neither DOM nor persistence',()=>{
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(require.resolve('../repsol-parser.js'),'utf8'),ctx);
 const r=ctx.IBTRepsolParser.parse(fixture(),{name:'synthetic.pdf'});assert.equal(r.readOk,true,r.readMessage);
});
module.exports={fixture};

test('history adapter preserves excess/reactive detail, period scope and parser revision',()=>{
 const source=fs.readFileSync(require.resolve('../xtra-history.js'),'utf8');
 const start=source.indexOf('function extractRepsol(d,file){'),end=source.indexOf('function extractNaturgy(',start);
 assert.ok(start>=0);
 const block=source.slice(start,end<0?undefined:end);
 const context=vm.createContext({window:{IBTRepsolParser:parser},norm:v=>String(v??'').trim(),
   parsePeriod:()=>({start:'2026-04-01',end:'2026-05-01',days:30}),COMPLETENESS_VERSION:'test',
   status:(v,p=true)=>v!==''&&v!=null?'extracted':p?'unreliable':'not_present'});
 vm.runInContext(block,context);
 const r=context.extractRepsol(fixture(),{name:'synthetic.pdf'});
 assert.equal(r.energyPeriods.length,6);assert.equal(r.powerPeriods.length,6);assert.equal(r.excessPeriods.length,2);
 assert.equal(r.reactivePeriods.length,6);assert.equal(r.excessPeriods[0].excess_kw,4);
 assert.equal(r.excessPeriods[0].unit_price,3);assert.equal(r.excessPeriods[0].unit_price_eur_kw_day,0.1);assert.equal(r.excessPeriods[0].amount_eur,12);
 assert.equal(r.maximeterRows[0].source,'REPSOL \u00b7 potencia registrada del periodo');
 assert.equal(r.powerReliable,true);assert.equal(r.assessment,'complete');assert.equal(r.parserVersion,parser.revision);
 const invalid=fixture();remove(invalid,1,/^Excesos de potencia/);
 const rejected=context.extractRepsol(invalid,{name:'synthetic-invalid.pdf'});
 assert.equal(rejected.powerReliable,false);assert.equal(rejected.assessment,'needs_review');
});
