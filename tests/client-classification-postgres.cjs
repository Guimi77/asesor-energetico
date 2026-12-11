'use strict';
// Disposable PostgreSQL only. No Supabase credentials or real identities.
const {Client}=require('pg');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const url=process.env.CLASSIFICATION_TEST_DATABASE_URL;
if(!url || !['localhost','127.0.0.1'].includes(new URL(url).hostname)) throw new Error('A disposable localhost database is required');
const db=new Client({connectionString:url});
const ids=Array.from({length:6},(_,i)=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'));
const [admin,staff,external,inactive,missing,clientId]=ids;
let assertions=0;
const check=(actual,expected)=>{assert.deepEqual(actual,expected);assertions++;};
async function asRole(id,sql,args=[],role='authenticated') {
  await db.query('begin');
  try {
    await db.query('set local role '+role);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[id||'']);
    const result=await db.query(sql,args);
    await db.query('commit');return result;
  } catch(e) {await db.query('rollback');throw e;}
}
const write=(id,value)=>asRole(id,'select public.set_internal_client_classification($1,$2) as result',[clientId,value]).then(r=>r.rows[0].result);
const denied=async fn=>{await assert.rejects(fn,e=>e.code==='42501');assertions++;};
(async()=>{
  await db.connect();
  try {
    await db.query(`
      create role anon nologin;create role authenticated nologin;
      create schema auth;create schema private;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table public.profiles(id uuid primary key references auth.users(id),role text,active boolean not null default true);
      create table public.clients(id uuid primary key,name text not null);
      create table public.audit_log(id bigint generated always as identity primary key,actor_user_id uuid,action text,entity_type text,entity_id uuid,details jsonb);
      create function private.current_role() returns text language sql stable security definer set search_path='' as $$ select p.role from public.profiles p where p.id=auth.uid() and p.active=true $$;
      create function private.is_internal_user() returns boolean language sql stable security definer set search_path='' as $$ select coalesce(private.current_role() in ('admin','staff'),false) $$;
      grant usage on schema public,private,auth to authenticated,anon;
      grant select,insert on public.audit_log to authenticated;
      grant usage on all sequences in schema public to authenticated;
      alter table public.audit_log enable row level security;
      create policy audit_log_internal_select on public.audit_log for select to authenticated using(private.is_internal_user());
      create policy audit_log_internal_insert on public.audit_log for insert to authenticated with check(private.is_internal_user());
    `);
    await db.query('insert into auth.users(id) select unnest($1::uuid[])',[ids.slice(0,5)]);
    await db.query("insert into public.profiles values ($1,'admin',true),($2,'staff',true),($3,'client',true),($4,'admin',false)",[admin,staff,external,inactive]);
    await db.query("insert into public.clients values($1,'SYNTHETIC CLASSIFICATION CLIENT')",[clientId]);
    const migration=fs.readFileSync('supabase/migrations/20261211110000_private_client_relationship_classifications.sql','utf8');
    await db.query(migration);await db.query(migration);
    check((await asRole(admin,'select * from public.get_internal_client_classifications()')).rows,[]);
    for(const value of ['FAMILIAR','AMIGO','NEUTRAL','ENEMIGO']) {
      check(await write(admin,value),{ok:true,changed:true,classification:value});
      check(await write(admin,value),{ok:true,changed:false,classification:value});
      check((await asRole(staff,'select classification from public.get_internal_client_classifications()')).rows[0].classification,value);
    }
    check((await db.query('select count(*)::int as n from public.audit_log')).rows[0].n,4);
    check(await write(staff,'FAMILIAR'),{ok:true,changed:true,classification:'FAMILIAR'});
    check(await write(staff,'invalid'),{ok:false,reason:'invalid_classification'});
    check((await asRole(admin,'select public.set_internal_client_classification(null,$1) as r',['AMIGO'])).rows[0].r,{ok:false,reason:'client_not_found'});
    for(const id of [external,inactive,missing,null]) {
      await denied(()=>asRole(id,'select * from public.get_internal_client_classifications()'));
      await denied(()=>write(id,'AMIGO'));
      check((await asRole(id,'select * from public.audit_log')).rows,[]);
    }
    for(const role of ['anon','authenticated']) {
      check((await db.query("select has_table_privilege($1,'private.client_relationship_classifications','SELECT,INSERT,UPDATE,DELETE') as allowed",[role])).rows[0].allowed,false);
      await denied(()=>asRole(external,'select * from private.client_relationship_classifications',[],role));
    }
    await denied(()=>asRole(null,'select * from public.get_internal_client_classifications()',[],'anon'));
    await denied(()=>asRole(null,'select public.set_internal_client_classification($1,$2)',[clientId,'AMIGO'],'anon'));
    check((await db.query("select relrowsecurity from pg_class where oid='private.client_relationship_classifications'::regclass")).rows[0].relrowsecurity,true);
    check(await write(admin,''),{ok:true,changed:true,classification:null});
    check(await write(admin,null),{ok:true,changed:false,classification:null});
    check((await asRole(admin,'select * from public.get_internal_client_classifications()')).rows,[]);
    // Two first writes are serialized even though the classification row is absent.
    const a=new Client({connectionString:url}),b=new Client({connectionString:url});
    await a.connect();await b.connect();
    try {
      for(const conn of [a,b]) {
        await conn.query('begin');await conn.query('set local role authenticated');
        await conn.query("select set_config('request.jwt.claim.sub',$1,true)",[admin]);
      }
      await a.query('select public.set_internal_client_classification($1,$2)',[clientId,'FAMILIAR']);
      const second=b.query('select public.set_internal_client_classification($1,$2)',[clientId,'AMIGO']);
      check(await Promise.race([second.then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),100))]),false);
      await a.query('commit');await second;await b.query('commit');
    } finally {await a.end();await b.end();}
    check((await db.query('select details from public.audit_log order by id desc limit 1')).rows[0].details,{old:'FAMILIAR',new:'AMIGO'});
    check((await db.query("select column_name from information_schema.columns where table_schema='public' and table_name='clients' order by ordinal_position")).rows.map(r=>r.column_name),['id','name']);
    await db.query('delete from public.clients where id=$1',[clientId]);
    check((await asRole(admin,'select * from public.get_internal_client_classifications()')).rows,[]);
    console.log(`Classification PostgreSQL regression: ${assertions} assertions passed`);
  } finally {await db.end();}
})().catch(error=>{console.error(error);process.exitCode=1;});
