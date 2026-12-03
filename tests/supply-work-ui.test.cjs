'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'supply-work-ui.js'),'utf8');
const master=fs.readFileSync(path.join(root,'master-v2.js'),'utf8');
const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'supply-work-ui.css'),'utf8');
const sql=fs.readFileSync(path.join(root,'supabase/migrations/20261203110000_supply_work_items.sql'),'utf8');
function boot(role='staff',dataset=[]){
  const events=[];
  let queries=0;
  const root={
    ibtCurrentProfile:role?{role,active:true,display_name:'Operador de prueba'}:null,
    ibtSupabase:{
      from(table){
        assert.equal(table,'supply_work_items');
        queries++;
        return {
          select(){return this;},
          order(){return this;},
          range(begin,end){return Promise.resolve({data:dataset.slice(begin,end+1),error:null});}
        };
      }
    },
    dispatchEvent(evt){events.push(evt.type);},
    addEventListener(){},
  };
  vm.runInNewContext(source,{window:root,CustomEvent:class{constructor(type){this.type=type;}},document:{}});
  return {api:root.IBTSupplyWork,root,events,getQueries:()=>queries};
}
test('active work is counted per supply, not per holder or client',async()=>{
  const {api,events}=boot(null,[
    {id:'a',supply_id:'s1',status:'active',created_at:'2026-12-01'},
    {id:'b',supply_id:'s1',status:'active',created_at:'2026-12-02'},
    {id:'c',supply_id:'s2',status:'completed',created_at:'2026-12-03'}
  ]);
  assert.equal(api.activeCountsBySupplyId(),null,'a signed out viewer has no work data');
  // Load with internal role after sign in, rather than from localStorage.
  const instance=boot('staff',[
    {id:'a',supply_id:'s1',status:'active',created_at:'2026-12-01'},
    {id:'b',supply_id:'s1',status:'active',created_at:'2026-12-02'},
    {id:'c',supply_id:'s2',status:'completed',created_at:'2026-12-03'}
  ]);
  await instance.api.reload();
  const counts=instance.api.activeCountsBySupplyId();
  assert.equal(counts.get('s1'),2);
  assert.equal(counts.has('s2'),false);
  assert.ok(instance.events.includes('ibt-work-items-loaded'));
});
test('client profile cannot fetch internal work or influence client ordering',async()=>{
  const {api,getQueries}=boot('client',[{id:'secret',supply_id:'s',status:'active'}]);
  assert.equal(await api.reload(),false);
  assert.equal(api.activeCountsBySupplyId(),null);
  assert.equal(getQueries(),0);
});
test('sorting prioritizes groups with active work while preserving alphabetical order',()=>{
  const groups=[{name:'Zeta',active:0},{name:'Beta',active:1},{name:'Alfa',active:1},{name:'Gamma',active:0}];
  groups.sort((a,b)=>Number(Boolean(b.active))-Number(Boolean(a.active))||a.name.localeCompare(b.name,'es'));
  assert.deepEqual(groups.map(x=>x.name),['Alfa','Beta','Gamma','Zeta']);
  assert.ok(master.includes('const activeWork = internal ? window.IBTSupplyWork?.activeCountsBySupplyId?.() : null;'));
  assert.ok(master.includes("Number(Boolean(bActive)) - Number(Boolean(aActive)) || a.name.localeCompare(b.name, 'es')"));
  assert.ok(master.includes("window.addEventListener('ibt-work-items-loaded'"));
});
test('work actions are supply-specific and the interface does not leak client data',()=>{
  assert.ok(master.includes('data-work-supply-id'));
  assert.ok(master.includes('window.IBTSupplyWork?.open?.(button.dataset.workSupplyId,button.dataset.workCups)'));
  assert.ok(source.includes(".eq('supply_id',state.selectedId).eq('status','active')"));
  assert.ok(source.includes('root.ibtCurrentProfile?.role'));
  assert.ok(source.includes('if(!(await reload()))'));
  assert.ok(index.includes('supply-work-ui.js?v='));
  assert.ok(index.includes('supply-work-ui.css?v='));
  assert.ok(css.includes('.ibt-work-overlay[hidden]'));
});
test('database migration denies public and client roles while preserving active and closed states',()=>{
  assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
  assert.match(sql,/REVOKE ALL ON public\.supply_work_items FROM PUBLIC, anon/);
  assert.match(sql,/private\.is_internal_user\(\)/);
  assert.match(sql,/REFERENCES public\.supplies\(id\)/);
  assert.match(sql,/status IN \('active', 'completed', 'cancelled'\)/);
  assert.doesNotMatch(sql,/FOR DELETE/);
});
