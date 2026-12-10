import { t } from '../../../i18n/index.js';
// Academic calendar rules in the web app (immediate feedback and which actions to offer; the API
// checks everything again). Rules: docs/business-rules.md → Academic calendar.

export const ENTRY_NAME_MIN = 2;
export const ENTRY_NAME_MAX = 80;
export const NOTE_MAX = 300;

/** Weekdays in the order the week is shown (Saturday first, as Somali schools count the week). */
export const WEEK = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'];
export const WEEKDAY_NAMES = { MON: t('Monday'), TUE: t('Tuesday'), WED: t('Wednesday'), THU: t('Thursday'), FRI: t('Friday'), SAT: t('Saturday'), SUN: t('Sunday') };
export const WEEKDAY_SHORT = { MON: t('Mon'), TUE: t('Tue'), WED: t('Wed'), THU: t('Thu'), FRI: t('Fri'), SAT: t('Sat'), SUN: t('Sun') };

export const ENTRY_TYPES = {
  holiday: { label: t('School holiday'), tone: 'info' },
  closure: { label: t('Branch closure'), tone: 'warning' },
  reopening: { label: t('Branch reopening'), tone: 'success' },
  school_day: { label: t('Extra school day'), tone: 'success' },
};

/** Why a day has no school (schoolDays.js reasons). */
export const DAY_REASONS = {
  no_academic_year: t('Outside the academic year'),
  no_school_days: t('School days not set'),
  not_a_school_day: t('Not a school day'),
  holiday: t('School holiday'),
  closure: t('Branch closed'),
};

export const clean = (value) => (value ?? '').trim().replace(/\s+/g, ' ');

/** 'YYYY-MM-DD' ± n days. */
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** School days in display order, e.g. ['SAT', 'SUN', 'MON'] → 'Sat, Sun, Mon'. */
export function daysText(days) {
  if (!days?.length) return 'None';
  return WEEK.filter((d) => days.includes(d))
    .map((d) => WEEKDAY_SHORT[d])
    .join(', ');
}

/** { field: message } for a school days form ({ days: [], effectiveFrom } as chosen). */
export function validateWeekdays({ days, effectiveFrom, followsSchool }, { earliest, yearStart, yearEnd }) {
  const problems = {};
  if (!followsSchool && !days?.length) problems.days = t('Choose at least one school day.');
  if (!effectiveFrom) problems.effectiveFrom = t('Choose the date the days apply from.');
  else if (effectiveFrom < earliest) problems.effectiveFrom = t('Choose {earliest} or a later date.', { earliest });
  else if (effectiveFrom < yearStart || effectiveFrom > yearEnd) problems.effectiveFrom = t('Choose a date within the year ({yearStart} to {yearEnd}).', { yearStart, yearEnd });
  return problems;
}

/**
 * The earliest date new school days can apply from: tomorrow when days already apply today (at this
 * level), else today; never before the year starts.
 */
export function earliestWeekdaysDate({ today, yearStart, appliesToday, delayDays = 1 }) {
  // delayDays: 0 with timed changes (today), else 1 (tomorrow) or the effective delay (Platform Settings).
  const earliest = appliesToday ? addDays(today, Math.max(0, delayDays)) : today;
  return earliest < yearStart ? yearStart : earliest;
}

