/*
 * Applies a school's published branding to the web app (docs/branding/branding.md → Web): its light
 * and dark palettes as CSS variables (one <style> element, so the user's own light/dark choice keeps
 * working through data-theme), its font combination and the browser tab's name (the favicon is set by BrandingProvider). EduTrack's
 * own tokens in index.css stay underneath: removing the style restores them.
 *
 * The last applied branding is kept in localStorage (display data only: colours, names, image URLs)
 * so index.html can paint the right colours before React starts.
 */
import { cssVar, HEX, PALETTE_KEYS } from './palette.js';

export const FONT_STACKS = {
  'inter-noto-arabic': '"Inter Variable", "Noto Sans Arabic", ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif',
  noto: '"Noto Sans", "Noto Sans Arabic", ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif',
  'plex-arabic': '"Noto Sans", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif',
};
export const CACHE_KEY = 'edutrack-branding';
const STYLE_ID = 'school-branding';

/** The CSS for a branding's palettes (only valid colours; anything else keeps EduTrack's). */
export function brandingCss(branding, { scope = ':root' } = {}) {
  if (!branding?.palettes) return '';
  const block = (palette) =>
    PALETTE_KEYS.filter((k) => HEX.test(palette?.[k] ?? ''))
      .map((k) => `${cssVar(k)}:${palette[k]};`)
      .join('');
  const font = FONT_STACKS[branding.font];
  const fontRule = font ? `--font-sans:${font};` : '';
  if (scope === ':root') {
    return `:root:root,:root:root[data-theme="light"]{${block(branding.palettes.light)}${fontRule}}:root:root[data-theme="dark"]{${block(branding.palettes.dark)}}`;
  }
  // A preview container: its own data-preview-theme decides the mode.
  return `${scope}[data-preview-theme="light"]{${block(branding.palettes.light)}${fontRule}}${scope}[data-preview-theme="dark"]{${block(branding.palettes.dark)}${fontRule}}`;
}

/** Applies (or, with null, removes) a branding on the page. */
export function applyBranding(branding) {
  if (typeof document === 'undefined') return;
  let style = document.getElementById(STYLE_ID);
  if (!branding) {
    style?.remove();
    cacheBranding(null);
    return;
  }
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = brandingCss(branding);
  cacheBranding(branding);
}

export function cacheBranding(branding) {
  try {
    if (!branding) globalThis.localStorage?.removeItem(CACHE_KEY);
    else globalThis.localStorage?.setItem(CACHE_KEY, JSON.stringify({ id: branding.id, version: branding.version, font: branding.font, palettes: branding.palettes, identity: branding.identity, assets: branding.assets, css: brandingCss(branding) }));
  } catch {
    // Storage may be unavailable: the branding still applies, only the first paint may show EduTrack's colours.
  }
}

/** The logo to show for the current theme (dark logo in dark mode when there is one). */
export const logoFor = (branding, theme) => (theme === 'dark' ? branding?.assets?.logoDark || branding?.assets?.logoLight : branding?.assets?.logoLight) || null;
