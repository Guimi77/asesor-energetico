"use strict";
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const approval=require('../client-access-approval.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const source=read('auth.js');
const start=source.indexOf('function hideInternalLocalViewsForClient(');
const end=source.indexOf("window.addEventListener('DOMContentLoaded'");
assert.ok(start>=0&&end>start,'Actual auth view/controller functions must exist');
function node(dataset={}){
  const classes=new Set(),handlers={};
  return {dataset,handlers,innerHTML:'preserved-history',textContent:'',disabled:false,children:[],
    classList:{add:n=>classes.add(n),remove:n=>classes.delete(n),contains:n=>classes.has(n),
      toggle(n,on){if(on===undefined)on=!classes.has(n);on?classes.add(n):classes.delete(n);}},
    addEventListener:(type,fn)=>{handlers[type]=fn;},appendChild(child){this.children.push(child);}};
}
function harness(){
  const ids=new Map(['facturasView','clientesView','cupsView','usersView','historicoView','usersBody','pageTitle','pageSubtitle','pageEyebrow'].map(id=>[id,node()]));
  const links=['facturas','clientes','cups','users','historico'].map(view=>node({view}));
  const user='22222222-2222-4222-8222-222222222222',client='33333333-3333-4333-8333-333333333333';
  const assign=node({user}),remove=node({user,client}),calls=[],events=[];
  ids.get('usersBody').querySelectorAll=s=>s==='.user-client-assign'?[assign]:s==='.user-client-remove'?[remove]:[];
  const context=vm.createContext({currentProfile:{id:'11111111-1111-4111-8111-111111111111',role:'admin',active:true},lastAccessKey:'',
    document:{body:node(),getElementById:id=>ids.get(id),createElement:()=>node(),querySelectorAll:()=>links,
      querySelector:s=>s.startsWith('#')?ids.get(s.slice(1)):links.find(l=>s.includes('"'+l.dataset.view+'"'))},
    window:{dispatchEvent:e=>events.push(e)},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},
    alert:message=>calls.push({alert:message}),supabase:{from(table){
      const filters={},query={select:()=>query,order:()=>query,eq:(key,value)=>{filters[key]=value;return query;},delete:()=>{query.removing=true;return query;},
        then(resolve){
          calls.push({table,filters:{...filters},remove:!!query.removing});
          const data=table==='profiles'?[{id:user,role:'client',active:false,display_name:'Synthetic'}]:table==='clients'?[{id:client,name:'Synthetic',status:'active'}]:[{user_id:user,client_id:client}];
          return Promise.resolve({data,error:null}).then(resolve);
        }};return query;}}
  });
  context.$=s=>context.document.querySelector(s);
  context.clientApproval=approval.create({profile:()=>context.currentProfile,uuid:()=> '90000000-0000-4000-8000-000000000001',
    invoke:async body=>{calls.push({invoke:body});return {data:{ok:true,approved:true,state:'approved',request_id:body.request_id,user:{id:body.id},client:{id:body.client_id}}};}});
  vm.runInContext(source.slice(start,end),context);
  return {context,ids,links,assign,remove,calls,events,user,client};
}
test('client portal keeps historical UI intact for RLS-scoped rendering',()=>{
  const h=harness(),history=h.ids.get('historicoView'),marker=node();history.children.push(marker);
  h.context.enforceRoleAccess({id:h.user,role:'client',active:true});
  assert.equal(history.innerHTML,'preserved-history');assert.equal(history.children[0],marker);
  assert.equal(history.classList.contains('hidden'),false);
  for(const id of ['facturasView','clientesView','cupsView','usersView'])assert.equal(h.ids.get(id).classList.contains('hidden'),true);
  assert.equal(h.links.find(l=>l.dataset.view==='historico').classList.contains('active'),true);
  assert.equal(h.events.length,1);assert.equal(h.events[0].type,'ibt-role-changed');
  h.context.enforceRoleAccess({id:h.user,role:'client',active:true});assert.equal(h.events.length,1);
  h.context.enforceRoleAccess({id:h.user,role:'staff',active:true});
  for(const name of ['facturas','clientes','cups'])assert.equal(h.links.find(l=>l.dataset.view===name).classList.contains('hidden'),false);
});
test('admin assignment uses approval controller; removal scopes both user and client',async()=>{
  const h=harness();await h.context.renderUsers();
  assert.match(h.ids.get('usersBody').children[0].innerHTML,/class="user-client-remove"/);
  assert.ok(h.calls.some(c=>c.table==='clients'&&c.filters.status==='active'));
  h.assign.value=h.client;await h.assign.handlers.change({target:h.assign});
  const call=h.calls.find(c=>c.invoke).invoke;
  assert.equal(call.action,'approve_user');assert.equal(call.id,h.user);assert.equal(call.client_id,h.client);
  assert.ok(call.request_id);assert.equal(h.calls.some(c=>c.alert),false);
  await h.remove.handlers.click({currentTarget:h.remove});
  const removed=h.calls.find(c=>c.remove);assert.equal(removed.table,'client_users');
  assert.deepEqual(removed.filters,{user_id:h.user,client_id:h.client});
  assert.match(source,/supabase\.functions\.invoke\('admin-data-lifecycle', \{body\}\)/);
});
test('non-admin and inactive admin cannot render access management or read its data',async()=>{
  for(const profile of [null,{id:'synthetic',role:'client',active:true},{id:'synthetic',role:'staff',active:true},{id:'synthetic',role:'admin',active:false}]){
    const h=harness();h.context.currentProfile=profile;await h.context.renderUsers();
    assert.equal(h.calls.length,0);assert.equal(h.ids.get('usersBody').children.length,0);
  }
});
test('new client account is told that data access needs admin assignment',()=>{
  const html=read('index.html');const notice=html.match(/<div id="signupSentPanel"[\s\S]*?<\/div><div id="recoveryPanel"/);
  assert.ok(notice,'Visible signup confirmation panel must exist');
  assert.match(notice[0],/revisar\u00e1 tus datos, vincular\u00e1 tu cuenta con el cliente/);
  assert.match(notice[0],/te avisar\u00e1 cuando puedas entrar/);
  assert.match(source,/showAuthPanel\('signupSentPanel'\)/);
  assert.match(read('registro-completado.html'),/administrador vincular\u00e1 manualmente tu cuenta/);
});
