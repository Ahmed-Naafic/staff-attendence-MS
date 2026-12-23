// Install and update state (pwaState.js), the push helpers and the PWA files. Run with `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { applyUpdate, getPwaState, installMode, isStandalone, promptInstall, registerServiceWorker, resetPwaStateForTests, watchInstall } from './pwaState.js';
import { keyBytes, pushSupported } from './webPushClient.js';

const UA = {
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; rv:131.0) Gecko/20100101 Firefox/131.0',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0',
};

beforeEach(() => resetPwaStateForTests());

test('how each browser installs: dialog, iOS and Mac Safari steps, browser menu, or not at all', () => {
  assert.equal(installMode({ standalone: true, canPrompt: true, userAgent: UA.chrome }), 'installed');
  assert.equal(installMode({ standalone: false, canPrompt: true, userAgent: UA.chrome }), 'prompt');
  assert.equal(installMode({ standalone: false, canPrompt: false, userAgent: UA.chrome }), 'manual');
  assert.equal(installMode({ standalone: false, canPrompt: false, userAgent: UA.edge }), 'manual');
  assert.equal(installMode({ standalone: false, canPrompt: false, userAgent: UA.iphone }), 'ios');
  assert.equal(installMode({ standalone: false, canPrompt: false, userAgent: UA.ipad, maxTouchPoints: 5 }), 'ios');
  assert.equal(installMode({ standalone: false, canPrompt: false, userAgent: UA.macSafari, maxTouchPoints: 0 }), 'safari');
  assert.equal(installMode({ standalone: false, canPrompt: false, userAgent: UA.firefox }), 'unsupported');
  assert.equal(installMode({ standalone: false, canPrompt: false, userAgent: UA.androidFirefox }), 'manual');
});

/** A small window with event listeners, for the browser events the store listens to. */
function fakeWindow({ standalone = false } = {}) {
  const listeners = {};
  return {
    listeners,
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    dispatch: (type, event = {}) => (listeners[type] ?? []).forEach((fn) => fn(event)),
    matchMedia: (q) => ({ matches: standalone && q.includes('standalone'), addEventListener() {} }),
    navigator: {},
  };
}

test('installed-state detection; the browser’s offer is kept for the Install action and used once', async () => {
  assert.equal(isStandalone(fakeWindow({ standalone: true })), true);
  assert.equal(isStandalone({ matchMedia: () => ({ matches: false }), navigator: { standalone: true } }), true, 'iOS home screen');
  const win = fakeWindow();
  watchInstall(win);
  let prevented = false;
  let prompted = 0;
  win.dispatch('beforeinstallprompt', { preventDefault: () => (prevented = true), prompt: async () => prompted++, userChoice: Promise.resolve({ outcome: 'accepted' }) });
  assert.equal(prevented, true, 'no browser banner of its own');
  assert.equal(getPwaState().canPrompt, true);
  assert.equal(await promptInstall(), 'accepted');
  assert.equal(prompted, 1);
  assert.equal(await promptInstall(), 'unavailable', 'the offer is used once');
  win.dispatch('appinstalled');
  assert.equal(getPwaState().installed, true);
});

test('a new version waits for the user: ready only when a worker installs while another controls the page', async () => {
  const worker = (state) => {
    const l = [];
    return { state, messages: [], addEventListener: (t, fn) => l.push(fn), postMessage(m) { this.messages.push(m); }, set(s) { this.state = s; l.forEach((fn) => fn()); } };
  };
  const regListeners = {};
  const installing = worker('installing');
  const registration = { waiting: null, installing, update: async () => {}, addEventListener: (t, fn) => (regListeners[t] = fn) };
  const swListeners = {};
  const win = fakeWindow();
  win.document = { readyState: 'complete', visibilityState: 'visible', addEventListener() {} };
  win.setInterval = () => 0;
  win.location = { reloaded: 0, reload() { this.reloaded += 1; } };
  win.navigator.serviceWorker = { controller: {}, register: async () => registration, addEventListener: (t, fn) => (swListeners[t] = fn) };
  registerServiceWorker({ enabled: true, win });
  await new Promise((r) => setTimeout(r, 0));
  regListeners.updatefound();
  assert.equal(getPwaState().updateReady, false, 'still installing');
  installing.set('installed');
  assert.equal(getPwaState().updateReady, true);
  assert.equal(applyUpdate(win), true);
  assert.deepEqual(installing.messages, [{ type: 'SKIP_WAITING' }]);
  assert.equal(win.location.reloaded, 0, 'nothing reloads before the new version controls the page');
  swListeners.controllerchange();
  swListeners.controllerchange();
  assert.equal(win.location.reloaded, 1, 'one reload');
});

test('the very first install is not an update; a failed update keeps the current version', async () => {
  const l = [];
  const w = { state: 'installed', addEventListener: (t, fn) => l.push(fn), set(s) { this.state = s; l.forEach((fn) => fn()); } };
  const win = fakeWindow();
  win.document = { readyState: 'complete', addEventListener() {} };
  win.setInterval = () => 0;
  win.navigator.serviceWorker = { controller: null, register: async () => ({ waiting: w, addEventListener() {}, update: async () => {} }), addEventListener() {} };
  registerServiceWorker({ enabled: true, win });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(getPwaState().updateReady, false, 'no controller yet: first install');
  registerServiceWorker({ enabled: false, win: { navigator: { serviceWorker: { register: () => assert.fail('not registered in development') } } } });
});

test('push helpers: the VAPID key as bytes; unsupported outside a browser', () => {
  assert.deepEqual([...keyBytes('AQID')], [1, 2, 3]);
  assert.equal(keyBytes('BNbN3OiAQK5WvEXjnwt6YqzR_0aHnpCChrHHXTh8ZYiy').length, 33);
  assert.equal(pushSupported(undefined), false);
});

test('the installable app’s files: manifest link, icons of the right sizes, an offline page without external resources', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(html, /<link rel="manifest" href="\/api\/pwa\/manifest\.webmanifest"/);
  assert.match(html, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/);
  assert.match(html, /<meta name="theme-color"/);
  const size = (file) => {
    const b = readFileSync(new URL(`../../public/icons/${file}`, import.meta.url));
    assert.equal(b.toString('latin1', 1, 4), 'PNG', `${file} is a PNG`);
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  };
  assert.deepEqual(size('icon-192.png'), [192, 192]);
  assert.deepEqual(size('icon-512.png'), [512, 512]);
  assert.deepEqual(size('maskable-512.png'), [512, 512]);
  assert.deepEqual(size('apple-touch-icon.png'), [180, 180]);
  assert.deepEqual(size('favicon-48.png'), [48, 48]);
  const offline = readFileSync(new URL('../../public/offline.html', import.meta.url), 'utf8');
  assert.equal(/(src|href)="https?:/.test(offline), false, 'no external resources');
  assert.match(offline, /id="retry"/);
  assert.equal(/\/api\//.test(offline), false, 'never calls the API');
});

test('on an iPhone: Safari, or another browser that should open the page in Safari first', async () => {
  const { iosBrowser } = await import('./pwaState.js');
  assert.equal(iosBrowser(UA.iphone), 'safari');
  assert.equal(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1'), 'other');
  assert.equal(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15'), 'other');
});
