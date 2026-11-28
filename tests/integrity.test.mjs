// Integrity checks: catch broken wiring between files before it reaches the live app.
// No dependencies — reads the source files as text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const app = read('app.js');
const html = read('index.html');
const sw = read('sw.js');

const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const jsTemplateIds = new Set([...app.matchAll(/id=\\?["']([A-Za-z][\w-]*)\\?["']/g)].map((m) => m[1]));

test('every element app.js looks up by id exists in index.html (or is created by app.js)', () => {
  const used = new Set([...app.matchAll(/\$\(\s*'#([\w-]+)'\s*\)/g)].map((m) => m[1]));
  const missing = [...used].filter((id) => !htmlIds.has(id) && !jsTemplateIds.has(id));
  assert.deepEqual(missing, [], `ids used in app.js but not in index.html: ${missing.join(', ')}`);
});

test('the sign-in and sync controls exist', () => {
  for (const id of ['accountBtn', 'settingsSignIn', 'settingsSignOut', 'setupCard', 'cfgInput', 'cfgSave', 'cfgLink', 'accountInfo']) {
    assert.ok(htmlIds.has(id), `#${id} missing from index.html`);
  }
});

for (const mod of ['stats.js', 'essays.js']) {
  test(`every name app.js imports from ${mod} is exported by it`, () => {
    const src = read(mod);
    const exported = new Set([
      ...[...src.matchAll(/^export\s+(?:async\s+)?(?:const|let|function)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]),
      ...[...src.matchAll(/^export\s*\{([^}]+)\}/gm)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop())),
    ]);
    const imports = [...app.matchAll(new RegExp(`import\\s*\\{([^}]+)\\}\\s*from\\s*'\\./${mod.replace('.', '\\.')}'`, 'g'))]
      .flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean));
    assert.ok(imports.length > 0, `app.js should import from ${mod}`);
    const missing = imports.filter((n) => !exported.has(n));
    assert.deepEqual(missing, [], `imported from ${mod} but not exported: ${missing.join(', ')}`);
  });
}

test('essays.js stays import-free (no circular imports)', () => {
  assert.equal(/^\s*import\s/m.test(read('essays.js')), false);
});

test('every file the service worker caches exists', () => {
  const shell = JSON.parse(sw.match(/const SHELL = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
  const missing = shell.filter((f) => f !== './' && !existsSync(join(root, f)));
  assert.deepEqual(missing, []);
});

test('every app module loaded by the page is in the service worker cache list', () => {
  const shell = sw.match(/const SHELL = (\[[^\]]+\])/)[1];
  const modules = new Set([
    ...[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]),
    ...[...app.matchAll(/from\s+'\.\/([\w.-]+\.js)'/g)].map((m) => m[1]),
  ]);
  const missing = [...modules].filter((f) => !shell.includes(`'${f}'`));
  assert.deepEqual(missing, []);
});

test('app VERSION matches the service worker CACHE version', () => {
  const version = app.match(/const VERSION = '([^']+)'/)[1];
  const cache = sw.match(/const CACHE = 'shelfmark-v([^']+)'/)[1];
  assert.equal(cache, version);
});

test('manifest is valid and keeps the share target and icons', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.start_url, './');
  assert.deepEqual(m.share_target, { action: './', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } });
  for (const icon of m.icons) assert.ok(existsSync(join(root, icon.src)), `missing icon ${icon.src}`);
});
