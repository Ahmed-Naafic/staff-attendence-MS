/*
 * The school's published branding in the mobile app (docs/branding/branding.md → Mobile). One shared
 * EduTrack app for every school: at runtime the school's palettes replace the brand part of the app's
 * theme, its logo and names replace EduTrack's in the app, and its approved font is used. The app icon,
 * splash screen and notification icon stay EduTrack's (native, the same for every school).
 */

/** App theme key ← web palette key (light and dark each). Status colours stay EduTrack's. */
export const THEME_KEYS = {
  primary: 'primary',
  secondary: 'secondary',
  accent: 'accent',
  accentPressed: 'accentHover',
  accentSoft: 'accentSoft',
  accentFg: 'accentFg',
  onAccent: 'onAccent',
  interactive: 'interactive',
  interactiveSoft: 'interactiveSoft',
  page: 'page',
  surface: 'surface',
  muted: 'muted',
  fg: 'fg',
  fgSecondary: 'fgSecondary',
  fgMuted: 'fgMuted',
  border: 'border',
  brand: 'primary',
  onBrand: 'onPrimary',
};
const HEX = /^#[0-9a-f]{6}$/;

/** The app theme with a published palette applied (invalid colours keep EduTrack's). */
export function brandedColors(base, palette) {
  if (!palette) return base;
  const out = { ...base };
  for (const [key, from] of Object.entries(THEME_KEYS)) if (HEX.test(palette[from] ?? '')) out[key] = palette[from];
  return out;
}

/**
 * Font families (loaded in App.js from assets/fonts) for a branding font key and the app's language:
 * { regular, bold } or null for the phone's own font (EduTrack's default in Somali and English).
 * Arabic always uses an Arabic font (Noto Sans Arabic unless the school chose IBM Plex Sans Arabic).
 */
export function fontFamilies(fontKey, lang) {
  if (lang === 'ar') return fontKey === 'plex-arabic' ? { regular: 'IBMPlexSansArabic-Regular', bold: 'IBMPlexSansArabic-Bold' } : { regular: 'NotoSansArabic-Regular', bold: 'NotoSansArabic-Bold' };
  if (fontKey === 'noto' || fontKey === 'plex-arabic') return { regular: 'NotoSans-Regular', bold: 'NotoSans-Bold' };
  return null;
}

/** The family for a text style: bold for weights 600 and above. */
export const familyFor = (fonts, weight) => (fonts ? (Number(weight) >= 600 || weight === 'bold' ? fonts.bold : fonts.regular) : undefined);

export const FONT_FILES = {
  'NotoSans-Regular': require('../../assets/fonts/NotoSans-Regular.ttf'),
  'NotoSans-Bold': require('../../assets/fonts/NotoSans-Bold.ttf'),
  'NotoSansArabic-Regular': require('../../assets/fonts/NotoSansArabic-Regular.ttf'),
  'NotoSansArabic-Bold': require('../../assets/fonts/NotoSansArabic-Bold.ttf'),
  'IBMPlexSansArabic-Regular': require('../../assets/fonts/IBMPlexSansArabic-Regular.ttf'),
  'IBMPlexSansArabic-Bold': require('../../assets/fonts/IBMPlexSansArabic-Bold.ttf'),
};

const toBase64 = (bytes) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return globalThis.btoa(binary);
};

/**
 * Downloads a published logo (a public, content-addressed URL of the API) as a data URI, so it shows
 * offline too. Null when it cannot be read (the app then shows the school's name only).
 */
export async function logoDataUri(baseUrl, path, fetchImpl = globalThis.fetch) {
  if (!path) return null;
  try {
    const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${path}`);
    if (!response.ok) return null;
    const type = response.headers.get('content-type') ?? 'image/png';
    if (!/^image\/(png|jpeg|webp)$/.test(type)) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 1024 * 1024) return null;
    return `data:${type};base64,${toBase64(bytes)}`;
  } catch {
    return null;
  }
}
