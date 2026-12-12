import { t } from '../i18n/index.js';
/*
 * The class teacher's daily attendance in the Staff app (docs/business-rules.md → Student attendance →
 * Class teachers): the class's sessions of the day (before and after the main break, or once), marked
 * present, absent or late. The server decides what can be marked; these keep the screen right.
 */

export const DAILY_STATUSES = ['present', 'absent', 'late'];
export const DAILY_LABELS = { present: t('Present'), absent: t('Absent'), late: t('Late'), excused: t('Excused'), not_marked: t('Not marked'), pending: t('Not marked yet') };
export const DAILY_TONES = { present: 'success', absent: 'error', late: 'warning', excused: 'info', not_marked: 'neutral', pending: 'neutral' };
export const HALF_NAMES = { whole_day: t('Whole day'), before_break: t('Before the break'), after_break: t('After the break') };

/** A daily session's chip on a list: { label, tone } from its status (attendanceDays.js). */
export function halfBadge(half) {
  switch (half.status) {
    case 'complete':
      return { label: t('Done'), tone: 'success' };
    case 'in_progress':
      return { label: t('In progress'), tone: 'info' };
    case 'incomplete':
      return { label: t('Incomplete'), tone: 'warning' };
    case 'missing':
      return { label: t('Missed'), tone: 'error' };
    case 'open':
      return { label: t('To take'), tone: 'warning' };
    case 'suspended':
      return { label: t('Suspended'), tone: 'neutral' };
    default:
      return { label: t('Not open yet'), tone: 'neutral' };
  }
}

/** What the class teacher can do with a session: 'take' | 'continue' | 'view' | null. */
export function halfAction(half) {
  if (half.canTake) return half.session ? (half.session.complete ? 'view' : 'continue') : 'take';
  return half.session ? 'view' : null;
}

/** A student's status as shown: the draft over the saved mark. */
export const shownStatus = (s, draft) => draft[s.student.id] ?? s.status;

/** The marks to send: students whose draft differs from their saved mark (never a Manager's). */
export function dailyChanges(students, draft) {
  return students
    .filter((s) => !s.lockedByManager && draft[s.student.id] && draft[s.student.id] !== s.status)
    .map((s) => ({ student: s.student.id, status: draft[s.student.id], version: s.version }));
}

/** Every student not marked yet (nor in the draft, nor a Manager's) becomes present. */
export function restPresent(students, draft) {
  const next = { ...draft };
  for (const s of students) if (!s.lockedByManager && !s.status && !next[s.student.id]) next[s.student.id] = 'present';
  return next;
}

/** { present, absent, late, excused, open } over the list with the draft (excused: by excuse). */
export function dailyCounts(students, draft = {}) {
  const c = { present: 0, absent: 0, late: 0, excused: 0, open: 0 };
  for (const s of students) {
    const status = s.excuse && (shownStatus(s, draft) === 'absent' || !shownStatus(s, draft)) ? 'excused' : shownStatus(s, draft);
    if (c[status] !== undefined) c[status] += 1;
    else c.open += 1;
  }
  return c;
}

/** Students whose name or number contains the search (case-insensitive). */
export function matching(students, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return students;
  return students.filter((s) => {
    const p = s.student ?? s;
    return p.name.toLowerCase().includes(q) || String(p.number ?? '').toLowerCase().includes(q);
  });
}

/** "Save 1 mark" / "Save 3 marks" / "Save attendance". */
export function saveLabel(n) {
  if (!n) return t('Save attendance');
  return n === 1 ? t('Save 1 mark') : t('Save {n} marks', { n });
}
