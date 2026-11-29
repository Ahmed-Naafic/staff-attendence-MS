/*
 * EduTrack's languages on the web (docs/i18n.md): English, Somali and Arabic (right to left).
 *
 * The key of every text is its English wording: t('Save changes'), t('{count} students', { count }).
 * A missing translation shows the English text, so nothing is ever blank. Messages that carry values
 * (from the API too, e.g. "At most 120 characters.") match the dictionary's templates: the key
 * 'At most {max} characters.' translates them with the value kept.
 *
 * The language is chosen once per page load (localStorage, then the account's language after sign-in,
 * then the browser's), so module-level texts are translated too; changing it reloads the page.
 * Enum values, ids and API fields are never translated — only what people read.
 */
import ar from './ar.js';
import so from './so.js';

export const LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English', dir: 'ltr' },
  { code: 'so', label: 'Somali', nativeLabel: 'Soomaali', dir: 'ltr' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', dir: 'rtl' },
];
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);
export const STORAGE_KEY = 'edutrack-language';
const DICTIONARIES = { so, ar };

export const dirOf = (lang) => (lang === 'ar' ? 'rtl' : 'ltr');
export const isLanguage = (lang) => LANGUAGE_CODES.includes(lang);

function readStored() {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

/** The language for this page load: saved choice, else the browser's (so/ar), else English. */
export function initialLanguage() {
  const stored = readStored();
  if (isLanguage(stored)) return stored;
  const browser = (globalThis.navigator?.languages ?? [globalThis.navigator?.language]).filter(Boolean);
  for (const tag of browser) {
    const code = String(tag).slice(0, 2).toLowerCase();
    if (isLanguage(code)) return code;
  }
  return 'en';
}

let current = initialLanguage();
export const getLanguage = () => current;
/** Tests and the language switch only: the language texts use from now on. */
export function setCurrentLanguage(lang) {
  if (isLanguage(lang)) current = lang;
}

/** Saves a language for the next page loads (the page then reloads to apply it everywhere). */
export function storeLanguage(lang) {
  if (!isLanguage(lang)) return;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, lang);
  } catch {
    // Storage can be unavailable (private mode): the choice still applies to this page.
  }
}

// ---- templates ----------------------------------------------------------------------------------------

const PLACEHOLDER = /\{(\w+)\}/g;
const templateCache = new Map(); // lang → [{ regex, names, key }]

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
  // Longer (more specific) templates first.
  list.sort((a, b) => b.key.length - a.key.length);
  templateCache.set(lang, list);
  return list;
}

const fill = (text, params) => (params ? text.replace(PLACEHOLDER, (m, name) => (params[name] === undefined || params[name] === null ? m : String(params[name]))) : text);

/**
 * The text in `lang` (default: the page's language). `params` fill its {placeholders}. Without a
 * translation the English text is returned (filled); a text matching a template (e.g. an API message
 * with a number in it) is translated with its values kept.
 */
export function translate(text, params, lang = current) {
  if (typeof text !== 'string' || !text) return text ?? '';
  const dict = DICTIONARIES[lang];
  if (!dict) return fill(text, params);
  const direct = dict[text];
  if (direct) return fill(direct, params);
  if (!params) {
    for (const { regex, names, key } of templatesOf(lang)) {
      const m = regex.exec(text);
      if (m) return fill(dict[key], Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
    }
  }
  return fill(text, params);
}

/** The page's translator: t('Text with {name}', { name }). */
export const t = (text, params) => translate(text, params);

/** Whether a translation exists (coverage checks and tests). */
export const hasTranslation = (text, lang) => Boolean(DICTIONARIES[lang]?.[text]);

/** Locale for dates and numbers (Western digits everywhere, as schools use them). */
export const localeOf = (lang = current) => ({ so: 'so-SO', ar: 'ar-u-nu-latn', en: 'en-GB' })[lang] ?? 'en-GB';

/** A school identity text in the page's language, English when missing ({ so, ar, en } → string). */
export const pick = (texts, lang = current) => (texts && (texts[lang] || texts.en)) || '';
