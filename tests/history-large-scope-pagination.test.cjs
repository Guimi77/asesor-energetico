'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('history-ui.js','utf8');
const start=source.indexOf('  // Keep the full history, including every period detail.');
const end=source.indexOf('\n  function supplyById(',start);
assert(start>=0&&end>start,'History reader entrypoints not found');

function harness(rows,config={}){
  const events=[];
  const from=config.from||'',to=config.to||'';
  const client={from(table){
    assert.equal(table,'invoices');
    let filtered=rows,offset=null,limit=null,sort=[];
    const q={
      select(){return q},
      in(key,values){assert.equal(key,'supply_id');assert(values.length<=8);events.push({type:'scope',values:[...values]});filtered=filtered.filter(r=>values.includes(r.supply_id));return q},
      order(k){sort.push(k);return q},
      gte(k,v){filtered=filtered.filter(r=>r[k]>=v);return q},
      lte(k,v){filtered=filtered.filter(r=>r[k]<=v);return q},
      range(a,b){assert(b-a+1<=100);offset=a;limit=b-a+1;return q},
      then(resolve,reject){
        assert(sort.includes('billing_start')&&sort.includes('id'));
        assert.notEqual(offset,null);
        const ordered=[...filtered].sort((a,b)=>a.billing_start.localeCompare(b.billing_start)||a.id.localeCompare(b.id));
        const page=structuredClone(ordered.slice(offset,offset+limit));
        events.push({type:'page',offset,count:page.length});
        return Promise.resolve(config.failAtOffset===offset?{data:null,error:new Error('statement timeout')}:{data:page,error:null}).then(resolve,reject);
      }
    };
    return q;
  }};
  const ctx={window:{ibtSupabase:client},Set,Map,Number,String,Error,Array,Promise,console,$:(selector)=>({value:selector==='#historyFrom'?from:to})};
  vm.createContext(ctx);
  vm.runInContext(source.slice(start,end)+'\nglobalThis.fetchRecords=fetchRecords;',ctx);
  return {fetchRecords:ctx.fetchRecords,events};
}
const supplies=Array.from({length:21},(_,i)=>'S'+i);
const rows=supplies.flatMap((s,si)=>Array.from({length:53},(_,i)=>({
  id:s+'-'+String(i).padStart(3,'0'),supply_id:s,billing_start:'202'+String(Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0')+'-01',
  billing_end:'202'+String(Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0')+'-28',
  total_eur:si*100+i,invoice_power_periods:[{period:1,contracted_kw:si+1}],
  invoice_reactive:[{period:1,reactive_kvarh:i,amount_eur:2}]
})));

test('Large portfolio keeps all invoices and nested details across multiple batches and pages',async()=>{
  const {fetchRecords,events}=harness(rows);
  const loaded=await fetchRecords([...supplies,supplies[0]]);
  assert.equal(loaded.length,1113);
  assert.equal(new Set(loaded.map(r=>r.id)).size,1113);
  assert.equal(loaded.reduce((s,r)=>s+r.total_eur,0),rows.reduce((s,r)=>s+r.total_eur,0));
  assert.deepEqual(loaded[0].invoice_power_periods,[{period:1,contracted_kw:1}]);
  assert(loaded.every((r,i)=>i===0||loaded[i-1].billing_start<=r.billing_start));
  assert.equal(events.filter(x=>x.type==='scope').length,13,'One query per page; no cross-client scope');
  assert(events.some(x=>x.type==='page'&&x.offset>=100));
});
test('Date window keeps overlapping invoice periods without slicing their values',async()=>{
  const {fetchRecords}=harness(rows,{from:'2021-01-15',to:'2021-02-15'});
  const filtered=await fetchRecords(supplies);
  assert.equal(filtered.length,42);
  assert(filtered.every(r=>r.billing_start<='2021-02-15'&&r.billing_end>='2021-01-15'));
  assert(filtered.every(r=>r.invoice_reactive.length===1));
});
test('Database timeout never produces silently partial history',async()=>{
  const {fetchRecords}=harness(rows,{failAtOffset:100});
  await assert.rejects(fetchRecords(supplies),/statement timeout/);
});
test('Duplicate server invoice IDs fail closed',async()=>{
  const bad=[...rows,{...rows[0],supply_id:'S1'}];
  const {fetchRecords}=harness(bad);
  await assert.rejects(fetchRecords(supplies),/repetidas/);
});
