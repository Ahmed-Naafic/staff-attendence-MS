/*
 * The service worker's rules (docs/pwa.md), kept free of imports and browser globals so they can be
 * unit-tested and copied into the generated /sw.js by the build (vite.config.js → serviceWorker()).
 *
 * Strict allowlist: the worker serves from its cache only the files of this build it precached (the
 * hashed JS and CSS, fonts, icons, the offline page). Everything else goes to the network untouched:
 *   - /api/* is never intercepted (no cache, no fallback): private data, sessions and payments stay
 *     with the server, whatever the method or response headers;
 *   - page navigations go to the network; offline, the offline page answers instead (no stale school
 *     data is ever shown, and the sign-in hand-off /auth/continue#code is never replayed from cache);
 *   - other origins, non-GET requests and anything not precached are never cached.
 */

export const CACHE_PREFIX = 'edutrack-static-';
export const OFFLINE_PAGE = '/offline.html';

/** The cache of one build. */
export const cacheNameFor = (version) => `${CACHE_PREFIX}${version}`;

/** Caches of earlier builds of this app (to delete when a new build takes over); other caches are left alone. */
export const staleCaches = (names, current) => names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== current);

/** Whether a path is the API (never handled by the service worker). */
export const isApiPath = (pathname) => pathname === '/api' || pathname.startsWith('/api/');

/**
 * What the worker does with a request → 'bypass' (network, untouched), 'navigation' (network, offline
 * page when it fails) or 'precache' (this build's file, from the cache).
 * request: { method, url, mode }; origin: the app's origin; precached: Set of precached paths.
 */
export function classifyRequest(request, origin, precached) {
  if (request.method !== 'GET') return 'bypass';
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return 'bypass';
  }
  if (url.origin !== origin) return 'bypass';
  if (isApiPath(url.pathname)) return 'bypass';
  if (request.mode === 'navigate') return 'navigation';
  // Only exact files of this build (no query strings: the hashed names already carry the version).
  if (!url.search && precached.has(url.pathname)) return 'precache';
  return 'bypass';
}

/** A notification's page: a path of this app only (anything else opens the notification centre). */
export function safeNotificationUrl(value, origin) {
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || isApiPath(url.pathname)) return '/notifications';
    return `${url.pathname}${url.search}`;
  } catch {
    return '/notifications';
  }
}

/** The text a push may show: the generic title and body the server sent, trimmed; EduTrack's otherwise. */
export function notificationText(data) {
  const title = typeof data?.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 80) : 'Kormeer platform';
  const body = typeof data?.body === 'string' ? data.body.trim().slice(0, 200) : '';
  return { title, body };
}
