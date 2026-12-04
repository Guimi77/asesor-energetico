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
  assert.match(html,/class="client-column-headings"/);
  assert.doesNotMatch(master,/class="client-column-headings"/);
  assert.match(html,/Nombres y suministro.*Datos.*Gestiones en proceso.*Acciones/);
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
  assert.match(integration,/\.client-actions-menu/);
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

test('search and centered column labels share one sticky container below the application header',()=>{
  const sticky=fs.readFileSync(path.join(root,'client-sticky-layout.js'),'utf8');
  assert.match(html,/class="client-fixed-controls"/);
  assert.ok(html.indexOf('class="client-filter-card"') < html.indexOf('class="client-column-headings"')
    || html.indexOf('class="card client-filter-card"') < html.indexOf('class="client-column-headings"'));
  assert.match(css,/\.client-fixed-controls\{[\s\S]*?position:sticky!important/);
  assert.match(css,/top:var\(--ibt-client-controls-top, 120px\)!important/);
  assert.match(css,/\.client-fixed-controls \.client-column-headings > span\{[\s\S]*?text-align:center!important/);
  assert.match(css,/grid-template-columns:minmax\(0,42fr\) minmax\(0,23fr\) minmax\(0,26fr\) minmax\(112px,9fr\)/);
  assert.match(sticky,/getBoundingClientRect\(\)\.height/);
  assert.match(sticky,/ResizeObserver/);
  assert.match(sticky,/fixedTop\+height\+2/);
  assert.match(html,/client-sticky-layout\.js\?v=/);
  assert.match(css,/body #clientesView \.client-toolbar-sticky\{[\s\S]*?position:static!important/);
});
test('action menus can open above and scroll inside viewport without clipping',()=>{
  assert.match(integration,/function placeClientActionMenu\(menu\)/);
  assert.match(integration,/const placeAbove = below < Math\.min\(290, naturalHeight\) && above > below/);
  assert.match(integration,/list\.style\.setProperty\('top'/);
  assert.match(integration,/list\.style\.setProperty\('max-height'/);
  assert.match(css,/\.client-actions-options\{[\s\S]*?position:fixed/);
  assert.match(css,/overflow-y:auto/);
  assert.match(integration,/window\.addEventListener\('scroll', closeClientActionMenu/);
});
test('sync counters are hidden without suppressing actual loading errors; filter uses app font',()=>{
  assert.match(css,/#masterStatus:not\(\[data-remote-status="error"\]\)/);
  assert.match(css,/#masterStatus\[data-remote-status="error"\]/);
  assert.match(html,/class="card client-filter-card"/);
  assert.match(css,/\.client-filter-card #clientSearch\{[\s\S]*?font-family:inherit!important/);
  assert.match(css,/\.client-filter-card \.section-head h2\{[\s\S]*?font-family:inherit!important/);
});

test('all four column track widths align and remain separated by subtle lines',()=>{
  assert.match(css,/\.client-fixed-controls \.client-column-headings,[\s\S]*?\.holder-folder > summary,[\s\S]*?\.holder-supply-row\{/);
  assert.match(css,/grid-template-columns:minmax\(0,42fr\) minmax\(0,23fr\) minmax\(0,26fr\) minmax\(112px,9fr\)!important/);
  assert.match(css,/border-left:1px solid #cadeda/);
  assert.match(css,/\.holder-contact-line\{[\s\S]*?width:max-content/);
  assert.match(css,/\.supply-work-column\{[\s\S]*?justify-content:center/);
  assert.match(css,/\.client-column-headings > span:first-child\{[\s\S]*?text-align:left!important/);
});
test('clicking the requested modules invokes exact source-specific existing workflows',()=>{
  assert.match(master,/class="client-group-profile-link"/);
  assert.match(master,/class="holder-profile-link"/);
  assert.match(master,/class="holder-data-link"/);
  assert.match(master,/class="supply-name-link"/);
  assert.match(master,/class="supply-work-owner supply-process-link"/);
  assert.match(master,/data-work-id="\$\{esc\(firstWork\?\.id \|\| ''\)\}"/);
  assert.match(master,/window\.IBTSupplyWork\?\.open\?\.\(button\.dataset\.workSupplyId,button\.dataset\.workCups,button\.dataset\.workId\)/);
  assert.match(master,/grid\.querySelectorAll\('\.supply-name-link'\)/);
  assert.match(master,/void openSupplyHistory\(row\)/);
  assert.match(master,/grid\\.querySelectorAll\\('\\.holder-data-link'\\)/);
  assert.match(master,/openHolderProfileFromRow\\(button\\.closest\\('\\.holder-folder'\\)\\)/);
  assert.match(master,/grid\\.querySelectorAll\\('\\.supply-data-link'\\)/);
  assert.match(master,/editSupply\\(button\\.dataset\\.cups\\)/);
  assert.match(master,/existing\.click\(\)/);
  assert.match(master,/grid\.querySelectorAll\('\.client-group-profile-link'\)/);
  assert.match(master,/onChoose\(rows\[0\]\.node\)/);
  assert.doesNotMatch(master,/row\.addEventListener\('click', \(event\) => \{\s*if \(event\.target\.closest/);
  assert.match(master,/<button class="holder-profile-link"[^>]+><strong>\$\{esc\(holderLabel\)\}<\/strong>/);
});
