'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {acceptedFile}=require('./helpers/regression-baseline.cjs');
const ui=fs.readFileSync('history-ui.js','utf8');
const ctx={Map,Set,Number,Math,JSON,String,CHART_MIN_COVERAGE_RATIO:0.8,n:v=>Number(v)||0,monthKey:v=>String(v||'').slice(0,7),monthLabel:v=>v,qty:(v,d)=>Number(v).toLocaleString('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d}),money:v=>Number(v).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2}),esc:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot',"'":'&#39;'}[c]))};
vm.createContext(ctx);vm.runInContext(ui.slice(ui.indexOf('  function aggregateMonthly'),ui.indexOf('  function powerSignature'))+'\nglobalThis.monthly=chartMonthly;globalThis.series=chartSeries;globalThis.cadence=renderChartCadence;globalThis.view=chartCoverageView;globalThis.coverage=renderChartCoverage;globalThis.plot=svgChart;globalThis.cost=svgCostChart;globalThis.portfolio=portfolioCoverageEstimates;',ctx);
const row=(s,m,k=100,e=20)=>({supply_id:s,billing_start:m+'-01',billing_end:m+'-28',consumption_kwh:k,total_eur:e});
const plain=v=>JSON.parse(JSON.stringify(v));
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i);return s.slice(i,j)};
test('Counts distinct CUPS, not invoice count, with stable numerical totals',()=>{const r=[row('a','2026-01',3,1),row('a','2026-01',7,1),row('b','2026-01',10,2)];const copy=JSON.stringify(r);const p=ctx.monthly(r)[0];assert.equal(p.supplies,2);assert.equal(p.records,3);assert.equal(p.kwh,20);assert.equal(p.eur,4);assert.equal(JSON.stringify(r),copy);});
test('Single-CUPS bimonthly billing plots real invoice periods without inventing missing months',()=>{
 const rows=[
  {id:'a1',supply_id:'a',billing_start:'2026-03-08',billing_end:'2026-05-10',billing_days:63,consumption_kwh:7328.21,total_eur:2074.69},
  {id:'a2',supply_id:'a',billing_start:'2026-05-10',billing_end:'2026-07-09',billing_days:60,consumption_kwh:7943.74,total_eur:2333.42},
  {id:'a3',supply_id:'a',billing_start:'2026-07-09',billing_end:'2026-09-07',billing_days:60,consumption_kwh:8602.59,total_eur:2508.44}
 ];
 const s=ctx.series(rows);assert.equal(s.mode,'period');assert.equal(s.cadence,'bimonthly');assert.equal(s.points.length,3);
 assert.deepEqual(plain(s.points.map(p=>p.label)),['08 mar - 10 may','10 may - 09 jul','09 jul - 07 sep']);
 assert.deepEqual(plain(s.points.map(p=>p.kwh)),[7328.21,7943.74,8602.59]);assert.equal(s.points[0].billingDays,63);
 assert(Math.abs(s.points[0].kwhPerDay-(7328.21/63))<1e-12);
 const html=ctx.plot(s.points,'kwh',v=>ctx.qty(v,0)+' kWh');assert(!html.includes('jun 26'));assert(!html.includes('ago 26'));assert(html.includes('08 mar - 10 may'));assert(html.includes('kWh/día'));
 const note=ctx.cadence(s);assert(note.includes('Facturación bimestral'));assert(note.includes('No se reparten ni se inventan'));
});
test('Monthly single-CUPS billing preserves the established monthly chart contract',()=>{const s=ctx.series([row('a','2026-01'),row('a','2026-02')]);assert.equal(s.mode,'monthly');assert.deepEqual(plain(s.points.map(p=>p.key)),['2026-01','2026-02']);assert.equal(ctx.cadence(s),'');});
test('Portfolio charts keep monthly aggregation even when individual invoices have longer billing spans',()=>{const rows=[{supply_id:'a',billing_start:'2026-01-01',billing_end:'2026-03-01',billing_days:59,consumption_kwh:100,total_eur:20},{supply_id:'b',billing_start:'2026-01-02',billing_end:'2026-03-02',billing_days:59,consumption_kwh:200,total_eur:40}];const s=ctx.series(rows);assert.equal(s.mode,'monthly');assert.equal(s.points.at(-1).key,'2026-03');assert.equal(s.points.at(-1).kwh,300);});
test('Missing calendar month is a gap; explicit zero keeps its zero point',()=>{const p=ctx.monthly([row('a','2026-01',0,9),row('a','2026-03',10,2)]);assert.deepEqual(plain(p.map(x=>[x.key,x.kwh,x.eur,x.supplies])),[['2026-01',0,9,1],['2026-02',null,null,0],['2026-03',10,2,1]]);const h=ctx.plot(p,'kwh',v=>ctx.qty(v,0)+' kWh');assert.equal((h.match(/<circle /g)||[]).length,2);assert(h.includes('data-value="0"'));assert.equal((h.match(/<path d=/g)||[]).length,0);});
test('Missing and invalid totals never turn into a measured zero',()=>{for(const value of [null,undefined,'',' ',NaN,Infinity,false]){const p=ctx.monthly([{...row('a','2026-01'),consumption_kwh:value,total_eur:value}]);assert.equal(p[0].kwh,null);assert.equal(p[0].eur,null);assert(!ctx.plot(p,'kwh',String).includes('<circle'));assert(!ctx.cost(p).includes('<circle'));}});
test('A partial numeric month is not plotted as if all values were known',()=>{const p=ctx.monthly([row('a','2026-01'),row('b','2026-01',null,40)]);assert.equal(p[0].kwh,100);assert.equal(p[0].eur,60);assert.equal(p[0].costEur,20);assert.equal(p[0].costKwh,100);assert.equal(p[0].missingKwh,1);assert(ctx.cost(p).includes('data-cost="0.2"'));});
test('Unread one CUPS retains known consumption and pairs €/kWh with exactly the same known invoices',()=>{
 const rows=[
  {...row('a','2026-04',100,20),reading_status:'actual'},
  {...row('b','2026-04',0,50),reading_status:'no_distributor_reading'},
  {...row('c','2026-04',200,80),reading_status:'actual'}
 ];
 const p=ctx.monthly(rows)[0];
 assert.equal(p.kwh,300,'Known measured consumption must remain on portfolio chart');
 assert.equal(p.eur,150,'Real invoices remain included in total billed spending');
 assert.equal(p.costKwh,300);
 assert.equal(p.costEur,100,'Do not mix excluded unread invoice charges into price numerator');
 assert.equal(p.missingKwh,1);
 assert.equal(p.chartReadingPartial,true);
 assert(ctx.plot([p],'kwh',String).includes('data-value="300"'));
 assert(ctx.cost([p]).includes('data-cost="0.3333333333333333"'));
});
test('No reading at any CUPS remains missing rather than zero, but billing stays real',()=>{
 const p=ctx.monthly([{...row('a','2026-04',0,15),reading_status:'no_distributor_reading'}])[0];
 assert.equal(p.kwh,null);
 assert.equal(p.eur,15);
 assert.equal(p.costKwh,null);
 assert(!ctx.cost([p]).includes('<circle'));
});
test('Estimation needs three prior valid monthly invoices for each missing CUPS, and never changes stored data',()=>{
 const rows=[
  row('a','2026-01',100,20),row('a','2026-02',200,40),row('a','2026-03',300,60),
  {...row('a','2026-04',0,15),reading_status:'no_distributor_reading'},
  row('b','2026-04',500,100)
 ];
 const copy=JSON.stringify(rows);
 const points=ctx.monthly(rows);
 const estimated=ctx.portfolio(rows,[{id:'a'},{id:'b'},{id:'c'}],points);
 const april=estimated.find(p=>p.key==='2026-04');
 assert.equal(april.unread,1);
 assert.equal(april.missingInvoices,1);
 assert.equal(april.estimable,1,'Unknown CUPS with no previous records cannot be estimated');
 assert.equal(april.estimateKwh,200);
 assert.equal(april.estimateEur,40);
 assert.equal(april.unestimable,1);
 assert.equal(points.find(p=>p.key==='2026-04').kwh,500,'Estimate must not be added to actual chart');
 assert.equal(JSON.stringify(rows),copy,'No historical mutation');
});
test('Portfolio charts retain old low-coverage months with their stored totals',()=>{const p=[{key:'2026-01',kwh:100,eur:20,supplies:1,records:1,supplySet:'["a"]',missingKwh:0,missingEur:0},{key:'2026-02',kwh:4200,eur:900,supplies:42,records:42,supplySet:'[]',missingKwh:0,missingEur:0}];const v=ctx.view(p,52);assert.equal(v.excluded,0);assert.deepEqual(plain(v.points.map(x=>[x.key,x.kwh,x.eur])),[['2026-01',100,20],['2026-02',4200,900]]);});
test('A low-coverage month inside a range remains a real plotted point',()=>{const p=[{key:'2026-01',kwh:100,eur:20,supplies:42,records:42,supplySet:'a',missingKwh:0,missingEur:0},{key:'2026-02',kwh:5,eur:2,supplies:10,records:10,supplySet:'b',missingKwh:0,missingEur:0},{key:'2026-03',kwh:120,eur:24,supplies:44,records:44,supplySet:'c',missingKwh:0,missingEur:0}];const v=ctx.view(p,52);assert.equal(v.points.length,3);assert.equal(v.points[1].chartExcluded,false);assert.equal(v.points[1].kwh,5);const h=ctx.plot(v.points,'kwh',String);assert.equal((h.match(/<circle /g)||[]).length,3);assert.equal((h.match(/data-partial-segment="true"/g)||[]).length,0);});
test('Latest partial portfolio month gets one plain-language note and no technical table',()=>{const p=[{key:'2026-07',kwh:200624.72,eur:55499.71,supplies:49,records:51,supplySet:'a',missingKwh:0,missingEur:0},{key:'2026-08',kwh:174077.40,eur:43720.70,supplies:28,records:28,supplySet:'b',missingKwh:0,missingEur:0}];const v=ctx.view(p,52),h=ctx.coverage(p,52,v);assert(h.includes('2026-08: datos parciales.'));assert(h.includes('28 de 52 suministros'));assert(h.includes('todavía no se compara'));assert(!h.includes('174077'));assert(!h.includes('<table'));assert(!h.includes('<details'));});
test('Variable coverage is explained briefly instead of as a long technical warning',()=>{const p=ctx.monthly([row('a','2026-01'),row('b','2026-02')]),v=ctx.view(p,2),h=ctx.coverage(p,2,v);assert(h.includes('2026-02: datos parciales.'));assert(h.includes('1 de 2 suministros'));assert(!h.includes('Una subida o bajada del total no demuestra'));assert(!h.includes('<table'));});
test('A last month with 1 of 68 supplies is not drawn as a portfolio collapse',()=>{
 const p=[
  {key:'2026-07',kwh:200000,eur:45000,supplies:64,records:64},
  {key:'2026-08',kwh:185000,eur:41000,supplies:61,records:61},
  {key:'2026-09',kwh:1200,eur:420,supplies:1,records:1}
 ];
 const v=ctx.view(p,68);
 assert.equal(v.points[2].chartPartial,true);
 assert.equal(v.points[2].kwh,1200);
 const k=ctx.plot(v.points,'kwh',String),g=ctx.plot(v.points,'eur',String),c=ctx.cost(v.points);
 for(const html of [k,g,c]){
   assert.equal((html.match(/<circle /g)||[]).length,3);
   assert.equal((html.match(/data-partial="true"/g)||[]).length,1);
   assert.equal((html.match(/data-partial-segment="true"/g)||[]).length,1);
   assert(html.includes('stroke="#c62828"'));
   assert(html.includes('stroke-dasharray="6 4"'));
 }
 assert(ctx.coverage(p,68,v).includes('El tramo rojo discontinuo'));
});
test('A single supply or steadily changing portfolio is not hidden',()=>{
 const single=ctx.view([{key:'2026-01',kwh:10,eur:5,supplies:1},{key:'2026-02',kwh:20,eur:8,supplies:1}],1);
 assert.equal(single.points[1].chartPartial,false);
 const stable=ctx.view([{key:'2026-01',kwh:100,eur:20,supplies:4},{key:'2026-02',kwh:90,eur:18,supplies:4}],68);
 assert.equal(stable.points[1].chartPartial,false);
});
test('Complete single-CUPS coverage needs no warning card',()=>{const p=ctx.monthly([row('a','2026-01'),row('a','2026-02')]);assert.equal(ctx.coverage(p,1,ctx.view(p,1)),'');});
test('Explicit filter bounds include missing months without losing overlapping bills',()=>{const p=ctx.monthly([row('a','2026-02')],'2026-01-12','2026-03-05');assert.deepEqual(plain(p.map(x=>x.key)),['2026-01','2026-02','2026-03']);assert.equal(p[0].records,0);assert.deepEqual(plain(ctx.monthly([])),[]);assert.equal(ctx.coverage([],2),'');});
test('Cross-year months remain distinct and ordered',()=>{assert.deepEqual(plain(ctx.monthly([row('a','2025-12'),row('a','2026-02')]).map(p=>p.key)),['2025-12','2026-01','2026-02']);});
test('Large synthetic numbers stay complete in SVG and point tooltips carry coverage',()=>{const p=ctx.monthly([row('a','2026-01',345678.25,56000.99)]);const h=ctx.plot(p,'kwh',v=>ctx.qty(v,0)+' kWh');assert(h.includes('345.678 kWh'));assert(h.includes('1 CUPS con registros'));assert(h.includes('data-value="345678.25"'));assert(h.includes('history-axis-value'));});
test('Negative charges and actual zero cost are retained without invalid coordinates',()=>{const p=ctx.monthly([row('a','2026-01',10,-4),row('a','2026-02',10,0)]);const h=ctx.plot(p,'eur',String);assert(h.includes('data-value="-4"'));assert(h.includes('data-value="0"'));assert(!/NaN|Infinity/.test(h));assert(ctx.cost(p).includes('data-cost="0"'));});
test('No work is scheduled by coverage or plot code',()=>{const src=ui.slice(ui.indexOf('  // Coverage presentation'),ui.indexOf('  function powerSignature'));assert(!/MutationObserver|setInterval\s*\(|setTimeout\s*\(|fetch\s*\(|localStorage|\.from\s*\(/.test(src));});
test('Coverage changes stay isolated from authentication, history data and FENIE extraction',()=>{
 assert(!/supabase\.auth\.|signInWithPassword|signUp\s*\(/.test(ui),'history-ui.js must stay independent from authentication logic');
 assert(ui.includes('const supplyIds = effectiveSupplies().map(s=>s.id);'));
 assert(ui.includes("const holder = $('#historyHolderSearch');"));
 assert(ui.includes("const supply = $('#historySupplySearch');"));
 assert(ui.includes("$('.history-combo-menu').forEach(menu => {"));
 assert(!ui.includes("$('#historyHolder')?.addEventListener('change'"));
 assert(!ui.includes("$('#historySupply')?.addEventListener('change'"));
 const enricher=fs.readFileSync('supply-enricher-v2.js','utf8'),oldEnricher=acceptedFile('supply-enricher-v2.js');
 assert.equal(part(enricher,'function parseSupply(lines)','function endesaAddress'),part(oldEnricher,'function parseSupply(lines)','function endesaAddress'));
 for(const token of [
  "format==='uenergia'?parseUenergiaSupply(pdfData,file)",
  "format==='iberdrola'?parseIberdrolaSupply(pdfData,file)",
  "format==='repsol'?parseRepsolSupply(pdfData,file)",
  "format==='naturgy'?parseNaturgySupply(pdfData,file)",
  "format==='fenie'?parseSupply(allLines)",
  "format==='endesa'?parseEndesaSupply(pdfData.pages,file)"
 ]) assert(enricher.includes(token),token);
 // A missing energy breakdown must never be reinterpreted as a legitimate zero merely because the invoice total exists.
 const audit=fs.readFileSync('parser-audit.js','utf8');assert(audit.includes('Detalle energético coherente'));assert(audit.includes('No se acepta 0 kWh por ausencia de datos.'));assert(audit.includes('if(consumption>0&&energy<=0)'));
 const historyExport=fs.readFileSync('history-client-export.js','utf8'),clientExport=fs.readFileSync('client-report-export.js','utf8');
 for(const code of [historyExport,clientExport]){assert(!/getDocument\s*\(|arrayBuffer\s*\(/.test(code));}
 assert(historyExport.includes('reportCoverage'));assert(historyExport.includes('readingLabel'));
});