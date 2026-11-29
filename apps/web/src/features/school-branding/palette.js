/*
 * School branding colours (docs/branding/branding.md → Colours). Pure functions, no dependencies.
 * A COPY of backend/src/features/school-branding/palette.js (backend/test/palette.test.js keeps them equal).
 * The web app has the same file (apps/web/src/features/school-branding/palette.js) for the editor and
 * its live preview; backend/test/palette.test.js checks the two give the same results. The backend's
 * answer is the one that counts: it validates every draft and refuses to publish an unreadable palette.
 *
 * A palette is a flat object of PALETTE_KEYS → '#rrggbb' for one mode (light or dark). Only the brand
 * part of the design system is branded: status colours (success, warning, error, info) stay EduTrack's
 * so their meaning never changes.
 */

export const HEX = /^#[0-9a-f]{6}$/;

/** Every branded token of one mode (web CSS variable --color-<kebab> unless CSS_NAMES says otherwise). */
export const PALETTE_KEYS = [
  'primary', 'onPrimary', 'secondary',
  'accent', 'accentHover', 'accentSoft', 'accentFg', 'onAccent',
  'interactive', 'interactiveHover', 'interactiveSoft', 'onInteractive',
  'primaryAction', 'primaryActionHover', 'onPrimaryAction',
  'page', 'surface', 'elevated', 'muted',
  'fg', 'fgSecondary', 'fgMuted',
  'border', 'borderStrong', 'focus',
  'sidebar', 'sidebarFg', 'sidebarFgStrong', 'sidebarFgMuted', 'sidebarHover', 'sidebarHoverFg', 'sidebarActive', 'sidebarActiveFg', 'sidebarActiveBar',
  'chart1', 'chart2',
  'brandPrimary', 'brandAccent', 'tilePrimary', 'tilePrimaryFg', 'tileAccent', 'tileAccentFg',
];

/** Web CSS variable names that are not the plain kebab-case of the key (the design system's names). */
export const CSS_NAMES = { brandPrimary: 'brand-navy', brandAccent: 'brand-gold', tilePrimary: 'tile-navy', tilePrimaryFg: 'tile-navy-fg', tileAccent: 'tile-gold', tileAccentFg: 'tile-gold-fg', chart1: 'chart-1', chart2: 'chart-2' };
export const cssVar = (key) => `--color-${CSS_NAMES[key] ?? key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/**
 * Text/background pairs that must be readable (WCAG 2.1 AA): 4.5:1 for text, 3:1 for focus rings and
 * chart marks (non-text). [foreground, background, minimum, what it is].
 */
export const CONTRAST_CHECKS = [
  ['fg', 'page', 4.5, 'Text on the page'],
  ['fg', 'surface', 4.5, 'Text on cards'],
  ['fgSecondary', 'surface', 4.5, 'Secondary text on cards'],
  ['fgMuted', 'surface', 4.5, 'Muted text on cards'],
  ['onPrimary', 'primary', 4.5, 'Text on the primary colour'],
  ['onPrimaryAction', 'primaryAction', 4.5, 'Text on primary buttons'],
  ['onPrimaryAction', 'primaryActionHover', 4.5, 'Text on primary buttons (hover)'],
  ['onAccent', 'accent', 4.5, 'Text on the accent colour'],
  ['accentFg', 'surface', 4.5, 'Accent-coloured text on cards'],
  ['onInteractive', 'interactive', 4.5, 'Text on interactive elements'],
  ['interactive', 'surface', 4.5, 'Links on cards'],
  ['sidebarFg', 'sidebar', 4.5, 'Sidebar text'],
  ['sidebarFgStrong', 'sidebar', 4.5, 'Sidebar headings'],
  ['sidebarFgMuted', 'sidebar', 4.5, 'Sidebar secondary text'],
  ['sidebarHoverFg', 'sidebarHover', 4.5, 'Sidebar item under the pointer'],
  ['sidebarActiveFg', 'sidebarActive', 4.5, 'Selected sidebar item'],
  ['tilePrimaryFg', 'tilePrimary', 4.5, 'Text on primary tiles'],
  ['tileAccentFg', 'tileAccent', 4.5, 'Text on accent tiles'],
  ['focus', 'surface', 3, 'Focus outline'],
  ['chart1', 'surface', 3, 'First chart colour'],
  ['chart2', 'surface', 3, 'Second chart colour'],
];

// ---- colour maths -------------------------------------------------------------------------------------

export const normalizeHex = (v) => {
  if (typeof v !== 'string') return null;
  let s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return HEX.test(s) ? s : null;
};
const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const toHex = (rgb) => `#${rgb.map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')).join('')}`;

