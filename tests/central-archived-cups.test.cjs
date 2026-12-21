'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('archived central CUPS is not migrated again or reported missing', async () => {
  const archivedCups = 'ES0000000000000001AA0F';
  const tables = {
    clients: [],
    holders: [],
    supplies: [{ cups: archivedCups, status: 'archived' }],
  };
  const queries = [];
  const rpcCalls = [];
  const events = [];
  let aligned = false;
  const supabase = {
    from(table) {
      const filters = [];
      const query = {
        select() { return this; },
        eq(key, value) { filters.push(row => row[key] === value); return this; },
        in(key, values) { filters.push(row => values.includes(row[key])); return this; },
        order() { return this; },
        then(resolve, reject) {
          queries.push({table, filters: filters.length});
          return Promise.resolve({
            data: (tables[table] || []).filter(row => filters.every(fn => fn(row))),
            error: null,
          }).then(resolve, reject);
        },
      };
      return query;
    },
    async rpc(name) {
      rpcCalls.push(name);
      if (name === 'get_internal_aliases') return {data:{clients:{},supplies:{}},error:null};
      if (name === 'get_internal_billing_profiles') return {data:{holders:{},supplies:{},legacy_clients:{}},error:null};
      if (name === 'get_internal_supply_portfolios') return {data:{ok:true,groups:[],members:{}},error:null};
      throw new Error('Archived supply must not be migrated: ' + name);
    },
  };
  const status = {innerHTML:'',dataset:{}};
  const master = {
    __v2:true,
    all:() => [{
      cups:archivedCups,
      client:'Synthetic customer',
      company:'Synthetic holder',
      status:'ACTIVO',
      source:'old browser cache',
    }],
    replaceActiveFromCentral(rows) {
      assert.deepEqual(Array.from(rows), []);
      aligned = true;
      return {ok:true,added:0,enriched:0,unchanged:0,pruned:1,invalid:0};
    },
    add() { throw new Error('Must use authoritative cache reconciliation'); },
  };
  const fakeWindow = {
    ibtSupabase:supabase,
    ibtCurrentProfile:{id:'synthetic-admin',role:'admin'},
    EnergyMaster:master,
    addEventListener() {},
    dispatchEvent(evt) { events.push(evt); },
  };
  const source = fs.readFileSync(path.join(__dirname,'..','supabase-xtra-pilot.js'),'utf8');
  vm.runInNewContext(source,{
    window:fakeWindow,
    document:{readyState:'loading',querySelector:()=>status},
    CustomEvent:class {constructor(type,options){this.type=type;this.detail=options.detail;}},
    setTimeout() {},
    console:{warn(){},error(){}},
  },{filename:'supabase-xtra-pilot.js'});
  assert.equal(await fakeWindow.CentralSupabaseMaster.reload(), true);
  assert.equal(aligned,true);
  assert.equal(events[0].detail.legacyPending,0);
  assert.equal(events[0].detail.cacheAligned,true);
  assert.equal(rpcCalls.some(name=>name.startsWith('ensure_')),false);
  assert.ok(queries.some(q=>q.table==='supplies'));
  assert.doesNotMatch(status.innerHTML,/ATENCI.N.*fuera de la base central/i);
});
