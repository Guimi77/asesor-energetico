'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../analysis-ui.js'),'utf8');

async function render(role){
  const host={innerHTML:''}, select={innerHTML:''};
  const document={
    readyState:'loading', addEventListener(){},
    querySelector(selector){
      return {'#analisisView':{dataset:{analysisShell:'1'}},'#analysisUiStyles':{},'#analysisContent':host,'#analysisClientControl':select}[selector]||null;
    },
    querySelectorAll(){return [];}
  };
  const clients=[{id:'synthetic',name:'Synthetic customer'}];
  const window={addEventListener(){},ibtCurrentProfile:{role},ibtSupabase:{from(table){
    const query=(data)=>({order:()=>query(data),eq:(k,v)=>query(data.filter(row=>row[k]===v)),
      range:async(start,end)=>({data:data.slice(start,end+1),error:null})});
    return {select:()=>query(table==='clients'?clients:[])};
  }}};
  vm.runInNewContext(source,{window,document,console,AbortController});
  await window.IBTAnalysisUI.initialize();
  return host.innerHTML;
}
test('the client analysis contact card uses the company logo and direct links without customer data',async()=>{
  const html=await render('client');
  assert.match(html,/analysis-customer-contact/);
  assert.match(html,/assets\/energia-bt-lateral\.jpg/);
  assert.match(html,/href="mailto:energia@electricabt\.com"/);
  assert.match(html,/href="https:\/\/wa\.me\/34636078960" target="_blank" rel="noopener noreferrer"/);
  assert.match(html,/\+34 636 07 89 60/);
  assert.match(html,/href="tel:\+34636078960"/);
  assert.doesNotMatch(html,/661728397|wa\.me\/[^"]+\?|Synthetic customer/);
});
test('both internal profiles keep the existing analysis contact behavior',async()=>{
  for(const role of ['admin','staff']){
    const html=await render(role);
    assert.match(html,/href="tel:661728397"/);
    assert.doesNotMatch(html,/analysis-customer-contact|wa\.me/);
  }
});
