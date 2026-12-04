/*
 * EduTrack service worker (docs/pwa.md). The build (vite.config.js → serviceWorker()) prepends
 * PRECACHE (this build's file list), VERSION (a hash of it) and the rules of swRules.js, and writes
 * the result to /sw.js. Not a module: it runs as a classic worker in every browser.
 *
 * Lifecycle: a new build installs in the background and waits; the page offers "Reload" (never a
 * forced reload) and sends SKIP_WAITING when the user agrees. On activation the earlier builds'
 * caches are deleted. Nothing private is ever stored here, so sign-out and account switching need
 * no cache work.
 */
/* global PRECACHE, VERSION, cacheNameFor, staleCaches, classifyRequest, safeNotificationUrl, notificationText, OFFLINE_PAGE */

const CACHE = cacheNameFor(VERSION);
const PRECACHED = new Set(PRECACHE);

self.addEventListener('install', (event) => {
  // All of this build's files or none (a failed download leaves the current version in place).
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(staleCaches(names, CACHE).map((name) => caches.delete(name)))));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const kind = classifyRequest(event.request, self.location.origin, PRECACHED);
  if (kind === 'bypass') return; // the browser fetches it as if there were no worker
  if (kind === 'precache') {
    event.respondWith(caches.match(event.request, { cacheName: CACHE }).then((hit) => hit ?? fetch(event.request)));
    return;
  }
  // A page: always the network (never a cached page with someone's data); offline, the offline page.
  event.respondWith(
    fetch(event.request).catch(async () => (await caches.match(OFFLINE_PAGE, { cacheName: CACHE })) ?? new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })),
  );
});

// Web Push: the server sends a generic text only (never names, amounts or results) and an opaque link.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const { title, body } = notificationText(data);
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/favicon-48.png',
      tag: typeof data.tag === 'string' ? data.tag.slice(0, 120) : undefined,
      data: { url: safeNotificationUrl(data.url ?? '/notifications', self.location.origin) },
    }),
  );
});

// Opening a notification opens the app's page; the app loads it with the user's own session.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = safeNotificationUrl(event.notification.data?.url ?? '/notifications', self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => (w && 'navigate' in w ? w.navigate(url) : w));
      return self.clients.openWindow(url);
    }),
  );
});

// The browser renewed the subscription: register the new one for this signed-in session (same cookie).
self.addEventListener('pushsubscriptionchange', (event) => {
  const options = event.oldSubscription?.options;
  if (!options?.applicationServerKey) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey: options.applicationServerKey })
      .then((sub) => fetch('/api/notifications/web-push', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(sub.toJSON()) }))
      .catch(() => {}),
  );
});
