/*
 * Arabic text for the PDF writer (common/unicodePdf.js), with no dependencies:
 *
 *   shapeArabic(text)   contextual letter forms (isolated / initial / medial / final) as Unicode
 *                       Arabic Presentation Forms, and the lam-alef ligatures. The bundled Arabic fonts
 *                       (Noto Sans Arabic, IBM Plex Sans Arabic) map these forms to their glyphs.
 *   visualRuns(text)    the Unicode Bidirectional Algorithm, simplified for one line of text: strong
 *                       Arabic letters run right to left; Latin words and numbers keep left to right,
 *                       also inside Arabic text; spaces and punctuation follow their neighbours; mirrored
 *                       brackets in right-to-left runs. → the characters in visual (drawing) order.
 *
 * Diacritics (harakat) are kept; they are not positioned by the font's GPOS table (rare in names and
 * school documents). Persian and Urdu letters used in names (پ چ ژ ک گ ی) are shaped too.
 */

// [isolated, final, initial, medial] presentation forms; two forms only for right-joining letters.
const FORMS = {
  0x0621: [0xfe80],
  0x0622: [0xfe81, 0xfe82],
  0x0623: [0xfe83, 0xfe84],
  0x0624: [0xfe85, 0xfe86],
  0x0625: [0xfe87, 0xfe88],
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c],
  0x0627: [0xfe8d, 0xfe8e],
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92],
  0x0629: [0xfe93, 0xfe94],
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98],
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c],
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0],
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4],
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8],
  0x062f: [0xfea9, 0xfeaa],
  0x0630: [0xfeab, 0xfeac],
  0x0631: [0xfead, 0xfeae],
  0x0632: [0xfeaf, 0xfeb0],
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4],
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8],
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc],
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0],
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4],
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8],
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc],
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0],
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4],
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8],
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc],
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0],
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4],
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8],
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec],
  0x0648: [0xfeed, 0xfeee],
  0x0649: [0xfeef, 0xfef0],
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4],
  0x067e: [0xfb56, 0xfb57, 0xfb58, 0xfb59],
  0x0686: [0xfb7a, 0xfb7b, 0xfb7c, 0xfb7d],
  0x0698: [0xfb8a, 0xfb8b],
  0x06a9: [0xfb8e, 0xfb8f, 0xfb90, 0xfb91],
  0x06af: [0xfb92, 0xfb93, 0xfb94, 0xfb95],
  0x06cc: [0xfbfc, 0xfbfd, 0xfbfe, 0xfbff],
};
// Lam + alef → ligature [isolated, final].
const LAM_ALEF = { 0x0622: [0xfef5, 0xfef6], 0x0623: [0xfef7, 0xfef8], 0x0625: [0xfef9, 0xfefa], 0x0627: [0xfefb, 0xfefc] };
const TATWEEL = 0x0640;
const isTransparent = (c) => (c >= 0x064b && c <= 0x065f) || c === 0x0670 || (c >= 0x06d6 && c <= 0x06ed);
/** 'D' dual-joining, 'R' right-joining, 'C' join-causing (tatweel), 'U' non-joining, null: not Arabic. */
const joining = (c) => (c === TATWEEL ? 'C' : FORMS[c] ? (FORMS[c].length === 4 ? 'D' : FORMS[c].length === 2 ? 'R' : 'U') : null);

const RTL_RANGE = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
export const hasRtl = (text) => RTL_RANGE.test(text ?? '');

