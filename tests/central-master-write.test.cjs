'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const master = fs.readFileSync(path.join(root, 'master-v2.js'), 'utf8');
const pilot = fs.readFileSync(path.join(root, 'supabase-xtra-pilot.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const bootstrap = fs.readFileSync(path.join(root, 'auth-bootstrap.js'), 'utf8');
const integratedUi = fs.readFileSync(path.join(root, 'client-archive-integrated.js'), 'utf8');
const migration = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20260925094000_central_master_writes.sql'),
  'utf8'
);
const clientTypeMigration = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261001071500_persist_client_type.sql'),
  'utf8'
);
const cupsIdentityMigration = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261001104000_canonical_cups_identity.sql'),
  'utf8'
);

test('manual master saves reach Supabase before mutating the local cache', () => {
  const start = master.indexOf("$('#clientForm').onsubmit");
  assert.ok(start >= 0, 'client form submit handler must exist');

  const segment = master.slice(start, master.indexOf("const masterInput = $('#masterInput')", start));
  const centralCall = segment.indexOf('await persistCentralSupply');
  const centralGuard = segment.indexOf('if (!centralSave.ok)');
  const localSplice = segment.indexOf('supplies.splice');
  const localInsert = segment.indexOf('upsertSupply(data');

  assert.ok(centralCall >= 0, 'manual save must call the central writer');
  assert.ok(centralGuard > centralCall, 'central write failure must be checked');
  assert.ok(localSplice > centralGuard || localInsert > centralGuard, 'local mutation must happen only after central success');
  assert.match(segment, /Guardando en la base central/);
  assert.match(segment, /ibt-central-data-changed/);
});

test('workbook import persists each row centrally in fill-only mode before caching it', () => {
  const start = master.indexOf('masterInput.onchange');
  assert.ok(start >= 0, 'master import handler must exist');
  const segment = master.slice(start, master.indexOf("$('#cupsSearch').oninput", start));

  const centralCall = segment.indexOf("persistCentralSupply(supply, { mode: 'fill_only' })");
  const localCall = segment.indexOf('upsertSupply(supply');

  assert.ok(centralCall >= 0, 'import must call the central writer');
  assert.ok(localCall > centralCall, 'import must not mutate local cache before central persistence');
  assert.match(segment, /Maestro importado en Supabase/);
});

test('central writer is internal-only and uses the dedicated RPC', () => {
  assert.ok(master.includes("['admin', 'staff'].includes(role)"));
  assert.ok(master.includes("supabase.rpc('save_master_supply_v2'"));
  assert.ok(master.includes("client_type: norm(supply.type || supply.clientType) || null"));
  assert.ok(master.includes('centralWriteMessage'));
  assert.ok(!master.includes('Cambios guardados localmente; los alias centrales quedan pendientes'));
});

test('group clients never inherit a holder tax id as the client tax id', () => {
  assert.ok(master.includes("const sameLegalIdentity = key(supply.client) === key(supply.holder || supply.company);"));
  assert.ok(master.includes("supply.clientTaxId || (sameLegalIdentity ? (supply.holderTaxId || '') : '')"));
  assert.ok(!master.includes("supply.clientTaxId || supply.holderTaxId || ''"));
});

test('a centrally accepted import may repair stale local ownership before the next reload', () => {
  assert.ok(master.includes("upsertSupply(supply, { allowMove: true, fillOnly: true, preserveIdentity: false })"));
});

test('central sync treats Supabase membership as authoritative only when no legacy row is pending', () => {
  assert.ok(pilot.includes("if (!legacyPending && typeof master.replaceActiveFromCentral === 'function')"));
  assert.ok(pilot.includes('master.replaceActiveFromCentral(centralRows)'));
  assert.ok(pilot.includes("cacheAligned: !legacyPending && typeof master.replaceActiveFromCentral === 'function'"));
  assert.ok(pilot.includes('master.add(row, {'));
  assert.ok(pilot.includes('fillOnly: false'));
  assert.ok(pilot.includes('preserveIdentity: false'));
});

test('database write RPC is additive, canonical and ambiguity-safe', () => {
  assert.match(migration, /create or replace function public\.save_master_supply\(p_payload jsonb\)/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /private\.is_internal_user\(\)/);
  assert.match(migration, /left\(v_cups, 20\)/);
  assert.match(migration, /v_mode not in \('manual', 'fill_only'\)/);
  assert.match(migration, /duplicate_cups/);
  assert.match(migration, /owner_conflict/);
  assert.match(migration, /holder_belongs_to_other_client/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /insert into public\.audit_log/);
  assert.doesNotMatch(migration, /delete\s+from\s+public\./i);
  assert.doesNotMatch(migration, /set\s+status\s*=\s*'archived'/i);
});

