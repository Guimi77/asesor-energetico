'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('xtra-history.js','utf8')
  .replace(/^import[^\n]*\n/gm,'').replace(/^pdfjsLib\.GlobalWorkerOptions[^\n]*\n/gm,'');

// Only the view and queue are exercised. No PDF, network or production data.
class Element {
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.style={};this.dataset={};this.attributes={};this.hidden=false;this.open=false;this._text='';}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join('');}
  appendChild(child){if(child.parentNode)child.remove();this.children.push(child);child.parentNode=this;return child;}
  replaceChildren(...children){this.textContent='';for(const child of children)this.appendChild(child);}
  remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(x=>x!==this);this.parentNode=null;}
  setAttribute(name,value){this.attributes[name]=String(value);}
  addEventListener(){}
  querySelector(selector){for(const child of this.children){if(selector==='#'+child.id)return child;const found=child.querySelector(selector);if(found)return found;}return null;}
}
function harness(){
  const body=new Element('body'),drop=new Element('section');drop.id='dropZone';body.appendChild(drop);
  const events=[],document={querySelector:s=>body.querySelector(s),querySelectorAll:()=>[],createElement:tag=>new Element(tag)};
  const ctx={document,window:{addEventListener(){},dispatchEvent:e=>events.push(e)},console:{warn(){}},setTimeout,
    CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail;}}};
  vm.createContext(ctx);
  vm.runInContext(source+`\npersistOne=async file=>{if(file.wait)await file.wait;if(file.error)throw Error(file.error);return file.result;};
    globalThis.api={enqueue,idle:()=>queue,clear:clearHistoryUploadUi,status:historyStatus,
      failRefresh(){renderSummary=async()=>{throw Error('synthetic refresh failure');};}};`,ctx);
  const run=async files=>{ctx.api.enqueue(files);await ctx.api.idle();};
  return {api:ctx.api,run,events,get:id=>document.querySelector('#'+id)};
}
const file=(result,extra={})=>({name:'synthetic.pdf',result,...extra});
const confirmed=mode=>({ok:true,mode});
for(const [mode,count] of [['inserted',1],['inserted_refacturation',1],['existing_refreshed',1],['existing_unchanged',0],['superseded_input_ignored',0],['future_mode',0]]){
  test('compact save counter: '+mode,async()=>{
    const h=harness();await h.run([file(confirmed(mode))]);
    assert.equal(h.get('historyUploadStatus').textContent,count?'1 guardada':'0 guardadas');
    assert.equal(h.get('historyUploadDetails').open,false);
    assert.equal(h.get('historyUploadDetails').hidden,false);
    assert.equal(h.get('historyUploadDetails').dataset.pending,'false');
    assert.equal(h.events.find(e=>e.type==='xtra-history-updated').detail.saved,count);
    assert.equal(h.events.filter(e=>e.type==='ibt-central-data-changed').length,count);
  });
}
for(const result of [null,{ok:false,mode:'inserted'},{ok:false,reason:'crosscheck_failed'},{ok:true}]){
  test('unconfirmed and rejected writes never count: '+JSON.stringify(result),async()=>{
    const h=harness();await h.run([file(result)]);
    assert.equal(h.get('historyUploadStatus').textContent,'0 guardadas');
    assert.equal(h.get('historyUploadStatus').className,'status review');
  });
}
test('mixed batch counts new and updated, never duplicates, omitted or errors',async()=>{
  const h=harness();await h.run([
    file(confirmed('inserted')),file(confirmed('existing_refreshed')),file(confirmed('existing_unchanged')),
    file({ok:false,reason:'crosscheck_failed'}),file(null,{error:'synthetic connection failure'})
  ]);
  assert.equal(h.get('historyUploadStatus').textContent,'2 guardadas');
  assert.match(h.get('historyWriteDetails').textContent,/synthetic connection failure/);
  assert.match(h.get('historyUploadTechnicalStatus').textContent,/2.*actualizadas|1 actualizadas/);
  const d=h.events.find(e=>e.type==='xtra-history-updated').detail;
  assert.deepEqual([d.saved,d.inserted,d.updated,d.duplicates,d.skipped,d.failed],[2,1,1,1,1,1]);
});
test('pending result is Guardando, never a premature success or zero',async()=>{
  let release;const wait=new Promise(resolve=>{release=resolve;});const h=harness();
  h.api.enqueue([file(confirmed('inserted'),{wait})]);await new Promise(r=>setImmediate(r));
  assert.equal(h.get('historyUploadStatus').textContent,'Guardando\u2026');
  assert.equal(h.get('historyUploadDetails').dataset.pending,'true');
  assert.equal(h.events.length,0);release();await h.api.idle();
  assert.equal(h.get('historyUploadStatus').textContent,'1 guardada');
});
test('all technical panels are inside the collapsed disclosure',async()=>{
  const h=harness();await h.run([file({...confirmed('inserted'),completeness:'needs_review',historyReview:{invoiceNumber:'SYNTH-01',reasons:['synthetic review']}})]);
  const details=h.get('historyUploadDetails'),diagnostics=h.get('historyUploadDiagnostics');
  assert.equal(details.tagName,'DETAILS');assert.equal(details.children[0].tagName,'SUMMARY');
  assert.equal(h.get('historyUploadStatus').parentNode.id,'historyUploadToggle');
  for(const name of ['fenieShadowStatus','endesaShadowStatus','historyWriteDetails','historyReviewDetails','historyUploadTechnicalStatus'])assert.equal(h.get(name).parentNode,diagnostics,name);
  assert.match(h.get('historyReviewDetails').textContent,/synthetic review/);
  assert.equal(h.get('historyUploadStatus').attributes['aria-live'],'polite');
});
test('PDF archival alone is not a new invoice write',async()=>{
  const h=harness();await h.run([file({...confirmed('existing_unchanged'),documentArchive:{status:'stored'}})]);
  assert.equal(h.get('historyUploadStatus').textContent,'0 guardadas');
  assert.match(h.get('historyWriteDetails').textContent,/PDF privado archivado/);
});
test('archive failure does not erase a confirmed invoice write',async()=>{
  const h=harness();await h.run([file({...confirmed('inserted'),documentArchive:{status:'error',reason:'synthetic archive failure'}})]);
  assert.equal(h.get('historyUploadStatus').textContent,'1 guardada');
  assert.equal(h.get('historyUploadStatus').className,'status review');
  assert.match(h.get('historyWriteDetails').textContent,/synthetic archive failure/);
});
test('a UI refresh failure retains the count of previously confirmed writes',async()=>{
  const h=harness();h.api.failRefresh();await h.run([file(confirmed('inserted'))]);
  assert.equal(h.get('historyUploadStatus').textContent,'1 guardada');
  assert.equal(h.get('historyUploadStatus').className,'status review');
  assert.equal(h.get('historyUploadDetails').dataset.pending,'false');
});
test('new batches reset and collapse the old count rather than accumulating',async()=>{
  const h=harness();await h.run([file(confirmed('inserted'))]);h.get('historyUploadDetails').open=true;
  await h.run([file(confirmed('existing_unchanged'))]);
  assert.equal(h.get('historyUploadStatus').textContent,'0 guardadas');
  assert.equal(h.get('historyUploadDetails').open,false);
  assert.equal(h.events.filter(e=>e.type==='xtra-history-updated').length,2);
});
test('clear hides the count and erases diagnostics without touching persistence',async()=>{
  const h=harness();await h.run([file(confirmed('inserted'))]);const before=h.events.length;
  h.get('historyUploadDetails').open=true;h.api.clear();
  assert.equal(h.get('historyUploadDetails').hidden,true);
  assert.equal(h.get('historyUploadDetails').open,false);
  assert.equal(h.get('historyUploadStatus').textContent,'');
  assert.equal(h.get('historyWriteDetails').textContent,'');
  assert.equal(h.get('historyUploadTechnicalStatus').textContent,'');
  assert.equal(h.events.length,before);
  await h.run([file(confirmed('inserted'))]);assert.equal(h.get('historyUploadStatus').textContent,'1 guardada');
});
test('non-PDF batches do not create a misleading zero count',async()=>{
  const h=harness();await h.run([{name:'synthetic.txt'}]);assert.equal(h.get('historyUploadStatus'),null);
});
test('compact labels are available in Spanish, Catalan and English',()=>{
  const ctx={document:{readyState:'loading',addEventListener(){}},localStorage:{getItem(){return 'es';}}};vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('i18n.js','utf8'),ctx);
  assert.equal(ctx.IBTI18n.t('1 guardada','ca'),'1 desada');
  assert.equal(ctx.IBTI18n.t('0 guardadas','ca'),'0 desades');
  assert.equal(ctx.IBTI18n.t('2 guardadas','en'),'2 saved');
  assert.equal(ctx.IBTI18n.t('Guardando\u2026','en'),'Saving\u2026');
});
