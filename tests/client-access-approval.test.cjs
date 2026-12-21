'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {stripTypeScriptTypes} = require('node:module');
const {randomUUID, createHash} = require('node:crypto');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const code = stripTypeScriptTypes(read('supabase/functions/admin-data-lifecycle/approval.ts')).replace('export async function', 'async function');
const sandbox = vm.createContext({});
vm.runInContext(code + '\nthis.run=runClientAccessApproval;', sandbox);
const run = sandbox.run;
const ui = require('../client-access-approval.js');
const request = randomUUID(), target = randomUUID(), client = randomUUID();
const data = (state, extra = {}) => ({ok:true,request_id:request,state,approved:state==='approved',
  user:{id:target},client:{id:client},...extra});
function service({email = false, fault = '', already = false, existing = false} = {}) {
  const state = {email, active:existing, links:existing ? [client] : [], completed:already, calls:[]};
  const outcome = () => data(state.completed ? 'approved' : state.email ? 'email_confirmed_access_pending' : 'awaiting_email_confirmation');
  const ports = {
    async rpc(name) {
      state.calls.push(name);
      if (name === 'prepare_client_access_approval') return {data:outcome(),error:null};
      if (name === 'get_client_access_approval') {
        if (fault === 'unavailable') throw Error('synthetic status unavailable');
        return {data:outcome(),error:null};
      }
      if (fault === 'complete' || fault === 'unavailable') throw Error('synthetic business transaction failure');
      state.active = true; if (!state.links.includes(client)) state.links.push(client); state.completed = true;
      if (fault === 'lost-response') throw Error('synthetic response lost after commit');
      return {data:outcome(),error:null};
    },
    async confirmEmail() {
      state.calls.push('auth.confirm');
      if (fault === 'auth') throw Error('synthetic Auth failure');
      state.email = true;
      if (fault === 'auth-response') throw Error('synthetic response lost after confirmation');
    },
  };
  return {state,ports};
}
test('approval: confirms email before the single atomic business RPC', async () => {
  const s = service(); const result = await run(s.ports, request, target, client);
  assert.equal(result.status, 200); assert.equal(result.body.approved, true);
  assert.deepEqual(s.state.calls, ['prepare_client_access_approval','auth.confirm','complete_client_access_approval']);
});
test('approval: Auth failure never attempts link/activation', async () => {
  const s = service({fault:'auth'}); const r = await run(s.ports, request, target, client);
  assert.equal(r.status, 503); assert.equal(r.body.state, 'awaiting_email_confirmation');
  assert.equal(s.state.active, false); assert.deepEqual(s.state.links, []);
  assert(!s.state.calls.includes('complete_client_access_approval'));
});
test('approval: business failure reports confirmed email and pending access, preserves prior links', async () => {
  for (const existing of [false,true]) {
    const s = service({fault:'complete',existing}); const r = await run(s.ports, request, target, client);
    assert.equal(r.body.state,'email_confirmed_access_pending'); assert.equal(r.body.approved,false);
    assert.equal(s.state.active,existing); assert.deepEqual(s.state.links,existing?[client]:[]);
  }
});
test('approval: lost response after commit is reconciled as success', async () => {
  const s = service({fault:'lost-response'}); const r = await run(s.ports,request,target,client);
  assert.equal(r.status,200); assert.equal(r.body.approved,true); assert.equal(s.state.links.length,1);
});
test('approval: lost Auth response is reported accurately and retryable', async () => {
  const s = service({fault:'auth-response'}); const r = await run(s.ports,request,target,client);
  assert.equal(r.body.state,'email_confirmed_access_pending'); assert.equal(s.state.active,false);
});
test('approval: unavailable status is unknown, never a claimed rollback or success', async () => {
  const s=service({fault:'unavailable'});const r=await run(s.ports,request,target,client);
  assert.equal(r.body.state,'outcome_unknown');assert.equal(r.body.approved,false);assert.equal(r.body.retryable,true);
});
test('approval: retry after confirmed email skips Auth and completes', async () => {
  const s=service({email:true});const r=await run(s.ports,request,target,client);
  assert.equal(r.status,200);assert(!s.state.calls.includes('auth.confirm'));
});
test('approval: completed/revoked/expired/changed operations are never applied again', async () => {
  for(const state of ['approved','access_changed','expired','review_required']){
    const calls=[];const r=await run({rpc:async name=>{calls.push(name);return{data:data(state),error:null}},
      confirmEmail:async()=>assert.fail('no Auth call')},request,target,client);
    assert.equal(r.status,state==='approved'?200:409);assert.deepEqual(calls,['prepare_client_access_approval']);
  }
});
test('approval: wrong request or target returned by a service is not accepted',async()=>{
  const r=await run({rpc:async()=>({data:data('approved',{request_id:randomUUID()}),error:null}),
    confirmEmail:async()=>assert.fail('no Auth')},request,target,client);
  assert.equal(r.body.state,'outcome_unknown');assert.equal(r.body.approved,false);
});
function controller(invoke) {
  let actor={id:randomUUID(),role:'admin',active:true};
  const c=ui.create({invoke,profile:()=>actor,uuid:()=>request});
  return {c,setActor:a=>{actor=a;}};
}
test('UI: failed transport and structured HTTP failure reuse the same request ID',async()=>{
  const calls=[];let n=0;
  const {c}=controller(async body=>{calls.push(body);n++;if(n===1)throw Error('offline');
    if(n===2)return{error:{context:new Response(JSON.stringify(data('email_confirmed_access_pending',{ok:false})))}};
    return{data:data('approved')};});
  assert.equal((await c.approve(target,client)).state,'outcome_unknown');
  assert.equal((await c.approve(target,client)).state,'email_confirmed_access_pending');
  assert.equal((await c.approve(target,client)).ok,true);
  assert.equal(new Set(calls.map(x=>x.request_id)).size,1);
});
test('UI: legacy ok-only response is not a confirmed approval',async()=>{
  const {c}=controller(async()=>({data:{ok:true}}));assert.equal((await c.approve(target,client)).ok,false);
});
test('UI: duplicate in-flight action invokes only once',async()=>{
  let finish,calls=0;const {c}=controller(()=>{calls++;return new Promise(resolve=>finish=resolve);});
  const first=c.approve(target,client);assert.equal((await c.approve(target,client)).busy,true);
  finish({data:data('approved')});await first;assert.equal(calls,1);
});
test('UI: role/session change discards late results and clears command cache',async()=>{
  let finish;const {c,setActor}=controller(()=>new Promise(resolve=>finish=resolve));
  const pending=c.approve(target,client);c.reset();setActor({id:randomUUID(),role:'staff',active:true});
  finish({data:data('approved')});assert.equal((await pending).stale,true);
  assert.equal((await c.approve(target,client)).ok,false);
});
test('UI: clients, missing, inactive and incomplete profiles cannot invoke',async()=>{
  for(const actor of [null,{role:'client',active:true},{role:'staff',active:true},{role:'admin',active:false},{role:'admin'}]){
    let calls=0;const {c,setActor}=controller(async()=>{calls++;});setActor(actor);
    assert.equal((await c.approve(target,client)).ok,false);assert.equal(calls,0);
  }
});
test('integration: cache versions match exact content and controller loads before auth',()=>{
  const html=read('index.html');for(const file of ['auth.js','client-access-approval.js']){
    const b=Buffer.from(read(file));const hash=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex').slice(0,12);
    assert(html.includes(file+'?v='+hash));
  }
  assert(html.indexOf('src="client-access-approval.js')<html.indexOf('src="auth.js'));
});
test('Edge: authorization is checked before invoking approval coordinator',async()=>{
  const source=stripTypeScriptTypes(read('supabase/functions/admin-data-lifecycle/index.ts').replace(/^import[^\n]*\n/gm,''),{mode:'transform'});
  for(const profile of [null,{role:'staff',active:true},{role:'client',active:true},{role:'admin',active:false},{role:'admin',active:null}]){
    let handler,calls=0;
    const ctx=vm.createContext({Request,Response,crypto:require('node:crypto').webcrypto,console:{error(){}},
      Deno:{env:{get:k=>k==='SUPABASE_URL'?'http://localhost':k==='SUPABASE_ANON_KEY'?'public':k==='SUPABASE_SERVICE_ROLE_KEY'?'secret':undefined},serve:f=>handler=f},
      createClient:(_,key)=>key==='public'?{auth:{getUser:async()=>({data:{user:{id:randomUUID()}},error:null})}}:
        {from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:profile,error:null})})},
      runClientAccessApproval:async()=>{calls++;return{status:200,body:{ok:true}};}});
    vm.runInContext(source,ctx);const response=await handler(new Request('http://localhost',{method:'POST',headers:{Authorization:'Bearer synthetic'},body:JSON.stringify({action:'approve_user',id:target,client_id:client})}));
    assert.equal(response.status,403);assert.equal(calls,0);
  }
});
test('approval: known authorization and identity errors are not disguised as an outage',async()=>{
  for(const [code,state,http] of [['42501','forbidden',403],['22023','review_required',409]]){
    const calls=[];const result=await run({rpc:async name=>{calls.push(name);return{data:null,error:{code}}},
      confirmEmail:async()=>assert.fail('no Auth call')},request,target,client);
    assert.equal(result.status,http);assert.equal(result.body.state,state);
    assert.deepEqual(calls,['prepare_client_access_approval']);
  }
});
test('UI: unavailable secure UUID generator fails without a request',async()=>{
  let calls=0;const c=ui.create({profile:()=>({id:'synthetic-admin',role:'admin',active:true}),
    uuid:()=>{throw Error('not supported')},invoke:async()=>{calls++;}});
  assert.equal((await c.approve(target,client)).ok,false);assert.equal(calls,0);
});
