'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('FEE fields stay in internal supply editor, with six periods per unit', () => {
  const html = read('index.html');
  assert.match(html, /id="supplyFeeSection"[^>]+hidden/);
  assert.ok(html.indexOf('id="supplyFeeSection"') > html.indexOf('id="supplyMaxContractablePower"'));
  for (const kind of ['energy', 'power']) {
    for (let p = 1; p <= 6; p++) {
      assert.ok(html.includes('data-fee-kind="' + kind + '" data-fee-period="P' + p + '"'));
    }
  }
  assert.match(html, /supply-commercial-fee\.js/);
});

test('commercial FEE is isolated from common supply model and requires loaded internal role', () => {
  const master = read('master-v2.js');
  const fee = read('supply-commercial-fee.js');
  assert.match(master, /IBTSupplyCommercialFee\?\.load\(supply\.supplyId\)/);
  assert.match(master, /IBTSupplyCommercialFee\.saveIfChanged\(existingBefore\.supplyId\)/);
  assert.match(fee, /\['admin', 'staff'\]/);
  assert.match(fee, /if \(!id \|\| id !== supplyId \|\| !loaded\)/);
  assert.doesNotMatch(master, /energy_fee_eur_kwh|power_fee_eur_kw_day/);
});

test('commercial FEE is accessible only through checked RPCs, never direct Data API', () => {
  const sql = read('supabase/migrations/20261204123000_private_supply_commercial_fee_versions.sql');
  assert.match(sql, /create table if not exists private\.supply_commercial_fee_versions/);
  assert.match(sql, /revoke all on private\.supply_commercial_fee_versions from public, anon, authenticated/);
  assert.match(sql, /private\.is_internal_user\(\)/);
  assert.match(sql, /create table if not exists private\.supply_commercial_fee_audit/);
  assert.match(sql, /create or replace function public\.get_internal_supply_commercial_fee/);
  assert.match(sql, /create or replace function public\.set_internal_supply_commercial_fee/);
  assert.doesNotMatch(sql, /grant select on private\.supply_commercial_fee_versions/);
});

test('2.0TD exposes P3 energy FEE but only P1/P2 power FEE', () => {
  const script = read('supply-commercial-fee.js');
  assert.match(script, /input\.dataset\.feeKind === 'energy' \? 3 : 2/);
  assert.match(script, /input\.dataset\.feePeriod\.slice\(1\)/);
  assert.match(script, /if \(label\) label\.hidden = Number\(input\.dataset\.feePeriod\.slice\(1\)\) > count/);
});

test('FEE editor keeps only the two fee grids, with no validity date or redundant explanation', () => {
  const html = read('index.html');
  const js = read('supply-commercial-fee.js');
  const feeStart = html.indexOf('id="supplyFeeSection"');
  const feeEnd = html.indexOf('id="supplyFeeStatus"', feeStart);
  const section = html.slice(feeStart, feeEnd);
  assert.ok(feeStart >= 0 && feeEnd > feeStart);
  assert.doesNotMatch(section, /FEE comercial · Uso interno|Visible únicamente|Vigente desde|supplyFeeDate/);
  assert.match(section, /FEE energía/);
  assert.match(section, /FEE potencia/);
  assert.doesNotMatch(js, /supplyFeeDate/);
  assert.match(js, /p_effective_from:dateToday\(\)/);
});