test('fill-only owner conflicts are rejected before any new hierarchy can be inserted', () => {
  const guard = migration.indexOf("if v_existing.id is not null and v_mode = 'fill_only' then");
  const conflict = migration.indexOf("return jsonb_build_object('ok', false, 'reason', 'owner_conflict')", guard);
  const firstClientInsert = migration.indexOf('insert into public.clients', guard);
  const firstHolderInsert = migration.indexOf('insert into public.holders', guard);

  assert.ok(guard >= 0);
  assert.ok(conflict > guard);
  assert.ok(firstClientInsert > conflict);
  assert.ok(firstHolderInsert > conflict);
});

test('central cache alignment preserves a local archive before pruning', () => {
  assert.ok(master.includes('function replaceActiveFromCentral(rows = [])'));
  assert.ok(master.includes("archiveReason: 'central_cache_alignment'"));
  assert.ok(master.includes("localStorage.setItem(LEGACY_ARCHIVE_STORAGE"));
  assert.ok(master.includes("return { ok: false, reason: 'legacy_archive_failed', error }"));
  assert.ok(master.includes('mergeSupply(existing, raw, { fillOnly: false, preserveIdentity: false, authoritative: true })'));
});

test('browser cache markers force the central-authoritative code', () => {
  // Validate current Git blob, not an obsolete hardcoded cache token.
  const crypto = require('node:crypto');
  const integratedBytes = Buffer.from(integratedUi);
  const integratedHash = crypto.createHash('sha1').update('blob ' + integratedBytes.length + '\0').update(integratedBytes).digest('hex').slice(0, 12);
  assert.ok(index.includes('client-archive-integrated.js?v=' + integratedHash));
  const masterBytes = Buffer.from(master);
  const masterHash = crypto.createHash('sha1').update('blob ' + masterBytes.length + '\0').update(masterBytes).digest('hex').slice(0, 12);
  assert.ok(index.includes('master-v2.js?v=' + masterHash));
  const bytes = fs.readFileSync(path.join(root, 'auth-bootstrap.js'));
  const expected = crypto.createHash('sha1').update('blob ' + bytes.length).update(Buffer.from([0])).update(bytes).digest('hex').slice(0, 12);
  assert.ok(index.includes('auth-bootstrap.js?v=' + expected));
  const pilotBytes = Buffer.from(pilot);
  const pilotHash = crypto.createHash('sha1').update('blob ' + pilotBytes.length + '\0').update(pilotBytes).digest('hex').slice(0, 12);
  assert.ok(bootstrap.includes('supabase-xtra-pilot.js?v=' + pilotHash));
});


test('business group type is persisted instead of inferred from holder count', () => {
  assert.match(clientTypeMigration, /add column if not exists client_type text/);
  assert.match(clientTypeMigration, /create or replace function public\.save_master_supply_v2\(p_payload jsonb\)/i);
  assert.match(clientTypeMigration, /v_type not in \('PARTICULAR','EMPRESA','GRUPO','PENDIENTE'\)/);
  assert.match(clientTypeMigration, /v_result := public\.save_master_supply\(p_payload\)/);
  assert.match(clientTypeMigration, /'client_type_updated'/);
  assert.match(pilot, /select\('id,name,tax_id,status,client_type'\)/);
  assert.match(pilot, /const explicit = norm\(client\?\.client_type\)\.toUpperCase\(\)/);
  assert.doesNotMatch(pilot, /holderCount > 1/);
});

