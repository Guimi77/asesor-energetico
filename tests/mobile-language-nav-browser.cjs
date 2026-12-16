'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EBT_PLAYWRIGHT_MODULE || 'playwright');

const root = path.join(__dirname, '..');
const site = root;

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.EBT_CHROMIUM_PATH });
  try {
    const context = await browser.newContext({
      isMobile: true, hasTouch: true, deviceScaleFactor: 2,
      viewport: { width: 360, height: 740 }
    });
    // Real index, CSS and language binding; no external calls or live account.
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://layout.test') return route.abort();
      const name = url.pathname.slice(1) || 'index.html';
      if (name.includes('..') || !/^(?:index\.html|i18n\.js|[\w-]+\.css)$/.test(name)) {
        return route.abort();
      }
      return route.fulfill({ path: path.join(site, name) });
    });
    const page = await context.newPage();
    await page.goto('https://layout.test/');
    const login = page.locator('#languageSelect');
    const mobile = page.locator('#mobileLanguageSelect');
    assert.equal(await login.isVisible(), true);
    assert.equal(await mobile.isVisible(), false);
    await login.selectOption('ca');
    await page.evaluate(() => {
      document.body.classList.replace('auth-pending', 'auth-signed-in');
      document.querySelector('#sessionChip').textContent = 'Cuenta de pruebas muy larga · admin';
      document.querySelector('#logoutBtn').classList.remove('hidden');
      for (const id of ['simuladorNav', 'usersNav', 'settingsNav']) {
        document.querySelector('#' + id).classList.remove('hidden');
      }
      document.querySelector('.app-shell').style.minHeight = '1800px';
    });

    for (const width of [320, 360, 393, 768, 900]) {
      await page.setViewportSize({ width, height: 740 });
      const { navBottom, langTop, langLeft, langRight, sessionLeft, topbarRight,
        blocked } = await page.evaluate(() => {
        const nav = document.querySelector('.sidebar nav');
        nav.scrollLeft = 0;
        const bounds = node => node.getBoundingClientRect();
        const nb = bounds(nav);
        const lng = [...document.querySelectorAll('[data-ibt-language-select]')]
          .find(node => node.getBoundingClientRect().width > 0 && getComputedStyle(node).visibility === 'visible');
        const lb = bounds(lng);
        const blocked = [...nav.querySelectorAll('a')].flatMap(a => {
          const b = bounds(a), x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
          return x > nb.left && x < nb.right && document.elementFromPoint(x, y)?.closest('a') !== a ? [a.dataset.view] : [];
        });
        return { navBottom: nb.bottom, langTop: lb.top, langLeft: lb.left, langRight: lb.right,
          sessionLeft: bounds(document.querySelector('.session-box')).left,
          topbarRight: bounds(document.querySelector('.topbar')).right, blocked };
      });
      assert.deepEqual(blocked, [], `menu links covered at ${width}px`);
      assert.ok(langTop >= navBottom && langLeft >= 0 && langRight <= sessionLeft && topbarRight <= width + 1,
        `language selector must fit beneath the menu and beside the session at ${width}px`);
      assert.equal(await login.isVisible(), false);
      assert.equal(await mobile.isVisible(), true);
      assert.equal(await mobile.inputValue(), 'ca');
      // The final menu entry must remain tappable after horizontal scrolling.
      const last = page.locator('#settingsNav');
      await last.scrollIntoViewIfNeeded();
      await last.tap({ trial: true, timeout: 3000 });
    }
    await page.setViewportSize({ width: 360, height: 740 });
    await page.evaluate(() => window.scrollTo(0, 400));
    await mobile.tap({ trial: true, timeout: 3000 });
    await page.locator('#logoutBtn').tap({ trial: true, timeout: 3000 });
    await mobile.selectOption('en');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    await page.setViewportSize({ width: 1280, height: 800 });
    assert.equal(await mobile.isVisible(), false);
    assert.equal(await login.isVisible(), true);
    assert.equal(await login.inputValue(), 'en');
    assert.equal(await login.evaluate(el => getComputedStyle(el.closest('.language-switcher')).position), 'fixed');

    await page.setViewportSize({ width: 360, height: 740 });
    await page.evaluate(() => document.body.classList.replace('auth-signed-in', 'auth-signed-out'));
    assert.equal(await mobile.isVisible(), false);
    assert.equal(await login.isVisible(), true);
    assert.equal(await login.inputValue(), 'en');
    console.log('Mobile language and menu target checks passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
