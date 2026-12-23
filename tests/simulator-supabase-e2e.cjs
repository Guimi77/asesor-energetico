'use strict';
// Real Auth + PostgREST + PostgreSQL + Chromium, in an unlinked local Supabase stack.
// Real simulator modules, synthetic identities/prices only. No hosted credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const root = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(process.env.EBT_LOCAL_STACK_CONFIG, 'utf8'));
const api = new URL(config.API_URL), database = new URL(config.DB_URL);
assert.ok(['localhost','127.0.0.1'].includes(api.hostname) && api.port === '54321', 'Local API only');
assert.ok(['localhost','127.0.0.1'].includes(database.hostname) && database.port === '54322', 'Local DB only');
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, 'Local stack keys required');
const adminApi = createClient(api.href, config.SERVICE_ROLE_KEY, { auth: { persistSession:false, autoRefreshToken:false } });
const db = new Client({ connectionString: config.DB_URL });
const password = 'Synthetic-QA-' + randomUUID();
const actors = {};
const migrations = [
  'tests/master-supply-edit-fixture.sql',
  'supabase/migrations/20260918123000_add_client_supply_aliases.sql',
  'supabase/migrations/20260929093000_safe_holder_reassignment.sql',
  'supabase/migrations/20260925094000_central_master_writes.sql',
  'supabase/migrations/20261001071500_persist_client_type.sql',
  'supabase/migrations/20261001104000_canonical_cups_identity.sql',
  'supabase/migrations/20261117113606_add_private_client_contact_details.sql',
  'supabase/migrations/20261117121000_holder_billing_profiles_inheritance.sql',
  'supabase/migrations/20261117110000_manual_supply_retailer.sql',
  'supabase/migrations/20261118113000_supply_portfolios.sql',
  'supabase/migrations/20261119104956_holder_commercial_portfolio_assignment.sql',
  'supabase/migrations/20261119114837_explicit_empty_supply_and_holder_fields.sql',
  'supabase/migrations/20261210144500_private_sea_tariff_catalog.sql',
  'supabase/migrations/20261210150500_private_ebt_simulations.sql',
  'supabase/migrations/20261210153500_private_ebt_possible_clients.sql',
  'supabase/migrations/20261216135239_private_fenie_fixed_tariffs.sql',
  'supabase/migrations/20261217082118_private_fenie_variable_estimates.sql',
  'supabase/migrations/20261218085421_private_fenie_simulations.sql',
  'supabase/migrations/20261218131558_private_ebt_simulation_archive.sql',
  'supabase/migrations/20261221141500_fenie_fixed_remuneration.sql',
  'supabase/migrations/20261222150000_private_ebt_simulation_acceptance.sql'
];
const scripts = ['simulator-sips-parser.js','simulator-client-report.js','simulator-documents-ui.js','simulator-core.js','simulator-offer-input.js','simulator-invoice-adapter.js','simulator-tariff-ui.js',
  'simulator-ui.js','simulator-supply-gain.js','simulator-pdf-ui.js','simulator-candidate-ui.js'];
