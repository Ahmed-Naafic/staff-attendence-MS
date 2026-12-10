// Client-side checks for the owner forms, mirroring the API's rules (backend/src/features/
// school-owners/ownerInput.js) so problems show immediately. The API validates again and has the
// final say (e.g. an email already in use, or a school that already has an owner).

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?\d(?:[ -]?\d)+$/;
import { PASSWORD_MIN } from '../../auth/passwordRules.js';

import { t } from '../../../i18n/index.js';
/** The shortest password: the one rule in auth/passwordRules.js. */
export const MIN_PASSWORD_LENGTH = PASSWORD_MIN;
const MAX_PASSWORD_LENGTH = 128;

const LABELS = { name: 'Full name', email: 'Email', phone: 'Phone' };
const MAX = { name: 120, email: 254, phone: 24 };

function problem(field, value) {
  if (field === 'schoolId') return value ? null : t('Choose a school.');
  if (field === 'password') {
    if (!value) return t('Enter an initial password.');
    if (!value.trim()) return t('The password cannot be only spaces.');
    if (value.length < MIN_PASSWORD_LENGTH) return t('Use at least {MIN_PASSWORD_LENGTH} characters.', { MIN_PASSWORD_LENGTH });
    if (value.length > MAX_PASSWORD_LENGTH) return t('Use at most {MAX_PASSWORD_LENGTH} characters.', { MAX_PASSWORD_LENGTH });
    return null;
  }
  if (!value) return t('{label} is required.', { label: LABELS[field] });
  if (value.length > MAX[field]) return t('{label} must be at most {max} characters.', { label: LABELS[field], max: MAX[field] });
  if (field === 'name' && value.length < 2) return t('Full name must be at least 2 characters.');
  if (field === 'email' && !EMAIL_PATTERN.test(value)) return t('Enter a valid email address.');
  if (field === 'phone') {
    const digits = value.replace(/\D/g, '').length;
    if (!PHONE_PATTERN.test(value) || digits < 7 || digits > 15) return t('Enter a valid phone number, e.g. +252 61 2345678.');
  }
  return null;
}

/** Values ready to send: text trimmed with single spaces; the password exactly as typed. */
export function cleanOwnerValues(values, fields) {
  return Object.fromEntries(
    fields.map((field) => [field, field === 'password' || field === 'schoolId' ? (values[field] ?? '') : (values[field] ?? '').trim().replace(/\s+/g, ' ')]),
  );
}

/** { field: message } for every invalid field (empty when all are valid). */
export function validateOwner(values, fields) {
  return Object.fromEntries(fields.map((field) => [field, problem(field, values[field])]).filter(([, message]) => message));
}

/** Suspension reason: required, 3–500 characters. */
export function validateOwnerReason(reason) {
  const value = reason.trim();
  if (!value) return t('Enter the reason for suspending this owner.');
  if (value.length < 3 || value.length > 500) return t('The reason must be 3–500 characters.');
  return null;
}
