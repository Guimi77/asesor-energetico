'use strict';
// Native XLSX recalculation with LibreOffice; no client or private price fixtures.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const ExcelJS=require(process.env.EBT_EXCELJS_MODULE||'exceljs');
const api=require('../simulator-group-workbook.js');
function make(i,access,days,power,energy,currentRetailer,annual){
 const from='2028-01-01',to=new Date(Date.parse(from+'T00:00:00Z')+(days-1)*86400000).toISOString().slice(0,10);
 const powerCost=power.map(k=>k*.1*days),energyCost=energy.map(k=>k*.2),actual=powerCost.reduce((a,b)=>a+b,0)+energyCost.reduce((a,b)=>a+b,0);
 return {id:'s'+i,cups:'ES'+String(i).padStart(16,'0')+'AA0F',name:'Sintético '+i,access,currentRetailer,period:{complete:true,source:'Factura sintética',invoice:'INV-'+i,from,to,days,access,power,energy,powerCost,energyCost,powerPrice:power.map(k=>k>0?.1:null),energyPrice:energy.map(k=>k>0?.2:null),consumption:energy.reduce((a,b)=>a+b,0),actual},annualEligibility:{total:annual,p3Share:annual===null?null:.4}};
}
const s1=make(1,'2.0TD',30,[4,4],[41,43,73],'Feníe Energía',4000);
const s2=make(2,'2.0TD',60,[4,4],[100,100,100],'SEA',null);
const s3=make(3,'3.0TD',30,Array(6).fill(22),[0,0,500,0,300,200],'Feníe Energía',30000);
const s61=make(4,'6.1TD',45,Array(6).fill(10),Array(6).fill(100),'SEA',20000);
const high=make(5,'2.0TD',30,[4,4],[41,43,73],'SEA',100000);
const pending={...make(6,'2.0TD',30,[4,4],[41,43,73],'SEA',null),period:{complete:false,source:'Sin factura válida.'}};
const sea=[{access:'2.0TD',offer:'ABF 3P 15',verified:true,active:true,from:'2028-01-01',until:'2028-12-31',version:'SYNTHETIC',powerUnit:'EUR_KW_DAY',power:[.1,.2],energy:[.13,.14,.15],annualKwhMax:8000},{access:'3.0TD',offer:'ABF 6P',verified:true,active:true,from:'2028-01-01',until:'2028-12-31',version:'SYNTHETIC',powerUnit:'EUR_KW_YEAR',power:Array(6).fill(36.5),energy:Array(6).fill(.1),annualKwhMax:30000},{access:'6.1TD',offer:'ABF 6P P0',verified:true,active:true,from:'2028-01-01',until:'2028-12-31',version:'SYNTHETIC',powerUnit:'EUR_KW_YEAR',power:Array(6).fill(36.5),energy:Array(6).fill(.1)}];
const single={...sea[0],offer:'ABF 1P 15',energy:[.13,.13,.13]};
const fenie=[{state:'active',effective_from:'2028-01-01',offers:[
 {offer:'2.0TD:Fijo Energético 1P',until:'2028-12-31',power:[.09,.1],energy:[.14,.14,.14],pricingModel:'fixed20_reference_350_v1',renewal:{from:'2028-01-01',until:'2028-12-31',power:[.09,.1],energy:[.15,.15,.15]}},
 {offer:'3.0TD:Megavatio',until:'2028-12-31',power:Array(6).fill(.08),energy:Array(6).fill(.12)}
]}];
const references={'3.0TD:Megavatio':{min:4,max:4,monthly:3,kind:'product'}};
(async()=>{
 const dir=process.env.EBT_QA_DIR||fs.mkdtempSync(path.join(os.tmpdir(),'group-period-workbook-'));fs.mkdirSync(dir,{recursive:true});
 const out=path.join(dir,'recalc');fs.mkdirSync(out,{recursive:true});
 const wb=api.buildWorkbook(ExcelJS,{group:'Grupo sintético',date:'2028-02-01',supplies:[s1,s2,s3,s61,high,pending],sea:[...sea,single],fenie,references});
 const sim=wb.getWorksheet('Simulador'),data=wb.getWorksheet('Datos'),offers=wb.getWorksheet('Ofertas'),periods=wb.getWorksheet('Periodos');
 assert.deepEqual(wb.worksheets.filter(x=>x.state==='visible').map(x=>x.name),['Simulador','Datos']);
 assert.equal(sim.views[0].xSplit,3);assert.equal(sim.views[0].ySplit,7);assert.equal(sim.autoFilter.from.row,7);assert.equal(data.autoFilter.from.row,4);
 // The entire Datos sheet is read-only, including all actual quantities and prices.
 data.eachRow(row=>row.eachCell(c=>assert.notEqual(c.protection?.locked,false)));
 const find=(s,provider,offer,variant)=>{let hit;offers.eachRow((row,i)=>{if(row.getCell(2).value===s.cups&&row.getCell(5).value===provider&&(!offer||row.getCell(6).value===offer)&&(!variant||row.getCell(7).value===variant))hit=i;});return hit;};
 const edit=(o,c,v)=>{const cell=sim.getCell(o+6,c);assert.equal(cell.protection?.locked,false);cell.value=v;};
 const sea1=find(s1,'SEA','ABF 3P 15'),one=find(s1,'SEA','ABF 1P 15'),fen1=find(s1,'Feníe',null,'Renovación'),sea2=find(s2,'SEA','ABF 3P 15'),fen2=find(s2,'Feníe',null,'Captación'),fen3=find(s3,'Feníe'),sea61=find(s61,'SEA'),seaHigh=find(high,'SEA','ABF 3P 15'),seaPending=find(pending,'SEA','ABF 3P 15');
 assert.ok([sea1,one,fen1,sea2,fen2,fen3,sea61,seaHigh,seaPending].every(Boolean));assert.equal(find(s1,'Feníe',null,'Captación'),undefined);assert.equal(find(s2,'Feníe',null,'Renovación'),undefined);
 assert.equal(sim.getCell('K7').value,'Comisión Feníe (€/MWh)');
 assert.match(sim.getCell(sea1+6,9).value,/^SEA · /);assert.match(sim.getCell(fen1+6,9).value,/^Feníe · .*Renovación/);
 assert.equal(sim.getCell('L7').value,'FEE E P1');assert.equal(sim.getCell('R7').value,'FEE P P1');
 assert.equal(sim.getCell('X7').value,'Precio E P1 (€/kWh)');assert.equal(sim.getCell('AD7').value,'Precio P P1 (€/kW/día)');
 assert.equal(sim.getCell('AL7').value,'Actual original €');assert.equal(sim.getCell('AP7').value,'Ganancia anual aprox. (€)');
 assert.equal(sim.getCell(sea1+6,11).value,null);assert.notEqual(sim.getCell(sea1+6,11).protection?.locked,false);
 assert.equal(sim.getCell(fen3+6,11).value,null);assert.notEqual(sim.getCell(fen3+6,11).protection?.locked,false);
 for(const f of [fen1,fen2,fen3])for(let c=12;c<=23;c++)assert.notEqual(sim.getCell(f+6,c).protection?.locked,false);
 for(const c of [12,13,14])edit(sea1,c,5);for(const c of [18,19])edit(sea1,c,2);edit(sea1,1,1);
 edit(fen1,11,8);edit(fen1,1,1); // duplicate must not sum
 edit(one,12,7);assert.notEqual(sim.getCell(one+6,13).protection?.locked,false);assert.notEqual(sim.getCell(one+6,14).protection?.locked,false);
 edit(sea2,12,12);edit(sea2,13,0);edit(sea2,14,5);edit(sea2,18,3);edit(sea2,19,2);edit(sea2,1,1); // unknown annual evidence: orientative, cannot sum
 edit(fen2,11,.2);
 edit(fen3,1,1);for(let c=12;c<=17;c++)edit(sea61,c,5);edit(sea61,1,1);
 const calc=async(name)=>{
   const file=path.join(dir,name+'.xlsx');fs.writeFileSync(file,Buffer.from(await wb.xlsx.writeBuffer()));
   const proc=spawnSync(process.env.EBT_SOFFICE||'soffice',['-env:UserInstallation=file://'+path.join(dir,'profile'),'--headless','--convert-to','xlsx','--outdir',out,file],{encoding:'utf8',timeout:120000});
   if(proc.error||proc.status!==0)throw Error('LibreOffice recalculation failed: '+proc.stderr+' '+proc.stdout);
   const real=new ExcelJS.Workbook();await real.xlsx.load(fs.readFileSync(path.join(out,name+'.xlsx')));return real;
 };
 const get=(sheet,r,c)=>{const v=sheet.getCell(r,c).value;return typeof v==='object'&&v!==null?(v.result??''):v;};
 const eq=(actual,expected)=>{if(typeof expected==='number')assert.ok(Math.abs(actual-expected)<1e-7,actual+' != '+expected);else assert.equal(actual,expected);};
 const a=await calc('synthetic'),o=a.getWorksheet('Ofertas'),s=a.getWorksheet('Resumen'),v=a.getWorksheet('Simulador'),d=a.getWorksheet('Datos');
 const seaGain=157*.005+8*2*30/365,seaBase=4*(.1+.2)*30+41*.13+43*.14+73*.15;
 eq(get(o,sea1,15),seaBase+seaGain);eq(get(o,sea1,18),seaGain);eq(get(o,sea1,19),seaGain*12);
 eq(get(o,fen1,13),4*(.09+.1)*30);eq(get(o,fen1,14),157*.163706);eq(get(o,fen1,18),157*.008);eq(get(o,fen1,19),157*.008*12);
 eq(get(s,2,3),'ELIGE SOLO UNA');assert.match(get(v,sea1+6,10),/ELIGE SOLO UNA/);eq(get(s,2,5),'');
 const oneGain=157*.007;eq(get(o,one,14),157*.137);eq(get(o,one,18),oneGain);
 const gain2=100*.012+100*.005+(4*3+4*2)*60/365;
 assert.match(get(o,sea2,10),/^CONSULTAR/);eq(get(o,sea2,15),4*(.1+.2)*60+100*(.13+.14+.15)+gain2);
 eq(get(o,sea2,18),gain2);eq(get(o,sea2,19),gain2*6);eq(get(s,3,3),'PENDIENTE O NO APLICABLE');eq(get(s,3,5),'');
 eq(get(o,fen2,14),300*.129949);
 // No price required for zero-energy seasonal periods, actual period uses 30 real days.
 eq(get(d,7,43),'—');eq(get(d,7,45),.2);
 assert.match(get(v,fen3+6,10),/fijo estimado/);eq(get(o,fen3,18),7);eq(get(o,fen3,19),84);eq(get(o,fen3,20),3);
 eq(get(o,sea61,13),10*6*.1*45);eq(get(o,sea61,18),3);eq(get(o,sea61,19),3*365/45);
 eq(get(o,seaHigh,10),'PEDIR OFERTA SEA');eq(get(o,seaHigh,15),'');
 eq(get(o,seaPending,10),'PENDIENTE FACTURA');eq(get(o,seaPending,15),'');
 eq(get(v,sea1+6,6),30);eq(get(v,sea1+6,7),157);eq(get(v,sea1+6,8),'P1: 4 · P2: 4');
 eq(get(v,sea1+6,39),seaBase+seaGain);eq(get(v,sea1+6,41),seaGain);
 eq(get(v,sea1+6,24),.13+.005);eq(get(v,sea1+6,25),.14+.005);eq(get(v,sea1+6,26),.15+.005);
 eq(get(v,sea1+6,30),.1+2/365);eq(get(v,sea1+6,31),.2+2/365);
 const visibleTotal=(offer,supply)=>supply.period.energy.reduce((sum,kwh,i)=>sum+kwh*get(v,offer+6,24+i),0)+supply.period.power.reduce((sum,kw,i)=>sum+kw*supply.period.days*get(v,offer+6,30+i),0);
 for(const [offer,supply] of [[sea1,s1],[one,s1],[fen1,s1],[sea2,s2],[fen2,s2],[fen3,s3],[sea61,s61]])eq(visibleTotal(offer,supply),get(o,offer,15));
 for(const c of [24,30])assert.equal(sim.getCell(sea1+6,c).numFmt,'0.000000');
 eq(get(v,seaHigh+6,24),'');eq(get(v,seaPending+6,30),'');
 eq(get(v,fen3+6,24),.12);assert.notEqual(sim.getCell(sea1+6,24).protection?.locked,false);
 eq(get(v,3,4),2);eq(get(v,3,41),7+3);eq(get(v,3,42),84+3*365/45);
 assert.deepEqual(a.worksheets.filter(x=>x.state==='visible').map(x=>x.name),['Simulador','Datos']);
 // Re-edit only fees and choice; actual cost and quantities must remain unchanged.
 edit(fen1,1,0);edit(fen1,11,null);
 for(const c of [12,13,14])edit(sea1,c,null);
 // SEA does not read the blocked Feníe commission, even if a workbook is manually tampered with.
 sim.getCell(sea1+6,11).value=8;
 edit(sea2,13,10001);edit(fen2,11,0);
 const b=await calc('changed'),bo=b.getWorksheet('Ofertas'),bs=b.getWorksheet('Simulador');
 eq(get(bo,sea1,15),seaBase+8*2*30/365);eq(get(bo,sea1,18),8*2*30/365);
 eq(get(bo,fen1,13),4*(.09+.1)*30);eq(get(bo,fen1,14),157*.139949);eq(get(bo,fen1,18),157*.0002);
 eq(get(bo,sea1,16),s1.period.actual);eq(get(bs,sea1+6,7),157);
 eq(get(bo,sea2,10),'FEE NO VÁLIDO');eq(get(bo,sea2,15),'');eq(get(bs,sea2+6,24),'');
 eq(get(bo,fen2,10),'COMISIÓN NO VÁLIDA');eq(get(bo,fen2,15),'');
 eq(get(bs,3,4),3);
 const noCatalog=api.buildWorkbook(ExcelJS,{group:'Sin catálogo sintético',date:'2028-02-01',supplies:[s1],sea:[],fenie:[]});assert.equal(noCatalog.getWorksheet('Simulador').getCell('J8').value,'SIN RENOVACIÓN VIGENTE');
 const start=Date.now(),group=Array.from({length:300},(_,i)=>make(i+100,'2.0TD',30,[4,4],[41,43,73],'',4000));
 const big=api.buildWorkbook(ExcelJS,{group:'Grupo grande sintético',date:'2028-02-01',supplies:group,sea,fenie,references:{}});
 const raw=Buffer.from(await big.xlsx.writeBuffer()),ms=Date.now()-start,reopen=new ExcelJS.Workbook();await reopen.xlsx.load(raw);
 assert.equal(reopen.getWorksheet('Datos').rowCount,304);assert.equal(reopen.getWorksheet('Simulador').rowCount,907);assert.equal(reopen.getWorksheet('Ofertas').rowCount,901);assert.equal(reopen.getWorksheet('Periodos').rowCount,4501);
 assert.ok(reopen.getWorksheet('Simulador').autoFilter);assert.equal(reopen.getWorksheet('Simulador').getCell('A8').protection?.locked,false);
 console.log('GROUP 300 CUPS / 900 offers / 4500 period rows: '+raw.length+' bytes in '+ms+' ms.');
 console.log('PASS latest invoice editable fees, monthly/bimonthly/irregular annual gain, SEA/Feníe, limits, seasonal periods, one choice, exact period totals.');
})().catch(err=>{console.error(err);process.exitCode=1;});
