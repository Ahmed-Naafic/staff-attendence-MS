/*
 * The installable web app's state in the browser (docs/pwa.md): whether a new version is waiting,
 * whether the browser offers installation, and whether the app already runs installed. One small
 * store that React reads with useSyncExternalStore (usePwa.js); the functions here have no React.
 */

let state = { updateReady: false, canPrompt: false, installed: false };
const listeners = new Set();
let waitingWorker = null;
let deferredPrompt = null;

const set = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const getPwaState = () => state;
export function subscribePwa(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the page runs as the installed app (standalone window, or iOS home-screen app). */
export function isStandalone(win = globalThis.window) {
  if (!win) return false;
  return Boolean(win.matchMedia?.('(display-mode: standalone)').matches || win.matchMedia?.('(display-mode: window-controls-overlay)').matches || win.navigator?.standalone === true);
}

/**
 * How this browser installs the app → 'installed' | 'prompt' (the browser's own dialog) | 'ios'
 * (Safari on iPhone/iPad: Share → Add to Home Screen) | 'safari' (Safari on a Mac: File → Add to Dock)
 * | 'manual' (the browser's menu, e.g. Chrome or Edge before they offer the dialog) | 'unsupported'
 * (Firefox on a computer has no installation).
 */
export function installMode({ standalone, canPrompt, userAgent = '', maxTouchPoints = 0 }) {
  if (standalone) return 'installed';
  if (canPrompt) return 'prompt';
  const ua = userAgent;
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (iOS) return 'ios';
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\/|Firefox\//.test(ua);
  if (safari) return 'safari';
  if (/Firefox\//.test(ua) && !/Android/.test(ua)) return 'unsupported';
  return 'manual';
}

/** Starts listening for the browser's install offer (call once, as early as possible). */
export function watchInstall(win = globalThis.window) {
  if (!win) return;
  set({ installed: isStandalone(win) });
  win.addEventListener('beforeinstallprompt', (event) => {
    // Keep the browser's offer for the "Install EduTrack" action instead of its own banner.
    event.preventDefault();
    deferredPrompt = event;
    set({ canPrompt: true });
  });
  win.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    set({ canPrompt: false, installed: true });
  });
  win.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', (e) => set({ installed: e.matches || isStandalone(win) }));
}

/** Shows the browser's install dialog → 'accepted' | 'dismissed' | 'unavailable'. The offer can be used once. */
export async function promptInstall() {
  const event = deferredPrompt;
  if (!event) return 'unavailable';
  deferredPrompt = null;
  set({ canPrompt: false });
  await event.prompt();
  const choice = await event.userChoice.catch(() => ({ outcome: 'dismissed' }));
  return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
}

/**
 * Registers /sw.js (production builds only) and watches for a new version: when one has installed
 * and waits, `updateReady` turns true. A failure only logs: the app works without a worker.
 */
export function registerServiceWorker({ enabled, win = globalThis.window } = {}) {
  const sw = win?.navigator?.serviceWorker;
  if (!enabled || !sw) return;
  const start = async () => {
    try {
      const registration = await sw.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      watchRegistration(registration, sw);
      // Look for a new version when the app comes back to the foreground, and every hour.
      win.document.addEventListener('visibilitychange', () => {
        if (win.document.visibilityState === 'visible') registration.update().catch(() => {});
      });
      win.setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
    } catch (error) {
      console.warn('[pwa] The service worker could not be registered:', error?.message ?? error);
    }
  };
  if (win.document.readyState === 'complete') start();
  else win.addEventListener('load', start, { once: true });
}

function watchRegistration(registration, sw) {
  // A worker that installs while another controls the page is a new version (the very first one is not).
  const waitFor = (worker) => {
    if (!worker) return;
    const check = () => {
      if (worker.state === 'installed' && sw.controller) {
        waitingWorker = worker;
        set({ updateReady: true });
      } else if (worker.state === 'redundant' && waitingWorker === worker) {
        // The new version failed to install or was replaced: keep using the current one.
        waitingWorker = null;
        set({ updateReady: false });
      }
    };
    check();
    worker.addEventListener('statechange', check);
  };
  if (registration.waiting) waitFor(registration.waiting);
  registration.addEventListener('updatefound', () => waitFor(registration.installing));
}

/** The user chose to update: the waiting version takes over and the page reloads once it controls it. */
export function applyUpdate(win = globalThis.window) {
  const sw = win?.navigator?.serviceWorker;
  if (!waitingWorker || !sw) return false;
  let reloaded = false;
  sw.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    win.location.reload();
  });
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

/** Tests only: puts the store back to its first state. */
export function resetPwaStateForTests(patch = {}) {
  state = { updateReady: false, canPrompt: false, installed: false, ...patch };
  waitingWorker = null;
  deferredPrompt = null;
}

/**
 * On an iPhone or iPad: whether this is Safari (Share → Add to Home Screen is surest there) or another
 * browser (Chrome, Firefox, Edge, Google app… on iOS) → 'safari' | 'other'.
 */
export function iosBrowser(userAgent = '') {
  return /CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\/|GSA\/|FBAN|FBAV|Instagram|Line\//.test(userAgent) ? 'other' : 'safari';
}
