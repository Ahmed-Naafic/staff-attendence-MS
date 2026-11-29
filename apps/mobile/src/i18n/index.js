/*
 * EduTrack's languages in the mobile app (docs/i18n.md): English, Somali and Arabic (right to left).
 * Same rules as the web app: the key of every text is its English wording, a missing translation shows
 * the English text, and messages with values (from the API too) match the dictionary's templates.
 *
 * The language is read synchronously when the app starts (secure storage of this phone), so texts
 * defined at module level are translated too. Changing it saves the choice, sets the layout direction
 * (Arabic: right to left, React Native's I18nManager) and restarts the JavaScript app (reloadAppAsync).
 */
import { reloadAppAsync } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { I18nManager } from 'react-native';
import ar from './ar';
import so from './so';

export const LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English', dir: 'ltr' },
  { code: 'so', label: 'Somali', nativeLabel: 'Soomaali', dir: 'ltr' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', dir: 'rtl' },
];
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);
export const STORAGE_KEY = 'edutrack.language';
const DICTIONARIES = { so, ar };
export const isLanguage = (lang) => LANGUAGE_CODES.includes(lang);

function readStored() {
  try {
    const value = SecureStore.getItem?.(STORAGE_KEY);
    return isLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

let current = readStored() ?? 'en';
export const getLanguage = () => current;
export const isRtl = () => current === 'ar';

/** Tests only: the language texts use from now on (no restart). */
export function setCurrentLanguage(lang) {
  if (isLanguage(lang)) current = lang;
}

/**
 * Applies the layout direction for the current language. Returns true when it had to change
 * (React Native applies a new direction only after a restart).
 */
export function syncDirection() {
  const rtl = current === 'ar';
  try {
    I18nManager.allowRTL(rtl);
    if (I18nManager.isRTL !== rtl) {
      I18nManager.forceRTL(rtl);
      return true;
    }
  } catch {
    // Not available (tests): the direction is decided by the layout's own styles.
  }
  return false;
}

/** Saves a language for this phone and restarts the app in it. */
export async function changeLanguage(lang, { restart = true } = {}) {
  if (!isLanguage(lang)) return;
  try {
    await SecureStore.setItemAsync(STORAGE_KEY, lang);
  } catch {
    // The choice still applies until the app is closed.
  }
  current = lang;
  syncDirection();
  if (restart) await reloadAppAsync('Language changed').catch(() => {});
}

// ---- templates (same as the web app) ------------------------------------------------------------------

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

export function translate(text, params, lang = current) {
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

export const t = (text, params) => translate(text, params);
export const hasTranslation = (text, lang) => Boolean(DICTIONARIES[lang]?.[text]);
/** A school identity text ({ so, ar, en }) in the app's language, English when missing. */
export const pick = (texts, lang = current) => (texts && (texts[lang] || texts.en)) || '';
export const localeOf = (lang = current) => ({ so: 'so-SO', ar: 'ar-u-nu-latn', en: 'en-GB' })[lang] ?? 'en-GB';
