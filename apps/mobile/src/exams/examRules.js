import { t as tr } from '../i18n/index.js';
/*
 * Examination rules in the Staff app (docs/business-rules.md → Examinations → Attendance; Marks).
 * The server checks everything again; these give immediate feedback and decide what to show.
 */

export const EXAM_STATUSES = ['present', 'late', 'absent', 'excused'];
export const EXAM_STATUS_LABELS = { present: tr('Present'), late: tr('Late'), absent: tr('Absent'), excused: tr('Excused') };
export const EXAM_STATUS_TONES = { present: 'success', late: 'warning', absent: 'error', excused: 'info' };
export const SHEET_LABELS = { draft: tr('In progress'), submitted: tr('Submitted'), approved: tr('Approved'), returned: tr('Returned') };
export const SHEET_TONES = { draft: 'neutral', submitted: 'info', approved: 'success', returned: 'warning' };

/** Attendance changes to send: [{ student, status }] for seats whose shown status differs. */
export function attendanceChanges(seats, draft) {
  return seats.filter((s) => draft[s.student.id] && draft[s.student.id] !== s.attendance).map((s) => ({ student: s.student.id, status: draft[s.student.id] }));
}

/** Every seat not yet marked (nor in the draft) becomes present. */
export function restPresent(seats, draft) {
  const next = { ...draft };
  for (const s of seats) if (!s.attendance && !next[s.student.id]) next[s.student.id] = 'present';
  return next;
}

/** "3 present · 1 absent · 2 not taken" from seats and the draft. */
export function attendanceCount(seats, draft) {
  const shown = seats.map((s) => draft[s.student.id] ?? s.attendance);
  const parts = EXAM_STATUSES.map((k) => [k, shown.filter((v) => v === k).length]).filter(([, n]) => n).map(([k, n]) => `${n} ${EXAM_STATUS_LABELS[k].toLowerCase()}`);
  const open = shown.filter((v) => !v).length;
  if (open) parts.push(`${open} not taken`);
  return parts.join(' · ') || tr('No students');
}

/** A typed mark: { value } (null when empty) or { error }. */
export function parseMark(text, max) {
  const t = String(text ?? '').trim();
  if (!t) return { value: null };
  const n = Number(t.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return { error: tr('A number from 0') };
  if (n > max) return { error: tr('At most {max}', { max }) };
  if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) return { error: tr('Two decimals at most') };
  return { value: n };
}

/** Marks to send from what was typed: { entries: [{ student, marks, absent }], errors: { studentId: message } }. */
export function markChanges(students, typed, absent, max) {
  const entries = [];
  const errors = {};
  for (const s of students) {
    if (s.lockedByAttendance) continue;
    const id = s.student.id;
    if (typed[id] === undefined && absent[id] === undefined) continue;
    const isAbsent = absent[id] ?? s.absent;
    const parsed = typed[id] !== undefined ? parseMark(typed[id], max) : { value: s.marks };
    if (parsed.error && !isAbsent) {
      errors[id] = parsed.error;
      continue;
    }
    const marks = isAbsent ? null : parsed.value;
    if (marks !== s.marks || isAbsent !== s.absent) entries.push({ student: id, marks, absent: isAbsent });
  }
  return { entries, errors };
}

/**
 * The teacher's papers to mark, grouped by examination (in the server's order: by deadline), narrowed
 * to one class (`sectionId`) and a search over subject and class. → [{ key, title, data: items }].
 */
export function sheetGroups(items, { sectionId, query } = {}) {
  const q = String(query ?? '').trim().toLowerCase();
  const groups = new Map();
  for (const i of items) {
    if (sectionId && i.section.id !== sectionId) continue;
    if (q && !`${i.paper.subject?.name ?? ''} ${i.section.name ?? ''}`.toLowerCase().includes(q)) continue;
    const key = i.examination?.id ?? i.examination?.name ?? '-';
    if (!groups.has(key)) groups.set(key, { key, title: i.examination?.name ?? tr('Examination'), data: [] });
    groups.get(key).data.push(i);
  }
  return [...groups.values()];
}

/** Why a paper's marks cannot be typed now, or null when they can. */
export function sheetLockReason(item) {
  if (!item.opened) return item.satOn ? tr('Opens after the paper is sat on {date}.', { date: item.satOn }) : tr('Opens after the paper is sat.');
  if (item.status === 'submitted') return tr('Submitted. Your Manager approves it or returns it.');
  if (item.status === 'approved') return tr('Approved.');
  if (!item.canEdit) return tr('The deadline has passed. Your Manager enters these marks now.');
  return null;
}

/** Why "Submit for approval" is not available on a sheet, or null. */
export function submitBlockedReason({ sheet, unsaved, waitingDrafts, online, saved }) {
  if (!sheet.actions.edit) return null;
  if (unsaved > 0) return tr('Save your marks first.');
  if (waitingDrafts > 0) return tr('Wait until your saved marks have uploaded.');
  if (!online || saved) return tr('Connect to the internet to submit.');
  if (!sheet.actions.submit) return sheet.stats.entered < sheet.stats.students ? tr('Enter marks (or Absent) for every student first.') : tr('This sheet cannot be submitted now.');
  return null;
}

