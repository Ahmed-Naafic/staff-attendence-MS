/*
 * Builds the apps' dictionaries from the master translations (docs/i18n.md).
 *
 *   i18n/master/*.tsv   one text per line: English<TAB>Somali<TAB>Arabic ("\n" for a line break;
 *                       an empty cell: no translation yet). The English text is the key.
 *
 *   node scripts/i18n-sync.mjs
 *
 * Writes, with only the keys each one uses (plus the server's messages for the two apps):
 *   apps/web/src/i18n/{so,ar}.js · apps/mobile/src/i18n/{so,ar}.js · backend/src/i18n/{so,ar}.js
 * A translation must keep every {placeholder} of its key: lines that do not are refused (listed).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const masterDir = join(root, 'i18n', 'master');
const unescape = (s) => s.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
const placeholders = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();

export function readMaster() {
  const so = new Map();
  const ar = new Map();
  const refused = [];
  for (const file of readdirSync(masterDir).filter((f) => f.endsWith('.tsv')).sort()) {
    const lines = readFileSync(join(masterDir, file), 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (!line.trim() || line.startsWith('#')) return;
      const [en, s, a] = line.split('\t').map((c) => numberRepeats(unescape(c ?? '')));
      if (!en) return;
      for (const [lang, value, map] of [['so', s, so], ['ar', a, ar]]) {
        if (!value) continue;
        if (placeholders(value) !== placeholders(en)) refused.push(`${file}:${i + 1} ${lang}: placeholders differ`);
        else map.set(en, value);
      }
    });
  }
  return { so, ar, refused };
}

function files(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '__tests__', 'i18n'].includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(jsx?|mjs)$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}
/** Repeated placeholders get numbers in order ({name} … {name2}), so each is filled with its own value. */
export const numberRepeats = (s) => {
  const seen = {};
  return s.replace(/\{(\w+)\}/g, (m, n) => {
    seen[n] = (seen[n] ?? 0) + 1;
    return seen[n] === 1 ? m : `{${n}${seen[n]}}`;
  });
};
/** A template placeholder's name: the last identifier of the expression that is not called (${fullName(student)} → {student}). */
const placeholderName = (ex) => {
  const bare = ex.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '');
  const ids = [...bare.matchAll(/[A-Za-z_$][\w$]*(?![\w$]|\s*\()/g)].map((m) => m[0]);
  return ids.pop() ?? ex.trim();
};
const unquote = (q, body) => (q === '`' ? numberRepeats(body.replace(/\$\{([^}]*)\}/g, (m, ex) => `{${placeholderName(ex)}}`)) : body.replace(/\\(['"\\n])/g, (m, c) => (c === 'n' ? '\n' : c)));
const CALL = /\b(?:t|tr)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
export function keysIn(dir) {
  const keys = new Set();
  for (const file of files(join(root, dir))) for (const m of readFileSync(file, 'utf8').matchAll(CALL)) keys.add(unquote(m[1], m[2]));
  return keys;
}
/**
 * Whole sentences an error constructor picks with a ternary (n === 1 ? '1 room has…' : `${n} rooms have…`):
 * every sentence literal between the constructor and the end of its statement.
 */
function* ternarySentences(src) {
  const start = /\b(?:badRequest|notFound|forbidden|unauthorized|tooManyRequests|conflict|new HttpError)\(/g;
  for (const m of src.matchAll(start)) {
    const rest = src.slice(m.index, m.index + 600);
    const end = rest.search(/;\s*(?:\n|$)/);
    const statement = end < 0 ? rest : rest.slice(0, end);
    if (!/\?\s*['"`]/.test(statement)) continue;
    for (const s of statement.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) if (/\s/.test(s[2]) && /[.!?]$/.test(s[2])) yield s;
  }
}
export function serverMessageKeys() {
  const keys = new Set();
  const patterns = [
    /\b(?:badRequest|notFound|forbidden|unauthorized|tooManyRequests)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
    /\bconflict\(\s*'[A-Z_]+',\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
    /\bnew HttpError\(\s*\d+,\s*'[A-Z_]+',\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
    /\berrors(?:\.\w+|\[[^\]]+\])\s*=\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
    /\breturn\s+(['"`])([A-Z][^'"`]*\s[^'"`]*[.!?])\1/g,
  ];
  for (const file of files(join(root, 'backend', 'src'))) {
    const src = readFileSync(file, 'utf8');
    for (const re of patterns) for (const m of src.matchAll(re)) keys.add(unquote(m[1], m[2]));
    for (const m of ternarySentences(src)) keys.add(unquote(m[1], m[2]));
  }
  return keys;
}

function write(path, header, map, keys) {
  const entries = [...map].filter(([k]) => keys.has(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const body = entries.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
  writeFileSync(join(root, path), `/* ${header} Generated by scripts/i18n-sync.mjs from i18n/master — edit the master, not this file. */\nexport default {\n${body}\n};\n`);
  return entries.length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { so, ar, refused } = readMaster();
  const server = serverMessageKeys();
  const sets = {
    web: new Set([...keysIn('apps/web/src'), ...server]),
    mobile: new Set([...keysIn('apps/mobile/src'), ...server]),
    backend: keysIn('backend/src'),
  };
  // Template keys ("At most {max} characters.") are always included: they translate messages with values.
  for (const set of Object.values(sets)) for (const k of [...so.keys(), ...ar.keys()]) if (k.includes('{') && server.has(k)) set.add(k);
  const out = [];
  out.push(`web so ${write('apps/web/src/i18n/so.js', 'Somali (web).', so, sets.web)} · ar ${write('apps/web/src/i18n/ar.js', 'Arabic (web).', ar, sets.web)}`);
  out.push(`mobile so ${write('apps/mobile/src/i18n/so.js', 'Somali (mobile).', so, sets.mobile)} · ar ${write('apps/mobile/src/i18n/ar.js', 'Arabic (mobile).', ar, sets.mobile)}`);
  out.push(`backend so ${write('backend/src/i18n/so.js', 'Somali (server documents).', so, sets.backend)} · ar ${write('backend/src/i18n/ar.js', 'Arabic (server documents).', ar, sets.backend)}`);
  console.log(out.join('\n'));
  if (refused.length) {
    console.error(`Refused (placeholders differ from the English key):\n${refused.join('\n')}`);
    process.exitCode = 1;
  }
}
