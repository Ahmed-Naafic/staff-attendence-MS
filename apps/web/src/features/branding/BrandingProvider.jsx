import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTheme } from '../../app/providers/ThemeProvider.jsx';
import { pick } from '../../i18n/index.js';
import { apiRequest, apiUrl } from '../../lib/api.js';
import { applyBranding, logoFor } from '../school-branding/brandingTheme.js';
import { DEFAULT_PLATFORM_NAME, validImagePath, validPlatformName } from './brandingRules.js';

const BrandingContext = createContext(null);

const fromResponse = (data) => ({
  name: validPlatformName(data?.platformName),
  logoPath: validImagePath(data?.logoUrl),
  faviconPath: validImagePath(data?.faviconUrl),
  host: data?.school ?? null,
  loaded: true,
});
const EMPTY = { name: null, logoPath: null, faviconPath: null, host: null, loaded: true };

/**
 * Platform and school branding (docs/branding/branding.md → Web).
 *
 * - The platform name, logo and favicon (sidebar, browser tab, landing and sign-in pages) are read once
 *   from the public endpoint (GET /api/branding, no sign-in), checked against the Branding rules; when
 *   the name is not set, invalid, or the request fails, EduTrack is shown, and without a logo the
 *   built-in mark.
 * - The school branding shown:
 *     signed out  → the public branding of the school owning this host (GET /api/branding?host=), if any;
 *     signed in   → the branding of the account's own school (the session's context.branding), never
 *                   the host's: a host only decides what a visitor sees before signing in.
 *   The Super Admin platform always keeps the platform branding (its context.branding is null).
 *   A school's logo and favicon replace the platform's; without them the platform's are shown.
 * Until the request settles `loaded` is false, so callers can avoid showing one name, then another.
 */
export function BrandingProvider({ children }) {
  const [state, setState] = useState({ name: null, logoPath: null, faviconPath: null, host: null, loaded: false });
  // undefined: signed out (the host decides); null or a branding: the signed-in account's.
  const [account, setAccount] = useState(undefined);
  const { theme } = useTheme();

  useEffect(() => {
    let active = true;
    const host = typeof window === 'undefined' ? '' : window.location.hostname;
    apiRequest('/branding', { query: { host }, quietUnauthorized: true }).then(
      (data) => active && setState(fromResponse(data)),
      () => active && setState(EMPTY),
    );
    return () => {
      active = false;
    };
  }, []);

  const school = account === undefined ? state.host : account;
  useEffect(() => {
    if (state.loaded || account !== undefined) applyBranding(school ?? null);
  }, [school, state.loaded, account]);

  const platformLogoUrl = state.logoPath ? apiUrl(state.logoPath) : null;
  const platformFaviconUrl = state.faviconPath ? apiUrl(state.faviconPath) : null;
  // The browser-tab icon: the school's favicon, else the platform's (none set: the page's blank icon).
  useFavicon(school?.assets?.favicon || platformFaviconUrl);

  // After a Super Admin saves a new name, the whole app shows it without reloading.
  const setPlatformName = useCallback((value) => setState((s) => ({ ...s, name: validPlatformName(value), loaded: true })), []);
  // After a platform logo or favicon is uploaded or removed: the public branding the API answered with.
  const setBrandingImages = useCallback(
    (data) => setState((s) => ({ ...s, logoPath: validImagePath(data?.logoUrl), faviconPath: validImagePath(data?.faviconUrl), loaded: true })),
    [],
  );
  // The session tells the branding of the signed-in account (undefined again when signed out).
  const setAccountBranding = useCallback((value) => setAccount(value), []);

  const value = useMemo(() => {
    const platformName = state.name ?? DEFAULT_PLATFORM_NAME;
    const identity = school?.identity;
    return {
      platformName,
      logoUrl: platformLogoUrl,
      faviconUrl: platformFaviconUrl,
      loaded: state.loaded,
      setPlatformName,
      setBrandingImages,
      setAccountBranding,
      school: school ?? null,
      /** The name to show: the school's display name in the page's language, else the platform name. */
      displayName: (identity && pick(identity.displayName)) || platformName,
      shortName: (identity && (pick(identity.shortName) || pick(identity.displayName))) || platformName,
      tagline: (identity && pick(identity.tagline)) || '',
      /** The logo to show: the school's for the theme, else the platform logo, else null (built-in mark). */
      logo: logoFor(school, theme) || platformLogoUrl,
    };
  }, [state, school, theme, platformLogoUrl, platformFaviconUrl, setPlatformName, setBrandingImages, setAccountBranding]);
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

/** Points the page's <link rel="icon"> at `href`, or back to the blank icon when null. */
function useFavicon(href) {
  useEffect(() => {
    if (typeof document === 'undefined') return;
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
 * { platformName (never empty: EduTrack when unavailable), logoUrl, faviconUrl (the platform's, null
 * when not set), loaded, setPlatformName, setBrandingImages, setAccountBranding, school (the published
 * school branding shown, or null), displayName, shortName, tagline, logo (school logo for the theme,
 * else the platform logo, or null) }.
 */
export function useBranding() {
  const context = useContext(BrandingContext);
  if (!context) throw new Error('useBranding must be used inside <BrandingProvider>.');
  return context;
}
