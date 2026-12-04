import { badRequest, conflict, notFound } from '../../common/httpError.js';
import { getPrisma } from '../../config/prisma.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { recordAuditEvent, recordAuditEvents } from '../audit-logs/auditService.js';
import { sectionDisplayName } from '../classes/classInput.js';
import { readProfileRow, studentNameKey } from './studentInput.js';
import { classmatesNamed } from './studentDuplicates.js';
import { lockStudentNumbers, reserveStudentNumbers } from './studentNumber.js';
import { actorOf, findPlaceableSection, fullName, lockBranchForStudents, studentTarget, TX } from './students.service.js';

/*
 * Bulk registration (docs/business-rules.md → Students → Bulk registration): many students from a
 * spreadsheet at once, by the branch's Manager or the School Owner (in a branch they choose). Each row
 * follows the rules of one registration; a row with the same full name and date of birth as a student
 * of the school, or as another row, is a possible duplicate and is registered only when confirmed.
 * Optionally every student is enrolled in one section. All the rows are registered together or none
 * (a preview shows every row's problems first). Student IDs are taken in the order of the rows.
 */

const day = (date) => date.toISOString().slice(0, 10);

/**
 * Every row checked: its values or problems, and possible duplicates (Student IDs of the school's
 * students with the same name and date of birth, and — enrolling in a section — of students with the
 * same name already in that class; and earlier rows that are the same student).
 */
async function checkRows(client, scope, rows, today, section = null) {
  const checked = rows.map((row, i) => {
    const { values, errors } = readProfileRow(row, today);
    return { row: i + 1, values, errors: Object.keys(errors).length ? errors : null, key: errors.firstName || errors.lastName ? null : studentNameKey(values) };
  });
  const keyed = checked.filter((c) => c.key && c.values.dateOfBirth);
  const twins = keyed.length
    ? await client.student.findMany({ where: { schoolId: scope.school.id, OR: keyed.map((c) => ({ nameKey: c.key, dateOfBirth: c.values.dateOfBirth })) }, select: { nameKey: true, dateOfBirth: true, studentNumber: true } })
    : [];
  const classmates = section ? await classmatesNamed(client, { academicYearId: section.academicYearId, classId: section.classId, nameKeys: keyed.map((c) => c.key) }) : new Map();
  const seen = new Map();
  for (const c of keyed) {
    const id = `${c.key}|${day(c.values.dateOfBirth)}`;
    const sameBirth = twins.filter((t) => t.nameKey === c.key && day(t.dateOfBirth) === day(c.values.dateOfBirth)).map((t) => t.studentNumber);
    c.duplicates = [...new Set([...sameBirth, ...(classmates.get(c.key) ?? [])])];
    c.sameAs = seen.get(id) ?? null;
    if (!seen.has(id)) seen.set(id, c.row);
  }
  return checked.map((c) => ({ ...c, duplicates: c.duplicates ?? [], sameAs: c.sameAs ?? null }));
}

const publicRow = (c) => ({ row: c.row, name: c.values.firstName || c.values.lastName ? fullName(c.values) : null, errors: c.errors, duplicates: c.duplicates, sameAs: c.sameAs });
const isDuplicate = (c) => c.duplicates.length > 0 || c.sameAs !== null;

/** The branch and section of a bulk registration (the section of that branch, open to students). */
async function placeOf(client, scope, { branchId, sectionId }) {
  const branch = await client.branch.findFirst({ where: { id: scope.branch?.id ?? branchId, schoolId: scope.school.id }, select: { id: true, name: true, code: true } });
  if (!branch) throw notFound('Branch not found.');
  const section = sectionId ? await findPlaceableSection(client, scope, branch.id, sectionId) : null;
  return { branch, section };
}

/** What registering the rows would do (nothing is saved): each row with its problems and possible duplicates. */
export async function previewBulkRegistration(scope, input, { today }) {
  const prisma = getPrisma();
  const { branch, section } = await placeOf(prisma, scope, input);
  const rows = await checkRows(prisma, scope, input.rows, today, section);
  return {
    branch,
    section: section ? { id: section.id, displayName: sectionDisplayName(section.class.name, section.name), academicYear: section.academicYear.name } : null,
    rows: rows.map(publicRow),
    summary: { total: rows.length, invalid: rows.filter((r) => r.errors).length, duplicates: rows.filter((r) => !r.errors && isDuplicate(r)).length },
  };
}

