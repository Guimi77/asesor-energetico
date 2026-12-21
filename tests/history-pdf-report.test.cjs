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
const result=reports.reportData(input);
assert.equal(result.length,1);
assert.equal(result[0].rows.length,7,'Unfiltered PDF must include the complete available history');
assert.equal(result[0].kwh,700);
assert.equal(result[0].total,210);
assert.equal(result[0].excess,12);
assert.equal(result[0].reactive,10);
assert.equal(result[0].alerts.length,2);
assert.equal(reports.chartRows(result[0].rows,'excess').length,7);
assert.equal(reports.reportData({...input,records:input.records.slice(0,5)})[0].rows.length,5,'No stale-history restriction');
assert.equal(reports.reportData({...input,records:input.records.filter(r=>r.id!=='e')})[0].rows.length,6,'Gaps do not block report generation');
const missing={...input,records:input.records.map(r=>r.id==='g'?{...r,reactive_cost_eur:null}:r)};
assert.equal(reports.reportData(missing)[0].reactive,null,'Missing costs must not become zero');
assert.throws(()=>reports.reportData({...input,records:[invoice('bad','2026-10-01','2026-10-31',{validation_status:'pending'})]}),/validaci/);
// A report follows the same overlapping-invoice filters as the historical Excel.
const oneMonth=reports.reportData({...input,from:'2026-10-01',to:'2026-10-31'})[0];
assert.equal(oneMonth.rows.length,1);
assert.equal(oneMonth.kwh,100);
assert.equal(oneMonth.requestedFrom,'2026-10-01');
assert.equal(oneMonth.requestedTo,'2026-10-31');
assert.equal(oneMonth.from,'2026-10-01');
const fourteen=Array.from({length:14},(_,i)=>{
 const year=2025+Math.floor(i/12),month=i%12+1,key=year+'-'+String(month).padStart(2,'0');
 const end=new Date(Date.UTC(year,month,0)).getUTCDate();
 return invoice('long-'+i,key+'-01',key+'-'+end);
});
const many=reports.reportData({...input,records:fourteen})[0];
assert.equal(many.rows.length,14,'More than 12 months are supported');
assert.equal(many.kwh,1400);
assert.equal(many.monthsCovered,14);
assert.equal(many.from,'2025-01-01');
assert.equal(many.to,'2026-02-28');
const bimonthly=invoice('bimonth','2026-07-24','2026-09-10',{consumption_kwh:700,total_eur:150});
const overlap=reports.reportData({...input,records:[bimonthly],from:'2026-08-01',to:'2026-08-31'})[0];
assert.equal(overlap.rows.length,1,'Invoice overlapping a filtered month remains selected');
assert.equal(overlap.kwh,700,'No invented pro-rata consumption');
assert.equal(overlap.total,150,'No invented pro-rata amount');
assert.equal(overlap.from,'2026-07-24');
assert.equal(overlap.to,'2026-09-10');
assert.throws(()=>reports.reportData({...input,from:'2026-12-01',to:'2026-11-01'}),/intervalo/);
assert.throws(()=>reports.reportData({...input,from:'2027-01-01',to:'2027-01-31'}),/No hay periodos/);
// PDF uses the exact same power screening as Histórico > Recomendaciones:
// >=3 comparable invoices, >=80 continuous days, reliable P1-P6 maxímetros,
// stable contracted powers, no excesses, and a maximum <=50% in at least one period.
function powerInvoice(i,patch={}){
 const boundaries=[['2026-01-01','2026-01-31'],['2026-02-01','2026-02-28'],['2026-03-01','2026-03-31']];
 return invoice('power-'+i,...boundaries[i],{
   tariff:'3.0TD',
   invoice_power_periods:Array.from({length:6},(_,n)=>({period:n+1,contracted_kw:20})),
   invoice_maximeters:Array.from({length:6},(_,n)=>({period:n+1,maximeter_kw:8,reliable:true})),
   ...patch
 });
}
const powerRows=[0,1,2].map(powerInvoice);
const powerData=reports.reportData({...input,records:powerRows})[0];
assert.equal(powerData.alerts.length,1,'Power review is the only signal for this controlled fixture');
assert.equal(powerData.alerts[0].kind,'oversized-power');
assert.equal(powerData.alerts[0].signal.measurements.length,6);
assert.equal(powerData.alerts[0].signal.coverageDays,90);
assert.equal(powerData.alerts[0].signal.measurements[0].ratio,0.4);
assert.equal(powerData.alerts[0].amount,null,'No invented monetary saving');
assert.equal(powerData.alerts[0].signal.recommendedKw,undefined,'No automatic contracted power recommendation');
const powerWithExcess=reports.reportData({...input,records:[powerRows[0],powerRows[1],{...powerRows[2],excess_cost_eur:4}]})[0];
assert.equal(powerWithExcess.alerts.some(a=>a.kind==='oversized-power'),false,'Excess prevents oversize claim');
for(const invalid of [
  powerRows.slice(0,2),
  powerRows.map((r,i)=>i===1?{...r,invoice_maximeters:r.invoice_maximeters.map((m,j)=>j===0?{...m,reliable:false}:m)}:r),
  powerRows.map(r=>({...r,tariff:'2.0TD',invoice_maximeters:[],invoice_power_periods:r.invoice_power_periods.slice(0,2)})),
  powerRows.map((r,i)=>i===2?{...r,invoice_power_periods:r.invoice_power_periods.map((p,j)=>j===0?{...p,contracted_kw:25}:p)}:r),
  powerRows.map((r,i)=>i===1?{...r,billing_start:'2026-02-05'}:r)
]){
 assert.equal(reports.reportData({...input,records:invalid})[0].alerts.some(a=>a.kind==='oversized-power'),false,
   'Insufficient, unreliable or incomparable observations must not create an alert');
}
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


