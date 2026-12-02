/*
 * Student ID rules (no database): the letter, zero padding, the 9999 limit and invalid input.
 * Registration, concurrency and the migration are covered in students.test.js.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatStudentNumber, MAX_STUDENT_NUMBER, STUDENT_NUMBER_PATTERN, studentIdLetter } from '../src/features/students/studentNumber.js';

test('the letter is the first A–Z letter of the school name', () => {
  assert.equal(studentIdLetter({ name: 'City Primary Academy', code: 'CPA-001' }), 'C');
  assert.equal(studentIdLetter({ name: 'Jamhuuriya School', code: 'X-1' }), 'J');
  assert.equal(studentIdLetter({ name: 'mogadishu academy', code: 'X-1' }), 'M');
  assert.equal(studentIdLetter({ name: '   "Shining Star" School', code: 'X-1' }), 'S', 'leading spaces and punctuation skipped');
  assert.equal(studentIdLetter({ name: '1st Avenue School', code: 'X-1' }), 'S', 'digits skipped');
  assert.equal(studentIdLetter({ name: 'École Liberté', code: 'X-1' }), 'E', 'accents removed');
});

test('a name without a Latin letter falls back to the School Code; neither gives null', () => {
  assert.equal(studentIdLetter({ name: 'مدرسة النور', code: 'NUR-001' }), 'N');
  assert.equal(studentIdLetter({ name: '  مدرسة  ', code: '001-ab' }), 'A');
  assert.equal(studentIdLetter({ name: 'مدرسة', code: '001-002' }), null);
});

test('four digits, zero padded, no separators', () => {
  const school = { name: 'City Primary Academy', code: 'CPA-001' };
  assert.equal(formatStudentNumber(school, 1), 'C0001');
  assert.equal(formatStudentNumber(school, 42), 'C0042');
  assert.equal(formatStudentNumber(school, 999), 'C0999');
  assert.equal(formatStudentNumber(school, MAX_STUDENT_NUMBER), 'C9999');
  for (const n of [1, 10, 100, 1000, 9999]) assert.match(formatStudentNumber(school, n), STUDENT_NUMBER_PATTERN);
});

test('never a five-digit or invalid ID: 409 at the limit, 409 without a letter', () => {
  assert.throws(() => formatStudentNumber({ name: 'City', code: 'C' }, 10000), (e) => e.status === 409 && e.code === 'STUDENT_ID_LIMIT');
  assert.throws(() => formatStudentNumber({ name: 'مدرسة', code: '001' }, 1), (e) => e.status === 409 && e.code === 'STUDENT_ID_LETTER_MISSING');
  assert.throws(() => formatStudentNumber({ name: 'City', code: 'C' }, 0));
  assert.throws(() => formatStudentNumber({ name: 'City', code: 'C' }, 1.5));
});
