import { badRequest } from '../../common/httpError.js';
import { isUuid } from '../../common/validate.js';
import { normalizeHex, paletteShapeProblems } from './palette.js';

/*
 * Request rules for school branding (Super Admin; docs/branding/branding.md). The web editor applies
 * the same limits for immediate feedback; these are the ones that count.
 */

export const LANGUAGES = ['so', 'ar', 'en'];

/** Approved, bundled font combinations (Latin + Arabic). No uploads. */
export const FONTS = {
  'inter-noto-arabic': { label: 'Inter + Noto Sans Arabic', latin: 'Inter', arabic: 'Noto Sans Arabic' },
  'noto': { label: 'Noto Sans + Noto Sans Arabic', latin: 'Noto Sans', arabic: 'Noto Sans Arabic' },
  'plex-arabic': { label: 'Noto Sans + IBM Plex Sans Arabic', latin: 'Noto Sans', arabic: 'IBM Plex Sans Arabic' },
};
export const DEFAULT_FONT = 'inter-noto-arabic';

export const IDENTITY_LIMITS = { displayName: 80, shortName: 24, tagline: 140 };

/** Accepted files per asset kind: extensions, largest size, and pixel limits. */
export const ASSET_RULES = {
  LOGO_LIGHT: { area: 'brandingLogos', ext: ['png', 'jpg', 'webp'], maxBytes: 1024 * 1024, min: 64, max: 4096, label: 'Light mode logo' },
  LOGO_DARK: { area: 'brandingLogos', ext: ['png', 'jpg', 'webp'], maxBytes: 1024 * 1024, min: 64, max: 4096, label: 'Dark mode logo' },
  LOGO_PDF: { area: 'brandingLogos', ext: ['jpg'], maxBytes: 300 * 1024, min: 64, max: 2048, label: 'Logo for documents' },
  FAVICON: { area: 'brandingFavicon', ext: ['png'], maxBytes: 256 * 1024, min: 32, max: 512, square: true, label: 'Favicon' },
  // 2 MB: a detailed 1024 × 1024 PNG is often over 1 MB; the installed app downloads it once.
  APP_ICON: { area: 'brandingAppIcon', ext: ['png'], maxBytes: 2 * 1024 * 1024, exact: 1024, label: 'App icon' },
};
export const ASSET_SLOTS = { logoLight: 'LOGO_LIGHT', logoDark: 'LOGO_DARK', logoPdf: 'LOGO_PDF', favicon: 'FAVICON', appIcon: 'APP_ICON' };

/** Words that can never be a school's subdomain. */
export const RESERVED_SLUGS = new Set(['www', 'api', 'admin', 'login', 'app', 'apps', 'auth', 'mail', 'email', 'smtp', 'ftp', 'cdn', 'static', 'assets', 'files', 'status', 'help', 'support', 'docs', 'blog', 'dev', 'staging', 'test', 'demo', 'portal', 'platform', 'dashboard', 'edutrack', 'super', 'superadmin', 'root', 'system', 'internal', 'ns1', 'ns2']);

const CONTROL = /\p{Cc}/u;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const refuseUnknown = (body, allowed, where = '') => {
  const unknown = Object.keys(body).filter((k) => !allowed.includes(k));
  if (unknown.length) throw badRequest(`Unknown field${unknown.length > 1 ? 's' : ''}: ${unknown.map((k) => where + k).join(', ')}.`);
};

/** An empty draft: EduTrack's colours, no assets, no text. */
export const emptyDraft = () => ({
  identity: { displayName: { so: '', ar: '', en: '' }, shortName: { so: '', ar: '', en: '' }, tagline: { so: '', ar: '', en: '' } },
  font: DEFAULT_FONT,
  colors: { primary: '#001d31', secondary: '#73819a', accent: '#d6982d' },
  palettes: null,
  assets: { logoLight: null, logoDark: null, logoPdf: null, favicon: null, appIcon: null },
});