test('group creation keeps a dedicated add-holder path in the existing master form', () => {
  assert.match(master, /data-client-type="\$\{esc\(type\)\}"/);
  assert.match(master, /data-new-holder="1"/);
  assert.match(master, /\+ Nuevo titular \/ suministro/);
  assert.match(master, /openForm\(button\.dataset\.client, '', button\.dataset\.newHolder === '1'\)/);
  assert.match(master, /blankHolder \? '' : \(holder \|\| existing\.holder/);
});


test('business groups keep their top-level heading even when they have no alias', () => {
  assert.match(integratedUi, /isBusinessGroup = String\(card\.dataset\.clientType \|\| ''\)\.toUpperCase\(\) === 'GRUPO'/);
  assert.match(integratedUi, /const keepTopHeading = hasAlias \|\| isBusinessGroup/);
  assert.match(integratedUi, /business-group-client/);
  assert.match(integratedUi, /\+ Nuevo titular \/ suministro/);
  assert.match(integratedUi, /Añadir un nuevo titular y su primer suministro al grupo empresarial/);
});


test('CUPS identity ignores the optional trailing extension everywhere', () => {
  assert.match(master, /normalized\.slice\(0, 20\)/);
  assert.match(pilot, /compact\.slice\(0, 20\)/);
  assert.match(migration, /v_cups_key := left\(v_cups, 20\)/);
  assert.match(migration, /where left\(cups_key, 20\) = v_original_key/);
  assert.match(cupsIdentityMigration, /create or replace function public\.canonical_cups_identity\(p_cups text\)/i);
  assert.match(cupsIdentityMigration, /then left\(value,20\)/);
  assert.match(cupsIdentityMigration, /optional trailing CUPS extension characters such as 0F never differentiate supplies/i);
  assert.match(cupsIdentityMigration, /create unique index if not exists supplies_canonical_cups_identity_unique/i);
  assert.match(cupsIdentityMigration, /canonical_cups_identity_conflict/);
});

test('manual retailer is audited and cannot be overwritten by later invoices or imports', () => {
  const sql = fs.readFileSync(path.join(root,'supabase','migrations','20261117110000_manual_supply_retailer.sql'),'utf8');
  assert.match(sql,/add column if not exists manual_retailer text/);
  assert.match(sql,/create trigger trg_supplies_manual_retailer/i);
  assert.match(sql,/new\.current_retailer := new\.manual_retailer;/);
  assert.match(sql,/private\.is_internal_user\(\)/);
  assert.match(sql,/set_supply_retailer_manual\(p_cups text, p_retailer text\)/);
  assert.match(sql,/supply_retailer_fixed_manually/);
  assert.match(master,/supabase\.rpc\('set_supply_retailer_manual'/);
  assert.match(master,/if \(manualError \|\| !manualResult\?\.ok\)/);
  assert.match(pilot,/manualRetailer: supply\.manual_retailer \|\| ''/);
});

test('manual retailer can be explicitly cleared without hiding or changing past invoices', () => {
  const sql = fs.readFileSync(
    path.join(root,'supabase','migrations','20261203162000_clear_manual_retailer_resume_invoice.sql'),'utf8'
  );
  assert.match(master,/const releaseRetailer = Boolean\(existingBefore && !requestedRetailer/);
  assert.match(master,/supabase\.rpc\('clear_supply_retailer_manual'/);
  assert.match(master,/if \(releaseError \|\| !releaseResult\?\.ok\)/);
  assert.doesNotMatch(master,/La comercializadora fijada manualmente no puede quedar vacía/);
  assert.match(sql,/function public\.clear_supply_retailer_manual\(p_cups text\)/i);
  assert.match(sql,/v_user is null or not private\.is_internal_user\(\)/);
  assert.match(sql,/set manual_retailer=null, current_retailer=null/);
  assert.match(sql,/supply_retailer_auto_restored/);
  assert.match(sql,/current_setting\('ibt\.allow_manual_retailer_clear', true\)/);
  assert.match(sql,/grant execute on function public\.clear_supply_retailer_manual\(text\) to authenticated/);
  assert.match(sql,/revoke all on function public\.clear_supply_retailer_manual\(text\) from public, anon/);
  assert.doesNotMatch(sql,/delete\s+from\s+public\.(invoices|supplies)/i);
});

test('new validated non-superseded invoices may refresh automatic retailer without rewriting history', () => {
  const sql = fs.readFileSync(
    path.join(root,'supabase','migrations','20261203162000_clear_manual_retailer_resume_invoice.sql'),'utf8'
  );
  assert.match(sql,/after insert or update of retailer, validation_status, billing_end, issue_date, superseded_by/i);
  assert.match(sql,/i\.validation_status='valid'/);
  assert.match(sql,/i\.superseded_by is null/);
  assert.match(sql,/i\.billing_end is not null/);
  assert.match(sql,/order by i\.billing_end desc/);
  assert.match(sql,/v_supply\.manual_retailer is not null/);
  assert.match(sql,/where id=v_supply\.id and manual_retailer is null/);
  assert.match(sql,/supply_retailer_from_validated_invoice/);
  assert.doesNotMatch(sql,/update public\.invoices\s+set/i);
});

test('linking an existing holder to a group is guarded, audited and keeps supply identity', () => {
  const sql = fs.readFileSync(path.join(root,'supabase','migrations','20261118104500_link_existing_holder_to_group.sql'),'utf8');
  assert.match(sql,/function public\.link_existing_holder_to_group/i);
  assert.match(sql,/private\.is_internal_user\(\)/);
  assert.match(sql,/v_holder\.client_id is distinct from p_expected_client_id/);
  assert.match(sql,/client_type = 'GRUPO'/);
  assert.match(sql,/holder_already_exists_in_group/);
  assert.match(sql,/update public\.holders[\s\S]+set client_id = v_target\.id/);
  assert.doesNotMatch(sql,/update public\.(supplies|invoices)/);
  assert.match(sql,/holder_linked_to_group/);
  assert.match(master,/rpc\('link_existing_holder_to_group'/);
  assert.match(master,/p_expected_client_id: supply\.clientId/);
  assert.match(master,/await window\.CentralSupabaseMaster\?\.reload\?\.\(\)/);
});


test('commercial supply grouping never moves a legal holder or rewrites a historical invoice',()=>{
  const sql=fs.readFileSync(path.join(root,'supabase','migrations','20261118113000_supply_portfolios.sql'),'utf8');
  assert.match(sql,/create table if not exists private\.supply_portfolios/);
  assert.match(sql,/create table if not exists private\.supply_portfolio_members/);
  assert.match(sql,/count\(distinct h\.id\)>1/);
  assert.match(sql,/insert into private\.supply_portfolio_members/);
  assert.match(sql,/private\.is_internal_user\(\)/);
  assert.match(sql,/get_internal_supply_portfolios/);
  assert.match(sql,/set_internal_supply_portfolio\(/);
  assert.match(sql,/supply_portfolio_assigned/);
  assert.doesNotMatch(sql,/update public\.(holders|clients|invoices|supplies)/);
  assert.match(master,/async function saveCommercialPortfolio\(\)/);
  assert.match(master,/p_supply_id:supply\.supplyId/);
  assert.match(master,/await saveCommercialPortfolio\(\)/);
  assert.match(master,/const client = existingSupply \? existingSupply\.client/);
  assert.match(pilot,/portfolioId: portfolioMemberships\[supply\.id\] \|\| ''/);
});

test('client alias is an inline label, never a supply portfolio or grouping identity',()=>{
  assert.match(master,/const groupKey = portfolioId \? 'PORTFOLIO\|' \+ portfolioId : 'CLIENT\|' \+ legalKey/);
  assert.match(master,/const holderLabel = internal && portfolioId && holder\.clientAlias/);
  assert.match(master,/internal && alias && !portfolioId/);
  assert.match(master,/holder\.name \+ ' \(' \+ alias \+ '\)'/);
  assert.match(master,/name: portfolioId \? \(alias \|\| supply\.portfolioName \|\| supply\.client\) : supply\.client/);
  assert.match(master,/internal && portfolioId && alias && !multiClient/);
  assert.doesNotMatch(master,/ALIAS\|/);
});

test('legal client alias appears next to its holder inside a commercial portfolio', () => {
  assert.match(master,/clientAlias: supply\.clientAlias \|\| ''/);
  assert.match(master,/const holderLabel = internal && portfolioId && holder\.clientAlias/);
  assert.match(master,/holder\.name \+ ' \(' \+ holder\.clientAlias \+ '\)'/);
  assert.match(master,/alias: supply\.clientAlias \|\| ''/);
  assert.match(master,/member\.name \+ \(internal && member\.alias/);
  assert.match(master,/internal && alias && !portfolioId/);
});

test('complete business groups can be expanded or collapsed without changing supply data',()=>{
  const theme = fs.readFileSync(path.join(root,'styles.css'),'utf8');
  assert.match(master,/const collapsedClientGroups = new Set\(\)/);
  assert.match(master,/const collapsible = isBusinessGroup \|\| multiClient/);
  assert.match(master,/const groupIdentity = portfolioId/);
  assert.match(master,/class="client-group-toggle"/);
  assert.match(master,/aria-expanded="/);
  assert.match(master,/class="client-group-contents"/);
  assert.match(master,/content\.hidden = nextCollapsed/);
  assert.match(master,/collapsedClientGroups\.add\(groupKey\)/);
  assert.match(master,/collapsedClientGroups\.delete\(groupKey\)/);
  assert.match(theme,/\.client-group-contents\[hidden\]\{display:none!important\}/);
  assert.doesNotMatch(master,/localStorage\.setItem\([^)]*collapsedClientGroups/);
});

test('group disclosure is a tiny triangle beside the title, not a separate action button',()=>{
  assert.match(master,/class="client-group-heading"/);
  assert.match(master,/\$\{toggle\}<h3><button class="client-group-profile-link"[^>]+>\$\{esc\(name\)\}<\/button><\/h3>/);
  assert.match(master,/class="client-group-toggle-chevron"/);
  assert.doesNotMatch(master,/client-group-toggle-label/);
  assert.match(master,/content\.hidden = nextCollapsed/);
  const css=fs.readFileSync(path.join(root,'styles.css'),'utf8');
  const theme=fs.readFileSync(path.join(root,'bt-action-theme.css'),'utf8');
  assert.match(css,/\.client-group-heading\{display:flex;align-items:center/);
  assert.match(theme,/body button\.client-group-toggle/);
  assert.match(theme,/background: transparent !important/);
  assert.match(theme,/body button\.client-group-toggle:focus-visible/);
});


test('browser Back and Forward restore the previous Asesor section without leaving the app', () => {
  const vm = require('node:vm');
  const start = master.indexOf('  const sectionUrl = (name) => {');
  const end = master.indexOf('  function pick(row, names) {', start);
  assert.ok(start >= 0 && end > start, 'section navigation controller must exist');
  const code = master.slice(start, end);
  const handlers = {};
  const names = ['facturas', 'clientes', 'historico'];
  const classes = (initial = []) => {
    const set = new Set(initial);
    return {
      contains: (name) => set.has(name),
      add: (name) => set.add(name),
      remove: (name) => set.delete(name),
      toggle: (name, enabled) => {
        if (enabled === undefined ? !set.has(name) : enabled) set.add(name);
        else set.delete(name);
      },
    };
  };
  const links = Object.fromEntries(names.map((name, i) => {
    const listeners = {};
    return [name, {
      dataset: { view: name },
      classList: classes(i === 0 ? ['active'] : []),
      getAttribute: () => null,
      addEventListener: (event, fn) => { listeners[event] = fn; },
      click: () => listeners.click?.(),
    }];
  }));
  const views = Object.fromEntries(names.map(name => [name + 'View', {
    classList: classes(name === 'facturas' ? [] : ['hidden']),
  }]));
  const labels = Object.fromEntries(['pageTitle', 'pageSubtitle', 'pageEyebrow'].map(id => [id, { textContent: '' }]));
  const document = {
    querySelector(selector) {
      if (selector === '.sidebar [data-view].active') return names.map(name => links[name]).find(link => link.classList.contains('active')) || null;
      const matched = selector.match(/\.sidebar \[data-view="([^"]+)"\]/);
      if (matched) return links[matched[1]] || null;
      if (selector.startsWith('#')) return views[selector.slice(1)] || labels[selector.slice(1)] || null;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.sidebar [data-view]' || selector === '.sidebar nav a') return names.map(name => links[name]);
      if (selector === '.app-view') return Object.values(views);
      return [];
    },
  };
  const location = { href: 'https://example.invalid/asesor-energetico/?origin=test' };
  const entries = [{ url: location.href, state: null }];
  let index = 0;
  const history = {
    state: null,
    replaceState(state, unused, relativeUrl) {
      const url = new URL(relativeUrl, location.href).href;
      entries[index] = { url, state };
      location.href = url;
      this.state = state;
    },
    pushState(state, unused, relativeUrl) {
      const url = new URL(relativeUrl, location.href).href;
      entries.splice(index + 1);
      entries.push({ url, state });
      index += 1;
      location.href = url;
      this.state = state;
    },
    go(delta) {
      index += delta;
      assert.ok(index >= 0 && index < entries.length, 'navigation must stay inside the app history');
      location.href = entries[index].url;
      this.state = entries[index].state;
      handlers.popstate({ state: this.state });
    },
  };
  const window = {
    location,
    addEventListener(event, handler) { handlers[event] = handler; },
  };
  vm.runInNewContext(code, {
    window, document, history, URL,
    $: selector => document.querySelector(selector),
    views: {
      facturas: ['Facturas', 'Descripción', 'Panel'],
      clientes: ['Clientes', 'Descripción', 'Cartera'],
      historico: ['Histórico', 'Descripción', 'Memoria'],
    },
    getComputedStyle: () => ({ display: 'block' }),
  }, { filename: 'client-navigation-under-test.js' });

  links.clientes.click();
  assert.equal(entries.length, 2);
  assert.match(location.href, /ibt_view=clientes/);
  assert.match(entries[0].url, /ibt_view=facturas/);
  links.historico.click();
  assert.equal(entries.length, 3);
  assert.match(location.href, /ibt_view=historico/);
  history.go(-1);
  assert.equal(document.querySelector('.sidebar [data-view].active').dataset.view, 'clientes');
  history.go(-1);
  assert.equal(document.querySelector('.sidebar [data-view].active').dataset.view, 'facturas');
  history.go(1);
  assert.equal(document.querySelector('.sidebar [data-view].active').dataset.view, 'clientes');
  assert.equal(entries.length, 3, 'Back and Forward must not push new entries');
  assert.match(location.href, /origin=test/, 'existing URL parameters must survive navigation');
  handlers['ibt-role-changed']({ detail: { profile: { role: 'admin' } } });
  assert.equal(document.querySelector('.sidebar [data-view].active').dataset.view, 'clientes');
  assert.equal(entries.length, 3, 'session restoration must not push a new history entry');
});

test('client portal invoice ingestion remains restricted to internal users', () => {
  const sql = fs.readFileSync(
    path.join(root, 'supabase', 'migrations', '20261120131500_client_portal_readonly_ingest.sql'),
    'utf8'
  );
  assert.match(sql, /create or replace function private\.can_ingest_energy_history_cups\(p_cups text\)/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /select coalesce\(private\.is_internal_user\(\), false\)/i);
  assert.doesNotMatch(sql, /join public\.client_users\b/i);
  assert.doesNotMatch(sql, /drop table|delete from|truncate table/i);
});

test('client alias follows legal holder name, preserving alphabetical reading', () => {
  const match = master.match(/const holderLabel =[\s\S]*?return `<details class="holder-folder"/);
  assert.ok(match, 'holder display label must exist');
  const label = match[0];
  assert.ok(label.includes("? holder.name + ' (' + alias + ')'"), 'alias must follow the holder name');
  assert.ok(!label.includes("? '(' + alias + ') ' + holder.name"), 'alias must not precede the holder');
  assert.ok(master.includes("a.client.localeCompare(b.client, 'es') || a.name.localeCompare(b.name, 'es')"),
    'sorting must still use original client and holder names');
});

test('retailer name uses distinct muted colors without changing stored names or badges', () => {
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const vm = require('node:vm');
  const begin = master.indexOf('  function retailerColorClass(value) {');
  const end = master.indexOf('\n  const STORAGE =', begin);
  assert.ok(begin > 0 && end > begin, 'retailer classification must be a pure view helper');
  const classifier = vm.runInNewContext(master.slice(begin, end) + '\nretailerColorClass');
  for (const [name, expected] of [
    ['ENERGIA BT', 'retailer-bt'],
    ['Energía BT', 'retailer-bt'],
    ['ELECTRICA BT MALLORCA SL', 'retailer-bt'],
    ['FENIE ENERGIA', 'retailer-fenie'],
    ['Feníe Energía S.A.', 'retailer-fenie'],
    ['IBERDROLA CLIENTES, S.A.U.', 'retailer-other'],
    ['SOM ENERGIA, SCCL', 'retailer-other'],
    ['REPSOL', 'retailer-other'],
    ['', 'retailer-unknown']
  ]) assert.equal(classifier(name), expected, name);
  assert.ok(master.includes('class="supply-retailer-name ' + '$' + '{retailerColorClass(retailer)}"'));
  assert.ok(master.includes('$' + '{esc(retailer)}</strong>' + '$' + '{manualTag}'), 'keep name escaped and manual badge independent');
  for (const cls of ['retailer-bt','retailer-fenie','retailer-other','retailer-unknown']) {
    assert.ok(css.includes('.supply-retailer-name.' + cls), 'missing CSS for ' + cls);
  }
  assert.ok(css.includes('#087b78') && css.includes('#367b4b') && css.includes('#a54c50'));
});
