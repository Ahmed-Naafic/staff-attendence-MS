/*
 * Suggests a school's Primary, Secondary and Accent colours from its logo, in the browser (canvas
 * pixels; no upload of anything else, no image library). docs/branding/branding.md → Colours.
 *
 *   1. Read the logo's pixels at a small size (≤ 96 px) and ignore transparent pixels and the near-white
 *      / near-black background most logos sit on.
 *   2. Group the rest into colour buckets (4 bits per channel) and keep the most frequent ones.
 *   3. Primary: the most frequent strong colour; Accent: the most vivid colour of another hue;
 *      Secondary: the next most frequent remaining colour.
 * The Super Admin can change every suggestion.
 */
import { normalizeHex, toHsl } from './palette.js';

const hex = (r, g, b) => `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
const hueGap = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** From RGBA pixel data (Uint8ClampedArray / array of 0–255) → { primary, secondary, accent } or null. */
export function extractBrandColors(data) {
  const buckets = new Map();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (min > 238 || max < 18) continue; // background white or black
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }
  const colors = [...buckets.values()]
    .map((c) => {
      const color = hex(c.r / c.n, c.g / c.n, c.b / c.n);
      const [h, s, l] = toHsl(color);
      return { color, n: c.n, h, s, l };
    })
    .sort((a, b) => b.n - a.n);
  if (!colors.length) return null;
  const strong = colors.filter((c) => c.s >= 18 && c.l > 8 && c.l < 92);
  const pool = strong.length ? strong : colors;
  const primary = pool[0];
  // Accent: the most vivid colour of another hue (saturated, neither very dark nor very light).
  const vivid = (c) => c.s * (1 - Math.abs(c.l - 50) / 50) * Math.log(c.n + 1);
  const accent = [...pool].filter((c) => c !== primary && hueGap(c.h, primary.h) >= 40).sort((a, b) => vivid(b) - vivid(a))[0] ?? pool.find((c) => c !== primary) ?? primary;
  // Secondary: the next most frequent colour that is neither of them (else the primary, lighter).
  const secondary = pool.find((c) => c !== primary && c !== accent) ?? colors.find((c) => c !== primary && c !== accent) ?? primary;
  return { primary: normalizeHex(primary.color), secondary: normalizeHex(secondary.color), accent: normalizeHex(accent.color) };
}

/** Reads an image File into an HTMLImageElement (browser). */
export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The image could not be read.'));
    };
    img.src = url;
  });
}

/** The logo's suggested colours (browser): draws it small on a canvas and reads its pixels. */
export function colorsFromImage(img) {
  const scale = Math.min(1, 96 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  return extractBrandColors(ctx.getImageData(0, 0, w, h).data);
}

/**
 * The JPEG copy of a logo for PDF documents (the PDF engine embeds JPEG only): drawn on white, at
 * most 600 px on its longer side → Blob.
 */
export function jpegForDocuments(img, max = 600) {
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(64, Math.round(img.naturalWidth * scale));
  const h = Math.max(64, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
  ctx.drawImage(img, (w - img.naturalWidth * s) / 2, (h - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.88));
}