let browser, server;
async function setup() {
  await db.connect();
  assert.equal((await db.query("select to_regclass('public.profiles') as existing")).rows[0].existing, null,
    'Refusing to alter a stack that already contains application profiles');
  for (const [i,name] of ['admin','staff','client','inactive'].entries()) {
    const email = 'simulator-qa-' + name + '@example.com';
    const { data,error } = await adminApi.auth.admin.createUser({ email,password,email_confirm:true });
    if (error) throw error;
    actors[name] = { id:data.user.id,email,fixture:'10000000-0000-4000-8000-00000000000'+(i+1) };
  }
  let fixture = fs.readFileSync(path.join(root,'tests/holder-portfolio-fixture.sql'),'utf8');
  const remove = (expression) => {
    assert.ok(expression.test(fixture), 'Expected auth-only fixture fragment is missing');
    fixture=fixture.replace(expression,'');
  };
  // Retain every application table and invariant; use actual Auth tables/functions
  // and actual users instead of the standalone SQL fixture's auth substitutes.
  remove(/create schema auth;/);
  remove(/create table auth\.users\(id uuid primary key\);/);
  remove(/create function auth\.uid\(\)[\s\S]*?\$\$;/);
  remove(/insert into auth\.users\(id\) values[\s\S]*?;/);
  for (const actor of Object.values(actors)) fixture=fixture.replaceAll(actor.fixture,actor.id);
  await db.query('begin');
  try {
    await db.query(fixture);
    for (const file of migrations) await db.query(fs.readFileSync(path.join(root,file),'utf8'));
    await db.query(`
      alter table public.profiles enable row level security;
      create policy qa_profile_self on public.profiles for select to authenticated using ((select auth.uid())=id);
      grant select on public.profiles to authenticated;
      alter table public.invoices add column invoice_number text, add column billing_days integer,
        add column tariff text, add column consumption_kwh numeric,
        add column energy_cost_eur numeric, add column power_cost_eur numeric,
        add column source_supply_address text, add column retailer text;
      alter table public.invoice_energy_periods add column consumption_kwh numeric, add column energy_cost_eur numeric;
      create table public.invoice_power_periods(invoice_id uuid references public.invoices,
        period integer, contracted_kw numeric, billed_power_eur numeric);
      update public.invoices set invoice_number='TEST-SIM-1',billing_start='2026-11-01',billing_end='2026-12-01',
        billing_days=30,tariff='2.0TD',consumption_kwh=600,energy_cost_eur=120,power_cost_eur=50,
        source_holder_name='TITULAR HISTORICO FICTICIO',source_supply_address='CALLE FICTICIA 3',retailer='FENIE ENERGIA'
        where id='50000000-0000-4000-8000-000000000001';
      delete from public.invoice_energy_periods where invoice_id='50000000-0000-4000-8000-000000000001';
      insert into public.invoice_energy_periods(invoice_id,period,consumption_kwh,energy_cost_eur) values
        ('50000000-0000-4000-8000-000000000001','1',100,20),
        ('50000000-0000-4000-8000-000000000001','2',200,40),
        ('50000000-0000-4000-8000-000000000001','3',300,60);
      insert into public.invoice_power_periods values
        ('50000000-0000-4000-8000-000000000001',1,4,20),
        ('50000000-0000-4000-8000-000000000001',2,4,30);
      update public.supplies set current_tariff='2.0TD',current_retailer=null where id='40000000-0000-4000-8000-000000000001';
    `);
    for (const table of ['invoices','invoice_energy_periods','invoice_power_periods']) {
      await db.query(`alter table public.${table} enable row level security;
        create policy qa_internal_read on public.${table} for select to authenticated
        using (exists(select 1 from public.profiles where id=(select auth.uid()) and active and role in ('admin','staff')));
        grant select on public.${table} to authenticated;`);
    }
    await db.query("notify pgrst, 'reload schema'; commit");
  } catch (error) { await db.query('rollback'); throw error; }
}
function bootstrap(apiUrl, anonKey) {
  // This small login harness implements the existing profile/event contract.
  // It uses real password authentication and profile RLS, never mocked RPCs/JWTs.
  window.ibtSupabase=window.qaCreateClient(apiUrl,anonKey);
  window.ibtCurrentProfile=null;
  window.qaErrors=[];
  document.getElementById('simuladorNav').addEventListener('click',()=>{
    if(['admin','staff'].includes(window.ibtCurrentProfile?.role) && window.ibtCurrentProfile?.active)
      document.getElementById('simuladorView').classList.remove('hidden');
  });
  window.addEventListener('error',e=>window.qaErrors.push(e.message));
  window.addEventListener('unhandledrejection',e=>window.qaErrors.push(String(e.reason)));
  document.getElementById('qaLogin').onsubmit=async e=>{
    e.preventDefault();
    const db=window.ibtSupabase;
    try {
      const {error}=await db.auth.signInWithPassword({email:document.getElementById('qaEmail').value,password:document.getElementById('qaPassword').value});
      if(error)throw error;
      const verified=await db.auth.getUser();
      if(verified.error)throw verified.error;
      const {data,error:profileError}=await db.from('profiles').select('id,role,active').eq('id',verified.data.user.id).single();
      if(profileError)throw profileError;
      window.ibtCurrentProfile=data;
      window.dispatchEvent(new Event('ibt-role-changed'));
      document.getElementById('qaLoginStatus').textContent=data.role+(data.active?'':' inactive');
    } catch(error) { document.getElementById('qaLoginStatus').textContent='Error: '+error.message; }
  };
  document.getElementById('qaLogout').onclick=async()=>{
    await window.ibtSupabase.auth.signOut();
    window.ibtCurrentProfile=null;
    window.dispatchEvent(new Event('ibt-role-changed'));
    document.getElementById('qaLoginStatus').textContent='signed-out';
  };
}
async function serve() {
  const bundle=buildSync({stdin:{contents:"import {createClient} from '@supabase/supabase-js';window.qaCreateClient=createClient;",
    resolveDir:root},bundle:true,platform:'browser',format:'iife',write:false}).outputFiles[0].contents;
  const html='<!doctype html><meta charset="utf-8"><style>.hidden,[hidden]{display:none!important}</style>'
    +'<form id="qaLogin"><input id="qaEmail" type="email"><input id="qaPassword" type="password"><button>Login</button></form>'
    +'<button id="qaLogout">Logout</button><p id="qaLoginStatus">signed-out</p>'
    +'<button id="simuladorNav">Simulador</button><button id="settingsNav">Ajustes</button>'
    +'<div id="simSupplyGain" hidden><strong id="simSupplyGainValue" role="status"></strong></div>'
    +'<section id="simuladorView"><div id="simulatorMount"></div></section><div id="settingsView"></div>'
    +'<script src="/sdk.js"></script><script>('+bootstrap.toString()+')('+JSON.stringify(api.href)+','+JSON.stringify(config.ANON_KEY)+')</script>'
    +scripts.map(file=>'<script src="/'+file+'"></script>').join('');
  const files=new Map([['/',Buffer.from(html)],['/sdk.js',bundle],
    ...scripts.map(file=>['/'+file,fs.readFileSync(path.join(root,file))])]);
  server=http.createServer((request,response)=>{
    const pathname=new URL(request.url,'http://localhost').pathname;
    if(!files.has(pathname)){response.writeHead(404);response.end();return;}
    response.setHeader('content-type',pathname==='/'?'text/html; charset=utf-8':'application/javascript; charset=utf-8');
    response.end(files.get(pathname));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return 'http://127.0.0.1:'+server.address().port;
}
async function login(page,name) {
  await page.fill('#qaEmail',actors[name].email);
  await page.fill('#qaPassword',password);
  await page.click('#qaLogin button');
  const role=name==='inactive'?'admin inactive':name;
  await page.waitForFunction(role=>document.getElementById('qaLoginStatus').textContent===role,role);
  if(['admin','staff'].includes(name))await page.click('#simuladorNav');
}
async function fill(page,{fresh=false}={}) {
  await page.selectOption('#simOffer','ABF 3P 15');
  if(fresh)await page.selectOption('#simMode','new');
  await page.fill('#simDate','2026-12-10');
  await page.fill('#simDays','30');
  for(const [kind,rows] of [['power',[[4,20,36.5],[4,30,73]]],['energy',[[100,20,5],[200,40,5],[300,60,5]]]]){
    for(const [i,row] of rows.entries())for(const [j,key] of ['quantity','currentCost','fee'].entries()){
      if(fresh&&key==='currentCost')continue;
      await page.fill('#sim-'+kind+'-'+i+'-'+key,String(row[j]));
    }
  }
}
async function calculate(page) {
  
  await page.waitForFunction(()=>!document.getElementById('simResults').hidden);
  assert.equal(await page.textContent('#simProposed'),'149,00\u00a0\u20ac');
}
async function rejectRpc(page,name,args={}) {
  const denied=await page.evaluate(async({name,args})=>{
    const {error}=await window.ibtSupabase.rpc(name,args);
    return error?.code||null;
  },{name,args});
  assert.equal(denied,'42501',name+' must be denied');
}
async function snapshot() {
  const value={};
  for(const table of ['invoices','invoice_energy_periods','invoice_power_periods']) {
    value[table]=(await db.query('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),\'[]\'::jsonb) as data from public.'+table+' t')).rows[0].data;
  }
  return value;
}
(async()=>{
  let scenarios=0;
  try {
    await setup();
    const originalHistory=await snapshot(),url=await serve();
    browser=await chromium.launch({headless:true});
    const context=await browser.newContext({permissions:['clipboard-read','clipboard-write']});
    const blocked=[];
    await context.route('**/*',route=>{
      const host=new URL(route.request().url()).hostname;
      if(['localhost','127.0.0.1'].includes(host))return route.continue();
      blocked.push(host);return route.abort();
    });
    const page=await context.newPage();page.setDefaultTimeout(15000);
    await page.goto(url);
    await rejectRpc(page,'get_sea_tariff_catalog');
    console.log('PASS real anonymous API denies commercial catalog');scenarios++;
    await login(page,'admin');
    await page.waitForSelector('#seaTariffForm');
    await page.selectOption('#seaTariffOffer','ABF 3P 15');
    await page.fill('#seaTariffVersion','SYNTHETIC-E2E');
    await page.fill('#seaTariffSource','Synthetic local-only fixture');
    await page.fill('#seaTariffFrom','2026-01-01');
    for(const [kind,values] of [['power',[.1,.2]],['energy',[.11,.12,.13]]]){
      for(const [i,value] of values.entries())await page.locator('#seaTariffPeriods input[data-kind="'+kind+'"]').nth(i).fill(String(value));
    }
    await page.click('#seaSaveDraft');
    await page.waitForFunction(()=>document.getElementById('seaTariffStatus').textContent.includes('Borrador guardado'));
    await page.locator('#seaTariffHistory button').click();
    await page.waitForFunction(()=>document.getElementById('seaTariffStatus').textContent.includes('activada'));
    const tariffId=(await db.query('select id from private.sea_tariff_versions')).rows[0].id;
    console.log('PASS real admin session creates and activates tariff through native UI and RPC');scenarios++;
    await fill(page);await calculate(page);
    await page.click('#simSave');
    await page.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('independiente'));
    const saved=(await db.query('select * from private.ebt_simulations')).rows[0];
    assert.equal(saved.created_by,actors.admin.id);assert.equal(saved.validation_state,'pending_review');
    assert.equal(saved.result_snapshot.proposed,149);
    const replay=await page.evaluate(async s=>(await window.ibtSupabase.rpc('save_ebt_simulation',{
      p_request_id:s.client_request_id,p_supply_id:null,p_cups:null,p_tariff_id:s.tariff_version_id,
      p_input:s.input_snapshot,p_result:s.result_snapshot})).data,saved);
    assert.equal(replay.created,false);assert.equal(replay.id,saved.id);
    await page.click('#simSaved');
    await page.waitForFunction(()=>document.getElementById('simSavedList').textContent.includes('Sin aceptar'));
    console.log('PASS real admin calculation, durable snapshot, idempotency and history retrieval');scenarios++;
    for(const suffix of ['', '0F']){
      await page.click('#simuladorNav');
      await page.fill('#simCups',['ES','0000000000000001','AA',suffix].join(''));
      await page.press('#simCups','Enter');
      await page.waitForFunction(()=>document.getElementById('simDays').value==='30');
      assert.equal(await page.inputValue('#sim-energy-2-quantity'),'300');
      assert.equal(await page.inputValue('#simAnnual'),'');
      assert.equal(await page.inputValue('#simFenieVariant'),'renewal');
      assert.equal(await page.isDisabled('#simFenieVariant'),true);
      const identity=await page.evaluate(()=>window.IBTSimulator.reportContext().identity);
      assert.equal(identity.name,'TITULAR HISTORICO FICTICIO');
      assert.equal(identity.address,'CALLE FICTICIA 3');
      assert.equal(await page.evaluate(()=>window.IBTSimulator.context().supplyId),'40000000-0000-4000-8000-000000000001');
    }
    console.log('PASS typed CUPS with and without suffix loads latest invoice through real RLS/API');scenarios++;
    await page.evaluate(()=>window.IBTSimulator.openForSupply({cups:'ES0000000000000001AA0F',
      supplyId:'40000000-0000-4000-8000-000000000001',tariff:'2.0TD',p1:4,p2:4}));
    await page.locator('#simInvoiceList').evaluate(el=>{el.closest('details').open=true;});
    await page.locator('#simInvoiceList input[type="checkbox"]').check();
    await page.locator('#simPreload').evaluate(el=>el.click());
    await page.waitForFunction(()=>document.getElementById('simInvoiceStatus').textContent.includes('Precargados'));
    assert.equal(await page.inputValue('#sim-energy-2-quantity'),'300');
    assert.equal(await page.inputValue('#sim-power-0-currentCost'),'20');
    assert.equal(await page.inputValue('#simAnnual'),'');
    console.log('PASS supply prefill reads real API history without estimating an annual total');scenarios++;
    // Keep a real Data API detail request pending. No timing sleeps and no
    // mocked business data: completion must describe this request, not the last one.
    let releaseDetail;
    const detailGate=new Promise(resolve=>{releaseDetail=resolve;});
    const detailRoute='**/rest/v1/invoice_energy_periods?*';
    await page.route(detailRoute,async route=>{await detailGate;await route.fallback();});
    const detailSeen=page.waitForRequest(detailRoute);
    try{
      await page.evaluate(()=>window.IBTSimulator.openForSupply({cups:'ES0000000000000001AA0F',
        supplyId:'40000000-0000-4000-8000-000000000001',tariff:'2.0TD',p1:4,p2:4}));
      await detailSeen;
      assert.equal(await page.getAttribute('#simInvoiceStatus','data-state'),'loading-detail');
      assert.doesNotMatch(await page.textContent('#simInvoiceStatus'),/Precargados/);
      assert.equal(await page.inputValue('#sim-energy-2-quantity'),'');
      assert.equal(await page.locator('#simPreload').isDisabled(),true);
      releaseDetail();
      await page.waitForFunction(()=>document.getElementById('simInvoiceStatus').dataset.state==='loaded');
      assert.equal(await page.inputValue('#sim-energy-2-quantity'),'300');
      assert.equal(await page.inputValue('#sim-power-0-currentCost'),'20');
      assert.equal(await page.inputValue('#simAnnual'),'');
    }finally{releaseDetail();await page.unroute(detailRoute);}
    console.log('PASS real delayed detail read clears stale success and completes with exact invoice values');scenarios++;
    // Supplement the real protected invoice read; never rewrite it or sum it twice.
    const priorEvidence=await page.evaluate(()=>IBTSimulator.reportContext().lastInvoice);
    await page.evaluate(()=>IBTSimulator.applyAnnualEvidence({cups:'ES0000000000000001AA0F',access:'2.0TD',energy:[1200,2400,3600],total:7200,annualConfirmed:true}));
    const supplement=await page.evaluate(()=>IBTSimulator.reportContext());
    assert.deepEqual(supplement.lastInvoice,priorEvidence);assert.equal(supplement.annual.total,7200);
    assert.equal(supplement.quote.input.energy[2].quantity,300);
    assert.equal(Number((await db.query("select consumption_kwh from public.invoices where supply_id='40000000-0000-4000-8000-000000000001' limit 1")).rows[0].consumption_kwh),600);
    console.log('PASS reviewed SIPS supplements a real protected invoice without duplicate consumption or history writes');scenarios++;

    await page.click('#simuladorNav');await fill(page,{fresh:true});
    await page.fill('#simCups','ES0000000000000009AA0F');await calculate(page);
    await page.click('#simSave');
    await page.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('independiente'));
    await page.locator('#simCandidatePanel').evaluate(el=>{el.open=true;});
    await page.fill('#simLeadName','CLIENTE SINTETICO E2E');
    await page.fill('#simLeadTax','TESTE2E');
    await page.click('#simCandidatePreview');
    await page.waitForFunction(()=>!document.getElementById('simCandidateConfirm').disabled);
    page.once('dialog',dialog=>dialog.accept());
    await page.click('#simCandidateConfirm');
    await page.waitForFunction(()=>document.getElementById('simCandidateStatus').textContent.includes('Registro confirmado'));
    const prospect=(await db.query("select status from public.supplies where cups='ES0000000000000009AA0F'")).rows[0];
    assert.equal(prospect.status,'inactive');
    console.log('PASS explicit candidate confirmation uses canonical writer and creates inactive supply');scenarios++;
    await page.click('#qaLogout');await login(page,'staff');
    assert.equal(await page.isVisible('#seaTariffSettings'),false);
    await fill(page);await calculate(page);await rejectRpc(page,'activate_sea_tariff',{p_id:tariffId});
    await page.click('#simSave');
    await page.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('independiente'));
    assert.equal((await db.query('select count(*)::int as n from private.ebt_simulations where created_by=$1',[actors.staff.id])).rows[0].n,1);
    console.log('PASS real staff session calculates/saves and cannot activate tariffs');scenarios++;
    // Same native controller and protected RPC, now with explicit annual input.
    await page.click('#simuladorNav');await page.selectOption('#simBasis','annual');
    await page.selectOption('#simOffer','ABF 3P 15');await page.fill('#simDate','2026-12-10');
    for(const [kind,rows] of [['power',[[4,.09,0],[4,.025,2]]],['energy',[[1200,.2,5],[2400,.17,5],[3600,.13,5]]]]){
      for(let i=0;i<rows.length;i++)for(const [j,key] of ['quantity','currentPrice','fee'].entries())
        await page.fill('#sim-'+kind+'-'+i+'-'+key,String(rows[i][j]));
    }
    
    await page.waitForFunction(()=>!document.getElementById('simResults').hidden&&!document.getElementById('simSave').disabled);
    assert.equal(await page.textContent('#simProposed'),'114,17\u00a0\u20ac');
    assert.equal(await page.textContent('#simProposedAnnual'),'1370,00\u00a0\u20ac');
    await page.click('#simSave');
    await page.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('independiente'));
    const annual=(await db.query("select input_snapshot,result_snapshot from private.ebt_simulations where created_by=$1 order by created_at desc limit 1",[actors.staff.id])).rows[0];
    assert.equal(annual.input_snapshot.consumptionBasis,'annual');assert.equal(annual.input_snapshot.days,365);
    assert.equal(annual.input_snapshot.annualConsumption,7200);assert.equal(annual.input_snapshot.energy[0].currentCost,240);
    assert.equal(annual.input_snapshot.energy[0].quantity,1200);assert.equal(annual.result_snapshot.current,1283.9);
    assert.equal(annual.result_snapshot.proposed,1370);
    assert.match(await page.textContent('#simCoverageNote'),/declarados/);
    console.log('PASS real staff annual comparison saves declared origin and original yearly costs, not monthly display');scenarios++;
    // Prepare a contract without previous billing data using the actual catalog.
    await page.click('#simPrepareContract');
    for(const [kind,rows] of [['power',[[4,0],[4,2]]],['energy',[[1200,5],[2400,5],[3600,5]]]])
      for(let i=0;i<rows.length;i++)for(const [j,key] of ['quantity','fee'].entries())
        await page.fill('#sim-'+kind+'-'+i+'-'+key,String(rows[i][j]));
    assert.equal(await page.textContent('#simClientMonthly'),'114,17\u00a0\u20ac');
    assert.equal(await page.textContent('#simIncomeMonthly'),'3,67\u00a0\u20ac');
    await page.waitForFunction(()=>!document.getElementById('simSave').disabled);
    await page.click('#simSave');await page.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('independiente'));
    const proposal=(await db.query('select input_snapshot,result_snapshot from private.ebt_simulations where created_by=$1 order by created_at desc limit 1',[actors.staff.id])).rows[0];
    assert.equal(proposal.input_snapshot.purpose,'contract_proposal');assert.equal(proposal.input_snapshot.newSupply,true);
    assert.equal(proposal.result_snapshot.current,null);assert.equal(proposal.result_snapshot.proposed,1370);
    console.log('PASS real contract proposal saves independently without previous invoice or prices');scenarios++;
    const savedCount=(await db.query('select count(*)::int as n from private.ebt_simulations')).rows[0].n;
    await page.selectOption('#simPriceSource','manual');
    for(const [kind,prices] of [['power',[.1,.2]],['energy',[.11,.12,.13]]])
      for(let i=0;i<prices.length;i++)await page.fill('#sim-'+kind+'-'+i+'-baseInput',String(prices[i]));
    await page.waitForFunction(()=>!document.getElementById('simCopy').disabled);
    assert.equal(await page.isDisabled('#simSave'),true);assert.equal(await page.textContent('#simClientMonthly'),'114,17\u00a0\u20ac');
    assert.equal((await db.query('select count(*)::int as n from private.ebt_simulations')).rows[0].n,savedCount);
    console.log('PASS real session can calculate a declared-price proposal without activating or writing catalog data');scenarios++;
    // Save a real simulation linked to an existing supply and read it back
    // through the same component used by the native Clientes modal.
    const gainSupplyId='40000000-0000-4000-8000-000000000001';
    await page.evaluate(id=>window.IBTSimulator.openForSupply({
      cups:'ES0000000000000001AA0F',supplyId:id,tariff:'2.0TD',p1:4,p2:4}),gainSupplyId);
    await page.waitForFunction(()=>document.getElementById('simDays').value==='30');
    await page.selectOption('#simMode','compare');
    await page.selectOption('#simPriceSource','catalog');
    await page.selectOption('#simBasis','annual');
    await page.selectOption('#simOffer','ABF 3P 15');
    await page.fill('#simDate','2026-12-10');
    for(const [kind,rows] of [['power',[[4,.09,0],[4,.025,2]]],['energy',[[1200,.2,5],[2400,.17,5],[3600,.13,5]]]]){
      for(let i=0;i<rows.length;i++)for(const [j,key] of ['quantity','currentPrice','fee'].entries())
        await page.fill('#sim-'+kind+'-'+i+'-'+key,String(rows[i][j]));
    }
    
    await page.waitForFunction(()=>document.getElementById('simulatorMount').dataset.calculationState==='validated')
      .catch(async error=>{throw Error('Linked annual setup did not validate: '+await page.textContent('#simMessage'),{cause:error});});
    assert.equal(await page.isDisabled('#simSave'),false);
    await page.click('#simSave');
    await page.waitForFunction(()=>document.getElementById('simMessage').textContent.includes('independiente'));
    await page.evaluate(id=>window.IBTSimulatorSupplyGain.load(id),gainSupplyId);
    assert.match(await page.textContent('#simSupplyGainValue'),/Sin oferta aceptada/);
    assert.equal(await page.isVisible('#simSupplyGain'),true);
    const latest=(await db.query('select id,result_snapshot from private.ebt_simulations where supply_id=$1 order by created_at desc limit 1',[gainSupplyId])).rows[0];
    await page.click('#simSaved');
    const savedRow=page.locator('#simSavedList .sim-saved-row').first();
    const acceptOffer=savedRow.getByRole('button',{name:'Marcar como aceptada'});
    await acceptOffer.waitFor();
    page.once('dialog',dialog=>dialog.dismiss());await acceptOffer.click();
    assert.match(await page.textContent('#simSupplyGainValue'),/Sin oferta aceptada/);
    page.once('dialog',dialog=>dialog.accept());await acceptOffer.click();
    await page.waitForFunction(()=>/^44,00\s*€/.test(document.querySelector('#simSupplyGainValue').textContent));
    const unaccept=savedRow.getByRole('button',{name:'Desmarcar aceptación'});
    await unaccept.waitFor();
    assert.equal(await savedRow.getByRole('button',{name:/Quitar simulación/}).count(),0);
    page.once('dialog',dialog=>dialog.accept());await unaccept.click();
    await page.getByText('Sin oferta aceptada. No se imputa ganancia.',{exact:true}).waitFor();
    console.log('PASS only the accepted offer imputes its annual gain; acceptance is reversible');scenarios++;
    await savedRow.locator('summary').click();
    assert.match(await savedRow.textContent(),/Comisión interna del periodo/);
    const remove=savedRow.getByRole('button',{name:/Quitar simulación/});
    page.once('dialog',dialog=>dialog.dismiss());await remove.click();
    assert.equal((await db.query('select archived_at from private.ebt_simulations where id=$1',[latest.id])).rows[0].archived_at,null);
    page.once('dialog',dialog=>dialog.accept());await remove.click();
    await page.getByText('Simulación quitada de la lista.',{exact:false}).waitFor();
    const archived=(await db.query('select archived_at,archived_by,result_snapshot from private.ebt_simulations where id=$1',[latest.id])).rows[0];
    assert.ok(archived.archived_at);assert.equal(archived.archived_by,actors.staff.id);
    assert.deepEqual(archived.result_snapshot,latest.result_snapshot);
    assert.equal(await page.evaluate(async ({supply,id})=>{
      const {data,error}=await window.ibtSupabase.rpc('get_ebt_simulations',{p_supply_id:supply});
      return !error&&Array.isArray(data)&&!data.some(row=>row.id===id);
    },{supply:gainSupplyId,id:latest.id}),true);
    console.log('PASS native staff archive confirms, preserves the snapshot and removes only that row from active history');scenarios++;
    for(const role of ['client','inactive']){
      await page.click('#qaLogout');await login(page,role);
      assert.equal(await page.textContent('#simulatorMount'),'');
      assert.equal(await page.textContent('#simSupplyGainValue'),'');
      assert.equal(await page.isVisible('#simSupplyGain'),false);
      for(const name of ['get_sea_tariff_catalog','get_ebt_simulations','list_ebt_possible_clients'])await rejectRpc(page,name);
      await rejectRpc(page,'archive_ebt_simulation',{p_id:latest.id,p_provider:'SEA',p_supply_id:gainSupplyId});
      await rejectRpc(page,'register_ebt_possible_client',{p_simulation_id:randomUUID(),p_client_name:'TEST',p_client_tax_id:null,
        p_holder_name:'TEST',p_holder_tax_id:null,p_cups:null,p_supply_address:null,p_city:null});
      console.log('PASS real '+role+' session has neither commercial DOM nor RPC access');scenarios++;
    }
    assert.deepEqual(await snapshot(),originalHistory);
    assert.deepEqual(await page.evaluate(()=>window.qaErrors),[]);
    assert.deepEqual(blocked,[],'Browser must not contact external hosts');
    console.log(JSON.stringify({scenarios,passed:scenarios,realAuth:true,realPostgREST:true,realPostgres:true,
      nativeSimulatorUI:true,syntheticData:true,historyUnchanged:true,externalBrowserRequests:0}));
    await context.close();
  } finally {
    if(browser)await browser.close();
    if(server)await new Promise(resolve=>server.close(resolve));
    await db.end().catch(()=>{});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
