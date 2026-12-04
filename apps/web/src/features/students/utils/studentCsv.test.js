// Bulk registration files (studentCsv.js). Run with `npm test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCsv, studentsFromCsv, templateCsv } from './studentCsv.js';

test('CSV cells: quotes, commas and line breaks inside quotes, CRLF, semicolons', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n'), [['a', 'b'], ['x, y', 'say "hi"']]);
  assert.deepEqual(parseCsv('a,b\n"two\nlines",c'), [['a', 'b'], ['two\nlines', 'c']]);
  assert.deepEqual(parseCsv('﻿a;b\n1;2'), [['a', 'b'], ['1', '2']]);
});

test('the template reads back as one student', () => {
  const { rows, missing, ignored } = studentsFromCsv(templateCsv());
  assert.deepEqual([missing, ignored], [[], []]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].firstName, 'Ayaan');
  assert.equal(rows[0].gender, 'FEMALE');
  assert.equal(rows[0].phone, null);
});

test('headings by name or field, gender letters, day-first dates, empty lines skipped', () => {
  const csv = 'firstName,Last Name,GENDER,Date of birth,Guardian name,guardian phone,Class\nAmina,Hassan,f,3/7/2013,Hodan,0612345678,7A\n,,,,,,\nOmar,Ali,M,2012-11-30,Hodan,0612345678,5B\n';
  const { rows, missing, ignored } = studentsFromCsv(csv);
  assert.deepEqual(missing, []);
  assert.deepEqual(ignored, ['Class']);
  assert.deepEqual(rows.map((r) => [r.firstName, r.gender, r.dateOfBirth]), [['Amina', 'FEMALE', '2013-07-03'], ['Omar', 'MALE', '2012-11-30']]);
});

test('missing required columns are named', () => {
  assert.deepEqual(studentsFromCsv('First name,Last name\nA,B\n').missing, ['Gender', 'Date of birth', 'Guardian name', 'Guardian phone']);
});
