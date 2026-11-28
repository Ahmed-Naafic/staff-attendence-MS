import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiRequest, apiUrl } from '../../lib/api.js';
import { DEFAULT_PLATFORM_NAME, validImagePath, validPlatformName } from './brandingRules.js';

const BrandingContext = createContext(null);

const fromResponse = (data) => ({
  name: validPlatformName(data?.platformName),
  logoPath: validImagePath(data?.logoUrl),
  faviconPath: validImagePath(data?.faviconUrl),
  loaded: true,
});
const EMPTY = { name: null, logoPath: null, faviconPath: null, loaded: true };

/**
 * The platform name, logo and favicon shown in the sidebar, the browser tab and the landing and
 * sign-in pages. Read once from the public endpoint (GET /api/branding, no sign-in). The response is
 * checked against the Branding rules; when the name is not set, invalid, or the request fails,
 * EduTrack is shown, and without a logo the built-in mark is shown.
 * Until the request settles `loaded` is false, so callers can avoid showing one name, then another.
 */
export function BrandingProvider({ children }) {
  const [state, setState] = useState({ name: null, logoPath: null, faviconPath: null, loaded: false });

  useEffect(() => {
    let active = true;
    apiRequest('/branding', { quietUnauthorized: true }).then(
      (data) => active && setState(fromResponse(data)),
      () => active && setState(EMPTY),
    );
    return () => {
      active = false;
    };
  }, []);

  // The browser-tab icon follows the saved favicon (none set: the page's blank icon).
  useFavicon(state.faviconPath ? apiUrl(state.faviconPath) : null);

  // After a Super Admin saves a new name, the whole app shows it without reloading.
  const setPlatformName = useCallback((value) => setState((s) => ({ ...s, name: validPlatformName(value), loaded: true })), []);
  // After a logo or favicon is uploaded or removed: the public branding the API answered with.
  const setBrandingImages = useCallback(
    (data) => setState((s) => ({ ...s, logoPath: validImagePath(data?.logoUrl), faviconPath: validImagePath(data?.faviconUrl), loaded: true })),
    [],
  );

  const value = useMemo(
    () => ({
      platformName: state.name ?? DEFAULT_PLATFORM_NAME,
      logoUrl: state.logoPath ? apiUrl(state.logoPath) : null,
      faviconUrl: state.faviconPath ? apiUrl(state.faviconPath) : null,
      loaded: state.loaded,
      setPlatformName,
      setBrandingImages,
    }),
    [state, setPlatformName, setBrandingImages],
  );
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

/** Points the page's <link rel="icon"> at `href`, or back to the blank icon when null. */
function useFavicon(href) {
  useEffect(() => {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = href ?? 'data:,';
    if (href) link.type = 'image/png';
    else link.removeAttribute('type');
  }, [href]);
}

/**
 * { platformName (never empty: EduTrack when unavailable), logoUrl, faviconUrl (null when not set),
 * loaded, setPlatformName, setBrandingImages }.
 */
export function useBranding() {
  const context = useContext(BrandingContext);
  if (!context) throw new Error('useBranding must be used inside <BrandingProvider>.');
  return context;
}