(function testReferenceLayout(){
  const pages=[],images=[],texts=[],shapes=[];
  function MockPDF(){
    this.internal={getNumberOfPages:()=>pages.length};
    this.addPage=()=>{pages.push([]);};
    pages.length=0;pages.push([]);
    this.setFont=this.setFontSize=this.setTextColor=this.setFillColor=this.setDrawColor=this.setLineWidth=this.setLineDashPattern=this.setProperties=()=>{};
    this.roundedRect=(...args)=>shapes.push(['roundedRect',...args]);
    this.rect=(...args)=>shapes.push(['rect',...args]);
    this.line=()=>{};this.circle=()=>{};
    this.text=(s,x,y)=>{texts.push({page:pages.length,value:Array.isArray(s)?s.join(' '):String(s),x,y});};
    this.splitTextToSize=(s,w)=>{const max=Math.max(15,Math.floor(w/2));const out=[];let current='';for(const part of String(s).split(/\s+/)){if((current+' '+part).length>max){out.push(current);current=part;}else current=current?current+' '+part:part;}if(current)out.push(current);return out;};
    this.addImage=(data,type,x,y,w,h)=>images.push({page:pages.length,w,h});
  }
  const input={client:{id:'c',name:'Cliente sintético'},holder:{legal_name:'Titular sintético'},supply:{address:'Calle de prueba',cups:'ES0000000000000000AA',contracted_power_kw:{P1:5.6,P2:5.6,P3:5.6,P4:5.6,P5:5.6,P6:5.6},max_contractable_power_kw:9.2},cups:'ES0000000000000000AA',
    from:'2025-11-01',to:'2026-10-31',monthsCovered:12,rows:Array.from({length:12},(_,i)=>({
      id:'i'+i,invoice_number:'INV'+i,billing_start:'2025-11-01',billing_end:(2025+Math.floor((i+10)/12))+'-'+String((i+10)%12+1).padStart(2,'0')+'-28',
      consumption_kwh:100,total_eur:30,energy_cost_eur:20,excess_cost_eur:2,reactive_cost_eur:1,
      tariff:'3.0TD',invoice_maximeters:[{reliable:true,maximeter_kw:55}],invoice_power_periods:[{contracted_kw:40}]
    })),kwh:1200,total:360,excess:24,reactive:12,alerts:[
      {kind:'excess',action:'Revisar las curvas de carga y las potencias contratadas.'},
      {kind:'reactive',action:'Medir factor de potencia y verificar condensadores.'}
    ]};
  const powerPdfData={...powerData,holder:{legal_name:'Titular de prueba'}};
  const powerPdf=reports.renderSupply(MockPDF,powerPdfData,{data:'logo',ratio:2.9});
  assert.equal(powerPdf.internal.getNumberOfPages(),3,'Power review adds one dedicated page to summary and evolution');
  for(const label of ['Posible potencia sobredimensionada','CONTRATADA FRENTE A MÁXIMO OBSERVADO','CONTRATADA','MAX. FIABLE','USO MÁXIMO','QUÉ CONVIENE REVISAR']){
    assert.ok(texts.some(x=>x.value.includes(label)),'Power review PDF should show '+label);
  }
  assert.equal(images.length,3,'Every power review PDF page retains the corporate logo');
  const powerTexts=texts.splice(0);
  assert.ok(!powerTexts.some(x=>/ahorro garantizado de \d|reducir a \d/.test(x.value)),'Never invent a reduction or saving');
  images.length=0;pages.length=0;shapes.length=0;
  const pdf=reports.renderSupply(MockPDF,input,{data:'logo',ratio:2.9});
  assert.ok(pdf.internal.getNumberOfPages()>=6,'Base report pages plus any continuation pages required by longer technical guidance');
  assert.equal(images.length,pdf.internal.getNumberOfPages(),'Logo appears on every page, including continuations');
  images.forEach(img=>assert.ok(Math.abs(img.w/img.h-2.9)<1e-8,'Logo must preserve natural aspect ratio'));
  for(const name of ['Diagnóstico de facturación','Evolución del suministro','Excesos de potencia','Energía reactiva','PRÓXIMOS PASOS PROPUESTOS'])
    assert.ok(texts.some(x=>x.value.includes(name)),'Reference must include '+name);
  assert.ok(texts.some(x=>x.page===1&&x.value.includes('Potencias contratadas (kW): P1: 5,6')),'Supply identity includes known contractual P1');
  assert.ok(texts.some(x=>x.page===1&&x.value.includes('P4: 5,6')),'Supply identity includes P4-P6 when supplied');
  assert.ok(texts.some(x=>x.page===1&&x.value.includes('Máx. contratable: 9,2 kW')),'Supply identity includes maximum contractable only when known');
  const identityLines=texts.filter(x=>x.page===1&&(/Potencias contratadas|^P4:/.test(x.value)||x.value.includes('Máx. contratable')));
  assert.ok(identityLines.every(x=>x.y>94&&x.y<103),'Contractual power must fit inside the identification band');
  assert.ok(texts.some(x=>x.value.includes('Potencia contratada')),'Power chart legend is present');
  assert.ok(texts.some(x=>x.value.includes('Recargos por usar demasiada potencia a la vez')),'Client copy explains the detected problem');
  assert.ok(!texts.some(x=>x.value.includes('pasar de monofásico a trifásico')),'No unproven phase conversion is proposed');
  assert.ok(texts.some(x=>x.value.includes('Hay otro recargo en la factura')),'Reactive sheet starts with an accessible explanation');
  assert.ok(texts.some(x=>x.value.includes('QUÉ VAMOS A COMPROBAR')),'Technical sheet uses understandable headings');
  // A long per-period explanation must continue onto another PDF page.
  // Never draw the status box or a numbered action over the corporate footer.
  const detailedRows=input.rows.map(r=>({
    ...r,
    billing_start:'2026-07-01',billing_end:'2026-07-31',
    invoice_power_periods:[1,2,3,4,5,6].map(period=>({period,contracted_kw:70})),
    invoice_maximeters:[1,2,3,4,5,6].map(period=>({period,maximeter_kw:95,reliable:true})),
    invoice_excesses:[1,2,3,4,5,6].map(period=>({period,amount_eur:10}))
  }));
  const detailInput={...input,supply:{...input.supply,address:'Lugar de prueba (VALENCIA)'},rows:detailedRows};
  const pageCountBefore=pdf.internal.getNumberOfPages();
  const detailed=reports.renderSupply(MockPDF,detailInput,{data:'logo',ratio:2.9});
  assert.ok(detailed.internal.getNumberOfPages()>=6,'Long reports preserve all base sections with optional continuation pages');
  assert.ok(texts.some(x=>x.value.includes('CONTINUACIÓN')),'Overflow must introduce a labelled continuation');
  const numbered=texts.filter(x=>/^0[1-9]$/.test(x.value));
  assert.ok(numbered.every(x=>x.y<260),'No action may enter footer area');
  const pending=texts.filter(x=>x.value.includes('QUÉ FALTA POR CONFIRMAR'));
  assert.ok(pending.length>=2&&pending.every(x=>x.y<260),'Status labels remain in printable area');
  const withoutPower={...input,supply:{...input.supply,contracted_power_kw:null,max_contractable_power_kw:null}};
  texts.length=0;images.length=0;pages.length=0;shapes.length=0;
  reports.renderSupply(MockPDF,withoutPower,{data:'logo',ratio:2.9});
  assert.ok(!texts.some(x=>x.page===1&&(x.value.includes('Potencias contratadas (kW)')||x.value.includes('Máx. contratable'))),'Unknown contractual values must be omitted, not converted to zero');
  const partial={...input,supply:{...input.supply,contracted_power_kw:{P1:0,P2:4.6},max_contractable_power_kw:0}};
  texts.length=0;images.length=0;pages.length=0;shapes.length=0;
  reports.renderSupply(MockPDF,partial,{data:'logo',ratio:2.9});
  assert.ok(texts.some(x=>x.page===1&&x.value.includes('P2: 4,6')),'Partial validated power data is displayed');
  assert.ok(!texts.some(x=>x.page===1&&(x.value.includes('P1: 0')||x.value.includes('Máx. contratable'))),'Unknown or zero maximum must not be invented');
  console.log('Reference layout contract tests: OK');
})();
