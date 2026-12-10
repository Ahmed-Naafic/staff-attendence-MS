// Reloading onto a new build (staleBuild.js). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStaleBuildError, loadFresh, reloadOnce } from './staleBuild.js';

function fakeWindow() {
  const store = {};
  const win = { reloads: 0, sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) }, location: { reload: () => (win.reloads += 1) } };
  return win;
}

test('stale build errors are recognised; others are not', () => {
  assert.ok(isStaleBuildError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/A-1.js')));
  assert.ok(isStaleBuildError(new TypeError('Importing a module script failed.')));
  assert.ok(isStaleBuildError(new Error('error loading dynamically imported module')));
  assert.ok(!isStaleBuildError(new Error('Network down')));
});

test('reloads once a minute, not in a loop', () => {
  const win = fakeWindow();
  assert.equal(reloadOnce({ win, now: 1_000_000 }), true);
  assert.equal(reloadOnce({ win, now: 1_030_000 }), false);
  assert.equal(reloadOnce({ win, now: 1_070_000 }), true);
  assert.equal(win.reloads, 2);
});

test('loadFresh reloads on a stale build and rethrows anything else', async () => {
  const win = fakeWindow();
  const pending = loadFresh(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module: x')), { win, now: 9_000_000 });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(win.reloads, 1);
  assert.ok(pending instanceof Promise);
  await assert.rejects(loadFresh(() => Promise.reject(new Error('boom')), { win, now: 9_000_010 }), /boom/);
  assert.equal(await loadFresh(() => Promise.resolve(7), { win }), 7);
});
