'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const brand=require('../retailer-brand.js');
const root=path.join(__dirname,'..');

test('Only explicit Servicios Energéticos Avanzados variants map to ENERGIA BT',()=>{
  for(const name of [
    'Servicios Energéticos Avanzados, S.L.',
    'SERVICIOS ENERGETICOS AVANZADOS SL',
    'Servicios Energéticos Avanzados S.L.U.',
    ' Servicios Energéticos Avanzados ',
  ]){
    assert.equal(brand.commercialName(name),'ENERGIA BT',name);
  }
  for(const name of [
    'Endesa Energía S.A.U.',
    'FENIE ENERGIA',
    'Som Energia, SCCL',
    'Servicios Energéticos Avanzados del Mediterráneo S.L.',
    '',
  ]){
    assert.equal(brand.commercialName(name),name,'Other retailers must be preserved');
  }
});

test('The client master and Supabase sync share the same brand normalizer',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const master=fs.readFileSync(path.join(root,'master-v2.js'),'utf8');
  const sync=fs.readFileSync(path.join(root,'supabase-xtra-pilot.js'),'utf8');
  assert.ok(html.indexOf('retailer-brand.js?v=')<html.indexOf('master-v2.js?v='));
  assert.match(master,/IBTRetailerBrand\?\.commercialName/);
  assert.match(sync,/IBTRetailerBrand\?\.commercialName/);
});

test('Database brand mapping retains raw legal issuer and automatic manual-lock protection',()=>{
  const migration=fs.readFileSync(path.join(root,'supabase','migrations','20261204090500_energia_bt_white_label.sql'),'utf8');
  assert.match(migration,/private\.commercial_retailer_name\(v_latest\.retailer\)/);
  assert.match(migration,/v_supply\.manual_retailer is not null/);
  assert.match(migration,/i\.validation_status='valid'/);
  assert.match(migration,/i\.superseded_by is null/);
  assert.match(migration,/source_retailer/);
  assert.match(migration,/s\.current_retailer is null and s\.manual_retailer is null/);
  assert.doesNotMatch(migration,/update\s+public\.invoices\s+set/i);
});

test('Reimport of an existing validated invoice refreshes the current commercial brand',()=>{
  const sql=fs.readFileSync(path.join(root,'supabase','migrations','20261204110000_ebt_invoice_reimport_retailer.sql'),'utf8');
  assert.match(sql,/after insert or update on public\.invoices\s+for each row/i,
    'invoice detail or completeness-only updates must trigger retailer reconciliation');
  assert.doesNotMatch(sql,/after insert or update of\s+retailer/i,
    'do not restrict the trigger to unchanged invoice header fields');
  assert.match(sql,/private\.refresh_supply_retailer_from_invoice\(\)/);
  assert.match(sql,/i\.validation_status='valid'/);
  assert.match(sql,/i\.superseded_by is null/);
  assert.match(sql,/s\.manual_retailer is null/);
  assert.match(sql,/s\.current_retailer is null/);
  assert.match(sql,/private\.commercial_retailer_name\(i\.retailer\)='ENERGIA BT'/);
  assert.match(sql,/supply_retailer_ebt_reimport_reconciled/);
  assert.doesNotMatch(sql,/update\s+public\.invoices/i,'raw source must not be rewritten');
  assert.doesNotMatch(sql,/delete\s+from\s+public\.(invoices|supplies)/i);
});
