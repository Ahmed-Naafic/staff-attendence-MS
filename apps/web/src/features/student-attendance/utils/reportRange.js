import { t } from '../../../i18n/index.js';

/*
 * Quick date ranges of the student attendance reports, from the school's today (YYYY-MM-DD).
 * Every range ends today at the latest; the server allows at most 93 days.
 */

export const RANGE_PRESETS = [
  { value: 'this_month', label: t('This month') },
  { value: 'last_7', label: t('Last 7 days') },
  { value: 'last_30', label: t('Last 30 days') },
  { value: 'last_month', label: t('Last month') },
  { value: 'custom', label: t('Custom dates') },
];

const day = (date) => date.toISOString().slice(0, 10);
const utc = (ymd) => new Date(`${ymd}T00:00:00Z`);
const addDays = (ymd, n) => day(new Date(utc(ymd).getTime() + n * 86_400_000));

/** { from, to } of a preset; unknown presets fall back to this month. */
export function presetRange(preset, today) {
  if (preset === 'last_7') return { from: addDays(today, -6), to: today };
  if (preset === 'last_30') return { from: addDays(today, -29), to: today };
  if (preset === 'last_month') {
    const first = utc(`${today.slice(0, 8)}01`);
    const lastOfPrevious = new Date(first.getTime() - 86_400_000);
    return { from: `${day(lastOfPrevious).slice(0, 8)}01`, to: day(lastOfPrevious) };
  }
  return { from: `${today.slice(0, 8)}01`, to: today };
}
