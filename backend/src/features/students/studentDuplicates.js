import { Prisma } from '@prisma/client';
import { badRequest } from '../../common/httpError.js';
import { isUuid } from '../../common/validate.js';
import { getPrisma } from '../../config/prisma.js';
import { resolveYear } from '../classes/classes.service.js';
import { sectionDisplayName } from '../classes/classInput.js';

/*
 * Possible duplicate students (docs/business-rules.md → Students → Possible duplicates): the same full
 * name actively enrolled in the same class of a year, whatever the date of birth (a student registered
 * twice usually differs there, or in nothing but the Student ID). Two real students can share a name,
 * so it is a warning to confirm, never a refusal; the list helps delete the extra registration.
 */

/** The list's query: academicYear (default: the current year) and, for an Owner, branch. */
export const duplicatesQuery = (query, owner) => {
  const known = ['academicYear', ...(owner ? ['branch'] : [])];
  const unknown = Object.keys(query).find((k) => !known.includes(k));
  if (unknown) throw badRequest(`Unknown query parameter: ${unknown}.`);
  for (const k of known) if (query[k] !== undefined && !isUuid(query[k])) throw badRequest(`"${k}" must be an id.`);
  return { academicYear: query.academicYear, branch: query.branch };
};

/**
 * Students actively enrolled in a class (of a year) under one of these name keys → Map nameKey →
 * [Student ID] (the student being placed left out).
 */
export async function classmatesNamed(client, { academicYearId, classId, nameKeys, exceptStudentId = null }) {
  const keys = [...new Set(nameKeys.filter(Boolean))];
  const found = new Map();
  if (!keys.length) return found;
  const rows = await client.enrollment.findMany({
    where: { academicYearId, status: 'ACTIVE', section: { classId }, student: { nameKey: { in: keys }, ...(exceptStudentId && { id: { not: exceptStudentId } }) } },
    select: { student: { select: { nameKey: true, studentNumber: true } } },
    orderBy: { student: { studentNumber: 'asc' } },
  });
  for (const { student } of rows) found.set(student.nameKey, [...(found.get(student.nameKey) ?? []), student.studentNumber]);
  return found;
}

/** What removing a duplicate copy would take with it (and what stops it: money and promotions). */
export async function duplicateRecords(client, studentIds) {
  const ids = [...new Set(studentIds)];
  const counts = Object.fromEntries(ids.map((id) => [id, { attendance: 0, examinations: 0, unpaidFees: 0, payments: 0, promotion: 0 }]));
  if (!ids.length) return counts;
  const by = (rows, key) => rows.forEach((r) => (counts[r.studentId][key] += r._count._all));
  const where = { studentId: { in: ids } };
  const group = (model, extra = {}) => client[model].groupBy({ by: ['studentId'], where: { ...where, ...extra }, _count: { _all: true } });
  const [entries, excuses, marks, seats, payments, invoices, paidFees, unpaidFees, promotion] = await Promise.all([
    group('studentAttendanceEntry'),
    group('studentExcuse'),
    group('examMark'),
    group('examSeat'),
    group('feePayment'),
    group('feeInvoice'),
    group('feeObligation', { OR: [{ paidAmount: { gt: 0 } }, { allocations: { some: {} } }, { invoiceLines: { some: {} } }] }),
    group('feeObligation', { paidAmount: 0, allocations: { none: {} }, invoiceLines: { none: {} } }),
    group('promotionItem'),
  ]);
  by(entries, 'attendance');
  by(excuses, 'attendance');
  by(marks, 'examinations');
  by(seats, 'examinations');
  by(payments, 'payments');
  by(invoices, 'payments');
  by(paidFees, 'payments');
  by(unpaidFees, 'unpaidFees');
  by(promotion, 'promotion');
  return counts;
}

/**
 * The groups of possible duplicates of a year (the current one by default): students with the same
 * full name actively enrolled in the same class; a Manager's own branch, an Owner's school (or a branch).
 * → { academicYear, groups: [{ class, name, students: [{ id, studentNumber, name, section, dateOfBirth, gender, guardianPhone, registeredAt, branch,
 *   records: { attendance, examinations, unpaidFees, payments, promotion } }] }] }
 */
export async function listPossibleDuplicates(scope, { academicYear, branch }) {
  const prisma = getPrisma();
  const year = await resolveYear(scope, academicYear, prisma);
  if (!year) return { academicYear: null, groups: [] };
  const branchId = scope.branch?.id ?? branch ?? null;
  const keys = await prisma.$queryRaw`
    SELECT c."id" AS "classId", s."nameKey"
    FROM "Enrollment" e
    JOIN "Section" sec ON sec."id" = e."sectionId"
    JOIN "SchoolClass" c ON c."id" = sec."classId"
    JOIN "Student" s ON s."id" = e."studentId"
    WHERE e."schoolId" = ${scope.school.id} AND e."academicYearId" = ${year.id} AND e."status" = 'ACTIVE'
      ${branchId ? Prisma.sql`AND e."branchId" = ${branchId}` : Prisma.empty}
    GROUP BY c."id", s."nameKey"
    HAVING COUNT(*) > 1
    LIMIT 200`;
  if (!keys.length) return { academicYear: { id: year.id, name: year.name }, groups: [] };
  const enrollments = await prisma.enrollment.findMany({
    where: {
      schoolId: scope.school.id,
      academicYearId: year.id,
      status: 'ACTIVE',
      ...(branchId && { branchId }),
      OR: keys.map((k) => ({ section: { classId: k.classId }, student: { nameKey: k.nameKey } })),
    },
    select: {
      section: { select: { name: true, class: { select: { id: true, name: true, sequence: true } } } },
      branch: { select: { id: true, name: true } },
      student: { select: { id: true, studentNumber: true, firstName: true, middleName: true, lastName: true, nameKey: true, dateOfBirth: true, gender: true, guardianPhone: true, createdAt: true } },
    },
    orderBy: { student: { studentNumber: 'asc' } },
  });
  const groups = new Map();
  for (const e of enrollments) {
    const id = `${e.section.class.id}|${e.student.nameKey}`;
    const s = e.student;
    const name = [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
    if (!groups.has(id)) groups.set(id, { class: { id: e.section.class.id, name: e.section.class.name }, order: e.section.class.sequence, name, students: [] });
    groups.get(id).students.push({
      id: s.id,
      studentNumber: s.studentNumber,
      name,
      section: sectionDisplayName(e.section.class.name, e.section.name),
      dateOfBirth: s.dateOfBirth.toISOString().slice(0, 10),
      gender: s.gender,
      guardianPhone: s.guardianPhone ?? null,
      registeredAt: s.createdAt.toISOString(),
      branch: e.branch,
    });
  }
  // What removing each copy would take with it, and what stops it (shown before the user confirms).
  const records = await duplicateRecords(prisma, enrollments.map((e) => e.student.id));
  for (const group of groups.values()) for (const st of group.students) st.records = records[st.id];
  const list = [...groups.values()]
    .sort((a, b) => a.order - b.order || a.class.name.localeCompare(b.class.name) || a.name.localeCompare(b.name))
    .map(({ order, ...group }) => group);
  return { academicYear: { id: year.id, name: year.name }, groups: list };
}
