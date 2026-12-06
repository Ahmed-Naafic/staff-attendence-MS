// After a deploy, a tab opened on the previous build still asks for that build's code files, which no
// longer exist ("Failed to fetch dynamically imported module"). The page then reloads once onto the new
// build. A second failure within a minute is shown as the error (a real outage, not a new deploy).

const KEY = 'edutrack.staleReloadAt';
const WINDOW_MS = 60_000;

/** True for the errors a browser gives when a code file of the page's build cannot be loaded. */
export function isStaleBuildError(error) {
  const text = String(error?.message ?? error ?? '');
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading (CSS )?chunk .* failed/i.test(text);
}

/** Reloads the page once per minute; returns whether it did. */
export function reloadOnce({ win = globalThis.window, now = Date.now() } = {}) {
  if (!win) return false;
  let last = 0;
  try {
    last = Number(win.sessionStorage.getItem(KEY)) || 0;
  } catch {
    /* storage blocked: still reload, the guard below stops a loop within this page */
  }
  if (now - last < WINDOW_MS) return false;
  try {
    win.sessionStorage.setItem(KEY, String(now));
  } catch {
    /* ignore */
  }
  win.location.reload();
  return true;
}

/** Wraps a dynamic import: a stale-build failure reloads the page instead of showing an error. */
export function loadFresh(load, options) {
  return load().catch((error) => {
    if (isStaleBuildError(error) && reloadOnce(options)) return new Promise(() => {});
    throw error;
  });
}

/** Vite reports a failed code-file preload as `vite:preloadError`; reload instead of failing. */
export function watchStaleBuild(win = globalThis.window) {
  win?.addEventListener?.('vite:preloadError', (event) => {
    if (reloadOnce({ win })) event.preventDefault();
  });
}
