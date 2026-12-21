'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const ui=fs.readFileSync(path.join(root,'internal-db-usage.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const migration=fs.readFileSync(path.join(root,'supabase/migrations/20260921142500_internal_database_usage.sql'),'utf8');

test('database usage RPC is protected by the server for internal roles only',()=>{
  assert.match(migration,/not private\.is_internal_user\(\)/);
  assert.match(migration,/raise exception 'not_authorized'/);
  assert.match(migration,/revoke all on function public\.get_internal_database_usage\(\) from public, anon/);
  assert.match(migration,/grant execute on function public\.get_internal_database_usage\(\) to authenticated, service_role/);
});

test('UI recognizes only admin and staff as internal roles',()=>{
  assert.match(ui,/new Set\(\['admin', 'staff'\]\)/);
  assert.doesNotMatch(ui,/INTERNAL_ROLES.*client/);
  assert.match(ui,/if \(!isInternal\(profile\)\) \{\s*hideCard\(\);\s*return;/);
  assert.match(ui,/supabase\.rpc\('get_internal_database_usage'\)/);
});

test('usage widget is loaded as a separate presentation component',()=>{
  assert.match(html,/internal-db-usage\.css\?v=/);
  assert.match(html,/internal-db-usage\.js\?v=/);
  assert.match(ui,/Solo admin \/ staff/);
  assert.match(ui,/name: 'Pro'/);
  assert.match(ui,/includedDiskBytes: 8 \* 1024 \*\* 3/);
  assert.match(ui,/includedStorageBytes: 100 \* 1024 \*\* 3/);
  assert.doesNotMatch(ui,/Referencia visual: 500 MB/);
  assert.doesNotMatch(ui,/REFERENCE_LIMIT_BYTES/);
});


test('database usage stays in Configuración and never alters the Clientes layout',()=>{
  assert.match(ui,/const view = \$\('#settingsView'\)/);
  assert.doesNotMatch(ui,/const view = \$\('#clientesView'\)/);
  assert.doesNotMatch(ui,/\$\('#masterStatus'\)/);
});


test('Pro comparison renders real DB bytes and a 0.3% indicative share of 8 GB disk',async()=>{
  const vm=require('node:vm');
  const card={innerHTML:'',classList:{add(){},remove(){}}};
  const parent={appendChild(){}};
  const listeners={};
  let calls=0;
  const document={
    readyState:'loading',
    querySelector(s){
      if(s==='#internalDbUsage')return card;
      if(s==='#settingsView')return parent;
      return null;
    },
    addEventListener(name,fn){listeners[name]=fn}
  };
  const window={
    ibtCurrentProfile:{role:'admin'},
    ibtSupabase:{rpc:async name=>{
      assert.equal(name,'get_internal_database_usage');
      calls++;
      return {data:{database_bytes:28*1024*1024,public_schema_bytes:13*1024*1024,
        clients:214,holders:226,supplies:323,invoices:954},error:null};
    }},
    addEventListener(name,fn){listeners[name]=fn}
  };
  vm.runInNewContext(ui,{window,document,console});
  await window.IBTInternalDbUsage.reload();
  assert.equal(calls,1);
  assert.match(card.innerHTML,/Plan Pro/);
  assert.match(card.innerHTML,/8 GB de disco incluidos/);
  assert.match(card.innerHTML,/100 GB de Storage incluidos/);
  assert.match(card.innerHTML,/28,0 MB/);
  assert.match(card.innerHTML,/0,3%/);
  assert.match(card.innerHTML,/no es una medición del uso físico del disco/);
  assert.doesNotMatch(card.innerHTML,/500 MB/);
});

test('plan display cannot be fetched by client accounts',async()=>{
  const vm=require('node:vm');
  const listeners={};
  let queried=false;
  const card={classList:{add(){},remove(){}},innerHTML:''};
  const window={ibtCurrentProfile:{role:'client'},
    ibtSupabase:{rpc:async()=>{queried=true;return {data:{},error:null}}},
    addEventListener(name,fn){listeners[name]=fn}};
  const document={readyState:'loading',querySelector:selector=>
    selector==='#internalDbUsage'?card:selector==='#settingsView'?{appendChild(){}}:null,
    addEventListener(name,fn){listeners[name]=fn}};
  vm.runInNewContext(ui,{window,document,console});
  await window.IBTInternalDbUsage.reload();
  assert.equal(queried,false);
});
