'use strict';
const assert=require('node:assert/strict');
const history=require('../history-client-export.js');
global.IBTHistoryClientExport=history;
const reports=require('../history-pdf-report.js');
const client={id:'c1',name:'Empresa de prueba'};
const holder={id:'h1',client_id:'c1',legal_name:'Titular sintético'};
const supply={id:'s1',holder_id:'h1',cups:'ES0000000000000000AA',address:'Dirección ficticia'};
function invoice(id,from,to,patch={}){
 return {id,supply_id:'s1',invoice_number:id,billing_start:from,billing_end:to,
 validation_status:'valid',consumption_kwh:100,total_eur:30,energy_cost_eur:20,
 excess_cost_eur:0,reactive_cost_eur:0,tariff:'3.0TD',...patch};
}
const input={client,holders:[holder],supplies:[supply],records:[
 invoice('a','2025-10-01','2025-10-31'),
 invoice('b','2026-05-01','2026-05-31',{excess_cost_eur:12}),
 invoice('c','2026-06-01','2026-06-30',{reactive_cost_eur:3}),
 invoice('d','2026-07-01','2026-07-31',{reactive_cost_eur:7}),
 invoice('e','2026-08-01','2026-08-31'),
 invoice('f','2026-09-01','2026-09-30'),
 invoice('g','2026-10-01','2026-10-31')
]};
const now=new Date('2026-12-02T00:00:00Z');
assert.equal(reports.startOfWindow('2026-10-31'),'2025-11-01');
assert.equal(reports.coverageCheck(input.records,now).ok,true);
const result=reports.reportData(input,{now});
assert.equal(result.length,1);
assert.equal(result[0].rows.length,6,'Exclude invoice outside 12-month window');
assert.equal(result[0].kwh,600);
assert.equal(result[0].total,180);
assert.equal(result[0].excess,12);
assert.equal(result[0].reactive,10);
assert.equal(result[0].alerts.length,2);
assert.equal(reports.chartRows(result[0].rows,'excess').length,6);
assert.equal(reports.coverageCheck(input.records.slice(0,5),now).ok,false,'Stale history is blocked');
assert.equal(reports.coverageCheck(input.records.filter(r=>r.id!=='e'),now).ok,false,'Gap is blocked');
const missing={...input,records:input.records.map(r=>r.id==='g'?{...r,reactive_cost_eur:null}:r)};
assert.equal(reports.reportData(missing,{now})[0].reactive,null,'Missing costs must not become zero');
assert.throws(()=>reports.reportData({...input,records:[invoice('bad','2026-10-01','2026-10-31',{validation_status:'pending'})]},{now}),/validaci/);
console.log('PDF report model tests: OK');

(async()=>{
  const existingDocument=global.document;
  const scripts=[];
  global.document={
    createElement:()=>({}),
    head:{appendChild(script){
      scripts.push(script.src);
      if(scripts.length===1){script.onerror();return;}
      global.jspdf={jsPDF:function MockPdf(){}};
      script.onload();
    }}
  };
  delete global.jspdf;
  try{
    const ctor=await reports.ensurePdfLibrary();
    assert.equal(typeof ctor,'function');
    assert.equal(scripts.length,2,'Retry after first CDN failure');
    assert.ok(scripts[0].includes('jsdelivr'));
    assert.ok(scripts[1].includes('unpkg'));
    assert.equal(await reports.ensurePdfLibrary(),ctor,'Reuse loaded constructor');
    assert.equal(scripts.length,2,'Do not reload a healthy library');
    console.log('PDF library fallback tests: OK');
  }finally{if(existingDocument===undefined)delete global.document;else global.document=existingDocument;delete global.jspdf;}
})().catch(error=>{console.error(error);process.exitCode=1;});
