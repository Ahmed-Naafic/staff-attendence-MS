/*
 * Builds the approved font files for the mobile app and the PDF engine (docs/branding/branding.md →
 * Fonts) from the @fontsource packages the web app installs (SIL Open Font License 1.1). React Native
 * and backend/src/common/unicodePdf.js need TrueType (.ttf); Fontsource ships WOFF, which is the same
 * font in zlib-compressed tables: this unpacks it, table by table, without changing any glyph.
 *
 *   node scripts/build-fonts.mjs
 *
 * Writes apps/mobile/assets/fonts/*.ttf and backend/assets/fonts/*.ttf (with their licence files).
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fontsource = join(root, 'node_modules', '@fontsource');

/** WOFF 1.0 → SFNT (TrueType/OpenType) bytes. */
export function woffToSfnt(woff) {
  if (woff.toString('latin1', 0, 4) !== 'wOFF') throw new Error('Not a WOFF 1.0 file.');
  const flavor = woff.readUInt32BE(4);
  const numTables = woff.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < numTables; i += 1) {
    const at = 44 + i * 20;
    const tag = woff.toString('latin1', at, at + 4);
    const offset = woff.readUInt32BE(at + 4);
    const compLength = woff.readUInt32BE(at + 8);
    const origLength = woff.readUInt32BE(at + 12);
    const checksum = woff.readUInt32BE(at + 16);
    const raw = woff.subarray(offset, offset + compLength);
    const data = compLength < origLength ? inflateSync(raw) : Buffer.from(raw);
    if (data.length !== origLength) throw new Error(`Table ${tag} has the wrong length.`);
    tables.push({ tag, checksum, data });
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));
  const pow = 2 ** Math.floor(Math.log2(numTables));
  const header = Buffer.alloc(12 + numTables * 16);
  header.writeUInt32BE(flavor, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(pow * 16, 6);
  header.writeUInt16BE(Math.log2(pow), 8);
  header.writeUInt16BE(numTables * 16 - pow * 16, 10);
  let offset = header.length;
  const chunks = [header];
  tables.forEach((t, i) => {
    const rec = 12 + i * 16;
    header.write(t.tag, rec, 'latin1');
    header.writeUInt32BE(t.checksum, rec + 4);
    header.writeUInt32BE(offset, rec + 8);
    header.writeUInt32BE(t.data.length, rec + 12);
    const padded = Buffer.alloc((t.data.length + 3) & ~3);
    t.data.copy(padded);
    chunks.push(padded);
    offset += padded.length;
  });
  return Buffer.concat(chunks);
}

const FILES = [
  ['noto-sans', 'noto-sans-latin-400-normal.woff', 'NotoSans-Regular.ttf'],
  ['noto-sans', 'noto-sans-latin-700-normal.woff', 'NotoSans-Bold.ttf'],
  ['noto-sans-arabic', 'noto-sans-arabic-arabic-400-normal.woff', 'NotoSansArabic-Regular.ttf'],
  ['noto-sans-arabic', 'noto-sans-arabic-arabic-700-normal.woff', 'NotoSansArabic-Bold.ttf'],
  ['ibm-plex-sans-arabic', 'ibm-plex-sans-arabic-arabic-400-normal.woff', 'IBMPlexSansArabic-Regular.ttf'],
  ['ibm-plex-sans-arabic', 'ibm-plex-sans-arabic-arabic-700-normal.woff', 'IBMPlexSansArabic-Bold.ttf'],
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const targets = [join(root, 'apps', 'mobile', 'assets', 'fonts'), join(root, 'backend', 'assets', 'fonts')];
  for (const dir of targets) mkdirSync(dir, { recursive: true });
  for (const [pkg, file, out] of FILES) {
    const ttf = woffToSfnt(readFileSync(join(fontsource, pkg, 'files', file)));
    for (const dir of targets) writeFileSync(join(dir, out), ttf);
    console.log(`${out}: ${ttf.length} bytes`);
  }
  for (const dir of targets) {
    for (const pkg of ['noto-sans', 'noto-sans-arabic', 'ibm-plex-sans-arabic']) {
      try {
        copyFileSync(join(fontsource, pkg, 'LICENSE'), join(dir, `LICENSE-${pkg}.txt`));
      } catch {
        // Every Fontsource package is OFL-1.1; the licence file name may differ between releases.
      }
    }
  }
}
