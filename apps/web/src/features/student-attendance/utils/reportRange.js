import { t } from '../../../i18n/index.js';

/*
 * Quick date ranges of the student attendance reports, from the school's today (YYYY-MM-DD).
 * Every range ends today at the latest; the server allows at most 93 days. 'month' is a month the
 * user picks (YYYY-MM): the whole month, or up to today for the current month.
 */

export const RANGE_PRESETS = [
  { value: 'this_month', label: t('This month') },
  { value: 'last_7', label: t('Last 7 days') },
  { value: 'last_month', label: t('Last month') },
  { value: 'month', label: t('Monthly') },
  { value: 'custom', label: t('Custom dates') },
];

const day = (date) => date.toISOString().slice(0, 10);
const utc = (ymd) => new Date(`${ymd}T00:00:00Z`);
const addDays = (ymd, n) => day(new Date(utc(ymd).getTime() + n * 86_400_000));

/** The last day (YYYY-MM-DD) of a month (YYYY-MM). */
const lastDayOf = (month) => {
  const [y, m] = month.split('-').map(Number);
  return day(new Date(Date.UTC(y, m, 0)));
};

/** A valid month (YYYY-MM) not after today's month, or today's month. */
export function pickedMonth(month, today) {
  const current = today.slice(0, 7);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '') && month <= current ? month : current;
}

/** { from, to } of a preset (`month`: the picked month, YYYY-MM); unknown presets fall back to this month. */
export function presetRange(preset, today, month) {
  if (preset === 'last_7') return { from: addDays(today, -6), to: today };
  if (preset === 'month') {
    const m = pickedMonth(month, today);
    const last = lastDayOf(m);
    return { from: `${m}-01`, to: last < today ? last : today };
  }
  if (preset === 'last_month') {
    const first = utc(`${today.slice(0, 8)}01`);
    const lastOfPrevious = new Date(first.getTime() - 86_400_000);
    return { from: `${day(lastOfPrevious).slice(0, 8)}01`, to: day(lastOfPrevious) };
  }
  return { from: `${today.slice(0, 8)}01`, to: today };
}