/**
 * Registers every row (and enrolls them in the section, when given). Refused with every row's problem
 * when a row is invalid (400) or a possible duplicate is not confirmed (409 POSSIBLE_DUPLICATE).
 * → { branch, section, students: [{ row, id, studentNumber, name }] }.
 */
export async function registerStudentsInBulk(scope, input, user, req, { today }) {
  return getPrisma().$transaction(async (tx) => {
    const { branch, section } = await placeOf(tx, scope, input);
    // The same locks as one registration, in the same order (numbers, then the branch).
    await lockStudentNumbers(tx, scope.school.id);
    await lockBranchForStudents(tx, scope, branch.id);
    const rows = await checkRows(tx, scope, input.rows, today, section);
    const invalid = rows.filter((r) => r.errors);
    if (invalid.length) throw badRequest(`${invalid.length} row${invalid.length === 1 ? ' has' : 's have'} problems. Correct them and try again.`, { rows: invalid.map(publicRow) });
    const unconfirmed = rows.filter((r) => isDuplicate(r) && !input.confirm.has(r.row));
    if (unconfirmed.length) throw conflict('POSSIBLE_DUPLICATE', `${unconfirmed.length} row${unconfirmed.length === 1 ? ' looks' : 's look'} like a student already registered. Check them, then confirm to register anyway.`, { rows: unconfirmed.map(publicRow) });

    const numbers = await reserveStudentNumbers(tx, scope.school.id, rows.length);
    const students = await tx.student.createManyAndReturn({
      data: rows.map((r, i) => ({ schoolId: scope.school.id, branchId: branch.id, studentNumber: numbers[i], ...r.values, nameKey: r.key, status: section ? 'ENROLLED' : 'PENDING_ENROLLMENT' })),
      select: { id: true, studentNumber: true, firstName: true, middleName: true, lastName: true },
    });
    const byNumber = new Map(students.map((s) => [s.studentNumber, s]));
    const ordered = numbers.map((n) => byNumber.get(n));
    const label = section && sectionDisplayName(section.class.name, section.name);
    if (section) {
      await tx.enrollment.createMany({ data: ordered.map((s) => ({ schoolId: scope.school.id, branchId: branch.id, studentId: s.id, academicYearId: section.academicYearId, sectionId: section.id, entry: 'NEW' })) });
    }
    const actor = actorOf(user);
    await recordAuditEvents(tx, [
      ...ordered.map((s) => ({ action: AUDIT_ACTIONS.STUDENT_REGISTERED, actor, target: studentTarget(s), schoolId: scope.school.id, req, description: `Student registered with Student ID ${s.studentNumber} in ${branch.name} (${branch.code}) in a bulk registration; ${section ? `enrolled in ${label}` : 'pending enrollment'}.` })),
      ...(section ? ordered.map((s) => ({ action: AUDIT_ACTIONS.STUDENT_ENROLLED, actor, target: studentTarget(s), schoolId: scope.school.id, req, description: `Enrolled in ${label} for ${section.academicYear.name} (bulk registration).` })) : []),
    ]);
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.STUDENTS_BULK_REGISTERED,
      actor,
      target: { type: 'branch', id: branch.id, name: branch.name },
      schoolId: scope.school.id,
      description: `${ordered.length} student${ordered.length === 1 ? '' : 's'} registered at once in ${branch.name} (${numbers[0]}${numbers.length > 1 ? `–${numbers.at(-1)}` : ''})${section ? `, enrolled in ${label} for ${section.academicYear.name}` : ''}.`,
      req,
    });
    return {
      branch,
      section: section ? { id: section.id, displayName: label, academicYear: section.academicYear.name } : null,
      students: ordered.map((s, i) => ({ row: i + 1, id: s.id, studentNumber: s.studentNumber, name: fullName(s) })),
    };
  }, { ...TX, timeout: 60000 });
}
