// Platform logo and favicon: checks on the picked file and shrinking it before upload. The API
// checks again (backend/src/features/platform-settings/brandingInput.js) and has the final say.

import { t } from '../../i18n/index.js';

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp';
const PICKABLE = IMAGE_ACCEPT.split(',');
/** Largest file accepted from the picker (it is shrunk before upload). */
export const MAX_PICK_BYTES = 5 * 1024 * 1024;
/** Upload limits, matching the API: bytes of the image itself. */
export const MAX_UPLOAD_BYTES = { logo: 300 * 1024, favicon: 45 * 1024 };
// Longest side of the stored logo, and the favicon's square size, in pixels.
const LOGO_SIDE = 320;
const FAVICON_SIDE = 64;

/** Problem with a picked file before reading it, or null. */
export function pickedFileProblem(file) {
  if (!file) return t('Choose an image.');
  if (!PICKABLE.includes(file.type)) return t('Choose a PNG, JPEG or WebP image.');
  if (file.size > MAX_PICK_BYTES) return t('The image is too large to use (at most 5 MB).');
  return null;
}

/** Bytes of the image in a base64 data URL. */
export function dataUrlBytes(dataUrl) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/** Width and height that fit `width`×`height` inside `side`×`side`, keeping the shape, never enlarging. */
export function fitWithin(width, height, side) {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(src);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(src);
      reject(new Error(t('That file could not be read as an image.')));
    };
    img.src = src;
  });
}

/**
 * The picked file as a data URL ready to upload, keeping transparency:
 * - logo: at most 320 px on its longest side, WebP (PNG where the browser cannot write WebP);
 * - favicon: a 64×64 PNG with the image centred (transparent around it when it is not square).
 * Throws an Error with a message to show when the file is not usable.
 */
export async function prepareBrandingImage(kind, file) {
  const problem = pickedFileProblem(file);
  if (problem) throw new Error(problem);
  const img = await loadImage(file);
  if (!img.naturalWidth || !img.naturalHeight) throw new Error(t('That file could not be read as an image.'));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  let dataUrl;
  if (kind === 'favicon') {
    canvas.width = canvas.height = FAVICON_SIDE;
    const size = fitWithin(img.naturalWidth, img.naturalHeight, FAVICON_SIDE);
    // Small icons are enlarged too, so the tab icon is never a dot.
    const scale = FAVICON_SIDE / Math.max(size.width, size.height);
    const w = Math.round(size.width * scale);
    const h = Math.round(size.height * scale);
    ctx.drawImage(img, Math.round((FAVICON_SIDE - w) / 2), Math.round((FAVICON_SIDE - h) / 2), w, h);
    dataUrl = canvas.toDataURL('image/png');
  } else {
    const size = fitWithin(img.naturalWidth, img.naturalHeight, LOGO_SIDE);
    canvas.width = size.width;
    canvas.height = size.height;
    ctx.drawImage(img, 0, 0, size.width, size.height);
    // Browsers that cannot write WebP return PNG instead; both are accepted.
    dataUrl = canvas.toDataURL('image/webp', 0.92);
  }
  if (dataUrlBytes(dataUrl) > MAX_UPLOAD_BYTES[kind]) {
    throw new Error(t('The image is still too large after resizing (at most {kb} KB). Try a simpler image.', { kb: MAX_UPLOAD_BYTES[kind] / 1024 }));
  }
  return dataUrl;
}
