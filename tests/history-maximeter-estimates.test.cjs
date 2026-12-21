'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const max=require('../history-maximeter-estimates');
const history=require('../history-client-export');
const reports=require('../history-pdf-report');
const values=(kw,field,extra={})=>Array.from({length:6},(_,i)=>({period:i+1,[field]:typeof kw==='number'?kw:kw?.[i],...extra}));
const meter=(kw)=>values(kw,'maximeter_kw',{source:'FENIE · tabla maxímetro',reliable:true});
const row=(id,month,kw,extra={})=>{
  const [y,m]=month.split('-').map(Number);
  return {id,supply_id:'s',invoice_number:id,tariff:'3.0TD',validation_status:'valid',reading_status:'unknown',
    billing_start:month+'-01',billing_end:month+'-'+new Date(Date.UTC(y,m,0)).getUTCDate(),
    total_eur:120,energy_cost_eur:60,excess_cost_eur:0,reactive_cost_eur:0,consumption_kwh:300,
    invoice_power_periods:values(40,'contracted_kw'),invoice_maximeters:meter(kw),...extra};
};
const target=row('t','2026-11',40);
const refs=[row('a','2026-08',[10,12,0,9,10,5]),row('b','2026-09',[20,15,0,9,10,11]),row('c','2026-10',[30,18,8,9,10,8])];
test('detects only the complete matching six-period reputable Feníe pattern',()=>{
  assert.equal(max.suspect(target),true);
  assert.equal(max.suspect({...target,invoice_maximeters:meter([40,40,40,40,40,39.99])}),false);
  assert.equal(max.suspect({...target,invoice_maximeters:target.invoice_maximeters.slice(1)}),false);
  assert.equal(max.suspect({...target,invoice_maximeters:values(40,'maximeter_kw',{reliable:true,source:'REPSOL · máxima demandada anual'})}),false);
  assert.equal(max.suspect({...target,tariff:'6.1TD'}),false);
  assert.equal(max.suspect({...target,invoice_power_periods:values(null,'contracted_kw')}),false);
  assert.equal(max.suspect({...target,invoice_maximeters:meter([40.004,40,40,40,40,40])}),true);
});
test('uses only earlier distinct valid months and positive same-period measured readings',()=>{
  const irrelevant=[
    row('sx','2026-07',990,{supply_id:'unrelated'}),
    row('future','2026-12',700),
    row('old','2025-08',200),
    row('other','2026-04',200,{tariff:'6.1TD'}),
    row('estimated','2026-07',110,{reading_status:'estimated'}),
    row('superseded','2026-06',140,{superseded_by:'another'}),
    row('suspect','2026-05',40),
    row('bimonthly','2026-02',999,{billing_end:'2026-03-31'}),
    row('annual','2026-01',999,{invoice_maximeters:values(999,'maximeter_kw',{reliable:true,source:'máximo anual'})}),
    refs[0]
  ];
  const before=JSON.stringify([target,...refs]);
  const e=max.estimate([target,...refs],irrelevant).get('t');
  assert.deepEqual(e[1],{kw:20,months:3});
  assert.deepEqual(e[2],{kw:15,months:3});
  assert.equal(e[3],null);
  assert.deepEqual(e[6],{kw:8,months:3});
  assert.equal(JSON.stringify([target,...refs]),before);
  assert.equal(max.estimate([target],refs).get('t')[1].kw,20);
  assert.equal(max.estimate([target],[...refs,row('overlap','2026-09',19)]).get('t')[1],null);
  assert.equal(max.withoutSuspect([target,refs[0]])[0].invoice_maximeters.length,0);
  assert.equal(max.withoutSuspect([target,refs[0]])[1],refs[0]);
  assert.equal(max.yearBefore('2024-02-29'),'2023-02-28');
});
test('invoice reader adapter recognizes the same pattern without editing its parsed row',()=>{
 const local=(r,cups='ES0000000000000001AA0F')=>{
  const short=d=>d.split('-').reverse().join('/');
  return {sourceFormat:'fenie',readOk:true,balanced:true,tariff:r.tariff,cups,
    period:short(r.billing_start)+' - '+short(r.billing_end),
    contracted:Object.fromEntries(r.invoice_power_periods.map(x=>['P'+x.period,x.contracted_kw])),
    maximeters:{_reliable:true,...Object.fromEntries(r.invoice_maximeters.map(x=>['P'+x.period,x.maximeter_kw]))}};
 };
 const raw=[...refs,target].map(r=>local(r));
 const copy=JSON.stringify(raw),model=raw.map(max.fromInvoiceReader);
 assert.equal(max.estimate(model).get(3)[1].kw,20);
 assert.equal(max.fromInvoiceReader({...raw[0],sourceFormat:'repsol'},'no'),null);
 assert.equal(JSON.stringify(raw),copy);
});
test('PDF separates estimated values and leaves a gap in measured power series',()=>{
 global.IBTHistoryClientExport=history;
 const input={client:{id:'c'},holders:[{id:'h',client_id:'c',legal_name:'Prueba'}],supplies:[{id:'s',holder_id:'h',cups:'SINTETICO'}],
  records:[target],maximeterEvidence:refs,from:'2026-11-01'};
 const [report]=reports.reportData(input);
 assert.equal(report.rows.length,1);
 assert.equal(report.kwh,300);
 assert.equal(report.maximeterEstimates.get('t')[1].kw,20);
 assert.equal(reports.chartRows(report.rows,'power')[0].value,null);
 assert.equal(reports.chartRows(report.rows,'contract')[0].value,40);
 assert.equal(reports.chartRows(refs,'power')[0].value,12);
});
