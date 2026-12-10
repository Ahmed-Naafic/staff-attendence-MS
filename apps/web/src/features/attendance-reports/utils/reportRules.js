import { t } from '../../../i18n/index.js';
/*
 * Attendance report rules for the web app (docs/reports/). Dates are branch-local work dates
 * ('YYYY-MM-DD'), inclusive at both ends, at most 62 days, never after today. "Today" always comes
 * from the server (the platform time zone), never from this computer's clock. The server checks
 * every rule again; these give early, clear feedback.
 */

export const MAX_DAYS = 62;
export const PAGE_SIZE = 20;

const DAY_MS = 24 * 60 * 60 * 1000;
const parse = (date) => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date, days) => new Date(parse(date) + days * DAY_MS).toISOString().slice(0, 10);
/** Days from `from` to `to`, both included. */
export const daysInclusive = (from, to) => Math.round((parse(to) - parse(from)) / DAY_MS) + 1;
const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(parse(value)).toISOString().slice(0, 10) === value;

export const RANGE_PRESETS = [
  { value: 'today', label: t('Today') },
  { value: 'yesterday', label: t('Yesterday') },
  { value: 'week', label: t('This week') },
  { value: 'month', label: t('This month') },
  { value: 'custom', label: t('Custom dates') },
];

/** The preset offered once an academic year is chosen: its latest days up to today. */
export const YEAR_PRESET = { value: 'academicYear', label: t('Academic year (latest 62 days)') };

/** { from, to } of the year preset: the year's latest MAX_DAYS days up to today; null when the year has not started. */
export function yearWindow(year, today) {
  if (year.startDate > today) return null;
  const to = year.endDate < today ? year.endDate : today;
  const earliest = addDays(to, -(MAX_DAYS - 1));
  return { from: earliest > year.startDate ? earliest : year.startDate, to };
}

/** { from, to } of a preset for `today` (weeks start on Monday). */
export function presetRange(preset, today) {
  if (preset === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
  if (preset === 'week') return { from: addDays(today, -((new Date(parse(today)).getUTCDay() + 6) % 7)), to: today };
  if (preset === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  return { from: today, to: today };
}

/** Field errors for a custom range: { from?, to? } (empty when valid). */
export function validateRange(from, to, today) {
  const errors = {};
  if (!isDate(from)) errors.from = t('Choose a start date.');
  if (!isDate(to)) errors.to = t('Choose an end date.');
  if (errors.from || errors.to) return errors;
  if (from > to) errors.from = t('The start date must be on or before the end date.');
  else if (to > today) errors.to = t('The end date cannot be after today ({today}).', { today });
  else if (daysInclusive(from, to) > MAX_DAYS) errors.from = t('Choose at most {MAX_DAYS} days (from {addDays} for this end date).', { MAX_DAYS, addDays: addDays(to, -(MAX_DAYS - 1)) });
  return errors;
}

export const STATUS = {
  PRESENT: { label: t('Present'), variant: 'success' },
  LATE: { label: t('Late'), variant: 'warning' },
};

/** Check-out states (D9): never an attendance status, never "absent". */
export const CHECK_OUT = {
  recorded: { label: t('Checked out'), variant: 'success' },
  open: { label: t('Not checked out yet'), variant: 'info' },
  missing: { label: t('No check-out'), variant: 'neutral' },
  not_required: { label: t('Check-out not required'), variant: 'neutral' },
};

export const SORTS = [
  { value: 'date:desc', label: t('Newest first') },
  { value: 'date:asc', label: t('Oldest first') },
  { value: 'staffName:asc', label: t('Staff name (A–Z)') },
  { value: 'staffName:desc', label: t('Staff name (Z–A)') },
  { value: 'staffId:asc', label: t('Staff ID') },
  { value: 'branch:asc', label: t('Branch'), ownerOnly: true },
  { value: 'checkIn:desc', label: t('Latest check-in') },
  { value: 'checkIn:asc', label: t('Earliest check-in') },
  { value: 'status:asc', label: t('Status') },
];

/** '6 h 5 min', '45 min', '0 min' — a duration calculated from two recorded times. */
export function formatWorked(minutes) {
  if (minutes === null || minutes === undefined) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** '20 m' or null (unavailable) for a recorded distance or accuracy. */
export const formatMeters = (value) => (typeof value === 'number' && Number.isFinite(value) ? `${Number.isInteger(value) ? value : value.toFixed(1)} m` : null);

/** 'HH:MM' from a local 'HH:MM:SS'. */
export const shortTime = (time) => (time ? time.slice(0, 5) : null);

const TABS = ['overview', 'records', 'branches'];
const ENUMS = { status: ['present', 'late'], checkOut: Object.keys(CHECK_OUT), sort: SORTS.map((s) => s.value), range: [...RANGE_PRESETS.map((p) => p.value), YEAR_PRESET.value] };
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The report view from the URL query. Unknown or invalid values fall back to the default (an old or
 * edited link never breaks the page). Owners only: tab "branches", branch; shift needs a branch (D16).
 */
export function readView(params, role) {
  const owner = role === 'OWNER';
  const pick = (name) => (ENUMS[name].includes(params.get(name)) ? params.get(name) : '');
  const id = (name) => (ID.test(params.get(name) ?? '') ? params.get(name) : '');
  const tab = TABS.includes(params.get('tab')) && (owner || params.get('tab') !== 'branches') ? params.get('tab') : 'overview';
  const branch = owner ? id('branch') : '';
  const sort = pick('sort');
  const year = id('year');
  const range = pick('range') || 'today';
  return {
    tab,
    // The year preset only applies with a chosen year.
    range: range === YEAR_PRESET.value && !year ? 'today' : range,
    year,
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    branch,
    staff: id('staff'),
    shift: owner && !branch ? '' : id('shift'),
    status: pick('status'),
    checkOut: pick('checkOut'),
    q: (params.get('q') ?? '').slice(0, 100),
    sort: sort && (owner || !SORTS.find((s) => s.value === sort).ownerOnly) ? sort : 'date:desc',
    page: Math.max(1, Number.parseInt(params.get('page'), 10) || 1),
  };
}

/** Whether any filter differs from the default view (today, everything). */
export const isFiltered = (view) => view.range !== 'today' || Boolean(view.year || view.branch || view.staff || view.shift || view.status || view.checkOut || view.q);

/**
 * The dates a view asks for: { from, to, errors } — null dates while today is unknown or the range is
 * invalid. With an academic year (`year`: the chosen year, once loaded), the dates must lie inside it.
 */
export function viewRange(view, today, year = null) {
  const none = (errors = {}) => ({ from: null, to: null, errors });
  if (!today) return none();
  let range;
  if (view.range === YEAR_PRESET.value) {
    if (!year) return none();
    range = yearWindow(year, today);
    if (!range) return none({ range: t('{name} has not started yet (it starts on {startDate}).', { name: year.name, startDate: year.startDate }) });
  } else if (view.range === 'custom') {
    const errors = validateRange(view.from, view.to, today);
    if (Object.keys(errors).length) return none(errors);
    range = { from: view.from, to: view.to };
  } else range = presetRange(view.range, today);

  if (year && (range.from < year.startDate || range.to > year.endDate)) {
    const message = t('Choose dates within {name} ({startDate} to {endDate}).', { name: year.name, startDate: year.startDate, endDate: year.endDate });
    if (view.range !== 'custom') return none({ range: message });
    return none({ ...(range.from < year.startDate && { from: message }), ...(range.to > year.endDate && { to: message }) });
  }
  return { ...range, errors: {} };
}
