import { t as tr } from '../../../i18n/index.js';
// Student rules in the web app (immediate feedback; the API checks again).
// Rules: docs/business-rules.md → Students; Student enrollment; Academic year promotion.

export const STUDENT_STATUS = {
  pending_enrollment: { label: tr('Pending enrollment'), variant: 'warning' },
  enrolled: { label: tr('Enrolled'), variant: 'success' },
  transferred_out: { label: tr('Transferred out'), variant: 'neutral' },
  graduated: { label: tr('Graduated'), variant: 'info' },
};

export const ENROLLMENT_STATUS = {
  active: { label: tr('Active'), variant: 'success' },
  completed: { label: tr('Completed'), variant: 'neutral' },
  transferred_out: { label: tr('Transferred out'), variant: 'neutral' },
  graduated: { label: tr('Graduated'), variant: 'info' },
};
export const ENTRY = { new: tr('New enrollment'), promoted: tr('Promoted'), repeated: tr('Repeating') };
export const RESULT = { passed: tr('Passed'), failed: tr('Failed') };

export const DECISION = {
  PROMOTE: { label: tr('Promote'), variant: 'success' },
  REPEAT: { label: tr('Repeat'), variant: 'warning' },
  TRANSFER_OUT: { label: tr('Transfer out'), variant: 'neutral' },
  GRADUATE: { label: tr('Graduate'), variant: 'info' },
  PENDING: { label: tr('Pending review'), variant: 'error' },
};
export const ITEM_STATUS = {
  draft: { label: tr('Not confirmed'), variant: 'neutral' },
  waiting: { label: tr('Waiting'), variant: 'info' },
  done: { label: tr('Done'), variant: 'success' },
  failed: { label: tr('Failed'), variant: 'error' },
  excluded: { label: tr('Excluded (review)'), variant: 'warning' },
};

const PHONE = /^\+?\d[\d -]{5,20}\d$/;
const clean = (value) => (value ?? '').trim().replace(/\s+/g, ' ');
const digits = (value) => value.replace(/\D/g, '').length;

/** Today on this device, 'YYYY-MM-DD'. */
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const EMPTY_PROFILE = {
  firstName: '',
  middleName: '',
  lastName: '',
  gender: '',
  dateOfBirth: '',
  phone: '',
  address: '',
  guardianName: '',
  guardianPhone: '',
  guardianRelationship: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
};
export const PROFILE_FIELDS = Object.keys(EMPTY_PROFILE);

/**
 * One "Full name" box for the three name fields: the first word is the first name, the last word the
 * last name, the words between the middle name ("Ayaan Mohamed Ali Hassan" → Ayaan · Mohamed Ali · Hassan).
 */
export function splitFullName(text) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  return { firstName: words[0] ?? '', middleName: words.slice(1, -1).join(' '), lastName: words.length > 1 ? words.at(-1) : '' };
}
export const joinFullName = (p) => [p?.firstName, p?.middleName, p?.lastName].filter(Boolean).join(' ');

/** The full name's problem (at least a first and a last name; each part at most 60 characters), or null. */
export function fullNameProblem(text) {
  const { firstName, middleName, lastName } = splitFullName(text);
  if (!firstName) return tr('Full name is required.');
  if (!lastName) return tr('Enter at least the first and last name.');
  if ([firstName, middleName, lastName].some((part) => part.length > 60)) return tr('Each name is at most 60 characters.');
  return null;
}

/** The values the API takes: trimmed text, empty optional fields as null, gender in capitals. */
export function cleanProfile(values) {
  const out = {};
  for (const field of PROFILE_FIELDS) {
    const value = field === 'gender' ? (values.gender || '').toUpperCase() : clean(values[field]);
    out[field] = value === '' && !['firstName', 'lastName', 'gender', 'dateOfBirth', 'guardianName', 'guardianPhone'].includes(field) ? null : value;
  }
  return out;
}

/** { field: message } for a profile form. */
export function validateProfile(values, { now = today() } = {}) {
  const v = cleanProfile(values);
  const problems = {};
  const required = { firstName: 'First name', lastName: 'Last name', guardianName: 'Guardian name', guardianPhone: tr('Guardian phone') };
  for (const [field, label] of Object.entries(required)) if (!v[field]) problems[field] = tr('{label} is required.', { label });
  for (const [field, max] of Object.entries({ firstName: 60, middleName: 60, lastName: 60, address: 200, guardianName: 120, guardianRelationship: 40, emergencyContactName: 120 })) {
    if (v[field] && v[field].length > max) problems[field] = tr('At most {max} characters.', { max });
  }
  if (!['MALE', 'FEMALE'].includes(v.gender)) problems.gender = tr('Choose Male or Female.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dateOfBirth ?? '')) problems.dateOfBirth = tr('Date of birth is required.');
  else if (v.dateOfBirth > now) problems.dateOfBirth = tr('Date of birth cannot be in the future.');
  for (const field of ['phone', 'guardianPhone', 'emergencyContactPhone']) {
    if (v[field] && (!PHONE.test(v[field]) || digits(v[field]) < 7 || digits(v[field]) > 15)) problems[field] = tr('Enter a valid phone number, e.g. +252 61 2345678.');
  }
  return problems;
}

/** The decisions a student can be given, and whether each needs a destination section. */
export const needsTarget = (decision) => decision === 'PROMOTE' || decision === 'REPEAT';

/**
 * The change for a group of review rows set to `decision`: each row takes its own suggested destination
 * (same section name in the next class, or the same class) — never another section.
 */
export function groupChange(rows, decision) {
  return rows.map((row) => ({ id: row.id, decision, targetSectionId: needsTarget(decision) ? (row.suggestions[decision] ?? null) : null }));
}

/** The sections a row may go to for a decision: later classes for PROMOTE, the same class for REPEAT. */
export function targetChoices(targets, row, decision) {
  if (decision === 'PROMOTE') return targets.filter((t) => t.classSequence > row.from.classSequence);
  if (decision === 'REPEAT') return targets.filter((t) => t.classSequence === row.from.classSequence);
  return [];
}
