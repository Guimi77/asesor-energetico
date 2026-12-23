'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const excelPath=process.env.EBT_EXCELJS_MODULE||require.resolve('exceljs/dist/exceljs.min.js'),ExcelJS=require(excelPath);
const source=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const index=source('index.html'),styles=[...index.matchAll(/<link[^>]+href="([^"?]+)[^"]*"/g)].map(m=>m[1]).filter(x=>!/^https?:/.test(x)).map(source).join('\n');
const html=index.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'').replace(/<img\b[^>]*>/gi,'')+'<style>'+styles+'</style><style>#authGate{display:none!important}</style>';
(async()=>{
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox']});
try {
 const page=await browser.newPage({bypassCSP:true,acceptDownloads:true});page.setDefaultTimeout(10000);await page.route('**/*',r=>r.abort());
 await page.setContent(html);
 await page.evaluate(()=>{
  history.replaceState=()=>{};history.pushState=()=>{};
  document.body.classList.remove('auth-pending');document.body.classList.add('auth-signed-in');
  const storage=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)}});
  window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
  const supplies=['a','b','c'].map((id,i)=>({clientId:'client-'+id,holderId:'holder-'+id,supplyId:'supply-'+id,client:'Cliente '+id,holder:'Titular '+id,cups:'ES'+String(i+1).padStart(16,'0')+'AA0F',type:'EMPRESA',tariff:'2.0TD',alias:'=TEST-'+id,address:'SINTETICA',p1:4,p2:4,iban:'SYNTHETIC_SECRET',email:'SECRET@example.com',...(i<2?{portfolioId:'group-1',portfolioName:'GRUPO SINTETICO'}:{})}));
  localStorage.setItem('ibt-energy-master-v1',JSON.stringify(supplies));
  window.qa={rpc:0,reads:[]};const group={ok:true,groups:[{id:'group-1',name:'GRUPO SINTETICO'}],members:{'supply-a':'group-1','supply-b':'group-1'}};
  window.ibtSupabase={rpc(name){if(name==='get_sea_tariff_catalog')return Promise.resolve({data:[{access:'2.0TD',offer:'ABF 3P 15',verified:true,active:true,from:'2020-01-01',until:'2099-12-31',version:'SYNTHETIC',powerUnit:'EUR_KW_DAY',power:[.1,.2],energy:[.13,.14,.15]}],error:null});if(name!=='get_internal_supply_portfolios')throw Error('Unexpected '+name);window.qa.rpc++;return Promise.resolve({data:group,error:null});},from(table){const q={select(fields){window.qa.reads.push({table,fields});return q;},in(field,ids){if(ids.includes('supply-c'))throw Error('wrong scope');return q;},eq(){return q;},is(){return q;},order(){return q;},range(){return Promise.resolve({data:[],error:null});},then(ok,no){return Promise.resolve({data:[],error:null}).then(ok,no);}};return q;}};
  window.IBTSeaTariffs={refresh:async()=>{throw Error('The group export must not refresh simulator UI.');}};
  window.IBTFenieTariffs={refresh:async()=>{throw Error('The group export must not refresh simulator UI.');}};
 });
 await page.addScriptTag({path:excelPath});
 for(const f of ['simulator-core.js','simulator-invoice-adapter.js','simulator-fenie-catalog.js','simulator-fenie-scenario.js','master-v2.js','simulator-group-workbook.js','simulator-group-export-ui.js'])await page.addScriptTag({content:source(f)});
 await page.click('.sidebar [data-view="clientes"]');
 const b=page.locator('.group-sim-export');assert.equal(await b.count(),1);
 const [download]=await Promise.all([page.waitForEvent('download'),b.click()]);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(fs.readFileSync(await download.path()));
 assert.deepEqual(wb.worksheets.filter(x=>x.state==='visible').map(x=>x.name),['Simulador','Datos']);
 const data=wb.getWorksheet('Datos');assert.equal(data.rowCount,6);
 assert.deepEqual([data.getCell('A5').value,data.getCell('A6').value].sort(),['ES0000000000000001AA0F','ES0000000000000002AA0F']);
 assert.equal(typeof data.getCell('B5').value,'string');
 for(const sheet of wb.worksheets)sheet.eachRow(row=>row.eachCell(c=>assert.ok(!String(c.value).includes('SYNTHETIC_SECRET')&&!String(c.value).includes('SECRET@example.com'))));
 assert.equal((await page.evaluate(()=>window.qa)).rpc,2);
 await page.evaluate(()=>{window.ibtCurrentProfile.role='client';window.dispatchEvent(new Event('ibt-role-changed'));});
 const n=await page.evaluate(()=>window.qa.rpc);
 if(await b.count())await b.click();
 assert.equal(await page.evaluate(()=>window.qa.rpc),n);
 console.log('PASS native Clientes exact group XLSX download, input formula-as-text, private field exclusion, role guard.');
}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
