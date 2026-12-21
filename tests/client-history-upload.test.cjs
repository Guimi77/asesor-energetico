'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const migration=fs.readFileSync(path.join(root,'supabase/migrations/20260915123000_allow_client_uploads_to_assigned_energy_history.sql'),'utf8');
const portal=fs.readFileSync(path.join(root,'client-upload-access.js'),'utf8');
const bootstrap=fs.readFileSync(path.join(root,'auth-bootstrap.js'),'utf8');
const history=fs.readFileSync(path.join(root,'xtra-history.js'),'utf8');

test('client history writer is scoped to explicitly assigned active client accounts',()=>{
  assert.match(migration,/private\.can_ingest_energy_history_cups/);
  assert.match(migration,/join public\.client_users cu on cu\.client_id = h\.client_id/);
  assert.match(migration,/cu\.user_id = auth\.uid\(\)/);
  assert.match(migration,/p\.active = true/);
  assert.match(migration,/p\.role = 'client'/);
  assert.match(migration,/private\.can_access_client\(v_client\)/);
  assert.match(migration,/cups_not_assigned_to_account/);
});

test('client upload path cannot bootstrap a new supply identity',()=>{
  const internalBranch=migration.indexOf('if private.is_internal_user() then');
  const ensureCall=migration.indexOf('private.ensure_energy_history_supply(p_payload)',internalBranch);
  const clientBranch=migration.indexOf('else',ensureCall);
  assert.ok(internalBranch>=0&&ensureCall>internalBranch&&clientBranch>ensureCall);
  const clientSection=migration.slice(clientBranch,migration.indexOf('v_result := public.ingest_xtra_energy_history_safe',clientBranch));
  assert.doesNotMatch(clientSection,/ensure_energy_history_supply/);
  assert.match(clientSection,/where left\(s\.cups_key,20\)=left\(v_cups,20\)/);
});

test('implementation-only writer and anonymous reading enrichment stay closed',()=>{
  assert.match(migration,/revoke all on function public\.upsert_xtra_energy_history_legacy\(jsonb\) from public, anon, authenticated/);
  assert.match(migration,/revoke all on function public\.enrich_xtra_invoice_reading_status\(jsonb\) from public, anon/);
});

test('client portal exposes only invoice upload in addition to RLS-scoped history',()=>{
  assert.match(portal,/data-view="facturas"/);
  assert.match(portal,/link\?\.classList\.remove\('hidden'\)/);
  assert.match(portal,/Mis facturas/);
  assert.match(portal,/Solo se guardarán datos estructurados validados de CUPS/);
  assert.doesNotMatch(portal,/data-view="clientes"/);
  assert.doesNotMatch(portal,/data-view="cups"/);
  assert.doesNotMatch(portal,/data-view="users"/);
});

test('client portal observer remains idempotent and throttled to avoid login freezes',()=>{
  assert.match(portal,/if\(copy\.textContent!==next\)copy\.textContent=next/);
  assert.match(portal,/let observerQueued=false/);
  assert.match(portal,/if\(currentRole!==['"]client['"]\|\|observerQueued\)return/);
  assert.match(portal,/requestAnimationFrame\(\(\)=>\{/);
  assert.match(portal,/observerQueued=false/);
});

test('portal control is loaded and uploads use the guarded central history RPC',()=>{
  // The client portal changed its privacy promise and therefore needs a real
  // content-addressed cache-buster, not the old hardcoded rollout tag.
  const bytes=fs.readFileSync(path.join(root,'client-upload-access.js'));
  const hash=require('node:crypto').createHash('sha1').update('blob '+bytes.length)
    .update(Buffer.from([0])).update(bytes).digest('hex').slice(0,12);
  assert.ok(bootstrap.includes('client-upload-access.js?v='+hash));
  assert.match(history,/rpc\('upsert_xtra_energy_history_v3'/);
});


test('Endesa history extractor defines an empty reactivePeriods collection before returning',()=>{
  const history=fs.readFileSync(path.join(root,'xtra-history.js'),'utf8');
  const start=history.indexOf('function extractEndesa');
  const end=history.indexOf('function extractIberdrola',start);
  const block=history.slice(start,end);
  assert.match(block,/const reactivePeriods=\[\];/);
  assert.match(block,/reactivePeriods,taxLines/);
});


test('successful history ingestion refreshes history scope and central client cache',()=>{
  const historyUi=fs.readFileSync(path.join(root,'history-ui.js'),'utf8');
  const centralSync=fs.readFileSync(path.join(root,'supabase-xtra-pilot.js'),'utf8');

  assert.match(history,/new CustomEvent\('xtra-history-updated'/);
  assert.match(history,/if\(saved>0\)window\.dispatchEvent\(new CustomEvent\('ibt-central-data-changed'/);
  assert.match(historyUi,/addEventListener\('xtra-history-updated',[\s\S]*init\(window\.ibtCurrentProfile\)/);
  assert.match(centralSync,/addEventListener\('ibt-central-data-changed',[\s\S]*lastSyncKey = ''[\s\S]*scheduleSync\(\)/);
});

test('browser cache markers force the post-save refresh code',()=>{
  const xtraBytes=fs.readFileSync(path.join(root,'xtra-history.js'));
  const xtraHash=require('node:crypto').createHash('sha1').update('blob '+xtraBytes.length).update(Buffer.from([0])).update(xtraBytes).digest('hex').slice(0,12);
  assert.ok(bootstrap.includes('xtra-history.js?v='+xtraHash));
  const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const crypto=require('node:crypto');
  const bytes=fs.readFileSync(path.join(root,'history-ui.js'));
  const hash=crypto.createHash('sha1').update('blob '+bytes.length).update(Buffer.from([0])).update(bytes).digest('hex').slice(0,12);
  assert.ok(index.includes('history-ui.js?v='+hash));
});
