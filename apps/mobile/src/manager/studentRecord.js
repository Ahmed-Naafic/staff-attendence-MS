import { t } from '../i18n/index.js';

/*
 * A student's record on the phone (the Manager's student screen, as the web app's student page):
 * profile, enrollment history, attendance, examination results and fees, each read from its own
 * module's API. Labels and summaries only; the server decides what may be seen or changed.
 */

export const STUDENT_STATUS = {
  pending_enrollment: { label: t('Pending enrollment'), tone: 'warning' },
  enrolled: { label: t('Enrolled'), tone: 'success' },
  transferred_out: { label: t('Transferred out'), tone: 'neutral' },
  graduated: { label: t('Graduated'), tone: 'info' },
};
export const ENROLLMENT_STATUS = {
  active: { label: t('Active'), tone: 'success' },
  completed: { label: t('Completed'), tone: 'neutral' },
  transferred_out: { label: t('Transferred out'), tone: 'neutral' },
  graduated: { label: t('Graduated'), tone: 'info' },
};
export const GENDER = { male: t('Male'), female: t('Female') };
export const ENTRY = { new: t('New enrollment'), promoted: t('Promoted'), repeated: t('Repeating') };
export const RESULT = { passed: t('Passed'), failed: t('Failed') };
export const DECISION = { promote: t('Promote'), repeat: t('Repeat'), transfer_out: t('Transfer out'), graduate: t('Graduate'), pending: t('Pending review') };
export const CLEARANCE = {
  cleared: { label: t('Cleared'), tone: 'success' },
  partially_cleared: { label: t('Partially cleared'), tone: 'warning' },
  not_cleared: { label: t('Not cleared'), tone: 'error' },
};
export const PAPER_STATUS = { absent: t('Absent'), excused: t('Excused'), missing: t('No marks yet') };

/** The record's sections (the web page's tabs). */
export const RECORD_TABS = [
  { value: 'profile', label: t('Profile') },
  { value: 'attendance', label: t('Attendance') },
  { value: 'exams', label: t('Exams') },
  { value: 'fees', label: t('Fees') },
];

/** The current enrollment: the active one, else the latest. */
export function currentEnrollment(student) {
  const list = student?.enrollments ?? [];
  return list.find((e) => e.status === 'active') ?? list[list.length - 1] ?? null;
}

/**
 * The profile as rows { key, label, value, phone? } (empty fields left out); `phone` rows can be called.
 */
export function profileRows(s) {
  if (!s) return [];
  const rows = [
    { key: 'gender', label: t('Gender'), value: GENDER[s.gender] ?? s.gender },
    { key: 'dob', label: t('Date of birth'), value: s.dateOfBirth },
    { key: 'phone', label: t('Phone'), value: s.phone, phone: s.phone },
    { key: 'address', label: t('Address'), value: s.address },
    { key: 'branch', label: t('Branch'), value: s.branch?.name },
    { key: 'registered', label: t('Registered'), value: s.registeredAt?.slice(0, 10) },
  ];
  return rows.filter((r) => r.value);
}

/** The people to contact: the guardian and the emergency contact (when given). */
export function contacts(s) {
  if (!s) return [];
  const out = [];
  if (s.guardianName || s.guardianPhone) out.push({ key: 'guardian', title: t('Guardian'), name: s.guardianName, note: s.guardianRelationship || null, phone: s.guardianPhone || null });
  if (s.emergencyContactName || s.emergencyContactPhone) out.push({ key: 'emergency', title: t('Emergency contact'), name: s.emergencyContactName, note: null, phone: s.emergencyContactPhone || null });
  return out;
}

/** One enrollment as a line: "2025/2026 · Grade 7A", with how the student arrived and the year's end. */
export function enrollmentLine(e) {
  const facts = [ENTRY[e.entry], e.result ? RESULT[e.result] : null, e.decision ? `${DECISION[e.decision.decision] ?? e.decision.decision}${e.decision.toYear ? ` → ${e.decision.toYear}` : ''}` : null].filter(Boolean);
  return { title: `${e.academicYear?.name ?? ''} · ${e.section?.displayName ?? e.class?.name ?? ''}`, facts: facts.join(' · '), status: ENROLLMENT_STATUS[e.status] ?? { label: e.status, tone: 'neutral' } };
}

const rate = (r) => (r === null || r === undefined ? '—' : `${r}%`);

/** The attendance history's summary: daily and lesson rates, absences, late arrivals, excused. */
export function attendanceSummary(history) {
  const items = history?.items ?? [];
  const count = (kind) => items.filter((i) => i.effective === kind).length;
  return {
    daily: rate(history?.summary?.manager?.rate),
    lessons: rate(history?.summary?.lessons?.rate),
    absent: count('absent'),
    late: count('late'),
    excused: count('excused'),
  };
}

/** An examination's line for the student: { percent, grade, position, passed } or null when no marks. */
export function examLine(exam) {
  const r = exam?.result;
  if (!r || r.percent === null || r.percent === undefined) return null;
  return {
    percent: `${Math.round(r.percent * 10) / 10}%`,
    marks: `${r.totalMarks} / ${r.totalMax}`,
    grade: r.grade ?? '—',
    position: r.rank ? t('{rank} of {students}', { rank: r.rank, students: exam.students }) : '—',
    passed: r.passed,
  };
}
