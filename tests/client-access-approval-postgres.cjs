'use strict';
// Disposable PostgreSQL only. No Supabase credentials or production endpoint accepted.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {Client} = require('pg');
const connectionString = process.env.ACCESS_APPROVAL_TEST_DATABASE_URL;
if (!connectionString) throw Error('ACCESS_APPROVAL_TEST_DATABASE_URL required');
const url = new URL(connectionString);
if (!['localhost','127.0.0.1'].includes(url.hostname) || url.pathname !== '/access_approval_test') {
  throw Error('Refusing to test outside localhost/access_approval_test');
}
const db = new Client({connectionString});
const ids = Object.fromEntries(['admin','admin2','staff','client','inactive','missing','target','target2','customer','customer2'].map(k=>[k,randomUUID()]));
const migration = fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261211114130_admin_client_access_approval.sql'),'utf8');
let passed=0, failed=0;
async function actor(name, conn=db) {
  await conn.query('reset role');
  await conn.query("select set_config('request.jwt.claim.sub',$1,true)",[ids[name]||'']);
  await conn.query(name==='anon'?'set local role anon':'set local role authenticated');
}
async function rpc(name,args=[],conn=db) {
  assert.match(name,/^[a-z_]+$/);
  return (await conn.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as data',args)).rows[0].data;
}
const prepare=(id=randomUUID(),target=ids.target,customer=ids.customer,conn=db)=>rpc('prepare_client_access_approval',[id,target,customer],conn);
const complete=(id,conn=db)=>rpc('complete_client_access_approval',[id],conn);
const status=id=>rpc('get_client_access_approval',[id]);
async function rejects(fn,code='42501') {
  await db.query('savepoint expected_error');
  try { await assert.rejects(fn,e=>e.code===code); }
  finally { await db.query('rollback to savepoint expected_error'); }
}
async function check(name,run) {
  await db.query('begin');
  try { await run();passed++;console.log('PASS '+name); }
  catch(e){failed++;console.error('FAIL '+name+'\n'+e.stack);}
  finally {await db.query('rollback');}
}
async function confirm(target=ids.target) {
  await db.query('reset role');await db.query('update auth.users set email_confirmed_at=now() where id=$1',[target]);
  await actor('admin');
}
async function snapshot() {
  await db.query('reset role');
  return (await db.query(`select jsonb_build_object('links',(select jsonb_agg(cu order by user_id,client_id) from public.client_users cu),
    'profiles',(select jsonb_agg(p order by id) from public.profiles p),
    'completed',(select count(*) from private.client_access_approvals where completed_at is not null)) as data`)).rows[0].data;
}
(async()=>{
  await db.connect();
  try {
    assert.equal((await db.query("select count(*)::int as n from information_schema.tables where table_schema in ('public','auth','private')")).rows[0].n,0,'Database must start empty');
    await db.query(`
      create role authenticated nologin; create role anon nologin;
      create schema auth; create schema private;
      create type public.app_role as enum('admin','staff','client');
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      create table public.profiles(id uuid primary key,role public.app_role not null,active boolean not null,display_name text);
      create table public.clients(id uuid primary key,name text,status text not null);
      create table public.client_users(user_id uuid references public.profiles(id),client_id uuid references public.clients(id),primary key(user_id,client_id));
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function private.current_role() returns public.app_role language sql stable security definer set search_path='' as $$ select p.role from public.profiles p where p.id=auth.uid() and p.active=true $$;
      create function private.is_internal_user() returns boolean language sql stable security definer set search_path='' as $$ select coalesce(private.current_role() in ('admin','staff'),false) $$;
      grant usage on schema public,auth,private to authenticated,anon;
      grant select,insert,update,delete on public.client_users to authenticated;
      alter table public.client_users enable row level security;
      create policy client_users_select on public.client_users for select to authenticated using(private.is_internal_user() or user_id=auth.uid());
      create policy client_users_internal_insert on public.client_users for insert to authenticated with check(private.is_internal_user());
      create policy client_users_internal_update on public.client_users for update to authenticated using(private.is_internal_user()) with check(private.is_internal_user());
      create policy client_users_internal_delete on public.client_users for delete to authenticated using(private.is_internal_user());
      create function private.synthetic_failure() returns trigger language plpgsql as $$ begin
        if current_setting('test.fail_stage',true)=tg_table_name then raise exception 'synthetic transaction failure';end if;
        return new;end;$$;
      create trigger synthetic_profile_failure before update on public.profiles for each row execute function private.synthetic_failure();
      create trigger synthetic_link_failure before insert on public.client_users for each row execute function private.synthetic_failure();
    `);
    for(const name of ['admin','admin2','staff','client','inactive','target','target2']){
      const role=['admin','admin2','inactive'].includes(name)?'admin':name==='staff'?'staff':'client';
      const active=!['inactive','target','target2'].includes(name);
      await db.query('insert into public.profiles values($1,$2,$3,$4)',[ids[name],role,active,'Synthetic '+name]);
      await db.query('insert into auth.users values($1,$2,$3)',[ids[name],name+'@example.com',['target','target2'].includes(name)?null:new Date()]);
    }
    await db.query("insert into public.clients values($1,'Synthetic A','active'),($2,'Synthetic B','active')",[ids.customer,ids.customer2]);
    await db.query('insert into public.client_users values($1,$2)',[ids.client,ids.customer]);
    await db.query(migration);
    await db.query('create trigger synthetic_journal_failure before update on private.client_access_approvals for each row execute function private.synthetic_failure()');
    await check('staff/client/inactive/missing/anon cannot approve or directly manage assignments',async()=>{
      for(const name of ['staff','client','inactive','missing','anon']){
        await actor(name);
        await rejects(()=>prepare());await rejects(()=>complete(randomUUID()));await rejects(()=>status(randomUUID()));
        await rejects(()=>db.query('insert into public.client_users values($1,$2)',[ids.target,ids.customer]));
        if(name==='anon'){
          await rejects(()=>db.query('delete from public.client_users'));continue;
        }
        assert.equal((await db.query('update public.client_users set client_id=$1 where user_id=$2',[ids.customer2,ids.client])).rowCount,0);
        assert.equal((await db.query('delete from public.client_users')).rowCount,0);
        await rejects(()=>db.query('select * from private.client_access_approvals'));
      }
    });
    await check('admin direct CRUD remains allowed; staff reading and client self-reading are unchanged',async()=>{
      await actor('admin');await db.query('insert into public.client_users values($1,$2)',[ids.target,ids.customer]);
      assert.equal((await db.query('update public.client_users set client_id=$1 where user_id=$2',[ids.customer2,ids.target])).rowCount,1);
      await actor('staff');assert.equal((await db.query('select * from public.client_users')).rowCount,2);
      await actor('client');assert.equal((await db.query('select * from public.client_users')).rowCount,1);
      await actor('admin');assert.equal((await db.query('delete from public.client_users where user_id=$1',[ids.target])).rowCount,1);
    });
    await check('restrictive guards survive an accidental broader permissive policy',async()=>{
      await db.query('create policy synthetic_broad_policy on public.client_users for all to authenticated using(true) with check(true)');
      await actor('staff');await rejects(()=>db.query('insert into public.client_users values($1,$2)',[ids.target,ids.customer]));
      assert.equal((await db.query('delete from public.client_users')).rowCount,0);
    });
    await check('preparation grants nothing; direct completion requires actual confirmed Auth state',async()=>{
      await actor('admin');const p=await prepare();assert.equal(p.state,'awaiting_email_confirmation');
      await rejects(()=>complete(p.request_id),'22023');
      const before=await snapshot();assert.equal(before.links.length,1);
      assert.equal(before.profiles.find(p=>p.id===ids.target).active,false);
      await confirm();const result=await complete(p.request_id);assert.equal(result.approved,true);
      assert.equal(result.link_created,true);assert.equal(result.profile_activated,true);
    });
    for(const failure of ['client_users','profiles','client_access_approvals']){
      await check('atomic rollback when '+failure+' write fails, then safe retry',async()=>{
        await actor('admin');const p=await prepare();await confirm();const before=await snapshot();await actor('admin');
        await db.query("select set_config('test.fail_stage',$1,true)",[failure]);
        await rejects(()=>complete(p.request_id),'P0001');
        assert.deepEqual(await snapshot(),before);await actor('admin');
        assert.equal((await status(p.request_id)).state,'email_confirmed_access_pending');
        await db.query("select set_config('test.fail_stage','',true)");
        assert.equal((await complete(p.request_id)).approved,true);
      });
    }
    await check('existing links survive failed activation and replay never duplicates',async()=>{
      await db.query('insert into public.client_users values($1,$2)',[ids.target,ids.customer]);
      await actor('admin');const p=await prepare();await confirm();const before=await snapshot();await actor('admin');
      await db.query("select set_config('test.fail_stage','profiles',true)");await rejects(()=>complete(p.request_id),'P0001');
      assert.deepEqual(await snapshot(),before);await actor('admin');await db.query("select set_config('test.fail_stage','',true)");
      const first=await complete(p.request_id),again=await complete(p.request_id);
      assert.equal(first.link_created,false);assert.equal(first.completed_at,again.completed_at);
      assert.equal((await status(p.request_id)).approved,true);
    });
    await check('request IDs cannot change actor, user or client',async()=>{
      await actor('admin');const p=await prepare();
      await rejects(()=>prepare(p.request_id,ids.target2),'22023');
      await rejects(()=>prepare(p.request_id,ids.target,ids.customer2),'22023');
      await actor('admin2');await rejects(()=>prepare(p.request_id),'22023');
      await rejects(()=>complete(p.request_id));await rejects(()=>status(p.request_id));
    });
    await check('revoked caller is rejected at completion, not trusted from preparation',async()=>{
      await actor('admin');const p=await prepare();await confirm();await db.query('reset role');
      await db.query('update public.profiles set active=false where id=$1',[ids.admin]);await actor('admin');
      await rejects(()=>complete(p.request_id));
    });
    for(const changed of ['email','role','customer','expiry']){
      await check(changed+' change after preparation blocks completion',async()=>{
        await actor('admin');const p=await prepare();await confirm();await db.query('reset role');
        if(changed==='email')await db.query("update auth.users set email='changed@example.com' where id=$1",[ids.target]);
        if(changed==='role')await db.query("update public.profiles set role='staff' where id=$1",[ids.target]);
        if(changed==='customer')await db.query("update public.clients set status='archived' where id=$1",[ids.customer]);
        if(changed==='expiry')await db.query("update private.client_access_approvals set created_at=now()-interval '25 hours' where request_id=$1",[p.request_id]);
        await actor('admin');await rejects(()=>complete(p.request_id),'22023');
        assert.equal((await status(p.request_id)).state,changed==='expiry'?'expired':'review_required');
      });
    }
    await check('completed request does not re-grant a subsequently removed access',async()=>{
      await actor('admin');const p=await prepare();await confirm();await complete(p.request_id);
      await db.query('delete from public.client_users where user_id=$1',[ids.target]);
      assert.equal((await complete(p.request_id)).state,'access_changed');
      assert.equal((await prepare(p.request_id)).state,'access_changed');
      assert.equal((await db.query('select * from public.client_users where user_id=$1',[ids.target])).rowCount,0);
    });
    await check('legacy active/unconfirmed account with grants requires review before Auth confirmation',async()=>{
      await db.query('update public.profiles set active=true where id=$1',[ids.target]);
      await db.query('insert into public.client_users values($1,$2)',[ids.target,ids.customer]);
      await actor('admin');assert.equal((await prepare()).state,'review_required');
    });
    await check('private helpers and journal inaccessible; public RPCs block anon',async()=>{
      const names=['private.require_access_approval_admin()','private.client_access_approval_outcome(uuid)'];
      for(const name of names)for(const role of ['anon','authenticated']){
        assert.equal((await db.query("select has_function_privilege($1,$2,'execute') as allowed",[role,name])).rows[0].allowed,false);
      }
      assert.equal((await db.query("select relrowsecurity from pg_class where oid='private.client_access_approvals'::regclass")).rows[0].relrowsecurity,true);
      await actor('admin');await rejects(()=>db.query('select * from private.client_access_approvals'));
    });
    // Real concurrent sessions, not mocked Promise ordering.
    const requestId=randomUUID();
    await db.query('begin');await actor('admin');await prepare(requestId);await confirm();await db.query('commit');
    const connections=[new Client({connectionString}),new Client({connectionString})];
    try{
      await Promise.all(connections.map(async c=>{await c.connect();await c.query('begin');await c.query("set local statement_timeout='8s'");await actor('admin',c);}));
      const results=await Promise.all(connections.map(async c=>{const r=await complete(requestId,c);await c.query('commit');return r;}));
      assert(results.every(r=>r.approved));assert.equal(results[0].completed_at,results[1].completed_at);
      assert.equal((await db.query('select count(*)::int as n from public.client_users where user_id=$1 and client_id=$2',[ids.target,ids.customer])).rows[0].n,1);
      passed++;console.log('PASS concurrent completion applies the same command once');
    }catch(e){failed++;console.error('FAIL concurrent completion '+e.stack);}
    finally{await Promise.all(connections.map(c=>c.end()));}
    console.log(JSON.stringify({postgresGroups:passed+failed,passed,failed,synthetic:true,productionWrites:false}));
    if(failed)process.exitCode=1;
  }finally{await db.end();}
})().catch(e=>{console.error(e);process.exitCode=1;});
