'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {jsPDF}=require('jspdf');
const engine=require('../history-pdf-report.js');
const root=path.join(__dirname,'..');
const logoBytes=fs.readFileSync(path.join(root,'assets/energia-bt-inferior.jpg'));
const image='data:image/jpeg;base64,'+logoBytes.toString('base64');
const imageInfo=new jsPDF().getImageProperties(image);
function part(name){
  const filename='/tmp/ibt-logo-'+name+'.png';
  const data='data:image/png;base64,'+fs.readFileSync(filename).toString('base64');
  const props=new jsPDF().getImageProperties(data);
  return {data,ratio:props.width/props.height};
}
const logo=fs.existsSync('/tmp/ibt-logo-symbol.png')?{symbol:part('symbol'),wordmark:part('wordmark')}:{data:image,ratio:imageInfo.width/imageInfo.height};
const rows=Array.from({length:12},(_,i)=>{
 const index=i+10,year=2025+Math.floor(index/12),month=index%12+1;
 const last=new Date(Date.UTC(year,month,0)).getUTCDate();
 const key=year+'-'+String(month).padStart(2,'0');
 return {id:'synthetic-'+i,invoice_number:'F-'+i,supply_id:'s',
   billing_start:key+'-01',billing_end:key+'-'+last,validation_status:'valid',
   consumption_kwh:6000+i*700,total_eur:1200+i*120,energy_cost_eur:820+i*75,
   excess_cost_eur:i===0?0:100+i*9,reactive_cost_eur:12+i*2,tariff:'3.0TD',
   invoice_maximeters:[{period:1,reliable:true,maximeter_kw:51+i*2}],
   invoice_power_periods:[{period:1,contracted_kw:42}]};
});
const data={
 client:{id:'c',name:'CLIENTE DEMOSTRACIÓN'},
 holder:{id:'h',legal_name:'TITULAR SINTÉTICO'},
 supply:{id:'s',cups:'CUPS_SINTETICO',address:'CALLE SINTÉTICA 37, 2º A, CIUDAD DE EJEMPLO 00000'},
 cups:'CUPS_SINTETICO',
 rows,from:rows[0].billing_start,to:rows.at(-1).billing_end,monthsCovered:12,
 kwh:rows.reduce((s,r)=>s+r.consumption_kwh,0),
 total:rows.reduce((s,r)=>s+r.total_eur,0),
 excess:rows.reduce((s,r)=>s+r.excess_cost_eur,0),
 reactive:rows.reduce((s,r)=>s+r.reactive_cost_eur,0),
 alerts:[
  {kind:'excess',action:'Obtener curvas de carga, estudiar los excesos por periodo y comparar escenarios contractuales.'},
  {kind:'reactive',action:'Medir el factor de potencia e inspeccionar la compensación de reactiva antes de corregir.'}
 ]
};
assert.ok(logo.symbol&&logo.wordmark,'Smoke test must exercise the horizontal logo from the actual brand source');
const doc=engine.renderSupply(jsPDF,data,logo);
assert.ok(doc.internal.getNumberOfPages()>=6,'Allow safe continuation pages beyond the six report sections');
const out=path.resolve(process.argv[2]||'/tmp/ibt-pdf-report-smoke.pdf');
fs.writeFileSync(out,Buffer.from(doc.output('arraybuffer')));
console.log('Rendered synthetic PDF:',out);

const detailedRows=rows.map(r=>({
  ...r,
  invoice_power_periods:[1,2,3,4,5,6].map(period=>({period,contracted_kw:70})),
  invoice_maximeters:[1,2,3,4,5,6].map(period=>({period,reliable:true,maximeter_kw:95})),
  invoice_excesses:[1,2,3,4,5,6].map(period=>({period,amount_eur:10}))
}));
const longDoc=engine.renderSupply(jsPDF,{
  ...data,
  supply:{...data.supply,address:'CALLE SINTÉTICA, CIUDAD DE EJEMPLO (VALENCIA)'},
  rows:detailedRows
},logo);
assert.ok(longDoc.internal.getNumberOfPages()>=doc.internal.getNumberOfPages(),
  'Many period-specific findings must create continuation pages rather than overlap the footer');
const longOut='/tmp/ibt-pdf-report-overflow.pdf';
fs.writeFileSync(longOut,Buffer.from(longDoc.output('arraybuffer')));
console.log('Rendered long synthetic PDF:',longOut);

const max=require('../history-maximeter-estimates');
const evidence=rows.slice(0,4).map((r,i)=>({...r,
  invoice_power_periods:Array.from({length:6},(_,j)=>({period:j+1,contracted_kw:42})),
  invoice_maximeters:Array.from({length:6},(_,j)=>({period:j+1,reliable:true,source:'FENIE · tabla maxímetro',
    maximeter_kw:i===3?42:j===1?0:10*(i+1)}))
}));
const affected=evidence.at(-1), maxDoc=engine.renderSupply(jsPDF,{
  ...data, rows:[affected], maximeterEstimates:max.estimate([affected],evidence.slice(0,3))
},logo);
const {spawnSync}=require('node:child_process');
const pdfText=spawnSync('pdftotext',['-layout','-','-'],{input:Buffer.from(maxDoc.output('arraybuffer')),encoding:'utf8'});
assert.equal(pdfText.status,0,pdfText.stderr);
assert.match(pdfText.stdout,/Maxímetros no confirmados/);
assert.match(pdfText.stdout,/no picos reales/);
assert.match(pdfText.stdout,/20,000 +Sin dato +20,000/);
assert.match(pdfText.stdout,/3 meses/);
