'use strict';
// Synthetic UI and mocked transport. Real PostgreSQL roles are tested separately.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  const browser = await chromium.launch({ headless:true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {}) });
  const page = await browser.newPage({viewport:{width:1250,height:950}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let assertions=0;
  const check=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);assertions++;};
  try {
    await page.setContent(`<style>.hidden,[hidden]{display:none!important}body{font:16px Arial;margin:24px}.company-card-tree{border:1px solid #ccc;padding:12px;margin:12px 0}.client-group-heading{display:flex;align-items:center}h3{margin:8px}.holder-supply-row{padding:8px}.client-group-member{padding:5px}.client-classification-editor{background:white}</style>
      <div id="clientesView"><div><input id="clientSearch" placeholder="Buscar"/></div><div id="companyGrid"></div>
      <section id="clientEditor" class="hidden"><form id="clientForm"><div class="client-form-section"><input id="clientCups"/><input id="clientName"/></div></form></section></div>`);
    await page.addStyleTag({path:'client-classification.css'});
    await page.evaluate(()=>{
      window.testSupplies = ['a','b','c','d','z'].map(id=>({clientId:'synthetic-'+id,client:id==='c'||id==='d'?'Synthetic Same Name':'Synthetic '+id,holderId:'holder-'+id,cups:'SYNTHETIC-CUPS-'+id.toUpperCase()}));
      window.EnergyMaster={all:()=>structuredClone(window.testSupplies)};
      window.testStore={'synthetic-a':'FAMILIAR','synthetic-b':'AMIGO','synthetic-c':'NEUTRAL','synthetic-d':'ENEMIGO'};
      window.calls=[];window.releases=[];
      window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
      window.ibtSupabase={rpc(name,args){
        window.calls.push({name,args});
        if(name==='get_internal_client_classifications') return {async range(from,to){
          window.calls.push({range:[from,to]});
          const data=Object.entries(window.testStore).map(([client_id,classification])=>({client_id,classification})).sort((a,b)=>a.client_id.localeCompare(b.client_id)).slice(from,to+1);
          if(window.holdRead) {window.holdRead=false;await new Promise(resolve=>window.releases.push(resolve));}
          if(window.failRead){window.failRead=false;return {data:null,error:{message:'synthetic failure'}};}
          return {data,error:null};
        }};
        if(name==='set_internal_client_classification') return (async()=>{
          const old=window.testStore[args.p_client_id];
          if(args.p_classification) window.testStore[args.p_client_id]=args.p_classification;else delete window.testStore[args.p_client_id];
          if(window.holdSave){window.holdSave=false;await new Promise(resolve=>window.releases.push(resolve));}
          if(window.failSave){window.failSave=false;return {data:null,error:{message:'synthetic lost response'}};}
          return {data:{ok:true,changed:old!==args.p_classification,classification:args.p_classification||null},error:null};
        })();
        throw new Error('Unexpected RPC '+name);
      }};
      window.drawGrid=()=>{
        const row=id=>`<details class="holder-folder" open><summary><strong>Synthetic Holder ${id}</strong></summary><div class="holder-supply-row" data-history-client-id="synthetic-${id}"><b>Synthetic Supply ${id}</b></div></details>`;
        const card=(id,ids,name)=>`<article id="card-${id}" class="company-card-tree"><div class="client-tree-title"><div class="client-group-heading"><h3>${name}</h3></div></div>${ids.length>1?ids.map(i=>`<div class="client-group-member" data-client-name="Synthetic ${i}"><strong>Synthetic ${i}</strong></div>`).join(''):''}${ids.map(row).join('')}</article>`;
        document.querySelector('#companyGrid').innerHTML=card('group',['a','b'],'Synthetic Portfolio')+card('c',['c'],'Synthetic Same Name')+card('d',['d'],'Synthetic Same Name')+card('z',['z'],'Synthetic Unclassified');
      };
      window.openSupply=id=>{
        const s=window.testSupplies.find(s=>s.clientId==='synthetic-'+id);
        document.querySelector('#clientForm').reset();
        document.querySelector('#clientCups').value=s.cups;
        document.querySelector('#clientName').value=s.client;
        document.querySelector('#clientEditor').classList.remove('hidden');
      };
      window.changeRole=(role,id='synthetic-'+role,active=true)=>{
        window.ibtCurrentProfile=role?{id,role,active}:null;
        window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}}));
      };
      window.drawGrid();
    });
    await page.addScriptTag({path:'client-search.js'});
    await page.addScriptTag({path:'retailer-brand.js'});
    await page.addScriptTag({path:'client-list-filters.js'});
    await page.addScriptTag({path:'client-classification.js'});
    const ready=()=>page.waitForFunction(()=>!document.querySelector('#clientClassificationFilterOptions').disabled);
    const flush=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const chooseClassification=async value=>{
      await page.evaluate(()=>document.querySelector('#clientClassificationFilter').open=true);
      for(const checkbox of await page.locator('#clientClassificationFilter input:checked').all()) await checkbox.uncheck();
      if(value) await page.locator('#clientClassificationFilter input[value="'+value+'"]').check();
      await page.locator('#clientClassificationFilter summary').press('Escape');
      await flush();
    };
    await ready();await flush();
    check(await page.locator('.private-client-classification').allTextContents(),['FAMILIAR','AMIGO','NEUTRAL','ENEMIGO'],'badges and duplicate-name identity');
    const colors=await page.locator('.private-client-classification').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).borderColor));
    check(colors,['rgb(185, 28, 28)','rgb(234, 88, 12)','rgb(202, 138, 4)','rgb(21, 128, 61)'],'requested colors');
    await chooseClassification('FAMILIAR');
    check(await page.locator('.company-card-tree:visible').count(),1,'one matching group');
    check(await page.locator('.holder-supply-row:visible').allTextContents(),['Synthetic Supply a'],'other grouped client not included');
    await page.fill('#clientSearch','Supply b');
    check(await page.locator('.company-card-tree:visible').count(),0,'search AND classification intersect per client');
    check(await page.locator('#clientSearchEmptyMessage').isVisible(),true,'empty status reflects both filters');
    await page.fill('#clientSearch','');await chooseClassification('');
    check(await page.locator('.company-card-tree:visible').count(),4,'clear filters restores unclassified');
    await page.evaluate(()=>window.openSupply('a'));await flush();
    check(await page.inputValue('#clientClassificationSelect'),'FAMILIAR','editor initial value');
    await page.selectOption('#clientClassificationSelect','ENEMIGO');
    await page.click('#clientClassificationSave');
    await page.waitForFunction(()=>document.querySelector('#clientClassificationStatus').textContent.includes('guardada'));
    check(await page.evaluate(()=>window.testStore['synthetic-a']),'ENEMIGO','write targets stable client');
    // Delayed save must never tag a newly opened client's editor/cache.
    await page.evaluate(()=>window.holdSave=true);
    await page.selectOption('#clientClassificationSelect','AMIGO');await page.click('#clientClassificationSave');
    await page.waitForFunction(()=>window.releases.length===1);
    await page.evaluate(()=>window.openSupply('c'));await flush();
    await page.evaluate(()=>window.releases.shift()());await flush();
    check(await page.inputValue('#clientClassificationSelect'),'NEUTRAL','stale save leaves new editor intact');
    check(await page.locator('#card-c .private-client-classification').textContent(),'NEUTRAL','stale save leaves new badge intact');
    check(await page.locator('#clientClassificationStatus').textContent(),'','no false success in new editor');
    // Holder editor added after initialization gets the same independent private control.
    await page.evaluate(()=>{
      const el=document.createElement('section');el.id='holderProfileEditor';el.className='hidden';
      el.innerHTML='<form id="holderProfileForm"><input id="holderProfileId" value="holder-c"/><div class="holder-editor-actions"></div></form>';
      document.body.appendChild(el);
    });await flush();
    await page.evaluate(()=>document.querySelector('#holderProfileEditor').classList.remove('hidden'));await flush();
    check(await page.inputValue('#holderClassificationSelect'),'NEUTRAL','real holder identity resolves to client');
    await page.selectOption('#holderClassificationSelect','');await page.click('#holderClassificationSave');await flush();
    check(await page.locator('#card-c .private-client-classification').count(),0,'clear classification is not NEUTRAL');
    // Session demotion while a write is pending, including a stale global profile.
    await page.evaluate(()=>{window.openSupply('a');window.holdSave=true;});await flush();
    await page.selectOption('#clientClassificationSelect','FAMILIAR');await page.click('#clientClassificationSave');
    await page.waitForFunction(()=>window.releases.length===1);
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:{id:'synthetic-external',role:'client',active:true}}})));
    await page.evaluate(()=>window.releases.shift()());await flush();
    check(await page.locator('.private-client-classification').count(),0,'client receives no badges');
    check(await page.inputValue('#clientClassificationSelect'),'','private select erased on demotion');
    check(await page.inputValue('#holderClassificationSelect'),'','holder select erased on demotion');
    check(await page.locator('[data-private-classifications],[data-classification-filtered]').count(),0,'private DOM attributes erased');
    check(await page.locator('#clientClassificationFilterWrap').isVisible(),false,'client has no classification filter');
    // Late reads from one admin session must not populate a different session.
    await page.evaluate(()=>{window.holdRead=true;window.changeRole('admin','synthetic-old');});
    await page.waitForFunction(()=>window.releases.length===1);
    await page.evaluate(()=>{window.testStore={'synthetic-d':'AMIGO'};window.changeRole('staff','synthetic-new');});await ready();
    await page.evaluate(()=>window.releases.shift()());await flush();
    check(await page.locator('.private-client-classification').allTextContents(),['AMIGO'],'old response ignored after session change');
    check(await page.locator('#clientClassificationFilterWrap').isVisible(),true,'staff controls enabled');
    // Read failure is not presented as an empty successful load and can be retried.
    await page.evaluate(()=>{window.failRead=true;window.changeRole('staff','synthetic-failure');});await flush();
    check(await page.locator('#clientClassificationFilterOptions input').first().isDisabled(),true,'read failure fail closed');
    check((await page.locator('#clientClassificationLoadStatus').textContent()).includes('autom'),true,'automatic retry feedback');
    await ready(); // Automatic recovery replaces the removed manual reload button.
    // Read all pages, not only the API default page.
    await page.evaluate(()=>{
      window.testStore=Object.fromEntries(Array.from({length:401},(_,i)=>['synthetic-extra-'+String(i).padStart(4,'0'),'NEUTRAL']));
      window.testStore['synthetic-z']='ENEMIGO';window.calls=[];window.changeRole('staff','synthetic-paged');
    });await ready();await flush();
    check(await page.evaluate(()=>window.calls.filter(c=>c.range).map(c=>c.range)),[[0,199],[200,399],[400,599]],'all pages loaded');
    check(await page.locator('#card-z .private-client-classification').textContent(),'ENEMIGO','last page badge');
    // Lost write response must not claim either success or that nothing changed.
    await page.evaluate(()=>{window.openSupply('z');window.failSave=true;});await flush();
    await page.selectOption('#clientClassificationSelect','FAMILIAR');await page.click('#clientClassificationSave');await flush();
    check(await page.locator('#clientClassificationSave').isDisabled(),true,'unconfirmed write disables save until automatic verification');
    check((await page.locator('#clientClassificationStatus').textContent()).includes('confirmar'),true,'truthful uncertain-write status');
    await ready(); // Automatic recovery replaces the removed manual reload button.
    await flush();
    check(await page.inputValue('#clientClassificationSelect'),'FAMILIAR','retry reads committed server truth');
    await page.emulateMedia({media:'print'});
    check(await page.locator('.private-client-classification:visible').count(),0,'private labels excluded from printing');
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>window.changeRole('admin','synthetic-disabled',false));await flush();
    check(await page.locator('#clientClassificationFilterWrap').isVisible(),false,'inactive admin denied');
    const reads=await page.evaluate(()=>window.calls.filter(c=>c.name==='get_internal_client_classifications').length);
    await page.evaluate(()=>window.changeRole(null));await flush();
    check(await page.evaluate(()=>window.calls.filter(c=>c.name==='get_internal_client_classifications').length),reads,'signed-out user makes no private reads');
    // Restore a compact fixture for visual QA; no real user data is captured.
    await page.evaluate(()=>{window.testStore={'synthetic-a':'FAMILIAR','synthetic-b':'AMIGO','synthetic-c':'NEUTRAL','synthetic-d':'ENEMIGO'};window.changeRole('admin');});await ready();await flush();
    if(process.env.CLASSIFICATION_SCREENSHOT) await page.screenshot({path:process.env.CLASSIFICATION_SCREENSHOT,fullPage:true});
    check(errors,[],'no browser exceptions');
    console.log(`Classification browser regression: ${assertions} assertions passed`);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
