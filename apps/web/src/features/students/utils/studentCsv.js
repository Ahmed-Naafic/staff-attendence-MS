import { cleanProfile, PROFILE_FIELDS } from './studentRules.js';

/*
 * Bulk registration files: a spreadsheet saved as CSV, one student per row, with the template's
 * column headings (in English, so a file works whatever language the app is in; the field names work
 * too). Rows become the profile values one registration takes; the server checks every row.
 */

/** The template's column headings, by profile field. */
export const CSV_COLUMNS = {
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  gender: 'Gender',
  dateOfBirth: 'Date of birth',
  phone: 'Phone',
  address: 'Address',
  guardianName: 'Guardian name',
  guardianPhone: 'Guardian phone',
  guardianRelationship: 'Relationship',
  emergencyContactName: 'Emergency contact name',
  emergencyContactPhone: 'Emergency contact phone',
};
const REQUIRED = ['firstName', 'lastName', 'gender', 'dateOfBirth', 'guardianName', 'guardianPhone'];

const quote = (value) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** The template file: the headings and one example row. */
export function templateCsv() {
  const example = { firstName: 'Ayaan', middleName: 'Mohamed', lastName: 'Ali', gender: 'Female', dateOfBirth: '2014-03-01', phone: '', address: 'Hodan, Mogadishu', guardianName: 'Hodan Ali', guardianPhone: '+252 61 2345678', guardianRelationship: 'Mother', emergencyContactName: '', emergencyContactPhone: '' };
  return [PROFILE_FIELDS.map((f) => CSV_COLUMNS[f]), PROFILE_FIELDS.map((f) => example[f])].map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n';
}

/**
 * The cells of a CSV text: quoted cells may hold commas, quotes ("") and line breaks. The separator is
 * a comma, or a semicolon when the heading line has more of them (spreadsheets in some languages).
 */
export function parseCsv(text) {
  const source = text.replace(/^﻿/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const key = (heading) => heading.trim().toLowerCase().replace(/[^a-z]/g, '');
const FIELD_OF = new Map(PROFILE_FIELDS.flatMap((f) => [[key(CSV_COLUMNS[f]), f], [key(f), f]]));

/** "M" / "male" → MALE, "F" / "female" → FEMALE; anything else is left for the server to refuse. */
const gender = (value) => ({ m: 'male', male: 'male', f: 'female', female: 'female' })[value.trim().toLowerCase()] ?? value;

/** A date as YYYY-MM-DD; day/month/year (with / - or .) is read day first, as on Somali forms. */
function isoDate(value) {
  const v = value.trim();
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : v;
}

/**
 * The students of a CSV file → { rows: [profile values], missing: [headings of required columns not
 * found], ignored: [headings not used] }. Empty lines are skipped.
 */
export function studentsFromCsv(text) {
  const [heading = [], ...lines] = parseCsv(text);
  const fields = heading.map((h) => FIELD_OF.get(key(h)) ?? null);
  const missing = REQUIRED.filter((f) => !fields.includes(f)).map((f) => CSV_COLUMNS[f]);
  const ignored = heading.filter((h, i) => h.trim() && !fields[i]);
  const rows = lines
    .filter((cells) => cells.some((c) => c.trim()))
    .map((cells) => {
      const values = Object.fromEntries(PROFILE_FIELDS.map((f) => [f, '']));
      fields.forEach((f, i) => {
        if (f) values[f] = cells[i] ?? '';
      });
      return cleanProfile({ ...values, gender: gender(values.gender), dateOfBirth: isoDate(values.dateOfBirth) });
    });
  return { rows, missing, ignored };
}
