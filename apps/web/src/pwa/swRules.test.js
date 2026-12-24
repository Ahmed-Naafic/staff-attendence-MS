// The service worker's rules (swRules.js): what it caches, never /api. Run with `npm test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cacheNameFor, classifyRequest, isApiPath, notificationText, safeNotificationUrl, staleCaches } from './swRules.js';

const ORIGIN = 'https://portal.school.test';
const precached = new Set(['/assets/index-abc.js', '/assets/index-abc.css', '/offline.html', '/icons/icon-192.png']);
const req = (path, { method = 'GET', mode = 'cors', origin = ORIGIN } = {}) => ({ method, mode, url: `${origin}${path}` });

test('/api is never handled: any method, any path, navigation or not', () => {
  for (const path of ['/api', '/api/auth/session', '/api/owner/fees/payments', '/api/fees/receipts/x/pdf', '/api/notifications', '/api/pwa/manifest.webmanifest', '/api/branding/assets/a/b.png']) {
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) assert.equal(classifyRequest(req(path, { method }), ORIGIN, precached), 'bypass', `${method} ${path}`);
    assert.equal(classifyRequest(req(path, { mode: 'navigate' }), ORIGIN, precached), 'bypass');
  }
  assert.equal(isApiPath('/apidocs'), false);
});

test('pages go to the network (offline page when it fails), including the sign-in hand-off', () => {
  for (const path of ['/', '/fees/students/123', '/auth/continue', '/notifications?item=notification:1']) assert.equal(classifyRequest(req(path, { mode: 'navigate' }), ORIGIN, precached), 'navigation');
});

test('only this build’s exact files come from the cache; everything else is untouched', () => {
  assert.equal(classifyRequest(req('/assets/index-abc.js'), ORIGIN, precached), 'precache');
  assert.equal(classifyRequest(req('/offline.html'), ORIGIN, precached), 'precache');
  assert.equal(classifyRequest(req('/assets/index-abc.js?x=1'), ORIGIN, precached), 'bypass', 'no query strings');
  assert.equal(classifyRequest(req('/assets/FeesPage-zzz.js'), ORIGIN, precached), 'bypass', 'not precached: network');
  assert.equal(classifyRequest(req('/assets/index-abc.js', { origin: 'https://cdn.example' }), ORIGIN, precached), 'bypass', 'another origin');
  assert.equal(classifyRequest(req('/assets/index-abc.js', { method: 'POST' }), ORIGIN, precached), 'bypass');
  assert.equal(classifyRequest({ method: 'GET', url: 'not a url' }, ORIGIN, precached), 'bypass');
});

test('caches: one per build; only earlier builds of this app are removed', () => {
  const current = cacheNameFor('v2');
  assert.deepEqual(staleCaches(['edutrack-static-v1', current, 'other-app', 'edutrack-static-v0'], current), ['edutrack-static-v1', 'edutrack-static-v0']);
});

test('a notification opens a page of this app only; its text is the server’s generic text, trimmed', () => {
  assert.equal(safeNotificationUrl('/notifications?item=notification:abc', ORIGIN), '/notifications?item=notification:abc');
  assert.equal(safeNotificationUrl('https://evil.example/phish', ORIGIN), '/notifications');
  assert.equal(safeNotificationUrl('/api/owner/students', ORIGIN), '/notifications');
  assert.equal(safeNotificationUrl('javascript:alert(1)', ORIGIN), '/notifications');
  assert.deepEqual(notificationText({}), { title: 'Kormeer platform', body: '' });
  assert.equal(notificationText({ title: 'x'.repeat(200), body: 'y'.repeat(500) }).body.length, 200);
});
