'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const html = fs.readFileSync(path.join(__dirname,'..','revisar-copia-local.html'),'utf8');
const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const master = 'ibt-energy-master-v1', archive = 'ibt-energy-master-legacy-archive-v1', audit = 'ibt-energy-master-audit-v1';
function run(values, denied = false) {
  const calls = [], elements = new Map(), actions = new Map();
  const document = {getElementById(id) {
    if (!elements.has(id)) elements.set(id,{textContent:'',hidden:true,addEventListener(type,fn){ actions.set(id+type,fn); }});
    return elements.get(id);
  }};
  const localStorage = Object.freeze({getItem(key) {
    calls.push(key);
    if (denied) throw Error('denied');
    return values[key] ?? null;
  }});
  vm.runInNewContext(code,{document,window:{localStorage}});
  assert.deepEqual(calls,[], 'no read on load');
  actions.get('checkclick')();
  assert.deepEqual(calls,[master,archive,audit], 'only the approved keys');
  assert.equal(elements.get('results').hidden,false);
  const output = Object.fromEntries([...elements].map(([key,node])=>[key,node.textContent]));
  return output;
}
test('local-only review displays counts, not content, without requesting network', () => {
  const out = run({[master]:'[{"holder":"TEST-SENSITIVE-MARKER"}, {}]',[archive]:'[]',[audit]:'[{}]'});
  assert.equal(out.master,'2');
  assert.equal(out.archive,'0');
  assert.equal(out.audit,'1');
  assert.doesNotMatch(JSON.stringify(out),/TEST-SENSITIVE-MARKER/);
  assert.match(out.status,/cotejarla/);
  assert.match(html,/default-src 'none';/);
  assert.match(html,/connect-src https:\/\/rxvowuswudutuaajkcky\.supabase\.co;/);
  assert.ok(html.includes("'sha256-"+createHash('sha256').update(code).digest('base64')+"'"));
  assert.equal([...html.matchAll(/<script\b/g)].length,2);
  const external = fs.readFileSync(path.join(__dirname,'..','revisar-maestro-central.js'));
  const hash = 'sha256-'+createHash('sha256').update(external).digest('base64');
  assert.ok(html.includes('integrity="'+hash+'"') && html.includes("'"+hash+"'"));
  assert.doesNotMatch(code,/\.setItem\(|\.removeItem\(|\.clear\(|\bfetch\(|\bsendBeacon\(/);
});
test('distinguishes no copy, unexpected data format, and inaccessible storage',()=>{
  let out = run({});
  assert.equal(out.master,'No encontrada');
  assert.match(out.status,/No se han encontrado/);
  out = run({[master]:'invalid', [archive]:'{}'});
  assert.equal(out.master,'Formato no reconocido');
  assert.equal(out.archive,'Formato no reconocido');
  assert.match(out.status,/incompleta/);
  out = run({},true);
  assert.equal(out.master,'Lectura no disponible');
  assert.match(out.status,/incompleta/);
});
