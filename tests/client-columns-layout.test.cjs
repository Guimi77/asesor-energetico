'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const master=fs.readFileSync(path.join(root,'master-v2.js'),'utf8');
const integration=fs.readFileSync(path.join(root,'client-archive-integrated.js'),'utf8');
const work=fs.readFileSync(path.join(root,'supply-work-ui.js'),'utf8');
const css=fs.readFileSync(path.join(root,'client-columns.css'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');

test('client list columns exist and remain attached to their own supply',()=>{
  assert.match(master,/class="client-column-headings"/);
  assert.match(master,/Nombres y suministro.*Datos.*Gestiones en proceso.*Acciones/);
  assert.match(master,/class="holder-data-column"/);
  assert.match(master,/class="holder-work-column"/);
  assert.match(master,/class="supply-work-column"/);
  assert.match(master,/class="supply-action-column"/);
  assert.match(master,/workDetails\?\.get\(supply\.supplyId\)/);
  assert.match(master,/Number\(Boolean\(bActive\)\) - Number\(Boolean\(aActive\)\)/);
  assert.match(master,/holder\.bankAccount/);
  assert.doesNotMatch(master,/esc\(maskedBankAccount\(holder\.bankAccount\)\)/);
  assert.match(master,/const holderContactBits = internal \?/);
});

test('action dropdown delegates to existing verified buttons, without implementing unsafe deletes',()=>{
  assert.match(integration,/function integrateClientActionMenus/);
  for(const name of ['Editar titular','Editar suministro','Nueva gestión','Archivar suministro','Eliminar suministro'])
    assert.ok(integration.includes(name),name);
  assert.match(integration,/integrated-supply-purge/);
  const menuSource=integration.slice(integration.indexOf('function integrateClientActionMenus()'),integration.indexOf('function integrateArchiveButtons()'));
  assert.ok(menuSource.includes("document.querySelectorAll('#companyGrid .holder-supply-row[data-cups]').forEach"));
  assert.ok(!menuSource.includes("$('#companyGrid .holder-supply-row[data-cups]').forEach"));
  assert.ok(integration.includes('const buttons = row.querySelectorAll(selector);'));
  assert.ok(!integration.includes('$document'), 'avoid accidental replacement of the legacy selector alias');
  assert.ok(integration.includes("const options=list.querySelectorAll('button');"));

  assert.match(integration,/integrated-supply-archive/);
  assert.match(integration,/holderEdit\.click\(\)/);
  assert.ok(integration.includes('edit.parentElement.insertBefore(actions, edit);'),'nested action buttons must not throw NotFoundError');
  assert.ok(!integration.includes('row.insertBefore(actions, edit);'));
  assert.match(integration,/integratePurgeButtons\(\);\s*integrateClientActionMenus\(\)/);
  assert.match(master,/\.client-actions-menu/);
  assert.doesNotMatch(integration,/delete\(\)\.eq\('supply_id'/);
});

test('finished work disappears from active view while remaining in database for audit',()=>{
  assert.match(work,/state\.items\.filter\(item=>item\.supply_id===state\.selectedId && item\.status==='active'\)/);
  assert.match(work,/gestiones en proceso para este suministro/);
  assert.match(work,/conservan su registro de auditoría/);
  assert.doesNotMatch(work,/from\('supply_work_items'\)\.delete/);
});

test('fixed topbar and client columns have mobile layout and cache-busted assets',()=>{
  assert.match(css,/\.app-shell > \.topbar\{\s*position:sticky!important;\s*top:0/);
  assert.match(css,/@media\(max-width:900px\)/);
  assert.match(css,/\.app-shell > \.topbar\{\s*top:50px/);
  assert.match(css,/@media\(max-width:760px\)/);
  assert.match(css,/\.client-actions-menu/);
  assert.match(html,/client-columns\.css\?v=/);
  assert.match(html,/master-v2\.js\?v=/);
});
