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
 invoice('b','2025-11-01','2025-11-30',{excess_cost_eur:12}),
 invoice('c','2026-09-01','2026-09-06',{reactive_cost_eur:3}),
 invoice('d','2026-09-07','2026-09-30',{reactive_cost_eur:7}),
 invoice('e','2026-10-01','2026-10-31')
]};
assert.equal(reports.startOfWindow('2026-10-31'),'2025-11-01');
const result=reports.reportData(input);
assert.equal(result.length,1);
assert.equal(result[0].rows.length,4,'Exclude invoice outside 12-month window');
assert.equal(result[0].kwh,400);
assert.equal(result[0].total,120);
assert.equal(result[0].excess,12);
assert.equal(result[0].reactive,10);
assert.equal(result[0].alerts.length,2);
assert.equal(reports.chartRows(result[0].rows,'excess').length,4);
const missing={...input,records:[invoice('m','2026-10-01','2026-10-31',{reactive_cost_eur:null})]};
assert.equal(reports.reportData(missing)[0].reactive,null,'Missing costs must not become zero');
assert.throws(()=>reports.reportData({...input,records:[invoice('bad','2026-10-01','2026-10-31',{validation_status:'pending'})]}),/validaci/);
console.log('PDF report model tests: OK');
