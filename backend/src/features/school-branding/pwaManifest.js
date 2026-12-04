import { getPublicBranding } from '../platform-settings/settings.service.js';
import { brandingOfSchool } from './branding.service.js';
import { resolveHost } from './domains.service.js';
import { generatePalettes } from './palette.js';

/*
 * The web app manifest of the installable web app (PWA), per address (docs/pwa.md):
 *   - the central address, or an address that does not resolve to a school, or a school whose
 *     branding is DEFAULT or DISABLED → EduTrack (the platform name) with EduTrack's icons;
 *   - a school subdomain or ACTIVE custom domain whose branding is ACTIVE → that school's display
 *     name, short name, primary colour and its published App icon.
 * The school comes only from the address the manifest is requested on (resolveHost, the same rule as
 * public branding and allowed origins); never from a query parameter or a client-sent id. A manifest
 * decides nothing about access: every request is still authorised by the signed-in session.
 */

export const DEFAULT_THEME = '#001d31';
export const DEFAULT_BACKGROUND = '#f8fafc';
const DEFAULT_DESCRIPTION = 'School management: attendance, students, examinations and fees.';
// EduTrack's own icons (from the approved EduTrack app icon), served by the web app itself.
export const EDUTRACK_ICONS = [
  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

const LANGS = ['en', 'so', 'ar'];
/** The first language of an Accept-Language header that EduTrack has (English otherwise). */
export function manifestLanguage(acceptLanguage) {
  for (const part of String(acceptLanguage ?? '').split(',')) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if (LANGS.includes(code)) return code;
  }
  return 'en';
}

/**
 * The address the browser installs from. The manifest request comes from the page itself, so its
 * Referer is that page (same origin); behind the web host's /api rewrite the API's own Host header is
 * the API's address, so the Referer comes first, then the proxy's forwarded host, then Host. These are
 * request headers, never a query parameter or a client-chosen school id; whatever they say, the result
 * is only that address's public display branding (an unknown address gets EduTrack's).
 */
export function requestHost(req) {
  try {
    const referer = req.get('referer');
    if (referer) return new URL(referer).host;
  } catch {
    // Not a URL: use the headers below.
  }
  const forwarded = req.get('x-forwarded-host');
  return (forwarded ? forwarded.split(',')[0] : req.get('host') ?? '').trim();
}

const text = (map, lang) => (map && (map[lang] || map.en || '').trim()) || '';
const shortOf = (name) => (name.length <= 12 ? name : name.split(/\s+/)[0].slice(0, 12));

/** The manifest object for a host and language. */
export async function manifestFor(host, lang = 'en') {
  const [platform, resolved] = await Promise.all([getPublicBranding(), resolveHost(host)]);
  const school = resolved ? await brandingOfSchool(resolved.schoolId) : null;
  const base = {
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    lang,
    dir: lang === 'ar' ? 'rtl' : 'ltr',
    categories: ['education', 'productivity'],
  };
  if (!school) {
    const name = platform.platformName ?? 'EduTrack';
    return { ...base, name, short_name: shortOf(name), description: DEFAULT_DESCRIPTION, theme_color: DEFAULT_THEME, background_color: DEFAULT_BACKGROUND, icons: EDUTRACK_ICONS };
  }
  const name = text(school.identity.displayName, lang) || platform.platformName || 'EduTrack';
  const short = text(school.identity.shortName, lang) || shortOf(name);
  const tagline = text(school.identity.tagline, lang);
  const palette = school.palettes?.light ?? generatePalettes(school.colors).light;
  // The school's published App icon (a 1024 × 1024 PNG, public and content-addressed); EduTrack's when it has none.
  const icons = school.assets.appIcon ? [{ src: school.assets.appIcon, sizes: '1024x1024', type: 'image/png', purpose: 'any' }] : EDUTRACK_ICONS;
  return {
    ...base,
    name,
    short_name: short,
    description: tagline || DEFAULT_DESCRIPTION,
    theme_color: school.colors.primary ?? DEFAULT_THEME,
    background_color: palette?.page ?? DEFAULT_BACKGROUND,
    icons,
  };
}

/** GET /api/pwa/manifest.webmanifest (public): the manifest of the address it is requested on. */
export async function serveManifest(req, res) {
  const manifest = await manifestFor(requestHost(req), manifestLanguage(req.get('accept-language')));
  // Never shared between addresses: no-store (already on every /api response) and Vary on the host.
  res.set({ 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Host, X-Forwarded-Host, Accept-Language', 'X-Content-Type-Options': 'nosniff' });
  res.send(JSON.stringify(manifest));
}
