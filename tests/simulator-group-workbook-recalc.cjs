'use strict';
// Manual/CI integration when soffice and python openpyxl are available. Native
// formulas are recalculated by a real spreadsheet program, not a JS mock.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const ExcelJS=require(process.env.EBT_EXCELJS_MODULE||'exceljs');
const api=require('../simulator-group-workbook.js');
const make=(i,access='2.0TD')=>({id:'s'+i,cups:'ES'+String(i).padStart(16,'0')+'AA0F',name:'Sintético '+i,access,power:access==='2.0TD'?[4,4]:[22,22,22,22,22,22]});
const evidence={source:'Histórico anual verificado.',days:365,from:'2027-01-01',to:'2027-12-31',power:[4,4],energy:[1500,1000,1500],current:1000,accredited:true};
const s2={...make(1),evidence},pending={...make(2),evidence:{source:'Sin facturas válidas.',days:null,power:[4,4],energy:[null,null,null],current:null}};
const s3={...make(3,'3.0TD'),evidence:{days:366,from:'2028-01-01',to:'2028-12-31',power:Array(6).fill(22),energy:Array(6).fill(5000),current:9000,source:'Histórico'}};
const sea=[
 {access:'2.0TD',offer:'ABF 3P 15',verified:true,active:true,from:'2028-01-01',until:'2028-12-31',version:'SYNTHETIC',powerUnit:'EUR_KW_DAY',power:[.1,.2],energy:[.13,.14,.15],annualKwhMax:8000},
 {access:'3.0TD',offer:'ABF 6P',verified:true,active:true,from:'2028-01-01',until:'2028-12-31',version:'SYNTHETIC',powerUnit:'EUR_KW_YEAR',power:Array(6).fill(36.5),energy:Array(6).fill(.1),annualKwhMax:30000}
];
const s61={...make(4,'6.1TD'),evidence:{days:365,power:Array(6).fill(10),energy:Array(6).fill(1000),current:2000,source:'Histórico sintético'}};
const sea61={...sea[1],access:'6.1TD',offer:'ABF 6P P0'};
const single={...sea[0],offer:'ABF 1P 15',energy:[.13,.13,.13]};
const fenie=[{state:'active',effective_from:'2028-01-01',offers:[
 {offer:'2.0TD:Fijo Energético 1P',until:'2028-12-31',power:[.09,.1],energy:[.14,.14,.14],pricingModel:'fixed20_reference_350_v1',renewal:{from:'2028-01-01',until:'2028-12-31',power:[.09,.1],energy:[.15,.15,.15]}},
 {offer:'3.0TD:Megavatio',until:'2028-12-31',power:Array(6).fill(.08),energy:Array(6).fill(.12)}
]}];
(async()=>{
 const dir=process.env.EBT_QA_DIR||fs.mkdtempSync(path.join(os.tmpdir(),'group-workbook-'));
 fs.mkdirSync(dir,{recursive:true});const out=path.join(dir,'recalc');fs.mkdirSync(out,{recursive:true});
 const wb=api.buildWorkbook(ExcelJS,{group:'Grupo sintético',date:'2028-02-01',supplies:[s2,pending,s3,s61],sea:[...sea,single,sea61],fenie,references:{'3.0TD:Megavatio':{min:4,max:4,monthly:3,kind:'product'}}});
 const data=wb.getWorksheet('Datos CUPS'),offers=wb.getWorksheet('Ofertas'),periods=wb.getWorksheet('Periodos');
 const find=(s,provider,variant='',offer)=>{let match;offers.eachRow((row,i)=>{if(row.getCell(2).value===s.cups&&row.getCell(5).value===provider&&row.getCell(7).value===variant&&(!offer||row.getCell(6).value===offer))match=i;});return match;};
 const detail=(s,offer,concept,p)=>{let match;periods.eachRow((row,i)=>{if(row.getCell(1).value===s.cups&&row.getCell(3).value===offer&&row.getCell(5).value===concept&&row.getCell(6).value===p)match=i;});assert.ok(match);return match;};
 const sea1=find(s2,'SEA','','ABF 3P 15'),fen1=find(s2,'Feníe','Captación'),sea2=find(pending,'SEA','','ABF 3P 15'),fen2=find(pending,'Feníe','Captación'),sea3=find(s3,'SEA'),fen3=find(s3,'Feníe');
 assert.ok([sea1,fen1,sea2,fen2,sea3,fen3].every(Boolean));
 // Change both fee dimensions of first SEA, test Fenie commission and duplicate selection.
 offers.getCell(sea1,11).value=5;offers.getCell(sea1,12).value=2;offers.getCell(sea1,1).value=1;
 offers.getCell(fen1,11).value=8;offers.getCell(fen1,1).value=1;
 // Pending CUPS completes quantities manually: eligibility becomes live.
 data.getCell(3,7).value=365;for(let i=0;i<3;i++)data.getCell(3,i+16).value=[1500,1000,1500][i];data.getCell(3,9).value=1000;
 offers.getCell(fen2,11).value=.2;offers.getCell(fen2,1).value=1;
 offers.getCell(fen3,1).value=1;
 // Second supply, distinct period overrides; a blank follows the common fee,
// zero explicitly overrides it. First supply's 1P product must link all energy.
const seaSingle=find(s2,'SEA','','ABF 1P 15'),sp1=detail(s2,'ABF 1P 15','Energía','P1'),sp2=detail(s2,'ABF 1P 15','Energía','P2'),sp3=detail(s2,'ABF 1P 15','Energía','P3');
offers.getCell(seaSingle,11).value=4;
periods.getCell(sp1,13).value=7;
assert.equal(periods.getCell(sp1,13).protection?.locked,false);
assert.notEqual(periods.getCell(sp2,13).protection?.locked,false);
assert.notEqual(periods.getCell(sp3,13).protection?.locked,false);
offers.getCell(sea2,11).value=5;offers.getCell(sea2,12).value=2;
const ep1=detail(pending,'ABF 3P 15','Energía','P1'),ep2=detail(pending,'ABF 3P 15','Energía','P2'),ep3=detail(pending,'ABF 3P 15','Energía','P3'),pp1=detail(pending,'ABF 3P 15','Potencia','P1');
periods.getCell(ep1,13).value=12;periods.getCell(ep2,13).value=0;periods.getCell(pp1,13).value=3;
const file=path.join(dir,'synthetic.xlsx');
 fs.writeFileSync(file,Buffer.from(await wb.xlsx.writeBuffer()));
 const proc=spawnSync(process.env.EBT_SOFFICE||'soffice',['-env:UserInstallation=file://'+path.join(dir,'profile'),'--headless','--convert-to','xlsx','--outdir',out,file],{encoding:'utf8',timeout:120000});
 if(proc.error||proc.status!==0)throw Error('LibreOffice recalculation failed: '+proc.stderr+' '+proc.stdout);
 const recalc=path.join(out,'synthetic.xlsx');assert.ok(fs.existsSync(recalc));
 const real=new ExcelJS.Workbook();await real.xlsx.load(fs.readFileSync(recalc));const o=real.getWorksheet('Ofertas'),s=real.getWorksheet('Resumen'),d=real.getWorksheet('Datos CUPS');
 const value=(sheet,r,c)=>{const a=sheet.getCell(r,c).value;return typeof a==='object'&&a!==null?(a.result??''):a;};
 const equal=(a,b)=>{if(typeof b==='number')assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);else assert.equal(a,b)};
 // SEA 4kW each * (.1+.2) * 365 + 560 energy; fee 5*4MWh + 2*8kW.
 equal(value(o,sea1,15),438+560+20+16);equal(value(o,sea1,19),36);
 equal(value(o,fen1,14),4000*.153706);equal(value(o,fen1,19),32);
 equal(value(s,2,5),'ELIGE SOLO UNA');equal(value(s,2,7),'');
 equal(value(d,3,23),'COMPLETO');equal(value(o,fen2,14),4000*.129949);
 equal(value(s,3,7),8*0+4*(.09+.1)*365+4000*.129949);
 const pd=real.getWorksheet('Periodos');
equal(value(pd,ep1,9),12);equal(value(pd,ep2,9),0);equal(value(pd,ep3,9),5);
equal(value(o,sea2,15),438+560+45.5);equal(value(o,sea2,19),45.5);
for(const row of [sp1,sp2,sp3])equal(value(pd,row,9),7);
equal(value(o,seaSingle,14),4000*.137);equal(value(o,seaSingle,19),28);
equal(value(o,fen3,19),156);equal(value(o,sea3,13),22*6*.1*366);
 equal(value(s,4,5),'ELEGIDA');equal(value(s,4,9),156);
 equal(value(d,5,23),'COMPLETO');const offer61=find(s61,'SEA');assert.ok(offer61);equal(value(o,offer61,10),'OK');equal(value(o,offer61,13),10*6*.1*365);
 const totals=6+1;equal(value(s,totals,9),156+0.8);
 // Change initial historical quantities and exceed the SEA group consumption limit.
 data.getCell(2,16).value=20000;
 offers.getCell(fen1,1).value=0;
 // Paste bypassing Excel validation must not leave a comparable offer.
 periods.getCell(ep2,13).value=10001;
 const second=path.join(dir,'changed.xlsx');fs.writeFileSync(second,Buffer.from(await wb.xlsx.writeBuffer()));
 const proc2=spawnSync(process.env.EBT_SOFFICE||'soffice',['-env:UserInstallation=file://'+path.join(dir,'profile'),'--headless','--convert-to','xlsx','--outdir',out,second],{encoding:'utf8',timeout:120000});
 if(proc2.error||proc2.status!==0)throw Error('Second calculation failed: '+proc2.stderr);
 const changed=new ExcelJS.Workbook();await changed.xlsx.load(fs.readFileSync(path.join(out,'changed.xlsx')));
 equal(value(changed.getWorksheet('Ofertas'),sea1,10),'PEDIR OFERTA SEA');
 equal(value(changed.getWorksheet('Resumen'),2,5),'NO APLICABLE');
 equal(value(changed.getWorksheet('Datos CUPS'),2,24),'');
 equal(value(changed.getWorksheet('Ofertas'),sea2,10),'FEE NO VÁLIDO');
 equal(value(changed.getWorksheet('Ofertas'),sea2,15),'');
 const start=Date.now();
 const group=Array.from({length:300},(_,i)=>({...make(i+100),evidence}));
 const big=api.buildWorkbook(ExcelJS,{group:'Grupo grande sintético',date:'2028-02-01',supplies:group,sea,fenie,references:{}});
 const raw=Buffer.from(await big.xlsx.writeBuffer());const elapsed=Date.now()-start;
 const reopen=new ExcelJS.Workbook();await reopen.xlsx.load(raw);
 assert.equal(reopen.getWorksheet('Datos CUPS').rowCount,301);
 assert.equal(reopen.getWorksheet('Ofertas').rowCount,901);
 assert.equal(reopen.getWorksheet('Periodos').rowCount,4501);
 assert.ok(reopen.getWorksheet('Ofertas').autoFilter);
 assert.equal(reopen.getWorksheet('Ofertas').getCell('A2').protection?.locked,false);
 assert.ok(reopen.getWorksheet('Ofertas').getCell('O2').value.formula);
 console.log('GROUP 300 CUPS / 900 offers / 4500 period rows: '+raw.length+' bytes in '+elapsed+' ms, reopened with formulas and filters.');
 console.log('PASS real Excel formulas after LibreOffice recalculation: costs, editable quantities, thresholds, gains, one choice per CUPS, subtotals.');
})().catch(e=>{console.error(e);process.exitCode=1;});
