/*
 * Student IDs (docs/business-rules.md → Students → Student ID): one uppercase letter, the first letter
 * of the school's name, followed by the school's student number in four digits, e.g. C0001. One
 * sequence per school, shared by all its branches, never reset and never reused; an ID never changes
 * (branch moves, promotions, new academic years keep it).
 *
 * The letter is the first A–Z letter of the school name after Unicode decomposition (so leading
 * spaces, punctuation and digits are skipped and "École" gives E). A name without a Latin letter
 * (e.g. written in Arabic script) falls back to the first A–Z letter of the School Code, which is
 * fixed at registration. If neither has one, no ID is generated (409) instead of an invalid one.
 * The same rule is applied in SQL by the migration that converted the old IDs
 * (upper(substring(normalize(x, NFKD) from '[A-Za-z]'))).
 */

import { conflict } from '../../common/httpError.js';

export const STUDENT_NUMBER_PATTERN = /^[A-Z]\d{4}$/;
export const MAX_STUDENT_NUMBER = 9999;

const firstLetter = (text) => String(text ?? '').normalize('NFKD').match(/[A-Za-z]/)?.[0].toUpperCase() ?? null;

/** The school's Student ID letter, or null when neither its name nor its code has an A–Z letter. */
export const studentIdLetter = ({ name, code }) => firstLetter(name) ?? firstLetter(code);

/** The Student ID for the school's nth student (1…9999); refuses rather than produce a wrong ID. */
export function formatStudentNumber(school, n) {
  const letter = studentIdLetter(school);
  if (!letter) {
    throw conflict('STUDENT_ID_LETTER_MISSING', 'Student IDs start with the first letter of the school name, and neither the school name nor the School Code has a letter A–Z. Ask the Super Admin to correct the school name.');
  }
  if (!Number.isInteger(n) || n < 1) throw new Error(`Invalid student number ${n}.`);
  if (n > MAX_STUDENT_NUMBER) {
    throw conflict('STUDENT_ID_LIMIT', `This school has used all ${MAX_STUDENT_NUMBER} Student IDs (${letter}0001–${letter}${MAX_STUDENT_NUMBER}). Contact support to extend the Student ID format.`);
  }
  const id = `${letter}${String(n).padStart(4, '0')}`;
  if (!STUDENT_NUMBER_PATTERN.test(id)) throw new Error(`Generated Student ID ${id} is invalid.`);
  return id;
}

/**
 * Takes the school's next Student ID inside the caller's transaction. The per-school advisory lock is
 * taken first by registerStudent (before the branch lock), so concurrent registrations in different
 * branches queue here instead of deadlocking on the School row; the row update itself also
 * serializes, and the (schoolId, studentNumber) unique index is the last guard. A refusal rolls the
 * transaction back, so no number is consumed.
 */
export async function nextStudentNumber(tx, schoolId) {
  return (await reserveStudentNumbers(tx, schoolId, 1))[0];
}

/** The school's next `count` Student IDs, in order, taken at once (bulk registration); same rules. */
export async function reserveStudentNumbers(tx, schoolId, count) {
  const [row] = await tx.$queryRaw`UPDATE "School" SET "studentSequence" = "studentSequence" + ${count} WHERE "id" = ${schoolId} RETURNING "studentSequence", "name", "code"`;
  const last = Number(row.studentSequence);
  return Array.from({ length: count }, (_, i) => formatStudentNumber(row, last - count + 1 + i));
}

/** Locks Student ID numbering for the school (taken before any branch lock). */
export const lockStudentNumbers = (tx, schoolId) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`student-numbers:${schoolId}`}))`;

/** Search clause: an old Student ID (replaced by a renumbering) typed in full finds the student. */
export const formerNumberMatch = (word) => ({ numberChanges: { some: { oldNumber: { equals: word, mode: 'insensitive' } } } });
