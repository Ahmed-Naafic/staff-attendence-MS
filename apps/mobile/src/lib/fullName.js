import { t as tr } from '../i18n/index.js';

/*
 * A student's name typed as one Full name (as on the web): the first word is the first name, the last
 * word the last name and any words between the middle name. "Ayaan Mohamed Ali" → Ayaan / Mohamed / Ali.
 */
export function splitFullName(text) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  return { firstName: words[0] ?? '', middleName: words.slice(1, -1).join(' '), lastName: words.length > 1 ? words.at(-1) : '' };
}

/** The full name's problem (at least a first and a last name; each part at most 60 characters), or null. */
export function fullNameProblem(text) {
  const { firstName, middleName, lastName } = splitFullName(text);
  if (!firstName) return tr('Full name is required.');
  if (!lastName) return tr('Enter at least the first and last name.');
  if ([firstName, middleName, lastName].some((part) => part.length > 60)) return tr('Each name is at most 60 characters.');
  return null;
}
