'use strict';
// Native shell, master menu and simulator modules, with synthetic read services.
// This complements the authenticated local E2E; it never reaches production.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..');
const source=file=>fs.readFileSync(path.join(root,file),'utf8');
const index=source('index.html');
// The action menu is a fixed-position overlay: its production CSS is part of
// the behavior under test. An unstyled document can scroll and close the menu.
const styles=[...index.matchAll(/<link[^>]+href="([^"?]+)[^"]*"/g)]
  .map(match=>match[1]).filter(file=>!/^https?:/.test(file)).map(source).join('\n');
const html=index.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
  .replace(/<link\b[^>]*>/gi,'').replace(/<img\b[^>]*>/gi,'')
  +'<style>'+styles+'</style><style>#authGate{display:none!important}</style>';
const modules=['master-v2.js','simulator-core.js','simulator-supply-gain.js','simulator-invoice-adapter.js',
  'simulator-tariff-ui.js','simulator-ui.js','simulator-pdf-ui.js',
  'simulator-candidate-ui.js','client-archive-integrated.js','drop-fix.js','ui-compact.js'];
function bootstrap(){
  // setContent has an opaque origin; keep native view switching without URL writes.
  history.replaceState=()=>{};history.pushState=()=>{};
  document.body.classList.remove('auth-pending');
  document.body.classList.add('auth-signed-in');
  const storage=new Map();
  Object.defineProperty(window,'localStorage',{value:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)}});
  if(!crypto.randomUUID)crypto.randomUUID=()=> '90000000-0000-4000-8000-000000000001';
  const cups='ES'+'0000000000000001'+'AA'+'0F';
  window.ibtCurrentProfile={id:'synthetic-admin',role:'admin',active:true};
  window.qa={cups,calls:[],errors:[],defer:{},pending:{},pdfReads:[]};
  const supply={id:'synthetic-supply',cups,current_tariff:'2.0TD'};
  const latest={id:'latest',supply_id:supply.id,invoice_number:'TEST-LATEST',billing_start:'2026-10-19',
    billing_end:'2026-11-18',billing_days:30,tariff:'2.0TD',validation_status:'valid',
    superseded_by:null,consumption_kwh:600,energy_cost_eur:120,power_cost_eur:50};
  window.qa.tables={supplies:[supply],invoices:[
    {...latest,id:'old',invoice_number:'TEST-OLD',billing_start:'2026-09-19',billing_end:'2026-10-19'},
    {...latest,id:'invalid',billing_end:'2026-12-10',validation_status:'review'},
    {...latest,id:'superseded',billing_end:'2026-12-09',superseded_by:'latest'},latest],
    invoice_energy_periods:[100,200,300].map((q,i)=>({invoice_id:'latest',period:i+1,consumption_kwh:q,energy_cost_eur:20*(i+1)})),
    invoice_power_periods:[20,30].map((c,i)=>({invoice_id:'latest',period:i+1,contracted_kw:4,billed_power_eur:c}))};
  window.qa.pdf={file:'synthetic.pdf',invoiceNumber:'TEST-PDF',cups,tariff:'2.0TD',
    billingStart:'2026-10-01',billingEnd:'2026-11-01',billingDays:31,readOk:true,balanced:true,
    unsupported:false,sourceFormat:'synthetic',parserRevision:'test',kwh:600,energy:80,power:22,
    periods:{P1:{consumption:100,cost:20},P2:{consumption:200,cost:30},P3:{consumption:300,cost:30}},
    contracted:{P1:4,P2:5},powerDetail:{reliable:true,entries:[
      {period:1,contractedKw:4,amount:10},{period:2,contractedKw:5,amount:12}]},
    validation:{consumptionPeriods:true,energyCost:true,power:true,economicBalance:true}};
  window.ibtSupabase={
    rpc:async(name,args)=>{
      window.qa.calls.push({name,args});
      if(name==='get_ebt_accepted_simulation'){
        const data=structuredClone(window.qa.acceptedSimulation??null);
        if(window.qa.defer.simulations)await new Promise(done=>{(window.qa.pending.simulations||=[]).push(done);});
        return {data,error:null};
      }
      if(name==='get_ebt_simulations'){
        const data=structuredClone(window.qa.simulations||[]);
        if(window.qa.defer.simulations)await new Promise(done=>{(window.qa.pending.simulations||=[]).push(done);});
        return {data,error:null};
      }
      if(name==='get_sea_tariff_catalog')return {data:[],error:null};
      if(name==='get_internal_supply_commercial_fee')return {data:{ok:true,energy:{P1:0.005,P2:0.005,P3:0.005},power:{P1:0.1,P2:0.1}},error:null};
      throw Error('Unexpected RPC '+name);
    },
    from:name=>{
      const filters=[],orders=[];let max=Infinity;
      const chain={
        select:()=>chain,
        eq:(key,value)=>{filters.push(row=>row[key]===value);return chain;},
        is:(key,value)=>{filters.push(row=>row[key]===value);return chain;},
        like:(key,value)=>{assertPattern(value);filters.push(row=>(key==='cups_key'?row.cups:row[key]).startsWith(value.slice(0,-1)));return chain;},
        in:(key,values)=>{filters.push(row=>values.includes(row[key]));return chain;},
        order:(key,options)=>{orders.push([key,options]);return chain;},
        limit:value=>{max=value;return chain;},
        then:(resolve,reject)=>{
          window.qa.calls.push({name:'read:'+name});
          const rows=structuredClone(window.qa.tables[name]||[]).filter(row=>filters.every(fn=>fn(row)));
          rows.sort((a,b)=>{for(const [key,options] of orders){
            if(a[key]===b[key])continue;
            if(a[key]==null)return options.nullsFirst?-1:1;
            if(b[key]==null)return options.nullsFirst?1:-1;
            return (a[key]<b[key]?-1:1)*(options.ascending?1:-1);
          }return 0;});
          const result={data:rows.slice(0,max),error:window.qa.queryError||null};
          const promise=window.qa.defer[name]?new Promise(done=>{(window.qa.pending[name]||=[]).push(()=>done(result));}):Promise.resolve(result);
          return promise.then(resolve,reject);
        }
      };
      return chain;
    }
  };
  function assertPattern(value){if(!/^ES[A-Z0-9]{18}%$/.test(value))throw Error('Unsafe CUPS query');}
  window.IBTInvoiceReader={readOnly:async file=>{
    window.qa.pdfReads.push(file.name);
    if(window.qa.defer.pdf)await new Promise(done=>{(window.qa.pending.pdf||=[]).push(done);});
    return {...structuredClone(window.qa.pdf),file:file.name};
  }};
  localStorage.setItem('ibt-energy-master-v1',JSON.stringify([{cups,supplyId:supply.id,clientId:'synthetic-client',
    holderId:'synthetic-holder',client:'CLIENTE SINTÉTICO',clientAlias:'ALIAS FABRICA',alias:'ALIAS NAVE',holder:'TITULAR SINTETICO',tariff:'2.0TD',p1:4,p2:4}]));
  window.addEventListener('error',event=>window.qa.errors.push(event.message));
  window.addEventListener('unhandledrejection',event=>window.qa.errors.push(String(event.reason)));
}
const cases=[];const check=(name,run)=>cases.push({name,run});
const cups='ES'+'0000000000000001'+'AA';
async function lookup(page,value=cups){await page.fill('#simCups',value);await page.press('#simCups','Enter');}
async function ready(page){await page.waitForFunction(()=>document.getElementById('simDays').value==='30');}
async function release(page,table){await page.evaluate(table=>{delete window.qa.defer[table];for(const fn of window.qa.pending[table]||[])fn();window.qa.pending[table]=[];},table);}
async function drop(page,names=['synthetic.pdf']){
  await page.evaluate(names=>{const dt=new DataTransfer();for(const name of names)dt.items.add(new File(['synthetic'],name,{type:'application/pdf'}));
    document.getElementById('simPdfDrop').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));},names);
}
check('typed 20/22 CUPS finds the same supply and latest valid non-superseded invoice',async page=>{
  for(const value of [cups,cups+'0F']){
    await page.click('#simuladorNav');await lookup(page,value);await ready(page);
    assert.equal(await page.inputValue('#sim-energy-2-quantity'),'300');
    assert.equal(await page.inputValue('#sim-power-0-currentCost'),'20');
    assert.equal(await page.inputValue('#simAnnual'),'');
    assert.equal(await page.locator('#simCups').evaluate(el=>el.readOnly),false);
    assert.match(await page.textContent('#simLookupStatus'),/TEST-LATEST/);
    assert.deepEqual(await page.locator('#simInvoiceList input:checked').evaluateAll(nodes=>nodes.map(el=>el.value)),['latest']);
    await page.waitForFunction(()=>document.getElementById('sim-energy-0-fee').value==='5');
  }
});
check('name, client alias, partial CUPS and supply alias use the same verified invoice path',async page=>{
  for(const query of ['cliente sintetico','alias fabrica','0000000000000001','alias nave']){
    await page.click('#simuladorNav');
    await page.fill('#simCups',query);
    const result=page.locator('#simSupplyMatches button');
    assert.equal(await result.count(),1);
    assert.match(await result.textContent(),/CLIENTE SINTÉTICO.*ALIAS FABRICA.*ALIAS NAVE/);
    if(query==='alias nave'){
      await page.setViewportSize({width:320,height:900});
      const box=await result.boundingBox();
      assert.ok(box&&box.x>=0&&box.x+box.width<=321,'suggestion stays within the mobile screen');
      assert.equal(await page.isVisible('#simPdfDrop'),true);
    }
    const reads=await page.evaluate(()=>window.qa.calls.filter(c=>c.name==='read:supplies').length);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(()=>window.qa.calls.filter(c=>c.name==='read:supplies').length),reads);
    assert.deepEqual(await page.evaluate(()=>IBTSimulator.context()),{supplyId:null,cups:'',tariff:null});
    await page.press('#simCups','ArrowDown');
    await page.keyboard.press('Enter');
    await ready(page);
    assert.equal(await page.inputValue('#simCups'),cups+'0F');
    assert.equal(await page.evaluate(()=>IBTSimulator.context().supplyId),'synthetic-supply');
    assert.match(await page.textContent('#simLookupStatus'),/TEST-LATEST/);
    assert.equal(await result.count(),0);
  }
});
check('shared alias waits for explicit choice; a local-only result cannot access history',async page=>{
  await page.evaluate(()=>{
    const other='ES'+'0000000000000002'+'AA';
    EnergyMaster.replaceActiveFromCentral([
      {...EnergyMaster.all()[0],clientAlias:'ALIAS COMPARTIDO'},
      {cups:other,client:'FICHA SINTETICA 2',clientAlias:'ALIAS COMPARTIDO',tariff:'2.0TD'},
    ]);
  });
  await page.fill('#simCups','alias compartido');
  await page.press('#simCups','Enter');
  assert.equal(await page.locator('#simSupplyMatches button').count(),2);
  assert.equal(await page.evaluate(()=>IBTSimulator.context().supplyId),null);
  assert.equal(await page.evaluate(()=>qa.calls.some(c=>c.name==='read:supplies')),false);
  await page.getByRole('button',{name:/FICHA SINTETICA 2/}).click();
  await page.waitForFunction(()=>document.getElementById('simLookupStatus').textContent.includes('No se ha encontrado'));
  assert.equal(await page.evaluate(()=>qa.calls.some(c=>c.name==='read:invoices')),false);
});
check('complete CUPS triggers debounced lookup without a button',async page=>{
  await page.fill('#simCups',cups);await ready(page);
});
check('partial CUPS does not query; missing CUPS stays manual with no invented zeroes',async page=>{
  await lookup(page,'ES000');await page.waitForTimeout(500);
  assert.equal(await page.evaluate(()=>window.qa.calls.some(c=>c.name==='read:supplies')),false);
  await lookup(page,'ES'+'0000000000000009'+'ZZ');
  await page.waitForFunction(()=>document.getElementById('simLookupStatus').textContent.includes('No se ha encontrado'));
  assert.equal(await page.inputValue('#simDays'),'');assert.equal(await page.inputValue('#sim-energy-0-currentCost'),'');
});
check('client PDF identity stays bound to the exact invoice from historical search',async page=>{
 await page.evaluate(()=>{const row=qa.tables.invoices.find(x=>x.id==='latest');row.source_holder_name='TITULAR HISTORICO FICTICIO';row.source_supply_address='DOMICILIO FICTICIO 7';});
 await lookup(page);await ready(page);
 let identity=await page.evaluate(()=>IBTSimulator.reportContext().identity);
 assert.equal(identity.name,'TITULAR SINTETICO');
 await page.evaluate(()=>{window.EnergyMaster={...window.EnergyMaster,find:()=>null};});
 identity=await page.evaluate(()=>IBTSimulator.reportContext().identity);
 assert.equal(identity.name,'TITULAR HISTORICO FICTICIO');assert.equal(identity.address,'DOMICILIO FICTICIO 7');
 await page.fill('#simCups','ES000');
 identity=await page.evaluate(()=>IBTSimulator.reportContext().identity);
 assert.equal(identity.name,'');assert.equal(identity.address,'');
});
check('database errors are not reported as absence',async page=>{
  await page.evaluate(()=>{window.qa.queryError={message:'Synthetic connection error'};});await lookup(page);
  await page.waitForFunction(()=>document.getElementById('simLookupStatus').textContent.includes('No se pudo consultar'));
  assert.equal(await page.inputValue('#simDays'),'');
});
check('ambiguous supply is blocked instead of taking the first match',async page=>{
  await page.evaluate(()=>{window.qa.tables.supplies.push({...window.qa.tables.supplies[0],id:'duplicate'});});await lookup(page);
  await page.waitForFunction(()=>document.getElementById('simLookupStatus').textContent.includes('ambiguo'));
  assert.equal(await page.inputValue('#simDays'),'');
});
check('editing CUPS immediately detaches the old invoice and supply',async page=>{
  await lookup(page);await ready(page);await page.fill('#simCups','ES000');
  assert.equal(await page.inputValue('#sim-energy-0-quantity'),'');assert.equal(await page.inputValue('#simDays'),'');
  assert.equal(await page.evaluate(()=>window.IBTSimulator.context().supplyId),null);
});
check('late CUPS lookup cannot overwrite an edited field',async page=>{
  await page.evaluate(()=>{window.qa.defer.supplies=true;});await lookup(page);
  await page.waitForFunction(()=>window.qa.pending.supplies?.length);
  await page.fill('#sim-energy-0-quantity','777');await release(page,'supplies');
  assert.equal(await page.inputValue('#sim-energy-0-quantity'),'777');assert.equal(await page.inputValue('#simDays'),'');
});
check('late invoice detail cannot overwrite a second CUPS',async page=>{
  await page.evaluate(()=>{window.qa.defer.invoice_energy_periods=true;});await lookup(page);
  await page.waitForFunction(()=>window.qa.pending.invoice_energy_periods?.length);
  await page.fill('#simCups','ES'+'0000000000000009'+'ZZ');await release(page,'invoice_energy_periods');
  assert.equal(await page.inputValue('#simDays'),'');assert.equal(await page.inputValue('#sim-energy-0-quantity'),'');
});
check('incoherent latest invoice remains blocked, without falling back silently',async page=>{
  await page.evaluate(()=>{window.qa.tables.invoices.find(r=>r.id==='latest').consumption_kwh=999;});await lookup(page);
  await page.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('no coincide'));
  assert.equal(await page.inputValue('#simDays'),'');assert.equal(await page.inputValue('#sim-energy-0-currentCost'),'');
});
check('missing per-period costs remain pending, never allocated or zero-filled',async page=>{
  await page.evaluate(()=>{window.qa.tables.invoice_energy_periods[1].energy_cost_eur=null;});await lookup(page);await ready(page);
  assert.equal(await page.inputValue('#sim-energy-1-currentCost'),'');assert.equal(await page.inputValue('#sim-energy-1-quantity'),'200');
});
check('dropping complete PDF applies locally and never invokes the invoice uploader',async page=>{
  await drop(page);await page.waitForFunction(()=>document.getElementById('simDays').value==='31');
  assert.equal(await page.inputValue('#simDays'),'31');assert.deepEqual(await page.evaluate(()=>window.qa.pdfReads),['synthetic.pdf']);
  assert.equal(await page.locator('#fileInput').evaluate(el=>el.files.length),0);
  assert.equal(await page.isDisabled('#simPdfApply'),true);assert.equal(await page.inputValue('#simDays'),'31');
  assert.equal(await page.locator('#simCups').evaluate(el=>el.readOnly),true);
});
check('history icon appears only when the exact dropped invoice has a confirmed new write',async page=>{
 await page.evaluate(()=>{
   window.XtraHistory={ingestSimulator:(files,rows,{stillCurrent})=>new Promise(resolve=>{
     qa.historyPending={files:files.map(f=>f.name),invoice:rows[0].invoiceNumber,stillCurrent,resolve};
   })};
 });
 await drop(page,['first.pdf']);
 await page.waitForFunction(()=>window.qa.historyPending?.files[0]==='first.pdf');
 assert.equal(await page.locator('.sim-pdf-history-saved').count(),0);
 assert.equal(await page.evaluate(()=>qa.historyPending.invoice),'TEST-PDF');
 await page.evaluate(()=>qa.historyPending.resolve([{kind:'inserted',mode:'inserted'}]));
 await page.locator('.sim-pdf-history-saved').waitFor();
 assert.match(await page.textContent('#simPdfHistoryResults'),/first\.pdf.*Guardada en Histórico/);
 await drop(page,['duplicate.pdf']);
 await page.waitForFunction(()=>window.qa.historyPending?.files[0]==='duplicate.pdf');
 assert.equal(await page.locator('.sim-pdf-history-saved').count(),0);
 await page.evaluate(()=>qa.historyPending.resolve([{kind:'duplicate',mode:'existing_unchanged'}]));
 await page.getByText('Ya estaba en Histórico',{exact:true}).waitFor();
 assert.equal(await page.locator('.sim-pdf-history-saved').count(),0);
});
check('invalid reads and stopped sessions do not paint a confirmed history icon',async page=>{
 await page.evaluate(()=>{
   qa.pdf.readOk=false;
   window.XtraHistory={ingestSimulator:(files,rows,{stillCurrent})=>new Promise(resolve=>{
     qa.historyPending={stillCurrent,resolve};
   })};
 });
 await drop(page,['bad.pdf']);
 await page.waitForFunction(()=>document.querySelector('#simPdfReviewStatus').textContent.includes('bloqueada'));
 assert.equal(await page.evaluate(()=>!!qa.historyPending),false);
 await page.evaluate(()=>{qa.pdf.readOk=true;});
 await drop(page,['valid.pdf']);
 await page.waitForFunction(()=>!!qa.historyPending);
 await page.evaluate(()=>{
   window.ibtCurrentProfile={id:'synthetic-external',role:'client',active:true};
   window.dispatchEvent(new Event('ibt-role-changed'));
   qa.stillCurrentAfterLogout=qa.historyPending.stillCurrent();
   qa.historyPending.resolve([{kind:'inserted',mode:'inserted'}]);
 });
 assert.equal(await page.evaluate(()=>qa.stillCurrentAfterLogout),false);
 assert.equal(await page.locator('.sim-pdf-history-saved').count(),0);
});
check('mixed or oversized file batches do not partially replace the PDF selection',async page=>{
  await drop(page,['bad.txt','synthetic.pdf']);assert.deepEqual(await page.evaluate(()=>window.qa.pdfReads),[]);
  await drop(page,Array.from({length:13},(_,i)=>'synthetic-'+i+'.pdf'));assert.deepEqual(await page.evaluate(()=>window.qa.pdfReads),[]);
  assert.equal(await page.locator('#simPdf').evaluate(el=>el.files.length),0);
});
check('a new dropped selection during parsing is read when the old request finishes',async page=>{
  await page.evaluate(()=>{window.qa.defer.pdf=true;});await drop(page,['first.pdf']);
  await page.waitForFunction(()=>window.qa.pending.pdf?.length);await drop(page,['second.pdf']);await release(page,'pdf');
  await page.waitForFunction(()=>document.getElementById('simDays').value==='31');
  assert.deepEqual(await page.evaluate(()=>window.qa.pdfReads),['first.pdf','second.pdf']);
  assert.equal(await page.textContent('#simPdfReviewList'),'');assert.equal(await page.isDisabled('#simPdfApply'),true);
  assert.doesNotMatch(await page.textContent('#simPdfReviewList'),/first.pdf/);
});
check('PDF selection wins over an in-flight automatic history load',async page=>{
  await page.evaluate(()=>{window.qa.defer.invoice_energy_periods=true;});await lookup(page);
  await page.waitForFunction(()=>window.qa.pending.invoice_energy_periods?.length);await drop(page);
  await page.waitForFunction(()=>document.getElementById('simDays').value==='31');
  await release(page,'invoice_energy_periods');
  assert.equal(await page.inputValue('#simDays'),'31');assert.equal(await page.inputValue('#sim-power-1-quantity'),'5');
});
check('real client action menu contains one working simulation button and closes on click',async page=>{
  for(const role of ['admin','staff']){
    await page.evaluate(role=>{
      window.ibtCurrentProfile={id:'synthetic-'+role,role,active:true};
      window.dispatchEvent(new CustomEvent('ibt-role-changed',{detail:{profile:window.ibtCurrentProfile}}));
      // The new staff session must load its own central snapshot, not inherit
      // the previous user's browser cache.
      window.EnergyMaster.replaceActiveFromCentral([{cups:window.qa.cups,supplyId:'synthetic-supply',
        clientId:'synthetic-client',holderId:'synthetic-holder',client:'CLIENTE SINTETICO',
        holder:'TITULAR SINTETICO',tariff:'2.0TD',p1:4,p2:4}]);
    },role);
    await page.click('[data-view="clientes"]');
    const button=page.locator('#companyGrid .client-actions-menu .sim-supply');await button.waitFor({state:'attached'});
    assert.equal(await page.locator('#companyGrid .supply-action-column > .sim-supply').count(),0);
    assert.equal(await button.count(),1);
    await page.locator('#companyGrid .client-actions-menu > summary').click();
    // Native details queues its toggle event. Wait for the real placement, not
    // a timeout or a forced click that could conceal an invisible menu.
    await page.waitForFunction(()=>{
      const menu=document.querySelector('#companyGrid .client-actions-menu');
      const list=menu?.querySelector('.client-actions-options');
      return menu?.open && !!list?.style.left && getComputedStyle(list).position==='fixed';
    });
    await button.waitFor({state:'visible'});
    await button.click();await ready(page);

    assert.equal(await page.evaluate(()=>window.IBTSimulator.context().supplyId),'synthetic-supply');
    assert.equal(await page.locator('#companyGrid .client-actions-menu').evaluate(el=>el.open),false);
  }
});
check('logout cancels pending CUPS lookup and leaves no commercial controls',async page=>{
  await page.evaluate(()=>{window.qa.defer.supplies=true;});await lookup(page);
  await page.waitForFunction(()=>window.qa.pending.supplies?.length);
  await page.evaluate(()=>{window.ibtCurrentProfile=null;window.dispatchEvent(new Event('ibt-role-changed'));});await release(page,'supplies');
  assert.equal(await page.textContent('#simulatorMount'),'');
});
check('reopening a supply clears the previous success until the new detail is loaded',async page=>{
  await lookup(page);await ready(page);
  assert.match(await page.textContent('#simInvoiceStatus'),/Precargados/);
  await page.evaluate(()=>{
    window.qa.defer.invoice_energy_periods=true;
    window.IBTSimulator.openForSupply({cups:window.qa.cups,supplyId:'synthetic-supply',tariff:'2.0TD',p1:4,p2:4});
  });
  await page.waitForFunction(()=>window.qa.pending.invoice_energy_periods?.length);
  assert.equal(await page.inputValue('#sim-energy-2-quantity'),'');
  assert.doesNotMatch(await page.textContent('#simInvoiceStatus'),/Precargados/,
    'A previous operation must not announce success while the new detail is pending');
  assert.equal(await page.getAttribute('#simInvoiceStatus','data-state'),'loading-detail');
  assert.equal(await page.locator('#simPreload').isDisabled(),true);
  await release(page,'invoice_energy_periods');
  await page.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='loaded');
  assert.equal(await page.inputValue('#sim-energy-2-quantity'),'300');
  assert.equal(await page.inputValue('#sim-power-0-currentCost'),'20');
  assert.equal(await page.inputValue('#simAnnual'),'');
});
check('invoice list loading clears old success and disables preload before detail exists',async page=>{
  await lookup(page);await ready(page);
  await page.evaluate(()=>{
    window.qa.defer.invoices=true;
    window.IBTSimulator.openForSupply({cups:window.qa.cups,supplyId:'synthetic-supply',tariff:'2.0TD'});
  });
  await page.waitForFunction(()=>window.qa.pending.invoices?.length);
  assert.equal(await page.getAttribute('#simInvoiceStatus','data-state'),'loading-list');
  assert.equal(await page.getAttribute('#simInvoiceStatus','aria-busy'),'true');
  assert.doesNotMatch(await page.textContent('#simInvoiceStatus'),/Precargados/);
  assert.equal(await page.locator('#simPreload').isDisabled(),true);
  assert.equal(await page.locator('#simInvoiceList input').count(),0);
  await release(page,'invoices');await ready(page);
  assert.equal(await page.getAttribute('#simInvoiceStatus','data-state'),'loaded');
});
check('empty or failed replacement reads cannot keep a previous success message',async page=>{
  await lookup(page);await ready(page);
  await page.evaluate(()=>{
    window.qa.tables.invoices=[];
    window.IBTSimulator.openForSupply({cups:window.qa.cups,supplyId:'synthetic-supply',tariff:'2.0TD'});
  });
  await page.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='empty');
  assert.doesNotMatch(await page.textContent('#simInvoiceStatus'),/Precargados/);
  assert.equal(await page.locator('#simPreload').isDisabled(),true);
  await page.evaluate(()=>{
    window.qa.queryError={message:'Synthetic read failure'};
    window.IBTSimulator.openForSupply({cups:window.qa.cups,supplyId:'synthetic-supply',tariff:'2.0TD'});
  });
  await page.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='error');
  assert.match(await page.textContent('#simInvoiceStatus'),/Synthetic read failure/);
  assert.equal(await page.getAttribute('#simInvoiceStatus','aria-busy'),'false');
});
check('edited values cancel a pending detail read and an explicit retry can succeed',async page=>{
  await lookup(page);await ready(page);
  await page.evaluate(()=>{
    window.qa.defer.invoice_energy_periods=true;
    window.IBTSimulator.openForSupply({cups:window.qa.cups,supplyId:'synthetic-supply',tariff:'2.0TD'});
  });
  await page.waitForFunction(()=>window.qa.pending.invoice_energy_periods?.length);
  await page.fill('#sim-energy-2-quantity','777');
  await release(page,'invoice_energy_periods');
  await page.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='cancelled');
  assert.equal(await page.inputValue('#sim-energy-2-quantity'),'777');
  assert.doesNotMatch(await page.textContent('#simInvoiceStatus'),/Precargados/);
  assert.equal(await page.locator('#simPreload').isDisabled(),false);
  await page.click('#simCupsSearch');
  await page.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='loaded');
  assert.equal(await page.inputValue('#sim-energy-2-quantity'),'300');
});
check('invalid detail replaces old success with a rejection, never invented amounts',async page=>{
  await lookup(page);await ready(page);
  await page.evaluate(()=>{
    window.qa.tables.invoice_energy_periods[0].energy_cost_eur=999;
    window.IBTSimulator.openForSupply({cups:window.qa.cups,supplyId:'synthetic-supply',tariff:'2.0TD'});
  });
  await page.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='error');
  assert.doesNotMatch(await page.textContent('#simInvoiceStatus'),/Precargados/);
  assert.equal(await page.inputValue('#sim-energy-2-quantity'),'');
  assert.equal(await page.getAttribute('#simInvoiceStatus','aria-busy'),'false');
});
check('Clientes shows the accepted gross annual gain only for the selected supply',async page=>{
  await page.evaluate(()=>{
    const input={access:'2.0TD',offer:'ABF 3P 15',date:'2026-12-18',days:365,
      consumptionBasis:'annual',annualConsumption:3000,newSupply:true,
      power:[{quantity:4,fee:36.5},{quantity:4,fee:0}],
      energy:[{quantity:1000,fee:6},{quantity:1000,fee:6},{quantity:1000,fee:6}]};
    const tariff={access:'2.0TD',offer:input.offer,version:'synthetic',from:'2026-01-01',
      powerUnit:'EUR_KW_DAY',power:[.1,.2],energy:[.1,.1,.1],active:true,verified:true,state:'active'};
    const row=(input,overrides={})=>({provider:'SEA',supply_id:'synthetic-supply',created_at:'2026-12-18T07:00:00Z',
      tariff_snapshot:tariff,input_snapshot:input,result_snapshot:EBTSimulatorCore.calculate(input,tariff),...overrides});
    const monthly={...input,days:30,consumptionBasis:undefined};
    const noFee={...input,power:input.power.map(r=>({...r,fee:0})),energy:input.energy.map(r=>({...r,fee:0}))};
    const supplement={...monthly,energy:monthly.energy.map(r=>({...r,quantity:100})),
      sourceProvenance:{annualSupplement:{annualConfirmed:true,access:'2.0TD',source:'reviewed_excel',
        validationState:'reviewed',period:{days:366},total:3000,energy:[1000,1000,1000]}}};
    qa.records={annual:row(input),monthly:row(monthly),zero:row(noFee),supplement:row(supplement),
      wrong:row(input,{supply_id:'different-supply'}),
      fenie:row(input,{provider:'FENIE',tariff_snapshot:{offer:'2.0TD:Oferta Feníe sintética',tariffVariant:'renewal'},
        input_snapshot:{annualKwh:null,commissionRate:.2},result_snapshot:{annualGain:null}})};
  });
  await page.click('[data-view="clientes"]');
  const open=()=>page.locator('.supply-data-link').first().click();
  const close=()=>page.locator('#cancelClient').click();
  const status=page.locator('#simSupplyGainValue');
  const product=page.locator('#simSupplyAcceptedProduct');
  const show=async(accepted,expected,expectedProduct='')=>{
    await page.evaluate(key=>{
      qa.simulations=[qa.records.annual]; // The latest unaccepted simulation cannot feed this card.
      qa.acceptedSimulation=key?{...qa.records[key],accepted_at:'2026-12-22T15:00:00Z'}:null;
    },accepted);
    await open();
    await page.waitForFunction(text=>document.getElementById('simSupplyGainValue').textContent.includes(text),expected);
    assert.equal(await status.isVisible(),true);
    if (/^[0-9]/.test(expected)) assert.ok((await status.textContent()).startsWith(expected+'\u00a0€'));
    assert.equal(await product.textContent(),expectedProduct);
    assert.equal(await product.isVisible(),Boolean(expectedProduct));
    await close();
    assert.equal(await status.textContent(),'');
    assert.equal(await product.textContent(),'');
  };
  await show(null, 'Sin oferta aceptada');
  await show('annual', '164,00','Producto aceptado: SEA · ABF 3P 15'); // 146 power + 18 energy.
  await show('monthly', 'no tiene una base anual','Producto aceptado: SEA · ABF 3P 15');
  await show('zero','0,00','Producto aceptado: SEA · ABF 3P 15');
  await show('supplement','164,40','Producto aceptado: SEA · ABF 3P 15'); // The 366-day basis must stay intact.
  await show('fenie','no tiene una base anual','Producto aceptado: Feníe · Oferta Feníe sintética · Renovación');
  await show('wrong','No se ha podido consultar');
  assert.deepEqual(await page.evaluate(()=>qa.calls.filter(c=>c.name==='get_ebt_accepted_simulation').map(c=>c.args)),
    Array(7).fill({p_supply_id:'synthetic-supply'}));
});
check('pending gain is cleared on close and staff session change',async page=>{
  await page.evaluate(()=>{qa.defer.simulations=true;qa.acceptedSimulation=null;});
  await page.click('[data-view="clientes"]');
  const open=()=>page.locator('.supply-data-link').first().click();
  const status=page.locator('#simSupplyGainValue');
  await open();
  await page.waitForFunction(()=>qa.pending.simulations?.length===1);
  await page.locator('#cancelClient').click();
  await page.evaluate(()=>qa.pending.simulations.shift()());
  assert.equal(await status.textContent(),'');
  await open();
  await page.waitForFunction(()=>qa.pending.simulations?.length===1);
  await page.evaluate(()=>{
    ibtCurrentProfile={id:'synthetic-client-account',role:'client',active:true};
    dispatchEvent(new Event('ibt-role-changed'));
    qa.pending.simulations.shift()();
  });
  assert.equal(await status.textContent(),'');
  assert.equal(await status.isVisible(),false);
});
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});let failed=0;
  try{for(const entry of cases){
    const context=await browser.newContext({bypassCSP:true,viewport:{width:1280,height:900}});await context.route('**/*',route=>route.abort());
    const page=await context.newPage();page.setDefaultTimeout(5000);
    try{
      await page.setContent(html);await page.evaluate(bootstrap);
      for(const file of modules)await page.addScriptTag({content:source(file)});
      await page.click('#simuladorNav');await entry.run(page);
      assert.deepEqual(await page.evaluate(()=>window.qa.errors),[]);
      assert.ok(await page.evaluate(()=>window.qa.calls.every(c=>c.name.startsWith('read:')||c.name.startsWith('get_'))),'No persistence allowed');
      console.log('PASS '+entry.name);
    }catch(error){failed++;console.error('FAIL '+entry.name+'\n'+error.stack);}
    finally{await context.close();}
  }}finally{await browser.close();}
  console.log(JSON.stringify({scenarios:cases.length,passed:cases.length-failed,failed,nativeMenu:true,syntheticServices:true}));
  if(failed)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
