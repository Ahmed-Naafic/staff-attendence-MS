import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTheme } from '../../app/providers/ThemeProvider.jsx';
import { pick } from '../../i18n/index.js';
import { apiRequest, apiUrl } from '../../lib/api.js';
import { applyBranding, logoFor } from '../school-branding/brandingTheme.js';
import { DEFAULT_PLATFORM_NAME, validImagePath, validPlatformName } from './brandingRules.js';
import { chooseSchool, readDeviceSchool, saveDeviceSchool } from './deviceSchool.js';
import { isStandalone } from '../../pwa/pwaState.js';

const BrandingContext = createContext(null);

const fromResponse = (data) => ({
  name: validPlatformName(data?.platformName),
  logoPath: validImagePath(data?.logoUrl),
  faviconPath: validImagePath(data?.faviconUrl),
  androidAppUrl: typeof data?.androidAppUrl === 'string' && /^https:\/\//i.test(data.androidAppUrl) ? data.androidAppUrl : null,
  host: data?.school ?? null,
  loaded: true,
});
const EMPTY = { name: null, logoPath: null, faviconPath: null, androidAppUrl: null, host: null, loaded: true };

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

  // The installed app's school on this device (signed out at the central address): see deviceSchool.js.
  const [device, setDevice] = useState(() => readDeviceSchool());
  const standalone = isStandalone();
  const { school, source } = chooseSchool({ host: state.host, account, device, standalone });
  const accountKey = account ? `${account.id}-${account.version}` : account === null ? 'none' : null;
  useEffect(() => {
    if (!standalone || accountKey === null) return undefined;
    // Signed in without school branding (Super Admin, or branding off): the device keeps no school.
    if (accountKey === 'none') {
      saveDeviceSchool(null);
      setDevice(null);
      return undefined;
    }
    let active = true;
    apiRequest('/pwa/device-token', { quietUnauthorized: true })
      .then(({ token }) => {
        if (!active) return;
        const next = token ? { token, branding: account } : null;
        saveDeviceSchool(next);
        setDevice(next);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // account is read when its key changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standalone, accountKey]);
  // Signed out on the device's school: its current public branding (or none any more).
  const deviceToken = source === 'device' ? device.token : null;
  useEffect(() => {
    if (!deviceToken) return undefined;
    let active = true;
    apiRequest('/pwa/device-branding', { query: { device: deviceToken }, quietUnauthorized: true })
      .then(({ school: current }) => {
        if (!active) return;
        const next = current ? { token: deviceToken, branding: current } : null;
        saveDeviceSchool(next);
        setDevice(next);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [deviceToken]);
  /** "Not your school?": the device forgets its school (EduTrack's pages again until the next sign-in). */
  const forgetDeviceSchool = useCallback(() => {
    saveDeviceSchool(null);
    setDevice(null);
  }, []);
  useEffect(() => {
    if (state.loaded || account !== undefined) applyBranding(school ?? null);
  }, [school, state.loaded, account]);

  const platformLogoUrl = state.logoPath ? apiUrl(state.logoPath) : null;
  const platformFaviconUrl = state.faviconPath ? apiUrl(state.faviconPath) : null;
  // The browser-tab icon: the school's favicon, else the platform's, else EduTrack's icon.
  useFavicon(school?.assets?.favicon || platformFaviconUrl);
  // Installable app (docs/pwa.md): the home-screen icon and the window colour follow the shown school.
  useAppHead(school, deviceToken);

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
      /** The Android staff app's download link (Platform Settings → General), or null. */
      androidAppUrl: state.androidAppUrl ?? null,
      loaded: state.loaded,
      setPlatformName,
      setBrandingImages,
      setAccountBranding,
      school: school ?? null,
      /** Where the shown school comes from: 'host' (its address), 'account', 'device' (the installed app) or null. */
      schoolSource: source,
      forgetDeviceSchool,
      /** The name to show: the school's display name in the page's language, else the platform name. */
      displayName: (identity && pick(identity.displayName)) || platformName,
      shortName: (identity && (pick(identity.shortName) || pick(identity.displayName))) || platformName,
      tagline: (identity && pick(identity.tagline)) || '',
      /** The logo to show: the school's for the theme, else the platform logo, else null (built-in mark). */
      logo: logoFor(school, theme) || platformLogoUrl,
    };
  }, [state, school, source, theme, platformLogoUrl, platformFaviconUrl, setPlatformName, setBrandingImages, setAccountBranding, forgetDeviceSchool]);
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

const EDUTRACK_FAVICON = '/icons/favicon-48.png';
const EDUTRACK_TOUCH_ICON = '/icons/apple-touch-icon.png';
const EDUTRACK_THEME = '#082f35';
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** One <link> or <meta> of the page head, created when missing. */
function headElement(selector, create) {
  let el = document.querySelector(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  return el;
}

/**
 * The installed app's look for the shown school: its App icon for iOS home screens and its primary
 * colour for the window (EduTrack's otherwise). The manifest itself is generated per address by the
 * server; browsers may take a while to refresh an installed app's name and icon (docs/pwa.md).
 */
function useAppHead(school, deviceToken = null) {
  const icon = school?.assets?.appIcon || school?.assets?.favicon || EDUTRACK_TOUCH_ICON;
  const primary = school?.colors?.primary;
  const color = HEX_COLOR.test(primary ?? '') ? primary : EDUTRACK_THEME;
  const title = (school?.identity?.shortName?.en || school?.identity?.displayName?.en || '').trim() || 'Kormeer platform';
  // A new link address makes the browser read the manifest again once the shown school changes (e.g.
  // after signing in). The value is only a cache key: the server picks the school from the address or
  // the session, never from it.
  const manifestKey = school ? `${school.id}-${school.version}` : 'edutrack';
  useEffect(() => {
    if (typeof document === 'undefined') return;
    headElement('link[rel="apple-touch-icon"]', () => Object.assign(document.createElement('link'), { rel: 'apple-touch-icon' })).href = icon;
    headElement('meta[name="theme-color"]', () => Object.assign(document.createElement('meta'), { name: 'theme-color' })).content = color;
    headElement('meta[name="apple-mobile-web-app-title"]', () => Object.assign(document.createElement('meta'), { name: 'apple-mobile-web-app-title' })).content = title;
    const manifest = headElement('link[rel="manifest"]', () => Object.assign(document.createElement('link'), { rel: 'manifest', crossOrigin: 'use-credentials' }));
    // Signed out in the installed app: the server-signed device token keeps the device's school (the server verifies it).
    manifest.href = `/api/pwa/manifest.webmanifest?v=${encodeURIComponent(manifestKey)}${deviceToken ? `&device=${encodeURIComponent(deviceToken)}` : ''}`;
  }, [icon, color, title, manifestKey, deviceToken]);
}

/** Points the page's <link rel="icon"> at `href`, or back to EduTrack's icon when null. */
function useFavicon(href) {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = href ?? EDUTRACK_FAVICON;
    link.type = 'image/png';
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
