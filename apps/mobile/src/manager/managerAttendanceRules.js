import { t } from '../i18n/index.js';
import { HALF_NAMES, halfBadge } from '../lessons/classAttendanceRules.js';

/*
 * The Manager's attendance on the phone (docs/mobile/workspaces.md → Manager): a day's sessions of the
 * branch, the attendance report of a period and the message to a student's guardian. The server decides
 * what can be taken or corrected; these keep the screens right.
 */

const day = (date) => date.toISOString().slice(0, 10);
const utc = (ymd) => new Date(`${ymd}T00:00:00Z`);

/** The phone's today (YYYY-MM-DD, local time). */
export function deviceToday(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The day `n` days after `ymd` (YYYY-MM-DD; n may be negative). */
export const shiftDay = (ymd, n) => day(new Date(utc(ymd).getTime() + n * 86_400_000));

/** The report periods: { value, label }. */
export const REPORT_PRESETS = [
  { value: 'today', label: t('Today') },
  { value: 'yesterday', label: t('Yesterday') },
  { value: 'this_month', label: t('This month') },
  { value: 'last_month', label: t('Last month') },
];

/** { from, to } of a report period from the school's today; unknown periods are today. */
export function reportRange(preset, today) {
  if (preset === 'yesterday') {
    const y = shiftDay(today, -1);
    return { from: y, to: y };
  }
  if (preset === 'this_month') return { from: `${today.slice(0, 8)}01`, to: today };
  if (preset === 'last_month') {
    const last = shiftDay(`${today.slice(0, 8)}01`, -1);
    return { from: `${last.slice(0, 8)}01`, to: last };
  }
  return { from: today, to: today };
}

/**
 * A section's sessions of the day as chips: the Manager's daily sessions (before and after the break,
 * or the whole day) and the teachers' lessons. action: 'open' (a taken session), 'take' (none yet and the
 * Manager can take it now) or null.
 */
export function dayChips(item) {
  const halves = (item.halves ?? []).map((h) => ({
    key: `h-${h.half}`,
    label: HALF_NAMES[h.half] ?? h.label ?? t('Attendance'),
    time: h.start && h.end ? `${h.start}–${h.end}` : null,
    badge: halfBadge(h),
    half: h.half,
    session: h.session ?? null,
    action: h.session ? 'open' : h.canTake ? 'take' : null,
  }));
  const lessons = (item.lessons ?? []).map((l) => ({
    key: `l-${l.period}`,
    label: t('Period {n} · {subject}', { n: l.period, subject: l.subject?.name ?? t('Lesson') }),
    time: l.start && l.end ? `${l.start}–${l.end}` : null,
    badge: halfBadge(l),
    period: l.period,
    session: l.session ?? null,
    action: l.session ? 'open' : null,
  }));
  return { halves, lessons };
}

/** The status labels and tones of a student mark (effective status: an excuse makes an absence excused). */
export const MARK_LABELS = { present: t('Present'), absent: t('Absent'), late: t('Late'), excused: t('Excused') };
export const MARK_TONES = { present: 'success', absent: 'error', late: 'warning', excused: 'info' };
export const MANAGER_MARKS = ['present', 'absent', 'late', 'excused'];

/** The marks to send from the changes ({ studentId: status }) with versions and reasons. */
export function markChanges(students, changes, reasons, changeReason = '') {
  return Object.entries(changes).map(([id, status]) => {
    const s = students.find((x) => x.student.id === id);
    const reason = status === 'excused' ? (reasons[id] ?? '').trim() : changeReason.trim();
    return { student: id, status, ...(reason ? { reason } : {}), version: s?.version };
  });
}

/** Every student not marked yet (nor changed) becomes present. */
export function restPresent(students, changes) {
  const next = { ...changes };
  for (const s of students) if (!s.status && !next[s.student.id]) next[s.student.id] = 'present';
  return next;
}

// ---- the message to a student's guardian (the same as the web app's, in Somali) ----

const plural = (n, one, many) => (n === 1 ? one : many);

function absentSpan(days, nights) {
  const parts = [];
  if (days) parts.push(`${days} ${plural(days, 'maalin', 'maalmood')}`);
  if (nights) parts.push(`${nights} habeen`);
  return parts.join(' iyo ');
}

/**
 * The WhatsApp message to the guardian from the student's history: show 'absent' → absences only,
 * 'late' → late arrivals only, else both. Absent days count once per day (nights as habeen); excused
 * absences are left out; daily attendance is used, lessons only without it. Signed with the school.
 * → the text, or null when there is nothing to tell.
 */
export function familyMessage({ student, items, show = '' }) {
  if (!student) return null;
  const daily = items.filter((i) => i.kind !== 'lesson');
  const list = daily.length ? daily : items;
  const absent = list.filter((i) => i.effective === 'absent');
  const late = list.filter((i) => i.effective === 'late');
  const nights = new Set(absent.filter((i) => i.night).map((i) => i.date)).size;
  const days = new Set(absent.filter((i) => !i.night).map((i) => i.date)).size;
  const wantAbsent = show !== 'late' && absent.length > 0;
  const wantLate = show !== 'absent' && late.length > 0;
  if (!wantAbsent && !wantLate) return null;

  const male = student.gender !== 'female';
  const child = `${male ? 'Wiilkaaga' : 'Gabadhaada'} ${student.name}`;
  const facts = [];
  if (wantAbsent) facts.push(`${male ? 'wuxuu maqnaa' : 'waxay maqnayd'} ${absentSpan(days, nights)}`);
  if (wantLate) facts.push(`${wantAbsent ? (male ? 'wuxuuna' : 'waxayna') : male ? 'wuxuu' : 'waxay'} ${male ? 'soo daahay' : 'soo daahday'} ${late.length} jeer`);
  const greeting = student.guardianName ? `ASC ${student.guardianName}, waxaan rajeyneynaa inaad fiican tahay.` : 'ASC, waxaan rajeyneynaa inaad fiican tahay.';
  const excuse = wantAbsent ? ', wax cudurdaar ahna ma haysto' : '';
  const school = String(student.schoolName ?? '').trim();
  const sign = school ? ` Mahadsanid, ${school}.` : '';
  return `${greeting} ${child} ${facts.join(', ')}${excuse}. Fadlan la soco haddii aadan ka war hayn.${sign}`;
}

/** The WhatsApp link (digits only; a leading + is dropped) with the message, if any. */
export function whatsappLink(phone, text) {
  const digits = String(phone ?? '').replace(/[^\d]/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** The tel: link of a phone number (digits and a leading +), or null. */
export function callLink(phone) {
  const p = String(phone ?? '').replace(/[^\d+]/g, '');
  return p.replace(/\+/g, '').length >= 3 ? `tel:${p}` : null;
}
