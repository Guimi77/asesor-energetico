'use strict';

const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const origin='https://review-layout.test';
const root=path.join(__dirname,'..');
const files=new Set(['index.html','styles.css','auth.css','ui-compact.css','energy-review.css','bt-action-theme.css','analysis-ui.js','alerts-ui.js','ui-info-tidy.js','i18n.js','assets/energia-bt-lateral.jpg','assets/energia-bt-inferior.jpg']);
const cups='ES0000000000000001AA';

async function setup(browser,role){
 const ctx=await browser.newContext({viewport:{width:1440,height:960}});
 await ctx.route('**/*',r=>{
   const u=new URL(r.request().url()),f=u.pathname.slice(1)||'index.html';
   return u.origin===origin&&files.has(f)?r.fulfill({path:path.join(root,f)}):r.abort();
 });
 const p=await ctx.newPage();await p.goto(origin);
 await p.evaluate(({role,cups})=>{
   document.body.classList.replace('auth-pending','auth-signed-in');
   window.ibtCurrentProfile={id:'synthetic-user',role,active:true};
   const data={
    clients:[{id:'client-a',name:'Cliente de prueba'},{id:'client-b',name:'Segundo cliente sintético'}],
    holders:[{id:'holder-a',client_id:'client-a',legal_name:'Titular ficticio'},{id:'holder-b',client_id:'client-b',legal_name:'Segundo titular ficticio'}],
    supplies:[{id:'supply-a',holder_id:'holder-a',cups,supply_name:'Suministro de prueba',status:'active'},{id:'supply-b',holder_id:'holder-b',cups:'ES0000000000000002AA',supply_name:'Suministro sintético B',status:'active'}],
    incidents:[
     {id:'alert-a',supply_id:'supply-a',title:'Coste por energía reactiva',status:'reviewing',severity:4,description:'El coste se repite en el periodo analizado.\nQué revisar: origen de la reactiva y el estado de la compensación.',detected_at:'2026-10-10'},
     {id:'alert-b',supply_id:'supply-b',title:'Aviso de prueba',status:'open',severity:2,description:'Revisar el detalle histórico del suministro.',detected_at:'2026-10-11'}
    ],
    invoices:[]
   };
   const rows=(list,scope={})=>{
     const promise=Promise.resolve({data:list,error:null});
     return Object.assign(promise,{
      order:()=>rows(list,scope),
      eq:(key,v)=>rows(list.filter(r=>r[key]===v)),
      in:(key,v)=>rows(list.filter(r=>v.includes(r[key]))),
      range:(start,end)=>rows(list.slice(start,end+1))
     });
   };
   window.reviewWrites=[];
   window.ibtSupabase={from(table){
    return {
     select:()=>{
      if(table!=='invoices'||!window.reviewInvoiceFault)return rows(data[table]);
      const failed={order:()=>failed,in:()=>failed,range:async()=>({data:null,error:{code:'57014',message:'statement timeout'}})};
      return failed;
     },
     update:patch=>({eq:async(key,id)=>{Object.assign(data[table].find(row=>row[key]===id),patch);reviewWrites.push({id,patch});return {error:null};}}),
     insert:payload=>({select:()=>({single:async()=>{
      const record={...payload, id:'created-alert',detected_at:'2026-10-12'};
      data[table].push(record);reviewWrites.push(payload);return {data:record,error:null};
     }})})
    };
   }};
   window.IBTHistoryRecommendations={build:({supplies})=>({items:supplies.flatMap(s=>s.id==='supply-a'?[{type:'reactive',supplyId:s.id,amount:42},{type:'power',supplyId:s.id}]:[])})};
   window.IBTHistoryUI={focusSupply:async(client,supply)=>{window.reviewFocus=[client,supply];return {ok:true};}};
 },{role,cups});
 await p.addScriptTag({url:origin+'/analysis-ui.js'});
 await p.addScriptTag({url:origin+'/alerts-ui.js'});
 return {ctx,p};
}
async function vis(p,section){
 const box=p.locator(section);
 for(const width of [1440,1024,768,390,320]){
   await p.setViewportSize({width,height:960});
   const result=await box.evaluate(el=>{
     const bounds=el.getBoundingClientRect();
     const children=[...el.querySelectorAll('select,button,article,summary')].filter(n=>n.getClientRects().length);
     return {inside:children.every(n=>n.getBoundingClientRect().right<=bounds.right+1),trim:el.scrollWidth<=el.clientWidth+1};
   });
   assert.deepEqual(result,{inside:true,trim:true},section+' at '+width);
 }
 if(process.env.EBT_QA_DIR){
  for(const width of [390,1440]){
   await p.setViewportSize({width,height:960});
   await box.screenshot({path:path.join(process.env.EBT_QA_DIR,section.slice(1)+'-'+width+'.png')});
  }
 }
}
(async()=>{
 const browser=await chromium.launch();
 try{
  {
   const {ctx,p}=await setup(browser,'admin');
   await p.locator('[data-view=alertas]').click();
   await p.locator('.alert-card[data-id=alert-a]').waitFor();
   assert.equal(await p.locator('.alert-card').count(),2);
   assert.equal(await p.locator('#alertsPdfReport').isDisabled(),true);
   await vis(p,'#alertasView');
   await p.locator('#alertsClient').selectOption('client-a');
   assert.equal(await p.locator('.alert-card').count(),1);
   assert.equal(await p.locator('#alertsPdfReport').isEnabled(),true);
   await p.locator('.alert-status').selectOption('resolved');
   await p.locator('.alerts-empty').waitFor();
   await p.locator('#alertsStatus').selectOption('resolved');
   assert.equal(await p.locator('.alert-status').inputValue(),'resolved');
   assert.equal(await p.evaluate(()=>reviewWrites[0].patch.status),'resolved');
   await p.evaluate(c=>IBTAlertsUI.openForSupplies([c]),cups);
   await p.locator('#clearAlertsSupplyFocus').waitFor();
   await p.locator('#clearAlertsSupplyFocus').click();
   assert.equal(await p.locator('#clearAlertsSupplyFocus').count(),0);
   await p.locator('[data-view=analisis]').click();
   const group=p.locator('.analysis-client-group');
   await group.waitFor();
   assert.equal(await p.locator('.analysis-item').count(),2);
   await vis(p,'#analisisView');
   await group.locator('summary').click();
   assert.equal(await p.locator('.analysis-item').first().isVisible(),false);
   await group.locator('summary').click();
   const priority=p.locator('.analysis-item-priority');
   await priority.locator('.analysis-add-alert').click();
   await priority.locator('.analysis-add-alert:disabled').waitFor();
   await p.getByText('En Alertas ✓',{exact:true}).waitFor();
   await p.locator('.analysis-item:not(.analysis-item-priority)').locator('.analysis-dismiss').click();
   await p.getByText('Descartado ✓',{exact:true}).waitFor();
   await priority.locator('.analysis-history-link').click();
   assert.deepEqual(await p.evaluate(()=>reviewFocus),['client-a','supply-a']);
   await ctx.close();
  }
  {
   const {ctx,p}=await setup(browser,'client');
   assert.equal(await p.locator('[data-view=alertas]').isVisible(),false);
   await p.locator('[data-view=analisis]').click();
   await p.locator('.analysis-customer-contact').waitFor();
   await vis(p,'#analisisView');
   assert.equal(await p.locator('.analysis-alert-actions').count(),0);
   assert.equal(await p.locator('.analysis-contact-chat').getAttribute('href'),'https://wa.me/34636078960');
   assert.match(await p.locator('.analysis-contact-actions [href^=mailto]').getAttribute('href'),/^mailto:energia@electricabt\.com$/);
   await ctx.close();
  }
  {
   const {ctx,p}=await setup(browser,'admin');
   await p.evaluate(()=>{window.reviewInvoiceFault=true;});
   await p.locator('[data-view=analisis]').click();
   await p.locator('#analysisRetry').waitFor();
   assert.match(await p.locator('.analysis-error').innerText(),/ha tardado demasiado/);
   assert.equal(await p.locator('.analysis-kpis').count(),0);
   assert.equal(await p.locator('#analysisClient').isVisible(),true);
   await p.evaluate(()=>{window.reviewInvoiceFault=false;});
   await p.locator('#analysisRetry').click();
   await p.locator('.analysis-client-group').waitFor();
   assert.equal(await p.locator('.analysis-item').count(),2);
   await p.locator('#analysisClient').selectOption('client-b');
   await p.locator('.analysis-empty').waitFor();
   assert.equal(await p.locator('.analysis-item').count(),0);
   await ctx.close();
  }
  console.log('Alertas y Análisis: mobile and desktop layout, filters, state changes, keep/discard, History and client permissions.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
