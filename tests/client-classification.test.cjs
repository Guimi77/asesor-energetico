const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const js = fs.readFileSync('client-classification.js','utf8');
const css = fs.readFileSync('client-classification.css','utf8');
const html = fs.readFileSync('index.html','utf8');
const sql = fs.readFileSync('supabase/migrations/20261211110000_private_client_relationship_classifications.sql','utf8');

test('four labels and requested colored frames',()=>{
  for(const [name,color] of [['FAMILIAR','#b91c1c'],['AMIGO','#ea580c'],['NEUTRAL','#ca8a04'],['ENEMIGO','#15803d']]){
    assert.ok(js.includes(name));
    assert.ok(css.includes('private-client-classification-'+name.toLowerCase()+'{border-color:'+color));
  }
});
test('private storage and checked RPC permissions, not public clients column',()=>{
  assert.ok(sql.includes('create table if not exists private.client_relationship_classifications'));
  assert.ok(sql.includes('enable row level security'));
  assert.ok(sql.includes('revoke all on private.client_relationship_classifications from public, anon, authenticated'));
  assert.equal(sql.split('not private.is_internal_user()').length-1,2);
  assert.ok(sql.includes('revoke all on function public.get_internal_client_classifications() from public, anon, authenticated'));
  assert.ok(sql.includes('revoke all on function public.set_internal_client_classification(uuid,text) from public, anon, authenticated'));
  assert.ok(!sql.includes('alter table public.clients add column'));
});
test('editor and filter are restricted and writes independent of master',()=>{
  assert.ok(js.includes("INTERNAL = new Set(['admin','staff'])"));
  assert.ok(js.includes('get_internal_client_classifications'));
  assert.ok(js.includes('set_internal_client_classification'));
  assert.ok(js.includes('if(!internal() || !loaded || !selectionId'));
  assert.ok(js.includes('if(!enabled) {'));
  assert.ok(js.includes('classifications.clear()'));
  assert.ok(js.includes('clientClassificationFilter'));
  assert.ok(js.includes('clientClassificationSelect'));
});
test('only private UI scripts included, exports unchanged',()=>{
  assert.ok(html.includes('client-classification.js?v='));
  assert.ok(html.includes('client-classification.css?v='));
  assert.ok(!fs.readFileSync('client-report-export.js','utf8').includes('client_relationship_classifications'));
  assert.ok(!fs.readFileSync('history-pdf-report.js','utf8').includes('client_relationship_classifications'));
});