/** Arabic letters in their contextual presentation forms (logical order kept). */
export function shapeArabic(text) {
  const cps = [...String(text ?? '')].map((ch) => ch.codePointAt(0));
  if (!cps.some((c) => FORMS[c] || c === TATWEEL)) return String(text ?? '');
  const neighbour = (i, step) => {
    for (let j = i + step; j >= 0 && j < cps.length; j += step) {
      if (isTransparent(cps[j])) continue;
      return j;
    }
    return -1;
  };
  const out = [];
  for (let i = 0; i < cps.length; i += 1) {
    const c = cps[i];
    const type = joining(c);
    if (!type || type === 'C' || type === 'U') {
      out.push(c === 0x0621 ? FORMS[c][0] : c);
      continue;
    }
    const p = neighbour(i, -1);
    const pt = p >= 0 ? joining(cps[p]) : null;
    const joinsPrev = (pt === 'D' || pt === 'C') && !(p >= 0 && cps[p] === 0x0644 && LAM_ALEF[c] && p === i - 1);
    // Lam + alef: one ligature glyph.
    if (c === 0x0644) {
      const n = neighbour(i, 1);
      if (n >= 0 && LAM_ALEF[cps[n]]) {
        out.push(LAM_ALEF[cps[n]][joinsPrev ? 1 : 0]);
        for (let k = i + 1; k < n; k += 1) out.push(cps[k]); // its diacritics
        i = n;
        continue;
      }
    }
    const n = neighbour(i, 1);
    const nt = n >= 0 ? joining(cps[n]) : null;
    const joinsNext = type === 'D' && (nt === 'D' || nt === 'R' || nt === 'C');
    const forms = FORMS[c];
    const form = joinsPrev && joinsNext ? 3 : joinsPrev ? 1 : joinsNext ? 2 : 0;
    out.push(forms[form] ?? forms[0]);
  }
  return String.fromCodePoint(...out);
}

// ---- bidi -------------------------------------------------------------------------------------------

const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«', '‹': '›', '›': '‹' };
/** R (right to left), L (left to right), EN (number), N (neutral: spaces, punctuation). */
function classOf(ch) {
  if (RTL_RANGE.test(ch)) return 'R';
  if (/[0-9٠-٩۰-۹]/.test(ch)) return 'EN';
  if (/\p{L}|\p{M}/u.test(ch)) return 'L';
  return 'N';
}

/**
 * The characters of one line in visual order (left to right on the page) and the base direction.
 * `base`: 'auto' (the first strong character decides), 'rtl' or 'ltr'.
 */
export function visualOrder(text, base = 'auto') {
  const chars = [...String(text ?? '')];
  if (!chars.length) return { chars, rtl: false };
  const classes = chars.map(classOf);
  const first = classes.find((c) => c === 'R' || c === 'L');
  const rtl = base === 'rtl' || (base === 'auto' && first === 'R');
  if (!rtl && !classes.includes('R')) return { chars, rtl: false };
  const paragraph = rtl ? 1 : 0;
  // Numbers: left to right; in a right-to-left paragraph, a number (with its separators) is one run.
  const strong = classes.map((c) => (c === 'EN' ? 'L' : c));
  // Neutrals between two runs of the same direction take it; otherwise the paragraph's.
  const resolved = strong.slice();
  for (let i = 0; i < resolved.length; i += 1) {
    if (resolved[i] !== 'N') continue;
    let j = i;
    while (j < resolved.length && resolved[j] === 'N') j += 1;
    const before = i > 0 ? resolved[i - 1] : rtl ? 'R' : 'L';
    const after = j < resolved.length ? resolved[j] : rtl ? 'R' : 'L';
    // Separators inside a number (1,250.00 · 12:30 · 2026-11-28) stay with it.
    const inNumber = i > 0 && j < chars.length && classes[i - 1] === 'EN' && classes[j] === 'EN' && j - i === 1 && /[.,:\/\-]/.test(chars[i]);
    const dir = inNumber ? 'L' : before === after ? before : rtl ? 'R' : 'L';
    for (let k = i; k < j; k += 1) resolved[k] = dir;
    i = j - 1;
  }
  const levels = resolved.map((d) => (d === 'R' ? (paragraph === 1 ? 1 : 1) : paragraph === 1 ? 2 : 0));
  // L2: reverse every run at or above each level, from the highest down to 1.
  const order = chars.map((_, i) => i);
  const max = Math.max(...levels);
  for (let level = max; level >= 1; level -= 1) {
    let i = 0;
    while (i < order.length) {
      if (levels[order[i]] >= level) {
        let j = i;
        while (j < order.length && levels[order[j]] >= level) j += 1;
        const run = order.slice(i, j).reverse();
        order.splice(i, j - i, ...run);
        i = j;
      } else i += 1;
    }
  }
  return { chars: order.map((i) => (levels[i] % 2 === 1 && MIRROR[chars[i]] ? MIRROR[chars[i]] : chars[i])), rtl };
}

/** Shaped and reordered for drawing: { chars (visual order), rtl }. */
export function prepareLine(text, base = 'auto') {
  return visualOrder(shapeArabic(text), base);
}
