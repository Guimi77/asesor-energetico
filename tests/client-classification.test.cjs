const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const js = fs.readFileSync('client-classification.js','utf8');
const css = fs.readFileSync('client-classification.css','utf8');
const html = fs.readFileSync('index.html','utf8');
const sql = fs.readFileSync('supabase/migrations/20261211110000_private_client_relationship_classifications.sql','utf8');

test('four exact labels and requested colored frames',()=>{
  for(const [name,color] of [['FAMILIAR','#b91c1c'],['AMIGO','#ea580c'],['NEUTRAL','#ca8a04'],['ENEMIGO','#15803d']]){
    assert.match(js,new RegExp(name));
    assert.match(css,new RegExp('private-client-classification-'+name.toLowerCase()+'\\{border-color:'+color));
  }
});
test('private storage and checked RPC permissions, not public clients column',()=>{
  assert.match(sql,/create table if not exists private\\.client_relationship_classifications/i);
  assert.match(sql,/enable row level security/i);
  assert.match(sql,/revoke all on private\\.client_relationship_classifications from public, anon, authenticated/i);
  assert.equal((sql.match(/not private\\.is_internal_user\\(\\)/g)||[]).length,2);
  assert.match(sql,/revoke all on function public\\.get_internal_client_classifications\\(\\) from public, anon, authenticated/i);
  assert.match(sql,/revoke all on function public\\.set_internal_client_classification\\(uuid,text\\) from public, anon, authenticated/i);
  assert.doesNotMatch(sql,/alter table public\\.clients\\s+add column/i);
});
test('editor and filter are restricted and writes independent of master',()=>{
  assert.match(js,/INTERNAL = new Set\\(\\['admin','staff'\\]\\)/);
  assert.match(js,/get_internal_client_classifications/);
  assert.match(js,/set_internal_client_classification/);
  assert.match(js,/if\\(!internal\\(\\) \\|\\| !loaded \\|\\| !selectionId/);
  assert.match(js,/if\\(!enabled\\) \\{/);
  assert.match(js,/classifications\\.clear\\(\\)/);
  assert.match(js,/clientClassificationFilter/);
  assert.match(js,/clientClassificationSelect/);
});
test('only private UI scripts included, exports unchanged',()=>{
  assert.match(html,/client-classification\\.js\\?v=/);
  assert.match(html,/client-classification\\.css\\?v=/);
  assert.doesNotMatch(fs.readFileSync('client-report-export.js','utf8'),/client_relationship_classifications/);
  assert.doesNotMatch(fs.readFileSync('history-pdf-report.js','utf8'),/client_relationship_classifications/);
});
