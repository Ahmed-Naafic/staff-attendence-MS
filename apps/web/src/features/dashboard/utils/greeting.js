import { getLanguage, t } from '../../../i18n/index.js';
import { getDisplaySettings } from '../../../lib/format.js';

/*
 * The dashboard's welcome line: "Good morning, Faarah" and today's date, both in the platform time zone
 * (Platform Settings → General), so the greeting matches the school's day, not the computer's.
 */

/** The hour (0–23) now in the platform time zone. */
export function platformHour(now = new Date(), timeZone = getDisplaySettings().timeZone) {
  const hour = new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now);
  return Number(hour) % 24;
}

/** Morning until noon, afternoon until 17:00, then evening. */
export function greetingKey(hour) {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  return 'evening';
}

/** First word of the account's name ("Faarah Husein Ali" → "Faarah"); empty for no name. */
export const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0] ?? '';

/** "Good morning, Faarah" (or "Good morning" without a name), translated. */
export function greeting(name, hour = platformHour()) {
  const first = firstName(name);
  const key = greetingKey(hour);
  if (!first) return { morning: t('Good morning'), afternoon: t('Good afternoon'), evening: t('Good evening') }[key];
  return {
    morning: t('Good morning, {name}', { name: first }),
    afternoon: t('Good afternoon, {name}', { name: first }),
    evening: t('Good evening, {name}', { name: first }),
  }[key];
}

/** "Thursday, December 10" in the reader's language and the platform time zone. */
export function todayText(now = new Date(), lang = getLanguage(), timeZone = getDisplaySettings().timeZone) {
  try {
    return new Intl.DateTimeFormat(lang, { weekday: 'long', month: 'long', day: 'numeric', timeZone }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', timeZone }).format(now);
  }
}
