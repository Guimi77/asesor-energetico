'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),ExcelJS=require('exceljs'),JSZip=require('jszip');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<main><div id="historicoView"></div></main>');
  await page.addScriptTag({path:require.resolve('exceljs/dist/exceljs.min.js')});await page.addScriptTag({path:require.resolve('jszip/dist/jszip.min.js')});
  await page.addScriptTag({path:'report-template-config.js'});await page.addScriptTag({path:'client-workbook-layout.js'});await page.addScriptTag({path:'history-maximeter-estimates.js'});await page.addScriptTag({path:'history-client-export.js'});await page.addScriptTag({path:'history-recommendations.js'});
  await page.evaluate(()=>{
   const clients=[{id:'c',name:'SYNTHETIC GROUP'},{id:'other',name:'OTHER CLIENT'}],holders=[{id:'h',client_id:'c',legal_name:'SYNTHETIC A'},{id:'h2',client_id:'c',legal_name:'SYNTHETIC B'},{id:'hx',client_id:'other',legal_name:'OUT OF SCOPE'}];
   const supplies=[{id:'s',holder_id:'h',cups:'TEST-CUPS-001',supply_name:'Test Site 1',city:'Test City',current_tariff:'3.0TD',current_contract_number:'CURRENT-ONLY'},{id:'s2',holder_id:'h2',cups:'TEST-CUPS-002',supply_name:'Test Site 2'},{id:'sx',holder_id:'hx',cups:'FOREIGN-CUPS',supply_name:'Foreign Site'}];
   const row=(id,supply_id,start,end,kwh,total)=>({id,invoice_number:id,supply_id,billing_start:start,billing_end:end,validation_status:'valid',tariff:'2.0TD',retailer:'TEST RETAILER',distributor:'TEST DISTRIBUTOR',consumption_kwh:kwh,energy_cost_eur:kwh*.1,power_cost_eur:0,excess_cost_eur:0,reactive_cost_eur:0,compensation_eur:0,social_bonus_eur:0,meter_rental_eur:0,distributor_charges_eur:0,electricity_tax_eur:0,vat_eur:0,igic_eur:0,other_cost_eur:total-kwh*.1,total_eur:total,invoice_energy_periods:[{period:1,consumption_kwh:kwh,energy_cost_eur:kwh*.1,unit_price_eur_kwh:.1}],invoice_power_periods:[{period:1,contracted_kw:5,billed_power_eur:0,unit_price_eur_kw_day:0}],invoice_maximeters:[],invoice_adjustments:[]});
   const invoices=[row('A-JAN','s','2026-01-01','2026-01-31',100,20),row('A-FEB','s','2026-02-01','2026-02-28',300,90),row('A-NEXT-YEAR','s','2027-01-01','2027-01-31',50,10),row('B-JAN','s2','2026-01-01','2026-01-31',20,8),row('FOREIGN','sx','2026-01-01','2026-01-31',999,999)];
   window.testDB={clients,holders,supplies,invoices};window.ibtCurrentProfile={id:'synthetic-user',role:'admin'};window.queryCount=0;window.queryDelay=0;window.failNextInvoices=false;
   window.aliasCalls=0;window.invoiceReads=0;window.ibtSupabase={async rpc(name){if(name==='get_internal_aliases'){window.aliasCalls++;return {data:{clients:{c:'Àlies de Prova',other:'Àlies d’un altre'}},error:null};}return {data:null,error:null};},from(table){window.queryCount++;if(table==='invoices')window.invoiceReads++;let rows=window.testDB[table]||[];const q={select(){return q},order(){return q},eq(k,v){rows=rows.filter(r=>r[k]===v);return q},in(k,v){rows=rows.filter(r=>v.includes(r[k]));return q},gte(k,v){rows=rows.filter(r=>r[k]>=v);return q},lte(k,v){rows=rows.filter(r=>r[k]<=v);return q},lt(k,v){rows=rows.filter(r=>r[k]<v);return q},is(k,v){rows=rows.filter(r=>(r[k]??null)===v);return q},range(start,end){rows=rows.slice(start,end+1);return q},then(resolve,reject){const fail=table==='invoices'&&window.failNextInvoices;if(fail)window.failNextInvoices=false;return new Promise(r=>setTimeout(()=>r({data:structuredClone(rows),error:fail?new Error('Synthetic query failure'):null}),window.queryDelay)).then(resolve,reject);}};return q;}};
   window.EnergyMaster={find(){throw Error('Historical reports must not use local master!');}};
  });
  await page.addScriptTag({path:'history-ui.js'});await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}})));
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#historyExportClient')?.disabled);
  assert.equal(await page.inputValue('#historyClientSearch'),'');
  assert.match(await page.textContent('#historyContent'),/Selecciona un cliente/);
  assert.equal(await page.evaluate(()=>window.invoiceReads),0);
  assert.equal(await page.isDisabled('#historyExportClient'),true);
  await page.fill('#historyClientSearch','alies');
  assert.equal(await page.locator('#historyClientMenu [role=option]').count(),2);
  await page.press('#historyClientSearch','Enter');
  assert.equal(await page.evaluate(()=>window.invoiceReads),0);
  await page.fill('#historyClientSearch','alies de prova');
  await page.press('#historyClientSearch','Enter');
  await ready();
  assert.equal(await page.inputValue('#historyClientSearch'),'SYNTHETIC GROUP');
  await page.fill('#historyClientSearch','');
  await page.press('#historyClientSearch','Enter');
  assert.match(await page.textContent('#historyContent'),/Selecciona un cliente/);
  assert.equal(await page.isDisabled('#historyExportClient'),true);
  await page.fill('#historyClientSearch','SYNTHETIC GROUP');
  await page.press('#historyClientSearch','Enter');
  await ready();assert.equal(await page.locator('.history-table tbody tr').count(),4);assert.equal(await page.locator('.history-chart').count(),3);
  await page.fill('#historyHolderSearch','SYNTHETIC A');await page.press('#historyHolderSearch','Enter');await ready();await page.fill('#historySupplySearch','TEST-CUPS-001');await page.press('#historySupplySearch','Enter');await ready();
  const downloadOne=async()=>{const event=page.waitForEvent('download');await page.click('#historyExportClient');const d=await event;const path=await d.path();return {name:d.suggestedFilename(),buffer:fs.readFileSync(path)};};
  const queries=await page.evaluate(()=>window.queryCount),file=await downloadOne();assert(file.name.endsWith('.xlsx'));assert(file.name.includes('2027-01-31'));
  assert.equal(await page.evaluate(()=>window.queryCount),queries,'Export must not query or alter Supabase');
  const wb=new ExcelJS.Workbook();await wb.xlsx.load(file.buffer);
  assert.deepEqual(wb.worksheets.map(w=>w.name),['RESUMEN TOTAL','Test Site 1','SUMINISTROS','PERIODOS','DETALLE P1-P6']);
  const periods=wb.getWorksheet('PERIODOS');assert.equal(periods.rowCount,7);assert.equal(periods.getCell('U5').value,20);assert.equal(periods.getCell('U6').value,90);assert.equal(periods.getCell('U7').value,10);assert.equal(periods.getCell('W6').result,.3);
  const s=wb.getWorksheet('Test Site 1');assert.equal(s.getCell('A5').value,'ENERO 2026');assert.equal(s.getCell('A17').value,'ENERO 2027');assert.equal(s.getCell('C18').result,120);assert.match(s.getCell('B5').formula,/SUMIFS/);assert.equal(s.getCell('B7').value,null,'Missing March remains blank');assert.equal(s.getImages().length,4);assert.equal(wb.getWorksheet('RESUMEN TOTAL').getImages().length,4);
  const anchors=s.getImages().map(i=>i.range.tl.nativeRow);assert(anchors[0]>18&&anchors[1]-anchors[0]===17&&anchors[2]-anchors[1]===17&&anchors[3]-anchors[2]===17);
  assert.equal(wb.getWorksheet('SUMINISTROS').getCell('G5').value,'2.0TD','Use observed tariff, not future/current master tariff');
  const zipXml=await JSZip.loadAsync(file.buffer),strings=await zipXml.file('xl/sharedStrings.xml').async('string');assert(!strings.includes('FOREIGN'));assert(!strings.includes('TEST-CUPS-002'));
  fs.mkdirSync('test-output',{recursive:true});fs.writeFileSync('test-output/history-export-synthetic.xlsx',file.buffer);
  await page.fill('#historyFrom','2026-01-15');await page.locator('#historyFrom').dispatchEvent('change');await ready();await page.fill('#historyTo','2026-01-20');await page.locator('#historyTo').dispatchEvent('change');await ready();
  const partial=await downloadOne(),pwb=new ExcelJS.Workbook();await pwb.xlsx.load(partial.buffer);assert.equal(pwb.getWorksheet('PERIODOS').rowCount,5);assert.equal(pwb.getWorksheet('PERIODOS').getCell('U5').value,20);assert.match(pwb.subject,/sin prorrateo/);
  await page.fill('#historyFrom','');await page.locator('#historyFrom').dispatchEvent('change');await ready();await page.fill('#historyTo','');await page.locator('#historyTo').dispatchEvent('change');await ready();
  await page.evaluate(()=>{window.queryDelay=100;const from=document.querySelector('#historyFrom'),to=document.querySelector('#historyTo');from.value='2026-02-01';from.dispatchEvent(new Event('change'));to.value='2026-02-28';to.dispatchEvent(new Event('change'));});
  assert(await page.locator('#historyExportClient').isDisabled());await ready();assert.equal(await page.locator('.history-table tbody tr').count(),1);assert.match(await page.locator('.history-table tbody').innerText(),/01\/02\/2026/);
  const feb=await downloadOne(),fwb=new ExcelJS.Workbook();await fwb.xlsx.load(feb.buffer);assert.equal(fwb.getWorksheet('PERIODOS').getCell('U5').value,90);
  await page.fill('#historyFrom','2028-01-01');await page.locator('#historyFrom').dispatchEvent('change');await page.waitForTimeout(350);assert(await page.locator('#historyExportClient').isDisabled());
  await page.evaluate(()=>{window.queryDelay=0;window.failNextInvoices=true;const el=document.querySelector('#historyFrom');el.value='';el.dispatchEvent(new Event('change'));});await page.waitForSelector('.history-error');assert(await page.locator('#historyExportClient').isDisabled());
  await page.fill('#historyTo','');await page.locator('#historyTo').dispatchEvent('change');await ready();await page.fill('#historySupplySearch','Todos los CUPS');await page.press('#historySupplySearch','Enter');await ready();await page.fill('#historyHolderSearch','Todos los titulares');await page.press('#historyHolderSearch','Enter');await ready();
  const groupDownload=await downloadOne();assert(groupDownload.name.endsWith('.zip'));const zipped=await JSZip.loadAsync(groupDownload.buffer);const files=Object.keys(zipped.files).filter(n=>n.endsWith('.xlsx'));assert.equal(files.length,2);
  for(const n of files){const book=new ExcelJS.Workbook();await book.xlsx.load(await zipped.file(n).async('nodebuffer'));const w=book.getWorksheet('PERIODOS');assert.equal(new Set(w.getRows(5,w.rowCount-4).map(r=>r.getCell(2).value)).size,1);}
  const aliasCalls=await page.evaluate(()=>window.aliasCalls);
  await page.evaluate(()=>{window.testDB.clients=window.testDB.clients.filter(c=>c.id==='c');window.ibtCurrentProfile={id:'synthetic-client',role:'client'};window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}}));});await ready();assert.equal(await page.locator('#historyClient').count(),0);assert.equal(await page.locator('#historyClientSearch').count(),0);assert.equal(await page.evaluate(()=>window.aliasCalls),aliasCalls);
  await page.locator('.history-detail-btn').first().click();assert.match(await page.locator('#historyDetailHost').innerText(),/periodos/i);assert.equal(await page.locator('.history-chart').count(),3);
  const excessBytes=await page.evaluate(async()=>{
    const db=window.testDB,row=structuredClone(db.invoices.find(x=>x.id==='A-JAN'));
    row.compensation_eur=-4.42;
    row.invoice_compensation_periods=[
      {period:1,exported_kwh:47.99,unit_price_eur_kwh:.03,amount_eur:-1.44,vat_rate_pct:21},
      {period:2,exported_kwh:56.56,unit_price_eur_kwh:.03,amount_eur:-1.70,vat_rate_pct:21},
      {period:3,exported_kwh:42.53,unit_price_eur_kwh:.03,amount_eur:-1.28,vat_rate_pct:21}
    ];
    const saved=[];
    await window.IBTHistoryClientExport.exportSelection({client:db.clients[0],holders:db.holders,supplies:db.supplies,records:[row]},{save:async(blob,name)=>saved.push([...new Uint8Array(await blob.arrayBuffer())])});
    return saved[0];
  });
  const excessBook=new ExcelJS.Workbook();await excessBook.xlsx.load(Buffer.from(excessBytes));
  const excessSheet=excessBook.getWorksheet('Test Site 1');
  assert.equal(excessSheet.getCell('H5').value,147.08);
  assert.equal(excessSheet.getCell('I5').value,-4.42);
  assert.equal(excessSheet.getImages().length,6);
  assert.equal(excessBook.getWorksheet('PERIODOS').getCell('AE5').value,147.08);
  const excessDetail=excessBook.getWorksheet('DETALLE P1-P6');
  assert.equal(excessDetail.getCell('S5').value,47.99);
  assert.equal(excessDetail.getCell('U5').value,-1.44);
  assert.equal(excessDetail.getCell('V5').value,21);
  await page.screenshot({path:'test-output/history-export-controls.png',fullPage:false});
  const collision=await page.evaluate(async()=>{const db=window.testDB;const result=[];await window.IBTHistoryClientExport.exportSelection({client:db.clients[0],holders:db.holders.map(h=>({...h,legal_name:'Same/name'})),supplies:db.supplies,records:db.invoices},{save:async(blob,name)=>{result.push(name,[...new Uint8Array(await blob.arrayBuffer())])}});return result;});assert.equal(Object.keys((await JSZip.loadAsync(Buffer.from(collision[1]))).files).filter(n=>n.endsWith('.xlsx')).length,2);
  // A filtered view can still use prior months from the same authorized supply.
  await page.evaluate(()=>{
    const db=window.testDB, seed=db.invoices[0];
    const sample=(id,m,kw,s='s')=>({...seed,id,invoice_number:id,supply_id:s,tariff:'3.0TD',
      billing_start:'2026-'+m+'-01',billing_end:'2026-'+m+'-30',
      invoice_power_periods:Array.from({length:6},(_,i)=>({period:i+1,contracted_kw:42,billed_power_eur:0})),
      invoice_maximeters:Array.from({length:6},(_,i)=>({period:i+1,maximeter_kw:i===1&&kw!==42?0:kw,
        reliable:true,source:'FENIE · tabla maxímetro'}))
    });
    db.invoices=[sample('P6','06',10),sample('P7','07',20),sample('P8','08',30),sample('P9','09',42),
      sample('FOREIGN-REFERENCE','06',900,'sx')];
    const el=document.querySelector('#historyFrom');el.value='2026-09-01';el.dispatchEvent(new Event('change'));
  });
  await ready();
  assert.equal(await page.locator('.history-table tbody tr').count(),1);
  await page.locator('.history-detail-btn').first().click();
  const maxView=await page.locator('#historyDetailHost').innerText();
  assert.match(maxView,/20,000 Estimada \(3 meses\)/);
  assert.match(maxView,/Sin dato/);
  const maxFile=await downloadOne(),maxBook=new ExcelJS.Workbook();await maxBook.xlsx.load(maxFile.buffer);
  const maxSheet=maxBook.getWorksheet('DETALLE P1-P6');
  assert.equal(maxSheet.getCell('J5').value,42);
  assert.equal(maxSheet.getCell('M5').value,20);
  assert.equal(maxSheet.getCell('N5').value,'Estimada (3 meses)');
  assert.equal(maxSheet.getCell('M6').value,null);
  assert.match(maxSheet.getCell('N6').value,/Sin dato/);
  assert.equal(maxBook.getWorksheet('PERIODOS').rowCount,5);
  assert.equal(maxBook.getWorksheet('PERIODOS').getCell('A5').value,'P9');
  assert.deepEqual(errors,[]);console.log('PASS: real XLSX/ZIP generation, cached formulas, conditional excess charts/data, years, all four filters, query races, failed/empty states, per-holder isolation, scoped client access, preserved UI charts/detail, no PDF or browser-master access. Synthetic data only; production RLS not simulated.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