/** A stored draft or version config completed with defaults (old or partial shapes). */
export function normalizeDraft(value) {
  const base = emptyDraft();
  const v = isObject(value) ? value : {};
  const identity = {};
  for (const field of Object.keys(IDENTITY_LIMITS)) identity[field] = { ...base.identity[field], ...(isObject(v.identity?.[field]) ? v.identity[field] : {}) };
  return {
    identity,
    font: FONTS[v.font] ? v.font : base.font,
    colors: { ...base.colors, ...(isObject(v.colors) ? v.colors : {}) },
    palettes: isObject(v.palettes) && isObject(v.palettes.light) && isObject(v.palettes.dark) ? { light: v.palettes.light, dark: v.palettes.dark } : null,
    assets: { ...base.assets, ...(isObject(v.assets) ? v.assets : {}) },
  };
}

/**
 * PUT …/branding/draft { revision, draft } → { revision, draft }. The draft is checked for shape
 * (lengths, colours, asset ids); completeness and contrast are checked when publishing.
 */
export function readDraftSave(body) {
  refuseUnknown(body, ['revision', 'draft']);
  if (!Number.isInteger(body.revision) || body.revision < 0) throw badRequest('Reload the branding and try again.', { revision: 'The draft revision you edited.' });
  if (!isObject(body.draft)) throw badRequest('Send the draft.', { draft: 'The draft is missing.' });
  const d = body.draft;
  refuseUnknown(d, ['identity', 'font', 'colors', 'palettes', 'assets'], 'draft.');
  const errors = {};
  const out = normalizeDraft({});
  if (d.identity !== undefined) {
    if (!isObject(d.identity)) errors.identity = 'Names and taglines in Somali, Arabic and English.';
    else {
      refuseUnknown(d.identity, Object.keys(IDENTITY_LIMITS), 'identity.');
      for (const [field, max] of Object.entries(IDENTITY_LIMITS)) {
        const value = d.identity[field];
        if (value === undefined) continue;
        if (!isObject(value)) {
          errors[`identity.${field}`] = 'One text per language (so, ar, en).';
          continue;
        }
        refuseUnknown(value, LANGUAGES, `identity.${field}.`);
        for (const lang of LANGUAGES) {
          const text = value[lang] ?? '';
          if (typeof text !== 'string') errors[`identity.${field}.${lang}`] = 'Text only.';
          else if ([...text.trim()].length > max) errors[`identity.${field}.${lang}`] = `At most ${max} characters.`;
          else if (CONTROL.test(text)) errors[`identity.${field}.${lang}`] = 'No line breaks, tabs or other control characters.';
          else out.identity[field][lang] = text.trim();
        }
      }
    }
  }
  if (d.font !== undefined) {
    if (!FONTS[d.font]) errors.font = 'Choose one of the approved fonts.';
    else out.font = d.font;
  }
  if (d.colors !== undefined) {
    if (!isObject(d.colors)) errors.colors = 'Primary, secondary and accent colours.';
    else {
      refuseUnknown(d.colors, ['primary', 'secondary', 'accent'], 'colors.');
      for (const k of ['primary', 'secondary', 'accent']) {
        if (d.colors[k] === undefined) continue;
        const hex = normalizeHex(d.colors[k]);
        if (!hex) errors[`colors.${k}`] = 'A colour like #1a2b3c.';
        else out.colors[k] = hex;
      }
    }
  }
  if (d.palettes !== undefined && d.palettes !== null) {
    if (!isObject(d.palettes)) errors.palettes = 'Light and dark palettes.';
    else {
      refuseUnknown(d.palettes, ['light', 'dark'], 'palettes.');
      for (const mode of ['light', 'dark']) {
        const problems = paletteShapeProblems(d.palettes[mode]);
        for (const [k, msg] of Object.entries(problems)) errors[`palettes.${mode}.${k}`] = msg;
      }
      if (!Object.keys(errors).some((k) => k.startsWith('palettes.'))) out.palettes = { light: { ...d.palettes.light }, dark: { ...d.palettes.dark } };
    }
  }
  if (d.assets !== undefined) {
    if (!isObject(d.assets)) errors.assets = 'Asset ids by slot.';
    else {
      refuseUnknown(d.assets, Object.keys(ASSET_SLOTS), 'assets.');
      for (const slot of Object.keys(ASSET_SLOTS)) {
        const id = d.assets[slot];
        if (id === undefined) continue;
        if (id !== null && !isUuid(id)) errors[`assets.${slot}`] = 'Upload the file again.';
        else out.assets[slot] = id;
      }
    }
  }
  if (Object.keys(errors).length) throw badRequest('Check the highlighted fields.', errors);
  return { revision: body.revision, draft: out };
}

