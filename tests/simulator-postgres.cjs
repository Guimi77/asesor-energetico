'use strict';
// Isolated PostgreSQL role tests. Never accepts a remote or pre-existing database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const { calculate } = require('../simulator-core.js');
const fenieCatalog = require('../simulator-fenie-catalog.js');
const fenieParser = require('../simulator-fenie-pdf-parser.js');
const fenieScenario = require('../simulator-fenie-scenario.js');
const fenieFixture = require('./helpers/fenie-tariff-synthetic.cjs');
const connectionString = process.env.SIMULATOR_TEST_DATABASE_URL;
if (!connectionString) throw Error('SIMULATOR_TEST_DATABASE_URL is required');
const url = new URL(connectionString);
if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/simulator_test') {
  throw Error('Refusing to run outside localhost/simulator_test');
}
const root = path.join(__dirname, '..');
const actors = { admin: '10000000-0000-4000-8000-000000000001',
  staff: '10000000-0000-4000-8000-000000000002', client: '10000000-0000-4000-8000-000000000003',
  inactive: '10000000-0000-4000-8000-000000000004', missing: '10000000-0000-4000-8000-000000000099' };
const migrations = [
  'tests/holder-portfolio-fixture.sql', 'tests/master-supply-edit-fixture.sql',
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
  'supabase/migrations/20261216143125_extend_private_sea_p0_catalog.sql',
  'supabase/migrations/20261217082118_private_fenie_variable_estimates.sql',
  'supabase/migrations/20261218085421_private_fenie_simulations.sql',
  'supabase/migrations/20261218131558_private_ebt_simulation_archive.sql',
  'supabase/migrations/20261221141500_fenie_fixed_remuneration.sql',
  'supabase/migrations/20261222132000_fenie_fixed_20_pricing_reference.sql',
  'supabase/migrations/20261222141000_fenie_fixed_20_renewal_tariffs.sql',
  'supabase/migrations/20261222150000_private_ebt_simulation_acceptance.sql'
];
const db = new Client({ connectionString });
let tariffId, savedId, failed = 0, passed = 0;
const tariff = { access: '2.0TD', offer: 'ABF 3P 15', version: 'SYNTHETIC-ROLE-QA',
  verified: true, active: true, from: '2026-01-01', powerUnit: 'EUR_KW_DAY',
  energyUnit: 'EUR_KWH', power: [.1,.2], energy: [.11,.12,.13] };
const row = (quantity, fee, currentCost) => ({ quantity, fee, currentCost });
const input = { access: tariff.access, offer: tariff.offer, date: '2026-12-10', days: 30,
  annualConsumption: null, newSupply: true, power: [row(4,36.5,null),row(4,73,null)],
  energy: [row(100,5,null),row(200,5,null),row(300,5,null)] };
