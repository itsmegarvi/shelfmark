// Headless-browser smoke test for the PR checks.
// Serves the repo root, opens the app in Chrome at phone width, and checks the things
// that must never silently break: boot without errors, sign-in visible when sync is set up,
// every tab renders, the Essays side renders, and sharing a page saves an essay.
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = normalize(join(fileURLToPath(new URL('.', import.meta.url)), '..', '..'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const FAKE_FIREBASE = { apiKey: 'ci-fake-key', authDomain: 'ci-fake.firebaseapp.com', projectId: 'ci-fake', appId: '1:1:web:ci' };
const VIEWPORT = { width: 360, height: 780 };
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? '  ✓' : '  ✗'} ${msg}`); };

const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function newPage({ storage = {} } = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block' });
  // Never talk to real Firebase from CI.
  await context.route(/gstatic\.com|googleapis\.com|firebaseapp\.com/, (route) => route.abort());
  if (Object.keys(storage).length) {
    await context.addInitScript((s) => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, storage);
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { page, context, errors };
}
const shown = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && getComputedStyle(el).display !== 'none' && !!el.offsetParent; }, sel);
const openTab = async (page, view) => { await page.click(`.tabbar button[data-view="${view}"]`); await page.waitForTimeout(150); };
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const boot = async (page, url = base) => { await page.goto(url); await page.waitForSelector('.tabbar button[data-view="settings"]'); await page.waitForTimeout(400); };

try {
  console.log('1. Fresh install, no sync set up');
  {
    const { page, context, errors } = await newPage();
    await boot(page);
    check(await shown(page, '#view-library'), 'Library shows on boot');
    await openTab(page, 'settings');
    check(await shown(page, '#setupCard'), 'Settings shows the Cloud sync setup card');
    check(!(await shown(page, '#settingsSignIn')), 'Sign in with Google is hidden until sync is set up');
    check(errors.length === 0, `no page errors (${errors.join(' | ') || 'none'})`);
    await context.close();
  }

  console.log('2. Sync set up (Firebase config saved on this device)');
  {
    const { page, context, errors } = await newPage({ storage: { 'shelfmark:fbconfig': JSON.stringify(FAKE_FIREBASE) } });
    await boot(page);
    await openTab(page, 'settings');
    check(await shown(page, '#settingsSignIn'), 'Sign in with Google is visible in Settings');
    check((await page.textContent('#settingsSignIn'))?.includes('Sign in with Google'), 'the button says "Sign in with Google"');
    check(await shown(page, '#accountBtn'), 'the top-bar Sign in button is visible');
    check(errors.length === 0, `no page errors (${errors.join(' | ') || 'none'})`);
    await context.close();
  }

  console.log('3. A library with demo data: every tab renders at 360 px');
  {
    const { page, context, errors } = await newPage();
    await boot(page);
    const seed = readFileSync(join(root, 'tests', 'seed-demo.js'), 'utf8');
    await Promise.all([page.waitForEvent('load'), page.evaluate(seed)]);
    await page.waitForSelector('.tabbar button[data-view="settings"]');
    await page.waitForTimeout(400);
    const views = await page.$$eval('.tabbar button[data-view]', (bs) => bs.map((b) => b.dataset.view));
    for (const view of views) {
      await openTab(page, view);
      check(await shown(page, `#view-${view}`), `${view} tab renders`);
      check((await page.$eval(`#view-${view}`, (el) => el.innerText.trim().length)) > 0, `${view} tab has content`);
      check(await noSideScroll(page), `${view} tab has no sideways scroll`);
    }
    await openTab(page, 'library');
    const essaysBtn = await page.$('#libSwitch [data-side="essays"], #libSwitch button:last-child');
    if (essaysBtn) {
      await essaysBtn.click();
      await page.waitForTimeout(200);
      check(await shown(page, '#essaysPane'), 'Library → Essays side renders');
    }
    check(errors.length === 0, `no page errors (${errors.join(' | ') || 'none'})`);
    await context.close();
  }

  console.log('4. Sharing a page from the browser saves it as an essay');
  {
    const { page, context, errors } = await newPage();
    const url = 'https://blog.example/smoke-post';
    await boot(page, `${base}?url=${encodeURIComponent(url)}&title=${encodeURIComponent('Smoke post')}`);
    await page.waitForTimeout(800);
    const saved = await page.evaluate((u) => {
      const s = JSON.parse(localStorage.getItem('shelfmark:v1') || '{}');
      return Object.values(s.essays || {}).some((e) => e.url === u && !e.deleted);
    }, url);
    check(saved, 'the shared page is saved to To read');
    check(!(await page.evaluate(() => location.search)), 'the share parameters are cleaned from the address');
    check(errors.length === 0, `no page errors (${errors.join(' | ') || 'none'})`);
    await context.close();
  }

  console.log('5. Sharing a chapter of a tracked novel logs progress and never touches settings');
  {
    const { page, context, errors } = await newPage();
    await boot(page);
    const before = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('shelfmark:v1') || '{}');
      s.novels = s.novels || {}; s.logs = s.logs || {}; s.settings = s.settings || {};
      s.novels.smoke = { id: 'smoke', title: 'Smoke Novel', url: 'https://www.royalroad.com/fiction/999/smoke-novel', source: 'Royal Road', status: 'reading', chaptersRead: 3, totalChapters: 100, tags: [], updatedAt: 1 };
      localStorage.setItem('shelfmark:v1', JSON.stringify(s));
      return s.settings.updatedAt ?? null;
    });
    const share = 'https://www.royalroad.com/fiction/999/smoke-novel/chapter/1234567/chapter-5-the-gate';
    await boot(page, `${base}?url=${encodeURIComponent(share)}&title=${encodeURIComponent('Chapter 5 – The Gate')}`);
    await page.waitForTimeout(800);
    const after = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('shelfmark:v1') || '{}');
      const logs = Object.values(s.logs || {}).filter((l) => l.novelId === 'smoke' && !l.deleted);
      return { read: s.novels?.smoke?.chaptersRead, logs: logs.length, settingsUpdatedAt: s.settings?.updatedAt ?? null };
    });
    check(after.read === 5, `"now on chapter 5" is logged (chaptersRead ${after.read})`);
    check(after.logs === 1, `one log entry is written (${after.logs})`);
    check(after.settingsUpdatedAt === before, 'settings are not written by a share');
    check(errors.length === 0, `no page errors (${errors.join(' | ') || 'none'})`);
    await context.close();
  }
} catch (e) {
  failures.push(`smoke run crashed: ${e.stack || e}`);
  console.error(e);
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error(`\nSmoke test FAILED (${failures.length}):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nSmoke test passed.');