/** What a draft still needs before it can be published: { field: message }. */
export function publishProblems(draft) {
  const errors = {};
  if (!draft.identity.displayName.en) errors['identity.displayName.en'] = 'Enter the display name in English (it is used when a translation is missing).';
  if (!draft.assets.logoLight) errors['assets.logoLight'] = 'Upload the light mode logo.';
  if (draft.assets.logoLight && !draft.assets.logoPdf) errors['assets.logoPdf'] = 'The logo for documents is missing. Upload the light mode logo again.';
  return errors;
}

/** POST …/branding/assets { kind, fileName, contentType, size }. */
export function readAssetUpload(body) {
  refuseUnknown(body, ['kind', 'fileName', 'contentType', 'size']);
  const rule = ASSET_RULES[body.kind];
  if (!rule) throw badRequest('Choose what the file is.', { kind: 'Unknown kind.' });
  return { kind: body.kind, rule, body };
}

/** POST …/branding/publish { revision }. */
export function readPublish(body) {
  refuseUnknown(body, ['revision']);
  if (!Number.isInteger(body.revision) || body.revision < 1) throw badRequest('Save the draft and preview it before publishing.', { revision: 'The draft revision you previewed.' });
  return { revision: body.revision };
}

/** POST …/branding/rollback { version, reason }. */
export function readRollback(body) {
  refuseUnknown(body, ['version', 'reason']);
  const errors = {};
  if (!Number.isInteger(body.version) || body.version < 1) errors.version = 'Choose a version.';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > 300) errors.reason = 'Give a reason (at most 300 characters).';
  if (Object.keys(errors).length) throw badRequest('Check the highlighted fields.', errors);
  return { version: body.version, reason };
}

/** PUT …/branding/status { status: 'ACTIVE' | 'DISABLED' }. */
export function readStatus(body) {
  refuseUnknown(body, ['status']);
  if (body.status !== 'ACTIVE' && body.status !== 'DISABLED') throw badRequest('Enable or disable the branding.', { status: 'ACTIVE or DISABLED.' });
  return { status: body.status };
}

/** PUT …/slug { slug: string | null }. */
export function readSlug(body) {
  refuseUnknown(body, ['slug']);
  if (body.slug === null || body.slug === '') return { slug: null };
  const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  if (!/^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) throw badRequest('Check the highlighted fields.', { slug: '3–40 lower-case letters, digits or hyphens (not at the start or end).' });
  if (RESERVED_SLUGS.has(slug)) throw badRequest('Check the highlighted fields.', { slug: `"${slug}" is reserved. Choose another.` });
  return { slug };
}

/** POST …/domains { hostname }. */
export function readDomain(body) {
  refuseUnknown(body, ['hostname']);
  const host = typeof body.hostname === 'string' ? body.hostname.trim().toLowerCase().replace(/\.$/, '') : '';
  const ok = host.length <= 253 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host);
  if (!ok) throw badRequest('Check the highlighted fields.', { hostname: 'A domain such as portal.yourschool.com (no http:// and no path).' });
  return { hostname: host };
}