/** { field: message } for an entry form (values as typed). */
export function validateEntry({ type, name, note, startDate, endDate, branch, holiday, timetableDay }, { creating, needsBranch, firstEditable, yearStart, yearEnd, holidayRange }) {
  const problems = {};
  const n = clean(name);
  if (type !== 'reopening' || n) {
    if (n.length < ENTRY_NAME_MIN) problems.name = t('Name is required, e.g. Eid al-Fitr.');
    else if (n.length > ENTRY_NAME_MAX) problems.name = t('Name must be at most {ENTRY_NAME_MAX} characters.', { ENTRY_NAME_MAX });
  }
  if ((note ?? '').trim().length > NOTE_MAX) problems.note = t('Note must be at most {NOTE_MAX} characters.', { NOTE_MAX });
  if (creating && needsBranch && (type === 'closure' || type === 'reopening') && !branch) problems.branch = t('Choose a branch.');
  if (creating && type === 'reopening' && !holiday) problems.holiday = t('Choose the holiday to reopen.');
  if (type === 'school_day' && !WEEK.includes(timetableDay)) problems.timetableDay = t('Choose the weekday whose timetable the day follows.');
  if (!startDate) problems.startDate = t('Choose the first day.');
  if (!endDate) problems.endDate = t('Choose the last day.');
  if (startDate && endDate) {
    if (endDate < startDate) problems.endDate = t('The last day cannot be before the first day.');
    else if (startDate < yearStart || endDate > yearEnd) problems[startDate < yearStart ? 'startDate' : 'endDate'] = t('Choose dates within the year ({yearStart} to {yearEnd}).', { yearStart, yearEnd });
    else if (creating && startDate < firstEditable) problems.startDate = t('Days before {firstEditable} are fixed. Choose {firstEditable2} or later.', { firstEditable, firstEditable2: firstEditable });
    else if (holidayRange && (startDate < holidayRange.start || endDate > holidayRange.end)) {
      problems[startDate < holidayRange.start ? 'startDate' : 'endDate'] = t('A reopening lies within its holiday ({start} to {end}).', { start: holidayRange.start, end: holidayRange.end });
    }
  }
  return problems;
}

/**
 * What can be done with an entry, given the first editable day: past days are fixed.
 *   edit         active and not entirely in the past (names can always be fixed: `rename`)
 *   startLocked  the first day is fixed (it has passed)
 *   cancel       'cancel' (not started), 'end' (running: ends the day before), or null
 */
export function entryActions(entry, firstEditable, { canManage }) {
  if (!canManage || entry.status !== 'active') return { edit: false, rename: false, startLocked: true, cancel: null };
  const past = entry.endDate < firstEditable;
  return {
    edit: !past,
    rename: true,
    startLocked: entry.startDate < firstEditable,
    cancel: past ? null : entry.startDate >= firstEditable ? 'cancel' : 'end',
  };
}

/** Whether the signed-in user can manage an entry: Owners any; Managers their branch's own entries (not school-wide ones). */
export const canManageEntry = (entry, role) => role === 'OWNER' || Boolean(entry.branch);

/** 'YYYY-MM' → weeks of 'YYYY-MM-DD' (null outside the month), weeks starting on Saturday. */
export function monthWeeks(yearMonth) {
  const [y, m] = yearMonth.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  // getUTCDay: 0 Sun … 6 Sat → offset from Saturday.
  const lead = (first.getUTCDay() + 1) % 7;
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => `${yearMonth}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** 'YYYY-MM' ± n months. */
export function shiftMonth(yearMonth, n) {
  const [y, m] = yearMonth.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + n, 1));
  return date.toISOString().slice(0, 7);
}

/** The last day of 'YYYY-MM'. */
export const monthEnd = (yearMonth) => {
  const [y, m] = yearMonth.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/**
 * Ways to copy the staff working days (Staff Schedule shifts of `week` from GET …/school-week) into
 * school days: one per distinct set of days, a branch's shifts together → [{ days, label }].
 */
export function staffDayOptions(week) {
  const byBranch = new Map();
  for (const s of week?.shifts ?? []) {
    const key = s.branch?.id ?? '';
    const entry = byBranch.get(key) ?? { name: s.branch?.name ?? '', days: new Set() };
    s.days.forEach((d) => entry.days.add(d));
    byBranch.set(key, entry);
  }
  const options = new Map();
  for (const { name, days } of byBranch.values()) {
    const list = WEEK.filter((d) => days.has(d));
    if (!list.length) continue;
    const key = list.join(',');
    const o = options.get(key) ?? { days: list, branches: [] };
    if (name) o.branches.push(name);
    options.set(key, o);
  }
  return [...options.values()].map((o) => ({ days: o.days, label: `${daysText(o.days)}${o.branches.length ? ` (staff at ${o.branches.join(', ')})` : ''}` }));
}