const result = calculate(input, tariff);
async function rpc(name, args = []) {
  assert.match(name, /^[a-z_]+$/);
  return (await db.query('select public.' + name + '(' + args.map((_, i) => '$' + (i + 1)).join(',') + ') as data',
    args.map(v => v && typeof v === 'object' ? JSON.stringify(v) : v))).rows[0].data;
}
async function actor(name) {
  await db.query('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actors[name] || '']);
  await db.query(name === 'anon' ? 'set local role anon' : 'set local role authenticated');
}
async function denied(fn) {
  await db.query('savepoint denial');
  try { await assert.rejects(fn, e => e.code === '42501'); }
  finally { await db.query('rollback to savepoint denial'); }
}
async function check(name, run) {
  await db.query('savepoint scenario');
  try { await run(); passed++; console.log('PASS ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + '\n' + error.stack); }
  finally { await db.query('rollback to savepoint scenario'); }
}
const save = (request = randomUUID(), cups = null, supply = null) =>
  rpc('save_ebt_simulation', [request, supply, cups, tariffId, input, result]);
const register = (id = savedId, cups = '') => rpc('register_ebt_possible_client',
  [id, 'SYNTHETIC PROSPECT', 'TESTPROSPECT', 'SYNTHETIC HOLDER', 'TESTHOLDERQA', cups, 'SYNTHETIC ADDRESS', 'SYNTHETIC CITY']);
(async () => {
  await db.connect();
  try {
    const count = (await db.query("select count(*)::int as n from information_schema.tables where table_schema in ('public','auth','private')")).rows[0].n;
    assert.equal(count, 0, 'test database must start empty');
    await db.query('begin');
    for (const file of migrations) {
      try { await db.query(fs.readFileSync(path.join(root, file), 'utf8')); }
      catch (error) { throw Error('Fixture/migration failed: ' + file, { cause: error }); }
    }
    await actor('admin');
    const draft = await rpc('create_sea_tariff_draft', ['2.0TD','ABF 3P 15',tariff.version,
      '2026-01-01',null,'Synthetic fixture','2026-01-01',tariff.power,tariff.energy]);
    assert.equal(draft.ok, true); tariffId = draft.id;
    assert.equal((await rpc('activate_sea_tariff',[tariffId])).ok, true);
    const saved = await save(); assert.equal(saved.ok, true); savedId = saved.id;
    await db.query('reset role');
    const historic = (await db.query('select jsonb_agg(i order by id) as data from public.invoices i')).rows[0].data;
    await check('new SEA agent snapshot is restricted, atomic, versioned and idempotent', async () => {
      const byAccess={
        '2.0TD':['ABF 1P 15','ABF 3P 15','ABF 1P 10','ABF 3P 10','ABF 1P 4','ABF 3P 4','ABI'],
        '3.0TD':['ABF 1P P0','ABF 6P P0','ABI'],'6.1TD':['ABF 6P P0','ABI']
      };
      const rows=Object.entries(byAccess).flatMap(([access,names])=>names.map(offer=>({
        access,offer,power:Array(access==='2.0TD'?2:6).fill(.23456),energy:Array(access==='2.0TD'?3:6).fill(offer==='ABI'?null:.45678)
      })));
      const load=(list=rows)=>db.query("select private.import_reviewed_sea_p0_snapshot($1,'2027-01','2026-12-16','2027-12-31',100000,'Synthetic P0 QA') as data",[JSON.stringify(list)]);
      for(const role of ['anon','client','staff','admin']){await actor(role);await denied(load);}
      await db.query('reset role');
      const invalid=structuredClone(rows);invalid.find(r=>r.offer==='ABF 1P P0').energy[5]=.56789;
      await db.query('savepoint bad_p0');
      await assert.rejects(()=>load(invalid),e=>e.code==='23514');
      await db.query('rollback to savepoint bad_p0');
      assert.equal((await db.query("select count(*)::int as n from private.sea_tariff_versions where version_label='2027-01'")).rows[0].n,0);
      assert.deepEqual((await load()).rows[0].data,{ok:true,fixed_active:9,indexed_drafts:3,inserted:12});
      assert.equal((await load()).rows[0].data.inserted,0);
      assert.equal((await db.query('select count(*)::int as n from private.sea_catalog_maintenance_imports')).rows[0].n,1);
      const old=(await db.query("select annual_kwh_max from private.sea_tariff_versions where version_label='SYNTHETIC-ROLE-QA'")).rows[0];
      assert.equal(old.annual_kwh_max,null);
      await actor('staff');
      const official=(await rpc('get_sea_tariff_catalog')).filter(o=>o.version==='2027-01');
      assert.equal(official.filter(o=>o.active).length,9);
      assert.equal(official.filter(o=>o.indexed && !o.active).length,3);
      assert.ok(official.every(o=>o.annualKwhMax===100000&&o.from==='2026-12-16'&&o.until==='2027-12-31'));
      await denied(()=>rpc('create_sea_tariff_draft_with_limit',['3.0TD','ABF 1P P0','staff P0','2027-01-01',null,'Synthetic P0',null,rows[7].power,rows[7].energy,100000]));
      await actor('admin');
      assert.equal((await rpc('create_sea_tariff_draft_with_limit',['3.0TD','ABF 1P P0','admin P0','2027-01-01',null,'Synthetic P0',null,rows[7].power,rows[7].energy,100000])).ok,true);
      assert.equal((await rpc('activate_sea_tariff',[official.find(o=>o.indexed).id])).reason,'indexed_formula_unverified');
    });
    await check('Feníe commission references are read-only and internal', async () => {
      await db.query('reset role');
      const read=()=>db.query('select product from public.fenie_variable_commission_estimates');
      await db.query("insert into public.fenie_variable_commission_estimates values ('synthetic','2027-01-01','2027-02-01',1.25,4.75,'product_range','fixture')");
      for(const role of ['admin','staff','client','inactive','missing']){
        await actor(role);
        assert.equal((await read()).rowCount,['admin','staff'].includes(role)?1:0);
        await denied(()=>db.query("update public.fenie_variable_commission_estimates set rate_min=0"));
      }
      await actor('anon');await denied(read);
    });
    await check('Feníe catalog is structured, draft-first, append-only and internal', async () => {
      const offerList=fenieCatalog.products.map(product=>fenieScenario.stored(fenieParser.parsePage(fenieFixture({product}))));
      const insert = payload => db.query("insert into public.fenie_fixed_tariff_versions(effective_from,offers) values ('2027-01-01',$1) returning id,state", [JSON.stringify(payload)]);
      const read = () => db.query("select * from public.fenie_fixed_tariff_versions");
      const activate = id => db.query("update public.fenie_fixed_tariff_versions set state='active' where id=$1", [id]);
      await actor('admin');
      const draft=(await insert(offerList)).rows[0];assert.equal(draft.state,'draft');
      for(const role of ['staff','client','inactive','missing']){
        await actor(role);
        assert.equal((await read()).rowCount,0);
        await denied(()=>insert(offerList));
        assert.equal((await activate(draft.id)).rowCount,0);
      }
      await actor('anon');await denied(read);
      await actor('admin');
      await denied(()=>db.query("update public.fenie_fixed_tariff_versions set offers='[]' where id=$1",[draft.id]));
      await denied(()=>db.query("delete from public.fenie_fixed_tariff_versions where id=$1",[draft.id]));
      assert.equal((await activate(draft.id)).rowCount,1);
      const conflicting=(await insert(offerList)).rows[0];
      await db.query('savepoint fenie_conflict');
      await assert.rejects(()=>activate(conflicting.id), e=>e.code==='23505');
      await db.query('rollback to savepoint fenie_conflict');
      for(const invalid of [offerList.slice(1),[...offerList.slice(1),offerList.at(-1)],offerList.map((o,i)=>i===0?{...o,extra:'not allowed'}:o)]){
        await db.query('savepoint fenie_bad');
        await assert.rejects(()=>insert(invalid), e=>e.code==='23514');
        await db.query('rollback to savepoint fenie_bad');
      }
      await actor('staff');
      assert.deepEqual((await read()).rows.map(v=>v.state),['active']);
      for(const role of ['client','inactive','missing']){await actor(role);assert.equal((await read()).rowCount,0);}
      await actor('anon');await denied(read);
    });
    await check('Feníe fixed 2.0 saves the rounded calculated customer prices and keeps legacy requests distinct', async () => {
      const product=fenieCatalog.products[0],model=fenieScenario.fixed20PricingModel;
      const offers=fenieCatalog.products.map(p=>fenieScenario.stored(fenieParser.parsePage(fenieFixture({product:p}))));
      await actor('admin');
      const draft=(await db.query("insert into public.fenie_fixed_tariff_versions(effective_from,offers) values ('2027-01-01',$1) returning id,offers",[JSON.stringify(offers)])).rows[0];
      const id=draft.id;
      assert.deepEqual(draft.offers,offers);
      const activated=(await db.query("update public.fenie_fixed_tariff_versions set state='active' where id=$1 returning offers",[id])).rows[0].offers;
      assert.deepEqual(activated,offers.map(o=>o.offer.startsWith('2.0TD:')?{...o,pricingModel:model}:o));
      await actor('staff');
      const input={product:product.id,date:'2027-01-02',days:30,power:[4,4],energy:[100,200,300],current:200,
        commissionRate:.2,annualKwh:4000,annualBasis:'manual',eligibleAnnualKwh:4000,p3Share:.5,publicCharging:false,commercialBreakdownVerified:false};
      const save=(params,key=randomUUID())=>rpc('save_fenie_simulation',[key,null,null,id,params]);
      assert.equal((await save({...input,pricingModel:model,commissionRate:8.1})).reason,'invalid_numeric_input');
      assert.equal((await save({...input,pricingModel:'unknown'})).reason,'tariff_changed');
      const legacy=await save(input);
      const key=randomUUID(),current=await save({...input,pricingModel:model},key);
      assert.equal(legacy.ok,true);assert.equal(current.ok,true);
      assert.deepEqual(await save({...input,pricingModel:model},key),{ok:true,created:false,id:current.id});
      await db.query('reset role');
      const snapshot=async id=>(await db.query('select tariff_snapshot,result_snapshot from private.fenie_simulations where id=$1',[id])).rows[0];
      const a=await snapshot(current.id),b=await snapshot(legacy.id);
      assert.equal(a.tariff_snapshot.pricingModel,model);
      const base=offers[0].energy;
      assert.deepEqual(a.tariff_snapshot.energy,fenieScenario.customerEnergyPrices(product,activated[0],.2));
      assert.ok(Math.abs(a.result_snapshot.energyCost-fenieScenario.estimate(product,activated[0],
        {...input,annualConsumption:4000}).energyCost)<1e-8);
      assert.equal(a.result_snapshot.annualGain.min,.8);
      assert.equal(b.tariff_snapshot.pricingModel,undefined);
      assert.deepEqual(b.tariff_snapshot.energy,base);
      assert.equal((await save({...input,pricingModel:model,tariffVariant:'renewal'})).reason,'tariff_not_in_force');
      const changed=structuredClone(activated);
      changed[0].renewal={from:'2027-01-03',until:'2027-01-20',power:[.1,.2],energy:[.204,.204,.204]};
      await db.query("update public.fenie_fixed_tariff_versions set offers=$2 where id=$1",[id,JSON.stringify(changed)]);
      await actor('staff');
      for(const date of ['2027-01-02','2027-01-21']){
        assert.equal((await save({...input,date,pricingModel:model,tariffVariant:'renewal'})).reason,'tariff_not_in_force');
      }
      const renewed=await save({...input,date:'2027-01-03',pricingModel:model,tariffVariant:'renewal'});
      assert.equal(renewed.ok,true);
      assert.equal((await save({...input,date:'2027-01-03',pricingModel:model,tariffVariant:'renewal',eligibleAnnualKwh:10000})).reason,'offer_not_applicable');
      await db.query('reset role');
      const kept=await snapshot(renewed.id);
      assert.equal(kept.tariff_snapshot.tariffVariant,'renewal');
      assert.equal(kept.tariff_snapshot.from,'2027-01-03');
      assert.deepEqual(kept.tariff_snapshot.energy,[.193949,.193949,.193949]);
      assert.deepEqual((await snapshot(legacy.id)).tariff_snapshot,b.tariff_snapshot);
    });
    await check('Feníe saves verified versions and commission separately, with linked internal history', async () => {
      const offerList=fenieCatalog.products.map(product=>({...fenieScenario.stored(fenieParser.parsePage(fenieFixture({product}))),until:'2027-01-31'}));
      const nextOffers=offerList.map(offer=>({...offer,until:'2027-02-28'}));
      const supply='40000000-0000-4000-8000-000000000001',cups='ES0000000000000001AA0F';
      const otherSupply='40000000-0000-4000-8000-000000000002';
      const product='2.0TD:Fijo Energético 1P';
      await actor('admin');
      const insert = async (date,list) => (await db.query('insert into public.fenie_fixed_tariff_versions(effective_from,offers) values ($1,$2) returning id',[date,JSON.stringify(list)])).rows[0].id;
      const version=await insert('2027-01-01',offerList),next=await insert('2027-02-01',nextOffers);
      await db.query("update public.fenie_fixed_tariff_versions set state='active' where id=$1",[version]);
      await db.query('reset role');
      await db.query("insert into public.fenie_variable_commission_estimates values ($1,'2027-01-01','2027-01-31',2,5,'product_range','fixture')",[product]);
      await db.query("insert into public.fenie_variable_commission_estimates values ('3.0TD:Energético Comercial','2027-01-01','2027-01-31',2.5,2.5,'product','fixture',1.5)");
      const input={product,date:'2027-01-02',days:30,power:[4,5],energy:[100,200,300],current:200,commissionRate:8,
        annualKwh:4000,annualBasis:'supplement',eligibleAnnualKwh:4000,p3Share:.4,publicCharging:false,commercialBreakdownVerified:false};
      const use=(change={},key=randomUUID(),id=supply,c=cups,v=version)=>rpc('save_fenie_simulation',[key,id,c,v,{...input,...change}]);
      for(const role of ['anon','client','inactive','missing']){
        await actor(role);await denied(use);await denied(()=>rpc('get_ebt_simulations',[supply]));
      }
      await actor('staff');
      for(const role of ['staff','admin']){await actor(role);await denied(()=>db.query('select * from private.fenie_simulations'));}
      await actor('staff');
      assert.equal((await use({},randomUUID(),supply,'ES0000000000000002AA0F')).reason,'cups_supply_mismatch');
      assert.equal((await use({},randomUUID(),null)).reason,'cups_already_exists_link_supply');
      assert.equal((await use({commissionRate:'8'})).reason,'invalid_numeric_input');
      assert.equal((await use({annualBasis:'accredited'})).reason,'invalid_annual_basis');
      assert.equal((await use({date:'2027-02-01'})).reason,'tariff_not_in_force');
      assert.equal((await use({eligibleAnnualKwh:10001})).reason,'offer_not_applicable');
      assert.equal((await use({power:[4,16]})).reason,'offer_not_applicable');
      assert.equal((await use({powerFee:123})).reason,'invalid_request');
      assert.equal((await use({},randomUUID(),supply,cups,next)).reason,'tariff_changed');
      const key=randomUUID();
      const saved=await use({},key);assert.equal(saved.created,true);
      assert.deepEqual(await use({},key),{ok:true,id:saved.id,created:false});
      assert.equal((await use({commissionRate:9},key)).reason,'idempotency_conflict');
      const estimate=await use({commissionRate:null});assert.equal(estimate.created,true);
      const zero=await use({commissionRate:0});assert.equal(zero.created,true);
      const noAnnual=await use({annualKwh:null,annualBasis:null});assert.equal(noAnnual.created,true);
      const bandInput={product:'3.0TD:Energético Comercial',power:Array(6).fill(20),
        energy:[1000,3000],days:365,annualBasis:'bands',commercialBreakdownVerified:true};
      const bandsRequest=randomUUID();
      const twoBands=await use(bandInput,bandsRequest);
      assert.equal(twoBands.created,true);
      assert.deepEqual(await use(bandInput,bandsRequest),{ok:true,id:twoBands.id,created:false});
      assert.equal((await use({...bandInput,energy:[999,3001]},bandsRequest)).reason,'idempotency_conflict');
      const noRemuneration=await use({...bandInput,product:'3.0TD:Energético Descanso'},randomUUID(),null,'');
      assert.equal(noRemuneration.created,true);
      assert.equal((await use({product:'3.0TD:Energético Descanso',power:Array(6).fill(20),energy:[1000,3000]})).reason,'offer_not_applicable');
      const rows=await rpc('get_ebt_simulations',[supply]);
      assert.equal(rows.length,5);assert.ok(rows.every(o=>o.provider==='FENIE'&&o.supply_id===supply));
      const byId=id=>rows.find(o=>o.id===id);
      assert.equal(byId(saved.id).tariff_snapshot.id,version);
      assert.deepEqual(byId(saved.id).result_snapshot.annualGain,{kind:'entered_rate',min:32,max:32});
      assert.deepEqual(byId(estimate.id).result_snapshot.annualGain,{kind:'reference',min:8,max:20,
        referenceKind:'product_range',source:'fixture',validUntil:'2027-01-31'});
      assert.equal(byId(saved.id).result_snapshot.powerCost,byId(estimate.id).result_snapshot.powerCost);
      assert.ok(Math.abs(byId(saved.id).result_snapshot.energyCost-byId(estimate.id).result_snapshot.energyCost-4.8)<1e-10);
      assert.equal(byId(zero.id).result_snapshot.annualGain.max,0);
      assert.equal(byId(noAnnual.id).result_snapshot.annualGain,null);
      const bandRecord=byId(twoBands.id);
      assert.equal(bandRecord.input_snapshot.commissionRate,null);
      const bandPrices=offerList.find(o=>o.offer===bandInput.product);
      assert.ok(Math.abs(bandRecord.result_snapshot.energyCost-(1000*bandPrices.energy[0]+3000*bandPrices.energy[1]))<1e-10);
      assert.ok(Math.abs(bandRecord.result_snapshot.powerCost-bandPrices.power.reduce((sum,n)=>sum+20*n*365,0))<1e-10);
      assert.deepEqual(bandRecord.result_snapshot.annualGain,{kind:'fixed_remuneration',min:28,max:28,
        monthly:1.5,rate:2.5,source:'fixture',validUntil:'2027-01-31'});
      assert.equal((await rpc('get_ebt_simulations',[null])).find(o=>o.id===noRemuneration.id).result_snapshot.annualGain,null);
      assert.deepEqual(await rpc('get_ebt_simulations',[otherSupply]),[]);
      assert.ok((await rpc('get_ebt_simulations',[null])).some(o=>o.id===savedId&&o.provider===undefined));
      assert.ok(rows.every(o=>o.can_archive===true));
      const accept=(id,provider='FENIE',value=true,expected=null,target=supply)=>
        rpc('set_ebt_simulation_acceptance',[target,id,provider,value,expected]);
      const accepted=(target=supply)=>rpc('get_ebt_accepted_simulation',[target]);
      assert.equal(await accepted(),null,'a saved simulation is not an accepted offer');
      assert.ok(rows.every(o=>!o.accepted));
      for(const role of ['anon','client','inactive','missing']){
        await actor(role);await denied(()=>accept(saved.id));await denied(()=>accepted());
      }
      await actor('staff');
      assert.equal((await accept(saved.id,'FENIE',true,null,otherSupply)).ok,false);
      assert.equal((await accept(noRemuneration.id)).ok,false,'unlinked simulation');
      assert.deepEqual(await accept(saved.id),{ok:true});
      const original=(await rpc('get_ebt_simulations',[supply])).find(o=>o.id===saved.id);
      assert.equal(original.accepted,true);
      assert.ok(original.acceptance_decision);
      assert.deepEqual((await accepted()).result_snapshot.annualGain,{kind:'entered_rate',min:32,max:32});
      assert.equal(await accepted(otherSupply),null);
      await db.query('savepoint accepted_archive');
      try{await assert.rejects(()=>rpc('archive_ebt_simulation',[saved.id,'FENIE',supply]),/accepted_simulation_must_be_unmarked/);}
      finally{await db.query('rollback to savepoint accepted_archive');}
      await actor('admin');
      const seaOffer=await save(randomUUID(),cups,supply);
      assert.equal(seaOffer.ok,true);
      assert.deepEqual(await accept(seaOffer.id,'SEA',true,original.acceptance_decision),{ok:true});
      const switched=await accepted();
      assert.equal(switched.id,seaOffer.id);
      assert.equal(switched.provider,'SEA');
      assert.deepEqual(switched.result_snapshot,result);
      assert.equal((await rpc('get_ebt_simulations',[supply])).filter(o=>o.accepted).length,1);
      const seaDecision=(await rpc('get_ebt_simulations',[supply])).find(o=>o.accepted).acceptance_decision;
      await actor('staff');
      assert.equal((await accept(zero.id,'FENIE',true,seaDecision)).reason,'not_available');
      await actor('admin');
      assert.deepEqual(await accept(seaOffer.id,'SEA',false,seaDecision),{ok:true});
      assert.deepEqual(await rpc('archive_ebt_simulation',[seaOffer.id,'SEA',supply]),{ok:true});
      await actor('staff');
      assert.deepEqual(await accept(saved.id),{ok:true});
      const restoredDecision=(await rpc('get_ebt_simulations',[supply])).find(o=>o.accepted).acceptance_decision;
      assert.deepEqual(await accept(zero.id),{ok:false,reason:'stale_decision'});
      assert.deepEqual(await accept(zero.id,'FENIE',true,restoredDecision),{ok:true});
      assert.equal((await accepted()).id,zero.id);
      assert.equal((await accepted()).result_snapshot.annualGain.max,0);
      const currentDecision=(await rpc('get_ebt_simulations',[supply])).find(o=>o.accepted).acceptance_decision;
      assert.deepEqual(await accept(zero.id,'FENIE',false,currentDecision),{ok:true});
      assert.equal(await accepted(),null);
      assert.equal((await rpc('archive_ebt_simulation',[saved.id,'FENIE',otherSupply])).ok,false);
      assert.equal((await rpc('archive_ebt_simulation',[saved.id,'SEA',supply])).ok,false);
      assert.deepEqual(await rpc('archive_ebt_simulation',[saved.id,'FENIE',supply]),{ok:true});
      assert.equal((await rpc('archive_ebt_simulation',[saved.id,'FENIE',supply])).ok,false);
      assert.ok(!(await rpc('get_ebt_simulations',[supply])).some(o=>o.id===saved.id));
      assert.equal((await rpc('get_ebt_simulations',[supply])).length,4);
      await db.query('reset role');
      const archived=(await db.query('select archived_by,archived_at,result_snapshot from private.fenie_simulations where id=$1',[saved.id])).rows[0];
      assert.equal(archived.archived_by,actors.staff);
      assert.ok(archived.archived_at);
      assert.deepEqual(archived.result_snapshot,byId(saved.id).result_snapshot);
      await actor('admin');
      await db.query("update public.fenie_fixed_tariff_versions set state='active' where id=$1",[next]);
      assert.equal((await use({date:'2027-02-01'})).reason,'tariff_changed');
      assert.equal((await use({date:'2027-02-01'},randomUUID(),supply,cups,next)).ok,true);
    });
    await check('SEA archive is admin-or-own and leaves supplies, invoices and other simulations untouched', async () => {
      const archive=(id,provider='SEA',supply=null)=>rpc('archive_ebt_simulation',[id,provider,supply]);
      for(const role of ['anon','client','inactive','missing']){
        await actor(role);await denied(()=>archive(savedId));
      }
      await actor('staff');
      const visible=(await rpc('get_ebt_simulations',[null])).find(record=>record.id===savedId);
      assert.equal(visible.can_archive,false);
      assert.deepEqual(await archive(savedId),{ok:false,reason:'not_available'});
      const own=await save();
      assert.equal((await rpc('get_ebt_simulations',[null])).find(record=>record.id===own.id).can_archive,true);
      await actor('admin');
      assert.deepEqual(await archive(own.id),{ok:true});
      assert.ok(!(await rpc('get_ebt_simulations',[null])).some(record=>record.id===own.id));
      assert.equal((await rpc('get_ebt_simulations',[null])).find(record=>record.id===savedId).can_archive,true);
      await denied(()=>db.query('delete from private.ebt_simulations'));
      await db.query('reset role');
      const removed=(await db.query('select archived_by,archived_at,result_snapshot from private.ebt_simulations where id=$1',[own.id])).rows[0];
      assert.equal(removed.archived_by,actors.admin);assert.ok(removed.archived_at);
      assert.deepEqual(removed.result_snapshot,result);
      assert.deepEqual((await db.query('select jsonb_agg(i order by id) as data from public.invoices i')).rows[0].data,historic);
    });
    await check('admin and staff read catalog and save pending_review without direct private access', async () => {
      for (const name of ['admin','staff']) {
        await actor(name);
        assert.ok((await rpc('get_sea_tariff_catalog')).some(t => t.id === tariffId && t.active));
        assert.equal((await save()).validation_state, 'pending_review');
        for (const table of ['sea_tariff_versions','ebt_simulations','ebt_possible_clients']) {
          await denied(() => db.query('select * from private.' + table));
          await denied(() => db.query('delete from private.' + table));
        }
      }
    });
    await check('database invariant blocks concurrent-style activation of another draft for the same start date', async () => {
      await actor('admin');
      const draft=await rpc('create_sea_tariff_draft',['2.0TD','ABF 3P 15','SYNTHETIC-CONFLICT',
        '2026-01-01',null,'Synthetic conflict fixture',null,tariff.power,tariff.energy]);
      assert.equal(draft.ok,true);
      assert.equal((await rpc('activate_sea_tariff',[draft.id])).reason,'active_date_conflict');
      await db.query('reset role');
      await db.query('savepoint concurrent_activation');
      await assert.rejects(()=>db.query("update private.sea_tariff_versions set state='active' where id=$1",[draft.id]),
        error=>error.code==='23505');
      await db.query('rollback to savepoint concurrent_activation');
    });
    await check('staff cannot activate tariffs or create drafts', async () => {
      await actor('staff');
      await denied(() => rpc('activate_sea_tariff',[tariffId]));
      await denied(() => rpc('create_sea_tariff_draft',['2.0TD','ABF 3P 15','DENIED','2026-01-01',null,'Synthetic',null,tariff.power,tariff.energy]));
    });
    await check('client, inactive profile, missing profile and anon cannot use any commercial RPC', async () => {
      for (const name of ['client','inactive','missing','anon']) {
        await actor(name);
        for (const fn of [() => rpc('get_sea_tariff_catalog'), () => rpc('get_ebt_simulations',[null]),
          () => rpc('list_ebt_possible_clients'), () => save(),
          () => rpc('preview_ebt_possible_client',['SYNTHETIC PROSPECT','TESTPROSPECT','']),
          () => register(), () => register(randomUUID())]) await denied(fn);
      }
    });
    await check('same request is idempotent and a different manual CUPS is a conflict', async () => {
      await actor('admin'); const id = randomUUID();
      const a = await save(id, 'ES0000000000000007AA'); assert.equal(a.created,true);
      const b = await save(id, 'ES0000000000000007AA'); assert.equal(b.id,a.id); assert.equal(b.created,false);
      const c = await save(id, 'ES0000000000000008AA'); assert.equal(c.reason,'idempotency_conflict');
    });
    await check('20/22 character CUPS both link to a stored supply with 0F suffix', async () => {
      await actor('admin');
      for (const cups of ['ES0000000000000001AA','ES0000000000000001AA0F']) {
        assert.equal((await save(randomUUID(),cups,'40000000-0000-4000-8000-000000000001')).ok,true);
        assert.equal((await save(randomUUID(),cups)).reason,'cups_already_exists_link_supply');
        const preview = await rpc('preview_ebt_possible_client',['CLIENTE DE PRUEBA UNO','TESTCLIENT1',cups]);
        assert.equal(preview.action,'link_existing_supply');
      }
    });
    await check('candidate uses canonical master writer and remains inactive without duplicate identity', async () => {
      await actor('admin'); const cups='ES0000000000000009AA0F';
      const sim=await save(randomUUID(),cups); assert.equal(sim.ok,true);
      const a=await register(sim.id,cups); assert.equal(a.ok,true); assert.equal(a.client_created,true);
      const b=await register(sim.id,cups.slice(0,20)); assert.equal(b.ok,true); assert.equal(b.supply_id,a.supply_id);
      await db.query('reset role');
      assert.equal((await db.query('select status from public.supplies where id=$1',[a.supply_id])).rows[0].status,'inactive');
      assert.equal((await db.query('select count(*)::int as n from private.ebt_possible_clients where client_id=$1',[a.client_id])).rows[0].n,1);
    });
    await check('staff cannot register another author snapshot', async () => {
      await actor('staff'); assert.equal((await register()).reason,'simulation_not_found');
    });
    await check('existing synthetic security and reversible integration scripts', async () => {
      await db.query('reset role');
      await db.query('delete from private.ebt_simulations');
      await db.query(fs.readFileSync(path.join(root,'supabase/tests/simulator-security-smoke.sql'),'utf8'));
      await db.query(fs.readFileSync(path.join(root,'supabase/tests/simulator-e2e-synthetic-rollback.sql'),'utf8'));
    });
    await db.query('reset role');
    assert.deepEqual((await db.query('select jsonb_agg(i order by id) as data from public.invoices i')).rows[0].data,historic);
    console.log(JSON.stringify({ passed, failed, database: 'isolated PostgreSQL', historyUnchanged: true }));
    if (failed) process.exitCode = 1;
  } finally { await db.query('rollback').catch(()=>{}); await db.end(); }
})().catch(error => { console.error(error); process.exitCode=1; });
