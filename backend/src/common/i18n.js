/*
 * Server-side texts in the reader's language (docs/i18n.md): documents (PDF, Excel), report titles and
 * column names, and anything else the server writes for people to read. Same rule as the apps: the key
 * is the English text; a missing translation is the English text; '{name}' placeholders and templates.
 * Error messages are translated by the apps (they send Accept-Language and translate the message).
 */
import ar from '../i18n/ar.js';
import so from '../i18n/so.js';

export const LANGUAGES = ['en', 'so', 'ar'];
const DICTIONARIES = { so, ar };
const PLACEHOLDER = /\{(\w+)\}/g;
const templateCache = new Map();

function templatesOf(lang) {
  if (templateCache.has(lang)) return templateCache.get(lang);
  const list = [];
  for (const key of Object.keys(DICTIONARIES[lang] ?? {})) {
    if (!key.includes('{')) continue;
    const names = [];
    const source = key
      .split(PLACEHOLDER)
      .map((part, i) => {
        if (i % 2 === 1) {
          names.push(part);
          return '(.+?)';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('');
    list.push({ regex: new RegExp(`^${source}$`, 's'), names, key });
  }
  list.sort((a, b) => b.key.length - a.key.length);
  templateCache.set(lang, list);
  return list;
}
const fill = (text, params) => (params ? text.replace(PLACEHOLDER, (m, name) => (params[name] === undefined || params[name] === null ? m : String(params[name]))) : text);

/** The text in `lang`; English (filled) when there is no translation. */
export function translate(text, params, lang = 'en') {
  if (typeof text !== 'string' || !text) return text ?? '';
  const dict = DICTIONARIES[lang];
  if (!dict) return fill(text, params);
  if (dict[text]) return fill(dict[text], params);
  if (!params) {
    for (const { regex, names, key } of templatesOf(lang)) {
      const m = regex.exec(text);
      if (m) return fill(dict[key], Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
    }
  }
  return fill(text, params);
}

/** A translator bound to one language: tr('Text {x}', { x }). */
export const translatorFor = (lang) => (text, params) => translate(text, params, lang);

/**
 * The language of a request: the app's language (Accept-Language: so | ar | en — the apps send the
 * one the person chose), else the account's language, else English.
 */
export function requestLanguage(req) {
  const header = String(req?.get?.('accept-language') ?? '').toLowerCase();
  for (const part of header.split(',')) {
    const code = part.trim().slice(0, 2);
    if (LANGUAGES.includes(code)) return code;
  }
  const account = req?.user?.language;
  return account ? account.toLowerCase() : 'en';
}

export const isRtlLanguage = (lang) => lang === 'ar';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
/** "Sep 2026" / "September 2026" / "Sep" in the language (month names from the dictionary). */
export function translateMonthLabel(text, lang) {
  const m = /^([A-Z][a-z]+)( \d{4})?$/.exec(text ?? '');
  if (!m) return null;
  const i = SHORT.indexOf(m[1]) >= 0 ? SHORT.indexOf(m[1]) : MONTHS.indexOf(m[1]);
  if (i < 0) return null;
  return `${translate(MONTHS[i], null, lang)}${m[2] ?? ''}`;
}
