'use strict';
// Actual Auth, PostgREST and unmodified Edge function in a disposable, unlinked stack.
// All identities are synthetic. Refuse hosted endpoints or an existing application DB.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {Client} = require('pg');
const {createClient} = require('@supabase/supabase-js');
const {chromium} = require('playwright');
const {buildSync} = require('esbuild');
const root = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(process.env.ACCESS_APPROVAL_LOCAL_CONFIG, 'utf8'));
const workdir = path.resolve(process.env.ACCESS_APPROVAL_LOCAL_WORKDIR);
const api = new URL(config.API_URL), database = new URL(config.DB_URL);
assert.ok(['localhost','127.0.0.1'].includes(api.hostname) && api.port === '54321', 'Local API only');
assert.ok(['localhost','127.0.0.1'].includes(database.hostname) && database.port === '54322', 'Local DB only');
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, 'Disposable stack keys required');
assert.notEqual(workdir, root, 'Never run the stack in the application checkout');
assert.equal(fs.existsSync(path.join(workdir,'supabase/.temp/project-ref')),false,'Never use a linked project');
const options = {auth:{persistSession:false,autoRefreshToken:false}};
const service = createClient(api.href,config.SERVICE_ROLE_KEY,options);
const db = new Client({connectionString:config.DB_URL});
const password = 'Synthetic-QA-' + randomUUID();
const actors = {}, customers = [randomUUID(),randomUUID()];
const checks = [];
let edge, browser, server, edgeLog;
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function check(name, run) { await run(); checks.push(name); console.log('PASS '+name); }
async function createUser(name,role='client',active=false,confirmed=false,profile=true) {
  const email='access-qa-'+name+'-'+randomUUID()+'@example.com';
  const {data,error}=await service.auth.admin.createUser({email,password,email_confirm:confirmed});
  if(error)throw error;
  const actor={id:data.user.id,email};
  if(profile)await db.query('insert into public.profiles(id,role,active,display_name) values($1,$2,$3,$4)',[actor.id,role,active,'Synthetic '+name]);
  return actor;
}
async function login(actor) {
  const sdk=createClient(api.href,config.ANON_KEY,options);
  const {data,error}=await sdk.auth.signInWithPassword({email:actor.email,password});
  if(error)throw error;
  return {...actor,sdk,token:data.session.access_token};
}
async function call(actor,body,method='POST') {
  const headers={apikey:config.ANON_KEY,'Content-Type':'application/json'};
  if(actor?.token)headers.Authorization='Bearer '+actor.token;
  const res=await fetch(new URL('functions/v1/admin-data-lifecycle',api),{method,headers,
    ...(method==='POST'?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
  const text=await res.text();let data;
  try{data=JSON.parse(text);}catch{data={error:text.slice(0,200)};}
  return {status:res.status,data};
}
const command=(target,requestId=randomUUID(),clientId=customers[0])=>({action:'approve_user',id:target.id,client_id:clientId,request_id:requestId});
async function state(target,requestId) {
  return (await db.query(`select jsonb_build_object('active',(select active from public.profiles where id=$1),
    'confirmed',(select email_confirmed_at is not null from auth.users where id=$1),
    'links',(select count(*) from public.client_users where user_id=$1),
    'completed',(select completed_at is not null from private.client_access_approvals where request_id=$2)) as data`,[target.id,requestId])).rows[0].data;
}
async function setup() {
  await db.connect();
  assert.equal((await db.query("select to_regclass('public.profiles') as existing")).rows[0].existing,null,'Application database must be empty');
  await db.query(`
    create schema if not exists private;
    create type public.app_role as enum('admin','staff','client');
    create table public.profiles(id uuid primary key references auth.users,role public.app_role not null,active boolean not null,display_name text);
    create table public.clients(id uuid primary key,name text,status text not null);
    create table public.client_users(user_id uuid references public.profiles,client_id uuid references public.clients,primary key(user_id,client_id));
    create function private.current_role() returns public.app_role language sql stable security definer set search_path='' as $$ select p.role from public.profiles p where p.id=auth.uid() and p.active=true $$;
    create function private.is_internal_user() returns boolean language sql stable security definer set search_path='' as $$ select coalesce(private.current_role() in ('admin','staff'),false) $$;
    grant usage on schema private to authenticated;
    grant select on public.profiles,public.clients to authenticated;
    grant select,insert,update,delete on public.client_users to authenticated;
    grant all on public.profiles,public.clients,public.client_users to service_role;
    alter table public.profiles enable row level security;
    alter table public.clients enable row level security;
    alter table public.client_users enable row level security;
    create policy profiles_select on public.profiles for select to authenticated using(id=auth.uid() or private.is_internal_user());
    create policy clients_select on public.clients for select to authenticated using(private.is_internal_user() or (status='active' and private.current_role()='client' and exists(select 1 from public.client_users cu where cu.client_id=id and cu.user_id=auth.uid())));
    create policy client_users_select on public.client_users for select to authenticated using(private.is_internal_user() or user_id=auth.uid());
    create policy client_users_internal_insert on public.client_users for insert to authenticated with check(private.is_internal_user());
    create policy client_users_internal_update on public.client_users for update to authenticated using(private.is_internal_user()) with check(private.is_internal_user());
    create policy client_users_internal_delete on public.client_users for delete to authenticated using(private.is_internal_user());
  `);
  await db.query(fs.readFileSync(path.join(root,'supabase/migrations/20261211114130_admin_client_access_approval.sql'),'utf8'));
  await db.query(`
    create table private.qa_failures(target uuid primary key,stage text not null);
    revoke all on private.qa_failures from public,anon,authenticated;
    create function private.qa_inject_failure() returns trigger language plpgsql set search_path='' as $$
      declare v_target uuid;
      begin
        if tg_table_name='profiles' then v_target:=new.id; else v_target:=new.user_id; end if;
        if exists(select 1 from private.qa_failures f where f.target=v_target and f.stage=tg_table_name) then
          raise exception 'synthetic business transaction failure';
        end if;
        return new;
      end; $$;
    create trigger qa_profile_failure before update on public.profiles for each row execute function private.qa_inject_failure();
    create trigger qa_link_failure before insert on public.client_users for each row execute function private.qa_inject_failure();
    create trigger qa_journal_failure before update on private.client_access_approvals for each row execute function private.qa_inject_failure();
  `);
  await db.query("insert into public.clients values($1,'Synthetic A','active'),($2,'Synthetic B','active')",customers);
  for(const name of ['admin','staff','client','inactive','missing']) {
    const role=name==='admin'||name==='inactive'?'admin':name==='staff'?'staff':'client';
    actors[name]=await login(await createUser(name,role,name!=='inactive',true,name!=='missing'));
  }
  await db.query('insert into public.client_users values($1,$2)',[actors.client.id,customers[0]]);
  await db.query("notify pgrst, 'reload schema'");
  let ready=false;
  for(let i=0;i<60;i++) {
    const {error}=await actors.admin.sdk.from('profiles').select('id').limit(1);
    if(!error){ready=true;break;}await pause(500);
  }
  assert.ok(ready,'PostgREST application schema not ready');
  const destination=path.join(workdir,'supabase/functions/admin-data-lifecycle');
  fs.mkdirSync(destination,{recursive:true});
  for(const file of ['index.ts','approval.ts'])fs.copyFileSync(path.join(root,'supabase/functions/admin-data-lifecycle',file),path.join(destination,file));
  edgeLog=fs.openSync(path.join(workdir,'edge-test.log'),'w');
  edge=spawn(path.join(root,'node_modules/.bin/supabase'),['functions','serve','admin-data-lifecycle','--workdir',workdir],{stdio:['ignore',edgeLog,edgeLog]});
  edge.on('error',error=>console.error('Local Edge process:',error.message));
  ready=false;
  for(let i=0;i<120;i++) {
    if(edge.exitCode!==null)throw Error('Local Edge exited before readiness');
    try{if((await call(actors.admin,null,'GET')).status===405){ready=true;break;}}catch{}
    await pause(1000);
  }
  assert.ok(ready,'Real Edge runtime did not become ready');
}
async function browserScenario() {
  const target=await createUser('browser');
  await db.query('insert into private.qa_failures values($1,$2)',[target.id,'profiles']);
  const sdkBundle=buildSync({stdin:{contents:"import {createClient} from '@supabase/supabase-js';window.qaCreateClient=createClient;",resolveDir:root},bundle:true,platform:'browser',format:'iife',write:false}).outputFiles[0].contents;
  const html='<!doctype html><meta charset="utf-8"><button id="approve">Approve</button><p id="status"></p><script src="/sdk.js"></script><script src="/controller.js"></script>';
  const files=new Map([['/',Buffer.from(html)],['/sdk.js',sdkBundle],['/controller.js',fs.readFileSync(path.join(root,'client-access-approval.js'))]]);
  server=http.createServer((req,res)=>{const file=files.get(new URL(req.url,'http://localhost').pathname);res.writeHead(file?200:404,{'Content-Type':req.url==='/'?'text/html':'application/javascript'});res.end(file||'');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({headless:true});const page=await browser.newPage();
  await page.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(async({url,key,email,password,target,customer})=>{
    const sdk=window.qaCreateClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const signed=await sdk.auth.signInWithPassword({email,password});if(signed.error)throw signed.error;
    const p=await sdk.from('profiles').select('id,role,active').eq('id',signed.data.user.id).single();if(p.error)throw p.error;
    window.qaProfile=p.data;window.qaRequests=[];
    const controller=window.IBTClientAccessApproval.create({profile:()=>window.qaProfile,invoke:body=>{window.qaRequests.push(body.request_id);return sdk.functions.invoke('admin-data-lifecycle',{body});}});
    document.getElementById('approve').onclick=async()=>{window.qaResult=await controller.approve(target,customer);document.getElementById('status').textContent=window.qaResult.message;};
  },{url:api.href,key:config.ANON_KEY,email:actors.admin.email,password,target:target.id,customer:customers[0]});
  await page.click('#approve');await page.waitForFunction(()=>window.qaResult?.state==='email_confirmed_access_pending');
  assert.match(await page.locator('#status').textContent(),/Correo confirmado/);
  await db.query('delete from private.qa_failures where target=$1',[target.id]);
  await page.click('#approve');await page.waitForFunction(()=>window.qaResult?.ok===true);
  const requests=await page.evaluate(()=>window.qaRequests);assert.equal(requests.length,2);assert.equal(requests[0],requests[1]);
  assert.deepEqual(await state(target,requests[0]),{active:true,confirmed:true,links:1,completed:true});
}
(async()=>{
  try {
    await setup();
    await check('real Edge rejects unsigned, invalid, staff, client, inactive and missing-profile callers',async()=>{
      const target=await createUser('denial');const body=command(target);
      assert.equal((await call(null,body)).status,401);
      assert.equal((await call({token:'invalid'},body)).status,401);
      for(const name of ['staff','client','inactive','missing'])assert.equal((await call(actors[name],body)).status,403);
      assert.equal((await db.query('select count(*)::int as n from private.client_access_approvals')).rows[0].n,0);
    });
    await check('PostgREST enforces direct assignment guards and preserves scoped reading',async()=>{
      const target=await createUser('direct');
      for(const name of ['staff','client','inactive','missing']){
        const sdk=actors[name].sdk;
        assert.ok((await sdk.from('client_users').insert({user_id:target.id,client_id:customers[0]})).error);
        assert.deepEqual((await sdk.from('client_users').delete().eq('user_id',actors.client.id).select()).data,[]);
        assert.deepEqual((await sdk.from('client_users').update({client_id:customers[1]}).eq('user_id',actors.client.id).select()).data,[]);
        const denied=await sdk.rpc('prepare_client_access_approval',{p_request_id:randomUUID(),p_user_id:target.id,p_client_id:customers[0]});assert.equal(denied.error?.code,'42501');
      }
      assert.equal((await actors.staff.sdk.from('client_users').select()).data.length,1);
      assert.equal((await actors.client.sdk.from('clients').select()).data.length,1);
      assert.equal((await db.query('select count(*)::int as n from public.client_users')).rows[0].n,1);
    });
    await check('preparation grants nothing; direct completion requires actual Auth confirmation',async()=>{
      const target=await createUser('prepare'),body=command(target);
      const prepared=await actors.admin.sdk.rpc('prepare_client_access_approval',{p_request_id:body.request_id,p_user_id:target.id,p_client_id:customers[0]});
      assert.ifError(prepared.error);assert.equal(prepared.data.state,'awaiting_email_confirmation');
      const attempted=await actors.admin.sdk.rpc('complete_client_access_approval',{p_request_id:body.request_id});assert.equal(attempted.error?.code,'22023');
      assert.deepEqual(await state(target,body.request_id),{active:false,confirmed:false,links:0,completed:false});
    });
    let approvedTarget,approvedBody;
    await check('Edge confirms through Auth then grants access; replay is idempotent',async()=>{
      approvedTarget=await createUser('approved');approvedBody=command(approvedTarget);
      const first=await call(actors.admin,approvedBody);assert.equal(first.status,200,JSON.stringify(first.data));assert.equal(first.data.approved,true);
      assert.deepEqual(await state(approvedTarget,approvedBody.request_id),{active:true,confirmed:true,links:1,completed:true});
      const replay=await call(actors.admin,approvedBody);assert.equal(replay.status,200);assert.equal(replay.data.completed_at,first.data.completed_at);
      const target=await login(approvedTarget);assert.deepEqual((await target.sdk.from('clients').select('id')).data,[{id:customers[0]}]);
      assert.equal((await call(actors.admin,{...approvedBody,client_id:customers[1]})).status,409);
    });
    await check('completed command never restores subsequently revoked access',async()=>{
      assert.ifError((await actors.admin.sdk.from('client_users').delete().eq('user_id',approvedTarget.id)).error);
      const replay=await call(actors.admin,approvedBody);assert.equal(replay.status,409);assert.equal(replay.data.state,'access_changed');
      assert.equal((await state(approvedTarget,approvedBody.request_id)).links,0);
    });
    for(const stage of ['client_users','profiles','client_access_approvals'])await check('real Edge reports and recovers atomic failure at '+stage,async()=>{
      const target=await createUser(stage),body=command(target);
      await db.query('insert into private.qa_failures values($1,$2)',[target.id,stage]);
      const failed=await call(actors.admin,body);assert.equal(failed.status,503,JSON.stringify(failed.data));assert.equal(failed.data.state,'email_confirmed_access_pending');
      assert.deepEqual(await state(target,body.request_id),{active:false,confirmed:true,links:0,completed:false});
      await db.query('delete from private.qa_failures where target=$1',[target.id]);
      const retry=await call(actors.admin,body);assert.equal(retry.status,200,JSON.stringify(retry.data));
      assert.deepEqual(await state(target,body.request_id),{active:true,confirmed:true,links:1,completed:true});
    });
    await check('simultaneous HTTP approvals complete one command once',async()=>{
      const target=await createUser('concurrent'),body=command(target);
      const replies=await Promise.all([call(actors.admin,body),call(actors.admin,body)]);
      for(const reply of replies)assert.equal(reply.status,200,JSON.stringify(reply.data));
      assert.equal(replies[0].data.completed_at,replies[1].data.completed_at);
      assert.deepEqual(await state(target,body.request_id),{active:true,confirmed:true,links:1,completed:true});
    });
    await check('legacy frontend is supported without bypassing the safe approval path',async()=>{
      const target=await createUser('legacy'),body=command(target);delete body.request_id;
      const reply=await call(actors.admin,body);assert.equal(reply.status,200,JSON.stringify(reply.data));
      assert.match(reply.data.request_id,/^[0-9a-f-]{36}$/);assert.equal(reply.data.approved,true);
    });
    await check('native browser controller handles real Edge failure and retries the same request',browserScenario);
    const summary={integration:'Auth + PostgREST + Edge + PostgreSQL + Chromium',scenarios:checks.length,passed:checks.length,failed:0,synthetic:true,productionWrites:false,checks};
    console.log(JSON.stringify(summary));
    fs.writeFileSync(path.join(workdir,'approval-e2e-result.json'),JSON.stringify(summary,null,2));
  } finally {
    if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));
    if(edge&&edge.exitCode===null){edge.kill('SIGTERM');await Promise.race([new Promise(resolve=>edge.once('exit',resolve)),pause(3000)]);if(edge.exitCode===null)edge.kill('SIGKILL');}
    if(edgeLog!==undefined)fs.closeSync(edgeLog);await db.end();
  }
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
