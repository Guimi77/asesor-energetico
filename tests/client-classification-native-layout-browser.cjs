'use strict';
// Production shell, styles and compact hierarchy with synthetic data only.
// This must catch badges mounted in the hidden duplicate client heading.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const source = file => fs.readFileSync(path.join(root, file), 'utf8');
const index = source('index.html');
const styles = [...index.matchAll(/<link[^>]+href="([^"?]+)[^"]*"/g)]
  .map(match => match[1]).filter(file => !/^https?:/.test(file)).map(source).join('\n');
const html = index.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<link\b[^>]*>/gi, '').replace(/<img\b[^>]*>/gi, '')
  + '<style>' + styles + '</style><style>#authGate{display:none!important}</style>';
const modules = ['retailer-brand.js', 'client-list-filters.js', 'master-v2.js', 'client-search.js', 'client-classification.js', 'client-archive-integrated.js', 'ui-compact.js'];
function bootstrap() {
  history.replaceState = () => {};
  history.pushState = () => {};
  document.body.classList.remove('auth-pending');
  document.body.classList.add('auth-signed-in');
  const storage = new Map();
  Object.defineProperty(window, 'localStorage', { value: {
    getItem: key => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  }});
  window.ibtCurrentProfile = { id: 'synthetic-admin', role: 'admin', active: true };
  const supplies = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({
    clientId: 'synthetic-' + id, holderId: 'holder-' + id, supplyId: 'supply-' + id,
    client: i < 2 ? 'CLIENTE SINTETICO CON NOMBRE LARGO REPETIDO' : 'CLIENTE SINTETICO ' + id,
    clientTaxId: 'SYNTHETIC-TAX-' + id,
    holder: i < 2 ? 'CLIENTE SINTETICO CON NOMBRE LARGO REPETIDO' : 'TITULAR SINTETICO ' + id,
    cups: 'ES' + String(i + 1).padStart(16, '0') + 'AA0F',
    type: 'EMPRESA', tariff: '2.0TD', name: 'SUMINISTRO SINTETICO ' + id,
    address: 'DIRECCION SINTETICA ' + id, city: 'LOCALIDAD SINTETICA',
    ...(i === 2 || i === 3 ? { portfolioId: 'synthetic-group', portfolioName: 'GRUPO SINTETICO' } : {}),
  }));
  supplies.push({ ...supplies[0], supplyId: 'supply-a2', cups: 'ES' + '0000000000000006' + 'AA0F' });
  localStorage.setItem('ibt-energy-master-v1', JSON.stringify(supplies));
  window.layoutQA = { store: { 'synthetic-a': 'FAMILIAR', 'synthetic-b': 'AMIGO', 'synthetic-c': 'NEUTRAL', 'synthetic-d': 'ENEMIGO' }, writes: [] };
  window.ibtSupabase = { rpc(name, args) {
    if (name === 'get_internal_client_classifications') return { async range(from, to) {
      const data = Object.entries(window.layoutQA.store).sort(([a], [b]) => a.localeCompare(b))
        .map(([client_id, classification]) => ({ client_id, classification })).slice(from, to + 1);
      return { data, error: null };
    }};
    if (name === 'set_internal_client_classification') {
      window.layoutQA.writes.push(args);
      if (args.p_classification) window.layoutQA.store[args.p_client_id] = args.p_classification;
      else delete window.layoutQA.store[args.p_client_id];
      return Promise.resolve({ data: { ok: true, changed: true, classification: args.p_classification || null }, error: null });
    }
    throw new Error('Unexpected RPC ' + name);
  }};
}
(async () => {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.setDefaultTimeout(5000);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
  let assertions = 0;
  const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); assertions++; };
  const folder = id => page.locator(`.holder-folder[data-holder-id="holder-${id}"]`);
  const badge = id => folder(id).locator(':scope > summary .private-client-classification');
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  try {
    await page.setContent(html);
    await page.evaluate(bootstrap);
    for (const file of modules) await page.addScriptTag({ content: source(file) });
    await page.click('.sidebar [data-view="clientes"]');
    await page.waitForFunction(() => document.getElementById('clientClassificationFilterOptions')?.disabled === false);
    await settle();
    check(await page.locator('.no-client-alias > .client-tree-title:visible').count(), 0, 'native duplicate heading is actually hidden');
    for (const [id, label, border, ink] of [
      ['a', 'FAMILIAR', 'rgb(185, 28, 28)', 'rgb(153, 27, 27)'],
      ['b', 'AMIGO', 'rgb(234, 88, 12)', 'rgb(154, 52, 18)'],
      ['c', 'NEUTRAL', 'rgb(202, 138, 4)', 'rgb(133, 77, 14)'],
      ['d', 'ENEMIGO', 'rgb(21, 128, 61)', 'rgb(22, 101, 52)'],
    ]) {
      check(await badge(id).count(), 1, 'one badge in visible name column for ' + id);
      check(await badge(id).isVisible(), true, 'visible badge for ' + id);
      check(await badge(id).textContent(), label, 'correct stable client identity for ' + id);
      check(await badge(id).evaluate(node => getComputedStyle(node).borderColor), border, 'requested frame color for ' + id);
      check(await badge(id).evaluate(node => getComputedStyle(node).color), ink, 'legacy summary styles do not recolor the label');
    }
    check(await folder('e').locator('.private-client-classification').count(), 0, 'unclassified is not neutral');
    check(await page.locator('.private-client-classification').count(), 4, 'no duplicates in hidden headings or per supply');
    for (const width of [1920, 1280, 1050, 900, 760, 390, 320]) {
      await page.setViewportSize({ width, height: 1080 }); await settle();
      for (const id of ['a', 'b', 'c', 'd']) {
        const layout = await badge(id).evaluate(node => {
          const box = node.getBoundingClientRect(), cell = node.parentElement;
          const bounds = cell.getBoundingClientRect(), style = getComputedStyle(cell);
          const title = cell.querySelector('.holder-title-main').getBoundingClientRect();
          return { rightGap: bounds.right - parseFloat(style.paddingRight || 0) - box.right,
            overlap: title.right > box.left, inside: box.left >= bounds.left && box.right <= bounds.right + 1,
            centered: Math.abs(box.top + box.height / 2 - (bounds.top + bounds.height / 2)) < 2 };
        });
        check(Math.abs(layout.rightGap) < 2, true, 'right edge of names column at ' + width);
        check(layout.overlap, false, 'name does not overlap badge at ' + width);
        check(layout.inside && layout.centered, true, 'badge remains in name row at ' + width);
      }
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    const before = await page.evaluate(() => JSON.stringify(window.EnergyMaster.all()));
    await page.evaluate(() => document.querySelector('[data-holder-id="holder-b"] .edit-supply-tree').click());
    await page.selectOption('#clientClassificationSelect', 'ENEMIGO');
    await page.click('#clientClassificationSave');
    await page.waitForFunction(() => document.getElementById('clientClassificationStatus').textContent.includes('guardada'));
    await page.click('#cancelClient'); await settle();
    check(await badge('b').textContent(), 'ENEMIGO', 'save updates the visible name row immediately');
    check(await page.evaluate(() => JSON.stringify(window.EnergyMaster.all())), before, 'classification never enters master or invoice model');
    await page.evaluate(() => window.EnergyMaster.refresh()); await settle();
    check(await badge('b').isVisible(), true, 'central rerender preserves visible badge');
    check(await page.locator('.private-client-classification').count(), 4, 'rerender has no duplicate badges');
    await page.locator('#clientClassificationFilter summary').click();
    await page.locator('#clientClassificationFilter input[value="NEUTRAL"]').check();
    await page.locator('#clientClassificationFilter summary').press('Escape'); await settle();
    check(await badge('c').isVisible(), true, 'group member matching classification remains visible');
    check(await badge('d').isVisible(), false, 'other group member is filtered out');
    await page.click('#clientFiltersClear');
    await page.fill('#clientSearch', 'TITULAR SINTETICO c'); await settle();
    check(await badge('c').isVisible(), true, 'name search keeps label visible');
    check(await badge('d').isVisible(), false, 'name search excludes other holder');
    await page.fill('#clientSearch', ''); await settle();
    await page.emulateMedia({ media: 'print' });
    check(await page.locator('.private-client-classification:visible').count(), 0, 'classifications remain excluded from print');
    await page.emulateMedia({ media: 'screen' });
    if (process.env.CLASSIFICATION_LAYOUT_SCREENSHOT) await page.screenshot({ path: process.env.CLASSIFICATION_LAYOUT_SCREENSHOT, fullPage: true });
    await page.evaluate(() => {
      window.ibtCurrentProfile = { id: 'synthetic-external', role: 'client', active: true };
      window.dispatchEvent(new CustomEvent('ibt-role-changed', { detail: { profile: window.ibtCurrentProfile } }));
    }); await settle();
    check(await page.locator('.private-client-classification,.client-classification-name-cell').count(), 0, 'role loss removes labels and private layout markers');
    check(errors, [], 'no browser exceptions');
    check(requests, [], 'synthetic test made no external requests');
    console.log(`Native classification layout: ${assertions} assertions passed`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
