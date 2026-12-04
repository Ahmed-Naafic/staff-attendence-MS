// The service worker build step (serviceWorkerPlugin.js) and the generated worker. Run with `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { bundlePaths, publicPaths, serviceWorkerSource } from './serviceWorkerPlugin.js';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('the precache list is the app shell: the entry, its start imports and CSS; not lazy pages or maps', () => {
  const chunks = [
    { type: 'chunk', fileName: 'assets/index-a.js', isEntry: true, imports: ['assets/vendor-b.js'], viteMetadata: { importedCss: new Set(['assets/index-a.css']) } },
    { type: 'chunk', fileName: 'assets/vendor-b.js', isEntry: false, imports: [] },
    { type: 'chunk', fileName: 'assets/FeesPage-c.js', isEntry: false, imports: [] },
    { type: 'asset', fileName: 'assets/index-a.js.map' },
    { type: 'asset', fileName: 'index.html' },
  ];
  assert.deepEqual(bundlePaths(chunks).sort(), ['/assets/index-a.css', '/assets/index-a.js', '/assets/vendor-b.js']);
});

test('public files precached: the offline page and the icons', () => {
  const paths = publicPaths(fileURLToPath(new URL('../../public', import.meta.url)));
  for (const p of ['/offline.html', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/icons/apple-touch-icon.png']) assert.ok(paths.includes(p), p);
});

test('the version follows every precached file’s content; the worker never caches at run time', () => {
  const rules = read('src/pwa/swRules.js');
  const runtime = read('src/pwa/sw.js');
  const make = (content) => serviceWorkerSource({ precache: ['/a.js', '/offline.html'], contents: new Map([['/a.js', content], ['/offline.html', 'x']]), rules, runtime });
  assert.equal(make('one').version, make('one').version);
  assert.notEqual(make('one').version, make('two').version);
  const { source } = make('one');
  assert.equal(/\bexport\b/.test(source), false, 'a classic worker');
  assert.equal(/cache\.put|\.put\(/.test(source), false, 'no runtime caching');
  assert.match(source, /cache\.addAll\(PRECACHE\)/);
});

test('the generated worker runs: /api is left to the network and pages fall back to the offline page', async () => {
  const { source } = serviceWorkerSource({ precache: ['/assets/a.js', '/offline.html'], contents: new Map(), rules: read('src/pwa/swRules.js'), runtime: read('src/pwa/sw.js') });
  const handlers = {};
  const cached = new Map([['/offline.html', 'OFFLINE'], ['/assets/a.js', 'JS']]);
  const sandbox = {
    self: { addEventListener: (type, fn) => (handlers[type] = fn), location: { origin: 'https://app.test' }, skipWaiting: () => (sandbox.skipped = true), registration: {}, clients: {} },
    caches: { open: async () => ({ addAll: async () => {} }), keys: async () => [], delete: async () => true, match: async (r) => cached.get(typeof r === 'string' ? r : new URL(r.url).pathname) ?? null },
    fetch: async () => {
      throw new TypeError('offline');
    },
    Response: class {
      constructor(body) {
        this.body = body;
      }
    },
    URL,
  };
  vm.runInNewContext(source, sandbox);
  const run = (request) => {
    let response = null;
    handlers.fetch({ request, respondWith: (p) => (response = p) });
    return response;
  };
  assert.equal(run({ method: 'GET', mode: 'cors', url: 'https://app.test/api/owner/dashboard' }), null, '/api: not intercepted');
  assert.equal(run({ method: 'POST', mode: 'cors', url: 'https://app.test/api/owner/fees/payments' }), null);
  assert.equal(await run({ method: 'GET', mode: 'navigate', url: 'https://app.test/fees' }), 'OFFLINE');
  assert.equal(await run({ method: 'GET', mode: 'cors', url: 'https://app.test/assets/a.js' }), 'JS');
  handlers.message({ data: { type: 'SKIP_WAITING' } });
  assert.equal(sandbox.skipped, true);
});