export function toHsl(hex) {
  const [r, g, b] = toRgb(hex).map((n) => n / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

export function fromHsl(h, s, l) {
  const hh = (((h % 360) + 360) % 360) / 360;
  const ss = clamp(s, 0, 100) / 100;
  const ll = clamp(l, 0, 100) / 100;
  if (ss === 0) return toHex([ll * 255, ll * 255, ll * 255]);
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  const f = (t) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return toHex([f(hh + 1 / 3) * 255, f(hh) * 255, f(hh - 1 / 3) * 255]);
}

/** a mixed into b: weight 1 → a, 0 → b. */
export const mix = (a, b, weight) => {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex(x.map((v, i) => v * weight + y[i] * (1 - weight)));
};

export function luminance(hex) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio (1–21), rounded down to 2 decimals so 4.499 never passes 4.5. */
export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.floor(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100;
}

const INK = '#0d1932';
const WHITE = '#ffffff';
/** The more readable of white and near-black on a background. */
export const readableOn = (bg) => (contrast(WHITE, bg) >= contrast(INK, bg) ? WHITE : INK);

/**
 * `color` made darker (on a light background) or lighter (on a dark one), keeping its hue, until it
 * reaches `ratio` against `bg`. Returns the closest it can get when the ratio is impossible.
 */
export function ensureContrast(color, bg, ratio) {
  if (contrast(color, bg) >= ratio) return color;
  const [h, s, l] = toHsl(color);
  const darker = luminance(bg) > 0.18;
  for (let step = 1; step <= 100; step += 1) {
    const next = fromHsl(h, s, darker ? l - step : l + step);
    if (contrast(next, bg) >= ratio) return next;
  }
  return darker ? '#000000' : WHITE;
}

/** A background that keeps `text` readable at `ratio`, moving it away from the text's lightness. */
function backgroundFor(color, text, ratio) {
  if (contrast(text, color) >= ratio) return color;
  const [h, s, l] = toHsl(color);
  const lighter = luminance(text) < 0.18; // dark text → make the background lighter
  for (let step = 1; step <= 100; step += 1) {
    const next = fromHsl(h, s, lighter ? l + step : l - step);
    if (contrast(text, next) >= ratio) return next;
  }
  return lighter ? WHITE : '#000000';
}

const shift = (hex, dl) => {
  const [h, s, l] = toHsl(hex);
  return fromHsl(h, s, l + dl);
};
const tone = (hex, s, l) => fromHsl(toHsl(hex)[0], Math.min(toHsl(hex)[1], s), l);

/** A filled colour with its text colour: the text is white or ink; the fill moves when neither reads. */
function filled(color, ratio = 4.5) {
  const text = readableOn(color);
  return { fill: backgroundFor(color, text, ratio), text };
}

// ---- palette generation ---------------------------------------------------------------------------------

/**
 * Light and dark palettes from three brand colours. Every CONTRAST_CHECKS pair passes by
 * construction (the colours are moved, keeping their hue, where needed).
 */
export function generatePalettes(colors) {
  const primary = normalizeHex(colors?.primary) ?? '#001d31';
  const secondary = normalizeHex(colors?.secondary) ?? '#73819a';
  const accent = normalizeHex(colors?.accent) ?? '#d6982d';
  return { light: lightPalette(primary, secondary, accent), dark: darkPalette(primary, secondary, accent) };
}

function lightPalette(primary, secondary, accent) {
  const page = mix(primary, '#f8fafc', 0.02);
  const surface = WHITE;
  const fg = ensureContrast(tone(primary, 45, 13), page, 7);
  const prim = filled(primary);
  const action = filled(prim.fill);
  const actionHover = backgroundFor(shift(action.fill, action.text === WHITE ? -6 : 6), action.text, 4.5);
  const acc = filled(accent);
  const interactive = ensureContrast(toHsl(secondary)[1] > 25 ? secondary : primary, surface, 4.5);
  const interactiveText = readableOn(interactive);
  const accentSoft = mix(accent, WHITE, 0.12);
  const tilePrimary = mix(primary, WHITE, 0.08);
  const sidebarHover = backgroundFor(shift(action.fill, action.text === WHITE ? 8 : -8), action.text, 4.5);
  return {
    primary: prim.fill,
    onPrimary: prim.text,
    secondary: ensureContrast(secondary, surface, 3),
    accent: acc.fill,
    accentHover: backgroundFor(shift(acc.fill, -6), acc.text, 4.5),
    accentSoft,
    accentFg: ensureContrast(accent, surface, 4.5),
    onAccent: acc.text,
    interactive,
    interactiveHover: backgroundFor(shift(interactive, -6), interactiveText, 4.5),
    interactiveSoft: mix(interactive, WHITE, 0.1),
    onInteractive: interactiveText,
    primaryAction: action.fill,
    primaryActionHover: actionHover,
    onPrimaryAction: action.text,
    page,
    surface,
    elevated: WHITE,
    muted: tone(primary, 30, 95),
    fg,
    fgSecondary: ensureContrast(tone(primary, 18, 34), surface, 4.5),
    fgMuted: ensureContrast(tone(primary, 14, 42), surface, 4.5),
    border: tone(primary, 25, 89),
    borderStrong: tone(primary, 18, 72),
    focus: ensureContrast(interactive, surface, 3),
    sidebar: page,
    sidebarFg: fg,
    sidebarFgStrong: ensureContrast(prim.fill, page, 4.5),
    sidebarFgMuted: ensureContrast(tone(primary, 14, 40), page, 4.5),
    sidebarHover,
    sidebarHoverFg: action.text,
    sidebarActive: action.fill,
    sidebarActiveFg: action.text,
    sidebarActiveBar: acc.fill,
    chart1: ensureContrast(primary, surface, 3),
    chart2: ensureContrast(accent, surface, 3),
    brandPrimary: prim.fill,
    brandAccent: acc.fill,
    tilePrimary,
    tilePrimaryFg: ensureContrast(primary, tilePrimary, 4.5),
    tileAccent: accentSoft,
    tileAccentFg: ensureContrast(accent, accentSoft, 4.5),
  };
}

function darkPalette(primary, secondary, accent) {
  const [h, s] = toHsl(primary);
  const sat = Math.min(s, 45);
  const page = fromHsl(h, sat, 9);
  const surface = fromHsl(h, sat, 13);
  const fg = ensureContrast(fromHsl(h, 20, 93), surface, 7);
  const lightAccent = ensureContrast(accent, surface, 4.5);
  const acc = filled(lightAccent);
  const action = acc;
  // Light on dark: dark text on it, lightened until both the text and the cards around it read.
  const interactive = backgroundFor(ensureContrast(shift(toHsl(secondary)[1] > 25 ? secondary : primary, 25), surface, 4.5), INK, 4.5);
  const interactiveText = INK;
  const accentSoft = mix(lightAccent, surface, 0.16);
  const tilePrimary = mix(ensureContrast(primary, surface, 3), surface, 0.18);
  return {
    primary: page,
    onPrimary: ensureContrast(fromHsl(h, 20, 93), page, 4.5),
    secondary: ensureContrast(secondary, surface, 3),
    accent: acc.fill,
    accentHover: backgroundFor(shift(acc.fill, 6), acc.text, 4.5),
    accentSoft,
    accentFg: ensureContrast(lightAccent, surface, 4.5),
    onAccent: acc.text,
    interactive,
    interactiveHover: backgroundFor(shift(interactive, 6), interactiveText, 4.5),
    interactiveSoft: mix(interactive, surface, 0.16),
    onInteractive: interactiveText,
    primaryAction: action.fill,
    primaryActionHover: backgroundFor(shift(action.fill, 6), action.text, 4.5),
    onPrimaryAction: action.text,
    page,
    surface,
    elevated: fromHsl(h, sat, 16),
    muted: fromHsl(h, sat, 15),
    fg,
    fgSecondary: ensureContrast(fromHsl(h, 15, 77), surface, 4.5),
    fgMuted: ensureContrast(fromHsl(h, 12, 62), surface, 4.5),
    border: fromHsl(h, sat, 19),
    borderStrong: fromHsl(h, sat, 30),
    focus: ensureContrast(lightAccent, surface, 3),
    sidebar: page,
    sidebarFg: ensureContrast(fromHsl(h, 15, 88), page, 4.5),
    sidebarFgStrong: ensureContrast(WHITE, page, 4.5),
    sidebarFgMuted: ensureContrast(fromHsl(h, 12, 66), page, 4.5),
    sidebarHover: backgroundFor(fromHsl(toHsl(lightAccent)[0], 30, 24), WHITE, 4.5),
    sidebarHoverFg: WHITE,
    sidebarActive: action.fill,
    sidebarActiveFg: action.text,
    sidebarActiveBar: page,
    chart1: ensureContrast(lightAccent, surface, 3),
    chart2: ensureContrast(shift(lightAccent, 10), surface, 3),
    brandPrimary: ensureContrast(primary, surface, 3),
    brandAccent: acc.fill,
    tilePrimary,
    tilePrimaryFg: ensureContrast(fromHsl(h, 40, 80), tilePrimary, 4.5),
    tileAccent: accentSoft,
    tileAccentFg: ensureContrast(lightAccent, accentSoft, 4.5),
  };
}

// ---- validation ---------------------------------------------------------------------------------------

/** Problems with one palette's shape: { key: message } (empty when valid). */
export function paletteShapeProblems(palette) {
  const out = {};
  if (!palette || typeof palette !== 'object' || Array.isArray(palette)) return { _: 'A palette is an object of colours.' };
  for (const k of Object.keys(palette)) if (!PALETTE_KEYS.includes(k)) out[k] = 'Unknown colour.';
  for (const k of PALETTE_KEYS) if (!HEX.test(palette[k] ?? '')) out[k] = 'A colour like #1a2b3c.';
  return out;
}

/**
 * Failed contrast pairs of both palettes: [{ mode, foreground, background, ratio, required, label }].
 * An empty list means every essential combination is readable.
 */
export function contrastFailures(palettes) {
  const out = [];
  for (const mode of ['light', 'dark']) {
    const p = palettes?.[mode];
    if (!p) continue;
    for (const [fg, bg, required, label] of CONTRAST_CHECKS) {
      if (!HEX.test(p[fg] ?? '') || !HEX.test(p[bg] ?? '')) continue;
      const ratio = contrast(p[fg], p[bg]);
      if (ratio < required) out.push({ mode, foreground: fg, background: bg, ratio, required, label });
    }
  }
  return out;
}
