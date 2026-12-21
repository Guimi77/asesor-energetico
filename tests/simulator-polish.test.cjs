const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const ui=read('simulator-ui.js'),pdf=read('simulator-pdf-ui.js');
test('typed CUPS uses a bounded read-only lookup and common canonical identity',()=>{
  assert.match(ui,/adapter\?\.cupsKey\(\$\('simCups'\)\.value\)/);
  assert.match(ui,/\.like\('cups_key',key\+'%'\)\.limit\(3\)/);
  assert.match(ui,/matches\.length!==1/);
  assert.match(ui,/\.eq\('validation_status','valid'\)\.is\('superseded_by',null\)/);
  assert.match(ui,/order\('billing_end',\{ascending:false,nullsFirst:false\}\)/);
  assert.match(ui,/const applied=await preload\(\)/);
  assert.doesNotMatch(ui,/\.(?:insert|upsert|update|delete)\(/);
});
test('drop and file picker share limits, parser pipeline and guarded automatic review',()=>{
  assert.match(pdf,/function fileError\(files\)/);
  assert.match(pdf,/error=fileError\(files\)/);
  assert.match(pdf,/dispatchEvent\(new Event\('change',\{bubbles:true\}\)\)/);
  assert.match(pdf,/reader\.readOnly\(file\)/);
  assert.match(pdf,/applyPdfDraft\(draft\)/);
  assert.match(pdf,/pending\.context===context\(\)/);
  assert.doesNotMatch(pdf,/\.(?:insert|upsert|update|delete|upload|rpc)\(/);
});
test('existing client menu reuses the native simulation button with a direct event',()=>{
  const menu=read('client-archive-integrated.js'),master=read('master-v2.js');
  assert.match(menu,/\['\.sim-supply','Simular precios'\]/);
  const start=master.indexOf("grid.querySelectorAll('.sim-supply')");
  const end=master.indexOf("grid.querySelectorAll('.edit-supply-tree')",start);
  assert.ok(start>=0&&end>start);
  assert.match(master.slice(start,end),/event\.stopPropagation\(\)/);
  assert.match(master.slice(start,end),/IBTSimulator\?\.openForSupply/);
});
test('published cache hashes include the updated menu and simulator modules',()=>{
  const html=read('index.html');
  for(const file of ['simulator-ui.js','simulator-pdf-ui.js','master-v2.js','client-archive-integrated.js']){
    const bytes=Buffer.from(read(file));
    const hash=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex').slice(0,12);
    assert.ok(html.includes(file+'?v='+hash),file);
  }
});
