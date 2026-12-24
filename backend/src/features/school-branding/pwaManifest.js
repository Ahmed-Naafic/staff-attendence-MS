import { schoolIdOf } from '../auth/accountSchool.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { getPublicBranding } from '../platform-settings/settings.service.js';
import { effectiveBranding, publicAssetUrl, publicVersionView } from './branding.service.js';
import { resolveHost } from './domains.service.js';
import { generatePalettes } from './palette.js';
import { verifyDeviceToken } from './deviceSchool.js';

/*
 * The web app manifest of the installable web app (PWA), per address (docs/pwa.md):
 *   - a school subdomain or ACTIVE custom domain → that school;
 *   - the central address (or one that is not a school's) → the school of the signed-in account, when
 *     the browser sends its session (the manifest link uses crossorigin="use-credentials"); EduTrack for
 *     visitors and Super Admins;
 *   - signed out in the installed app at the central address → the school of the device token the
 *     server signed after an earlier sign-in there (deviceSchool.js), so the app keeps its school;
 *   - that school with ACTIVE branding → its display name, short name, primary colour and its published
 *     App icon (the icon of its mobile app); DEFAULT or DISABLED branding → EduTrack (platform name, icons).
 * The school comes only from the address or the server-side session (resolveHost, schoolIdOf); never
 * from a query parameter or a client-sent id. A manifest decides nothing about access: every request is
 * still authorised by the signed-in session.
 */

export const DEFAULT_THEME = '#082f35';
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

/** Browsers install only with a square icon of at least this size (Chrome: 144 px). */
export const MIN_INSTALL_ICON = 144;

/**
 * The school's icons from its published images (public, content-addressed): its App icon (the icon of
 * its mobile app, 1024 × 1024), else its favicon when it is large enough to install (square PNG,
 * 144 px or more), else null (EduTrack's icons are used, never another school's).
 */
export function schoolIcons(version) {
  const icon = (asset, sizeOk) => (asset?.sha256 && sizeOk ? { src: publicAssetUrl(asset), sizes: `${asset.width}x${asset.height}`, type: 'image/png', purpose: 'any' } : null);
  const app = icon(version?.appIcon, version?.appIcon?.width >= MIN_INSTALL_ICON);
  if (app) return [app];
  const fav = version?.favicon;
  const favicon = icon(fav, fav?.width >= MIN_INSTALL_ICON && fav?.width === fav?.height && fav?.extension === 'png');
  return favicon ? [favicon] : null;
}

/** The manifest object for a host and language; `accountSchoolId`: the signed-in account's school, if any. */
export async function manifestFor(host, lang = 'en', { accountSchoolId = null, deviceSchoolId = null } = {}) {
  const [platform, resolved] = await Promise.all([getPublicBranding(), resolveHost(host)]);
  // A school's own address always names that school; elsewhere, the signed-in account's school.
  const schoolId = resolved?.schoolId ?? accountSchoolId ?? deviceSchoolId;
  const version = schoolId ? await effectiveBranding(schoolId) : null;
  const school = publicVersionView(version);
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
    const name = platform.platformName ?? 'Kormeer platform';
    return { ...base, name, short_name: shortOf(name), description: DEFAULT_DESCRIPTION, theme_color: DEFAULT_THEME, background_color: DEFAULT_BACKGROUND, icons: EDUTRACK_ICONS };
  }
  const name = text(school.identity.displayName, lang) || platform.platformName || 'Kormeer platform';
  const short = text(school.identity.shortName, lang) || shortOf(name);
  const tagline = text(school.identity.tagline, lang);
  const palette = school.palettes?.light ?? generatePalettes(school.colors).light;
  const icons = schoolIcons(version) ?? EDUTRACK_ICONS;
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

/** GET /api/pwa/manifest.webmanifest (public; the session is read when sent): the manifest of the address or account. */
export async function serveManifest(req, res) {
  // The signed-in account's school (from the server-side session; nothing when signed out or expired).
  const session = await requireAuth.lookup(req).catch(() => null);
  const accountSchoolId = session ? await schoolIdOf(session.user) : null;
  // Signed out in the installed app: the school of a device token signed by this server (never a client-chosen id).
  const deviceSchoolId = accountSchoolId ? null : verifyDeviceToken(typeof req.query.device === 'string' ? req.query.device : null);
  const manifest = await manifestFor(requestHost(req), manifestLanguage(req.get('accept-language')), { accountSchoolId, deviceSchoolId });
  // Never shared between addresses or accounts: no-store (already on every /api response) and Vary.
  res.set({ 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Host, X-Forwarded-Host, Accept-Language, Cookie', 'X-Content-Type-Options': 'nosniff' });
  res.send(JSON.stringify(manifest));
}
