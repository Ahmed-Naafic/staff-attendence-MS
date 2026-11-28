import { badRequest } from '../../common/httpError.js';

/*
 * Validation for Branding (approved rules): the platform name is trimmed, 1–60 characters, with no
 * control characters (line breaks, tabs, …). The web app applies the same rules for immediate
 * feedback (apps/web/src/features/branding/brandingRules.js); these are the ones that count.
 */

export const PLATFORM_NAME_MAX = 60;
const CONTROL = /\p{Cc}/u;

/** Problem with a platform name, or null when it is valid. Length counts characters, not bytes. */
export function platformNameProblem(value) {
  if (typeof value !== 'string') return 'Platform name must be text.';
  const name = value.trim();
  if (!name) return 'Platform name is required.';
  if ([...name].length > PLATFORM_NAME_MAX) return `Platform name must be at most ${PLATFORM_NAME_MAX} characters.`;
  if (CONTROL.test(name)) return 'Platform name cannot contain line breaks, tabs or other control characters.';
  return null;
}

/** Branding update body: exactly { platformName }. Returns the trimmed name. */
export function readBranding(body) {
  const unknown = Object.keys(body).filter((key) => key !== 'platformName');
  if (unknown.length) throw badRequest(`Unknown fields: ${unknown.join(', ')}.`);
  const problem = platformNameProblem(body.platformName);
  if (problem) throw badRequest(problem, { platformName: problem });
  return body.platformName.trim();
}

/*
 * Platform logo and favicon (approved rules): a base64 data URL of a raster image. The type is read
 * from the image bytes, not trusted from the data URL, and must match it; SVG is refused (it can
 * carry script). The web app shrinks the picked file before sending it, so real uploads are far
 * below these limits. The image is served back with the detected type (GET /api/branding/logo).
 */
export const BRANDING_IMAGES = {
  logo: { label: 'Platform logo', types: ['image/png', 'image/jpeg', 'image/webp'], maxBytes: 300 * 1024 },
  favicon: { label: 'Favicon', types: ['image/png'], maxBytes: 45 * 1024 },
};

const DATA_URL = /^data:(image\/[a-z+.-]+);base64,([A-Za-z0-9+/]+={0,2})$/;

/** The image type from its first bytes (PNG, JPEG or WebP), or null. */
export function sniffImageType(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** { type, bytes } for a stored or received data URL, or { problem } when it breaks the rules for `kind`. */
export function decodeBrandingImage(kind, value) {
  const rule = BRANDING_IMAGES[kind];
  const allowed = rule.types.map((t) => t.replace('image/', '').toUpperCase()).join(', ').replace(/, ([^,]*)$/, ' or $1');
  if (typeof value !== 'string') return { problem: `${rule.label} must be an image.` };
  const match = DATA_URL.exec(value);
  if (!match) return { problem: `${rule.label} must be a ${allowed} image.` };
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > rule.maxBytes) return { problem: `${rule.label} is too large (at most ${Math.round(rule.maxBytes / 1024)} KB).` };
  const type = sniffImageType(bytes);
  if (!type || type !== match[1] || !rule.types.includes(type)) return { problem: `${rule.label} must be a ${allowed} image.` };
  return { type, bytes };
}

/** Logo or favicon update body: exactly { image } (a data URL). Returns the data URL. */
export function readBrandingImage(kind, body) {
  const unknown = Object.keys(body).filter((key) => key !== 'image');
  if (unknown.length) throw badRequest(`Unknown fields: ${unknown.join(', ')}.`);
  const { problem } = decodeBrandingImage(kind, body.image);
  if (problem) throw badRequest(problem, { image: problem });
  return body.image;
}
