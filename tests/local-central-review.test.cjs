'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {compare,read}=require('../revisar-maestro-central.js');
const id='00000000-0000-0000-0000-000000000033';
const holder='00000000-0000-0000-0000-000000000022';
const local={cups:'ES0000000000000001AA',holder:'TITULAR SINTÉTICO',holderId:holder,status:'ACTIVO',p1:'3,5',address:'VIA_TEST_NO_REAL',holderBankAccount:'DATO SOLO LOCAL'};
const central={id,cups:local.cups,holder_id:holder,status:'active',contracted_power_kw:{P1:3.5},address:local.address};
const owners=[{id:holder,legal_name:local.holder}];
test('compares exact identity and basic fields, preserving disagreement and unknown status',()=>{
  assert.deepEqual(compare([local,{...local,p1:'4'},{...local,cups:local.cups+'0F'},{}],[central],owners),{match:1,review:3,absent:0,reasons:{P1:1,suffix:1,invalid:1}});
  assert.equal(compare([local],[central,central],owners).review,1);
  assert.equal(compare([local],[central],[]).review,1);
  assert.equal(compare([{...local,status:'ARCHIVADO'}],[central],owners).review,1);
  assert.doesNotMatch(JSON.stringify(compare([local],[central],owners)),/DATO SOLO LOCAL|TITULAR/);
});
test('suffix is only a candidate, and local archive status alone stays pending',()=>{
  let result=compare([{...local,cups:local.cups+'0F'}],[central,{...central,cups:local.cups+'0W'}],owners);
  assert.deepEqual(result.reasons,{ambiguous:1}); assert.equal(result.match,0);
  result=compare([{...local,cups:'ES0000000000000002AA'}],[central],owners);
  assert.deepEqual(result.reasons,{missing:1}); assert.equal(result.absent,1);
  result=compare([{...local,status:'ARCHIVADO'}],[central],owners,{archive:true});
  assert.deepEqual(result.reasons,{archiveStatus:1}); assert.equal(result.match,0);
  result=compare([{...local,status:'ARCHIVADO',p1:'4'}],[central],owners,{archive:true});
  assert.deepEqual(result.reasons,{P1:1,status:1});
});
function mock(role='admin',mutate=false) {
  const localKeys=['ibt-energy-master-v1','ibt-energy-master-legacy-archive-v1'];
  const sessionKey='sb-rxvowuswudutuaajkcky-auth-token',db=new Map([[sessionKey,JSON.stringify({access_token:'synthetic'})],[localKeys[0],JSON.stringify([local])]]);
  const calls=[];
  const request=async (url,options)=>{
    assert.equal(url.origin,'https://rxvowuswudutuaajkcky.supabase.co');
    assert.equal(options.method,'GET');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Bearer synthetic');
    assert.doesNotMatch(url.href.toUpperCase(),/ES000|TITULAR|DATO/);
    const path=url.pathname.split('/').pop();
    calls.push(path);
    let response;
    if(path==='user') response={id};
    else if(path==='profiles') response=[{id,role,active:true}];
    else if(url.searchParams.has('id')) response=[];
    else if(path==='supplies') response=[central];
    else if(path==='holders') response=owners;
    else assert.fail();
    if(mutate && path==='supplies')db.set(sessionKey,'{}');
    return {ok:true,json:async()=>response};
  };
  return {storage:Object.freeze({getItem:k=>db.get(k)??null}),request,calls};
}
test('checks active internal profile; paginates without transmitting local identifiers',async ()=>{
  const m=mock();
  assert.deepEqual(await read(m.storage,m.request),[{match:1,review:0,absent:0,reasons:{}},{match:0,review:0,absent:0,reasons:{}}]);
  assert.equal(m.calls.filter(path=>path==='supplies').length,2);
  assert.equal(m.calls.filter(path=>path==='holders').length,2);
});
test('does not access data for clients, or report after a session change',async ()=>{
  const m=mock('client');
  await assert.rejects(read(m.storage,m.request),/role/);
  assert.deepEqual(m.calls,['user','profiles']);
  const n=mock('admin',true);
  await assert.rejects(read(n.storage,n.request),/changed/);
});

test('private case details are limited to the exact CUPS and differing postal fields',()=>{
  const {compare}=require('../revisar-maestro-central.js');
  const details=[];
  const missing='ES0000000000000009AA';
  const suffix=local.cups+'XX';
  const result=compare([
    {...local,address:'DIRECCION_FICTICIA_LOCAL',city:'LOCALIDAD IGUAL',postalCode:'10101'},
    {...local,cups:missing,bankAccount:'BANCO OMITIDO'},
    {...local,cups:suffix},
    {...local,holder:'TITULAR DISTINTO',address:'DIRECCIÓN NO CONFIRMADA'},
    {...local,cups:'FORMATO ANÓMALO'},
  ],[{...central,address:'DIRECCION_FICTICIA_CENTRAL',city:'LOCALIDAD IGUAL',postal_code:'20202'}],owners,{archive:true,details});
  assert.equal(result.review,4);
  assert.equal(result.absent,1);
  assert.deepEqual(details[0],{cups:local.cups,reasons:['address','postalCode'],postal:[
    {field:'address',local:'DIRECCION_FICTICIA_LOCAL',central:'DIRECCION_FICTICIA_CENTRAL'},
    {field:'postalCode',local:'10101',central:'20202'},
  ]});
  assert.deepEqual(details[1],{cups:missing,reasons:['missing'],postal:[]});
  assert.deepEqual(details[2],{cups:suffix,reasons:['suffix'],postal:[]});
  assert.deepEqual(details[3],{cups:local.cups,reasons:['owner','address','city','postalCode'],postal:[]});
  assert.deepEqual(details[4],{cups:'',reasons:['invalid'],postal:[]});
  assert.doesNotMatch(JSON.stringify(details),/TITULAR|BANCO|LOCALIDAD IGUAL|NO CONFIRMADA|ANÓMALO/);
});

test('sensitive details require the same current administration scope at both network checks',async ()=>{
  const {readDiagnostic}=require('../revisar-maestro-central.js');
  const m=mock('admin');
  const prior=await readDiagnostic(m.storage,m.request);
  assert.equal(prior.cases,null);
  assert.equal(prior.admin,true);
  assert.deepEqual((await readDiagnostic(m.storage,m.request,prior)).cases,[[],[]]);
  let profileChecks=0;
  let supplyChecks=0;
  const revoked=async (url,options)=>{
    if (url.pathname.endsWith('/supplies')) supplyChecks++;
    if (url.pathname.endsWith('/profiles') && ++profileChecks===2) {
      return {ok:true,json:async()=>[{id,role:'staff',active:true}]};
    }
    return m.request(url,options);
  };
  await assert.rejects(readDiagnostic(m.storage,revoked,prior),/role/);
  assert.equal(profileChecks,2);
  assert.ok(supplyChecks>0);
  const staff=mock('staff');
  const staffPrior=await readDiagnostic(staff.storage,staff.request);
  await assert.rejects(readDiagnostic(staff.storage,staff.request,staffPrior),/role/);
  assert.deepEqual(staff.calls.slice(-2),['user','profiles']);
  const changed=mock('admin',true);
  await assert.rejects(readDiagnostic(changed.storage,changed.request,prior),/changed/);
});
