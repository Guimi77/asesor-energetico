'use strict';
// Production shell, styles and compact hierarchy with synthetic data only.
// This must catch badges mounted in the hidden duplicate client heading.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const source = file => fs.readFileSync(path.join(root, file), 'utf8');
const index = source('index.html');
const styles = [...index.matchAll(/<link[^>]+href="([^"?]+)[^"]*"/g)]
  .map(match => match[1]).filter(file => !/^https?:/.test(file)).map(source).join('\n');
const html = index.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<link\b[^>]*>/gi, '').replace(/<img\b[^>]*>/gi, '')
  + '<style>' + styles + '</style><style>#authGate{display:none!important}</style>';
const modules = ['retailer-brand.js', 'client-list-filters.js', 'master-v2.js', 'client-search.js', 'client-classification.js', 'client-archive-integrated.js', 'ui-compact.js'];
function bootstrap() {
  history.replaceState=()=>{};history.pushState=()=>{};
  document.body.classList.remove('auth-pending');document.body.classList.add('auth-signed-in');
  const storage=new Map();
  Object.defineProperty(window,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)}});
  window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
  const cases=[['a','2.0TD','FENIE ENERGIA'],['b','3.0TD','ENERGIA BT'],['c','6.1TD','ENDESA'],
    ['d','6.1TD','Fenie Energia'],['e','2.0TD','Servicios Energ\u00e9ticos Avanzados, S.L.'],
    ['f','',''],['g','6.2TD','ENERGIA BT'],['h','2.0TD','ELECTRICA BT MALLORCA SL']];
  const supplies=cases.map(([id,tariff,retailer],i)=>({
    clientId:'synthetic-'+id,holderId:'holder-'+id,supplyId:'supply-'+id,
    client:i<2?'CLIENTE SINTETICO REPETIDO':'CLIENTE SINTETICO '+id,clientTaxId:'SYNTHETIC-TAX-'+id,
    holder:'TITULAR SINTETICO '+id,cups:'ES'+String(i+1).padStart(16,'0')+'AA0F',
    type:'EMPRESA',tariff,retailer,name:'SUMINISTRO SINTETICO '+id,city:'LOCALIDAD SINTETICA',
    ...(id==='c'||id==='d'?{portfolioId:'synthetic-group',portfolioName:'GRUPO SINTETICO'}:{})
  }));
  supplies.push({...supplies[0],supplyId:'supply-a2',tariff:'3.0TD',retailer:'Energia BT',name:'SUMINISTRO SEGUNDO',cups:'ES0000000000000009AA0F'});
  localStorage.setItem('ibt-energy-master-v1',JSON.stringify(supplies));
  window.qa={reads:0,store:{'synthetic-a':'FAMILIAR','synthetic-b':'AMIGO','synthetic-c':'NEUTRAL',
    'synthetic-d':'ENEMIGO','synthetic-f':'FAMILIAR','synthetic-g':'AMIGO','synthetic-h':'FAMILIAR'}};
  window.ibtSupabase={rpc(name){
    if(name!=='get_internal_client_classifications')throw new Error('Unexpected request '+name);
    window.qa.reads++;
    return {async range(from,to){return {data:Object.entries(window.qa.store).sort(([a],[b])=>a.localeCompare(b))
      .map(([client_id,classification])=>({client_id,classification})).slice(from,to+1),error:null};}};
  }};
}
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  page.setDefaultTimeout(5000);
  let assertions=0;const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{requests.push(route.request().url());return route.abort();});
  const check=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);assertions++;};
  const flush=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const visible=()=>page.locator('.holder-supply-row:visible').evaluateAll(rows=>rows.map(r=>r.dataset.historySupplyId).sort());
  const choose=async(kind,values)=>{
    const id={classification:'clientClassificationFilter',tariff:'clientTariffFilter',retailer:'clientRetailerFilter'}[kind];
    const root=page.locator('#'+id);
    if(!(await root.getAttribute('open'))) {
      if(!(await root.evaluate(node=>node.open)))await root.locator('summary').click();
    }
    for(const input of await root.locator('input').all())await input.setChecked(values.includes(await input.getAttribute('value')));
    await root.locator('summary').press('Escape');await flush();
  };
  try {
    await page.setContent(html);await page.evaluate(bootstrap);
    for(const file of modules)await page.addScriptTag({content:source(file)});
    await page.click('.sidebar [data-view="clientes"]');
    await page.waitForFunction(()=>document.querySelector('#clientClassificationFilterOptions')?.disabled===false);await flush();
    const original=await page.evaluate(()=>JSON.stringify(EnergyMaster.all()));
    check(await visible(),['supply-a','supply-a2','supply-b','supply-c','supply-d','supply-e','supply-f','supply-g','supply-h'],'all supplies before selections');
    check(await page.locator('#clientClassificationReload').count(),0,'reload button removed');
    check(await page.locator('#clientClassificationFilter input').count(),5,'four classes and explicit unclassified');
    check(await page.locator('#clientTariffFilter input').evaluateAll(nodes=>nodes.map(n=>n.value)),['2.0','3.0','6.1'],'requested tariffs');
    check(await page.locator('#clientRetailerFilter input').evaluateAll(nodes=>nodes.map(n=>n.value)),['FENIE','BT','OTHER'],'requested retailer families');
    await choose('classification',['FAMILIAR','AMIGO']);
    check(await visible(),['supply-a','supply-a2','supply-b','supply-f','supply-g','supply-h'],'OR classification');
    check(await page.locator('#clientClassificationFilter .client-filter-value').textContent(),'2 seleccionadas','selection count visible');
    await choose('tariff',['2.0','3.0']);
    check(await visible(),['supply-a','supply-a2','supply-b','supply-h'],'OR tariff with AND classification');
    await choose('retailer',['FENIE']);check(await visible(),['supply-a'],'all three filters');
    await choose('retailer',['FENIE','BT']);check(await visible(),['supply-a','supply-a2','supply-b','supply-h'],'multi retailer');
    await choose('tariff',['2.0']);await choose('retailer',['BT']);
    check(await visible(),['supply-h'],'no cross-supply false positives within same client');
    await page.fill('#clientSearch','TITULAR SINTETICO a');await flush();
    check(await visible(),[],'text AND filters');
    check(await page.locator('#clientSearchEmptyMessage').isVisible(),true,'empty message for combined search');
    await page.click('#clientFiltersClear');await flush();
    check(await visible(),['supply-a','supply-a2'],'clear filters keeps typed search');
    await page.fill('#clientSearch','');await flush();
    check(await visible(),['supply-a','supply-a2','supply-b','supply-c','supply-d','supply-e','supply-f','supply-g','supply-h'],'clear restores full list');
    await choose('tariff',['6.1']);await choose('retailer',['FENIE']);
    check(await visible(),['supply-d'],'mixed commercial group matches only qualifying CUPS');
    check(await page.locator('[data-holder-id="holder-c"]').isVisible(),false,'nonmatching group holder hidden');
    await choose('retailer',['OTHER']);check(await visible(),['supply-c'],'other retailer with correct tariff');
    await page.click('#clientFiltersClear');await choose('classification',['UNCLASSIFIED']);
    check(await visible(),['supply-e'],'no classification is not NEUTRAL');
    await choose('retailer',['BT']);check(await visible(),['supply-e'],'SEA legal issuer shares EBT normalizer');
    await page.click('#clientFiltersClear');await choose('retailer',['OTHER']);
    check(await visible(),['supply-c'],'missing retailer is not another retailer');
    await page.click('#clientFiltersClear');await choose('classification',['AMIGO']);await choose('tariff',['3.0']);
    await page.evaluate(()=>EnergyMaster.refresh());await flush();
    check(await visible(),['supply-b'],'rerender preserves combined filters and stable identity');
    check(await page.locator('#clientClassificationFilter input[value="AMIGO"]').isChecked(),true,'rerender preserves selected checkbox');
    check(await page.evaluate(()=>qa.reads),1,'filtering never triggers redundant network reads');
    check(await page.evaluate(()=>JSON.stringify(EnergyMaster.all())),original,'filters never modify structured source');
    await page.click('#clientFiltersClear');
    // Multi-select menus stay open while ticking; Escape and outside click close them.
    await page.locator('#clientClassificationFilter summary').click();
    await page.locator('#clientClassificationFilter input[value="FAMILIAR"]').check();
    check(await page.locator('#clientClassificationFilter').evaluate(n=>n.open),true,'stays open for multiple selections');
    await page.locator('#clientClassificationFilter input[value="AMIGO"]').check();
    await page.locator('#clientClassificationFilter input[value="AMIGO"]').press('Escape');
    check(await page.locator('#clientClassificationFilter summary').evaluate(n=>n===document.activeElement),true,'Escape returns keyboard focus');
    await page.locator('#clientTariffFilter summary').click();await page.locator('#clientSearch').click();
    check(await page.locator('#clientTariffFilter').evaluate(n=>n.open),false,'outside click closes menu');
    await page.locator('#clientClassificationFilter summary').click();await page.locator('#clientRetailerFilter summary').click();
    await flush();check(await page.locator('.client-multifilter[open]').count(),1,'one menu open at a time');
    await page.locator('#clientRetailerFilter summary').press('Escape');await page.click('#clientFiltersClear');
    for(const width of [1920,1280,1050,900,760,390,320]){
      await page.setViewportSize({width,height:1080});await flush();
      const layout=await page.locator('.client-multifilter-toolbar').evaluate(toolbar=>{
        const box=toolbar.getBoundingClientRect(),style=getComputedStyle(toolbar),filters=document.getElementById('clientClassificationFilterWrap').getBoundingClientRect();
        const search=document.getElementById('clientSearch').getBoundingClientRect();
        return {right:Math.abs(box.right-parseFloat(style.paddingRight)-filters.right)<2,
          inside:filters.left>=box.left&&filters.right<=box.right+1,
          overlap:search.left<filters.right&&search.right>filters.left&&search.top<filters.bottom&&search.bottom>filters.top};
      });
      check(layout,{right:true,inside:true,overlap:false},'right aligned without search overlap at '+width);
      for(const id of ['clientClassificationFilter','clientTariffFilter','clientRetailerFilter']){
        await page.locator('#'+id+' summary').click();await flush();
        const panel=page.locator('#'+id+'Options');
        check(await panel.isVisible(),true,'menu visible at '+width);
        const bounds=await panel.boundingBox();check(bounds.x>=0&&bounds.x+bounds.width<=width,true,'menu inside viewport at '+width);
        check(await panel.evaluate(n=>{const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+30));}),true,'menu not behind table headings at '+width);
        await page.locator('#'+id+' summary').press('Escape');
      }
    }
    await page.setViewportSize({width:1920,height:1080});await choose('classification',['FAMILIAR','AMIGO']);await choose('tariff',['2.0','3.0']);
    await page.locator('#clientRetailerFilter summary').click();
    if(process.env.CLIENT_FILTERS_SCREENSHOT)await page.screenshot({path:process.env.CLIENT_FILTERS_SCREENSHOT,fullPage:true});
    await page.emulateMedia({media:'print'});
    check(await page.locator('#clientClassificationFilterWrap').isVisible(),false,'filters excluded from printing');
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:{id:'synthetic-client',role:'client',active:true}}})));await flush();
    check(await page.locator('#clientClassificationFilterWrap').isVisible(),false,'controls hidden from clients');
    check(await page.locator('[data-private-classifications],[data-classification-filtered]').count(),0,'role change cleans private flags');
    check(await page.locator('#clientClassificationFilterWrap input:checked').count(),0,'selections erased on role change');
    check(errors,[],'no script errors');check(requests,[],'no external requests');
    console.log(`Client multi-filters: ${assertions} assertions passed`);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
