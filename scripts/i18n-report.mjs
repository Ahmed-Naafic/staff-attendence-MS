/*
 * Translation coverage (docs/i18n.md). Lists every text key used in the code — t('…') / tr('…') in the
 * web and mobile apps, server document texts, and the server's messages (validation and errors, which
 * the apps translate) — and reports how many have a Somali and an Arabic translation.
 *
 *   node scripts/i18n-report.mjs            summary
 *   node scripts/i18n-report.mjs --missing  also writes scripts/.i18n-missing.json (keys without a translation)
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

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
const unquote = (q, body) => {
  if (q === '`') return numberRepeats(body.replace(/\$\{([^}]*)\}/g, (m, ex) => `{${placeholderName(ex)}}`));
  return body.replace(/\\(['"\\n])/g, (m, c) => (c === 'n' ? '\n' : c));
};
const CALL = /\b(?:t|tr)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

function keysOf(dirs) {
  const keys = new Map(); // key → first file
  for (const dir of dirs) {
    for (const file of files(join(root, dir))) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(CALL)) {
        const key = unquote(m[1], m[2]);
        if (/[A-Za-z]{2}/.test(key) && !keys.has(key)) keys.set(key, relative(root, file));
      }
    }
  }
  return keys;
}

/** The server's messages people read: errors and field messages (template literals become {placeholders}). */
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
function serverMessages() {
  const keys = new Map();
  const patterns = [
    /\b(?:badRequest|notFound|forbidden|unauthorized|tooManyRequests)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
    /\bconflict\(\s*'[A-Z_]+',\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
    /\bnew HttpError\(\s*\d+,\s*'[A-Z_]+',\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
    /\berrors(?:\.\w+|\[[^\]]+\])\s*=\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
    /\breturn\s+(['"`])([A-Z][^'"`]*\s[^'"`]*[.!?])\1/g,
  ];
  for (const file of files(join(root, 'backend', 'src'))) {
    const src = readFileSync(file, 'utf8');
    for (const re of [...patterns, null]) {
      for (const m of re ? src.matchAll(re) : ternarySentences(src)) {
        const key = unquote(m[1], m[2]);
        if (/[A-Za-z]{2}/.test(key) && /\s/.test(key) && !keys.has(key)) keys.set(key, relative(root, file));
      }
    }
  }
  return keys;
}

async function dictionary(path) {
  try {
    return (await import(`file://${join(root, path).replace(/\\/g, '/')}`)).default;
  } catch {
    return {};
  }
}

const sets = {
  web: { keys: keysOf(['apps/web/src']), dicts: { so: await dictionary('apps/web/src/i18n/so.js'), ar: await dictionary('apps/web/src/i18n/ar.js') } },
  mobile: { keys: keysOf(['apps/mobile/src']), dicts: { so: await dictionary('apps/mobile/src/i18n/so.js'), ar: await dictionary('apps/mobile/src/i18n/ar.js') } },
  documents: { keys: keysOf(['backend/src']), dicts: { so: await dictionary('backend/src/i18n/so.js'), ar: await dictionary('backend/src/i18n/ar.js') } },
};
const server = serverMessages();

const PLACEHOLDER = /\{(\w+)\}/g;
const templates = (dict) =>
  Object.keys(dict)
    .filter((k) => k.includes('{'))
    .map((k) => new RegExp(`^${k.split(PLACEHOLDER).map((p, i) => (i % 2 ? '(.+?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`, 's'));
const covered = (dict, tpl, key) => Boolean(dict[key]) || tpl.some((re) => re.test(key));

const missing = {};
const lines = [];
for (const [name, { keys, dicts }] of Object.entries(sets)) {
  for (const lang of ['so', 'ar']) {
    const tpl = templates(dicts[lang]);
    const miss = [...keys.keys()].filter((k) => !covered(dicts[lang], tpl, k));
    missing[`${name}.${lang}`] = miss;
    lines.push(`${name.padEnd(10)} ${lang}: ${keys.size - miss.length}/${keys.size} (${keys.size ? Math.round(((keys.size - miss.length) * 100) / keys.size) : 100}%)`);
  }
}
// Server messages are shown by the apps: covered when the web or mobile dictionary has them.
for (const lang of ['so', 'ar']) {
  const dicts = [sets.web.dicts[lang], sets.mobile.dicts[lang]];
  const tpls = dicts.map(templates);
  const miss = [...server.keys()].filter((k) => !dicts.some((d, i) => covered(d, tpls[i], k)));
  missing[`server.${lang}`] = miss;
  lines.push(`${'server'.padEnd(10)} ${lang}: ${server.size - miss.length}/${server.size} (${server.size ? Math.round(((server.size - miss.length) * 100) / server.size) : 100}%)`);
}
console.log(lines.join('\n'));
if (process.argv.includes('--missing')) {
  writeFileSync(join(root, 'scripts', '.i18n-missing.json'), JSON.stringify(missing, null, 1));
  console.log('Missing keys written to scripts/.i18n-missing.json');
}
