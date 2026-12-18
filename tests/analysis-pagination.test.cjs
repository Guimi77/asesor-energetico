'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../analysis-ui.js'),'utf8');
const readPart=source.slice(source.indexOf('  async function readPages('),source.indexOf('  function clientControl()'));
function setup({pageCap=100,maxGroup=8,timeoutAll=false,corrupt=false}={}){
 const clients=[{id:'client-a'},{id:'client-b'}];
 const holders=clients.map((row,i)=>({id:'holder-'+i,client_id:row.id}));
 const supplies=Array.from({length:18},(_,i)=>({id:'supply-'+String(i).padStart(2,'0'),holder_id:holders[i%2].id,status:i===17?'inactive':'active'}));
 const invoices=supplies.flatMap((row,i)=>Array.from({length:74},(_,j)=>({
   id:row.id+'-invoice-'+String(j).padStart(2,'0'),supply_id:row.id,billing_start:'2026-01-01',
   consumption_kwh:j+1,invoice_power_periods:[{period:1,contracted_kw:6}],invoice_maximeters:[{period:1,maximeter_kw:j}],
   invoice_excesses:[{period:1,amount_eur:10}],invoice_reactive:[{period:1,amount_eur:4}]
 })));
 const fixture={clients,holders,supplies,invoices},calls=[];
 let current=true;
 const state={records:[{id:'old'}]},db={from(table){
   let rows=fixture[table].slice(),group=0;
   const q={select(){return q;},eq(key,value){rows=rows.filter(r=>r[key]===value);return q;},in(key,ids){group=ids.length;rows=rows.filter(r=>ids.includes(r[key]));return q;},
     order(key){if(key==='id')rows.sort((a,b)=>a.id.localeCompare(b.id));return q;},
     async range(start,end){
       const size=end-start+1;calls.push({table,start,size,group});
       if(table==='invoices'&&(timeoutAll||group>maxGroup||size>pageCap))return {data:null,error:{code:'57014',message:'statement timeout'}};
       const results=rows.slice(start,end+1);
       if(table==='invoices'&&corrupt&&start>0&&results.length)results[0]=rows[0];
       return {data:results,error:null};
     }};
   return q;
 }};
 const context=vm.createContext({window:{ibtCurrentProfile:{role:'admin'}},state,ALL_CLIENTS:'__all__',INTERNAL_ROLES:new Set(['admin','staff']),
   PAGE_SIZE:100,INVOICE_BATCH_SIZE:8,timedOut:e=>e?.code==='57014',activeStatus:v=>v==='active'});
 vm.runInContext(readPart+'\nglobalThis.load=loadScope;',context);
 const request={db,current:()=>current};
 return {calls,state,fixture,load:(client='__all__')=>context.load(client,request),cancel(){current=false;}};
}
test('Análisis includes all invoice pages and nested detail for every active supply, without a 1,000-row cap',async()=>{
 const h=setup();await h.load();
 assert.equal(h.state.records.length,17*74);
 assert.equal(h.state.supplies.length,18);
 assert.ok(h.calls.some(q=>q.table==='invoices'&&q.start>=100));
 assert.ok(h.calls.filter(q=>q.table==='invoices').every(q=>q.group<=8&&q.size<=100));
 assert.ok(h.state.records.every(row=>row.invoice_reactive.length===1&&row.invoice_excesses.length===1&&row.invoice_maximeters.length===1&&row.invoice_power_periods.length===1));
 assert.equal(new Set(h.state.records.map(row=>row.id)).size,17*74);
});
test('a timed-out page or group is retried in smaller pieces without double-counting',async()=>{
 const h=setup({pageCap:30,maxGroup:4});await h.load();
 assert.equal(h.state.records.length,17*74);
 assert.ok(h.calls.some(q=>q.table==='invoices'&&q.size<=25));
 assert.ok(h.calls.some(q=>q.table==='invoices'&&q.group===4));
 assert.deepEqual(Array.from(h.state.records,r=>r.id).sort(),h.fixture.invoices.filter(r=>r.supply_id!=='supply-17').map(r=>r.id).sort());
});
test('a terminal timeout or duplicate row cannot publish a misleading partial portfolio',async()=>{
 for(const option of [{timeoutAll:true},{corrupt:true}]){
   const h=setup(option);await assert.rejects(h.load(),error=>error?.code==='57014'||/incoherente/.test(error?.message));
   assert.equal(h.state.records[0].id,'old');
 }
});
test('selected client excludes other holders and a cancelled scope never changes the rendered state',async()=>{
 const h=setup();await h.load('client-b');
 assert.equal(h.state.records.length,8*74);
 assert.ok(h.state.supplies.every(r=>r.holder_id==='holder-1'));
 const stale=setup();const pending=stale.load();stale.cancel();await pending;
 assert.equal(stale.state.records[0].id,'old');
});
