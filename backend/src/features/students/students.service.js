import { Prisma } from '@prisma/client';
import { badRequest, conflict, notFound } from '../../common/httpError.js';
import { pageWindow } from '../../common/listQuery.js';
import { isUuid } from '../../common/validate.js';
import { getPrisma } from '../../config/prisma.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { recordAuditEvent } from '../audit-logs/auditService.js';
import { operatingState } from '../branches/branches.service.js';
import { resolveYear } from '../classes/classes.service.js';
import { sectionDisplayName } from '../classes/classInput.js';
import { studentNameKey } from './studentInput.js';
import { classmatesNamed, duplicateRecords } from './studentDuplicates.js';
import { assertSameParent, mergeStudent } from './studentMerge.js';
import { formerNumberMatch, lockStudentNumbers, nextStudentNumber } from './studentNumber.js';

/*
 * Students and their enrollments (approved rules: docs/business-rules.md → Students; Student
 * enrollment). A student is registered once, in one branch of a school, and keeps one permanent
 * profile; each academic year is a separate Enrollment in a section of that year and branch. Nothing
 * is deleted and old enrollments are never moved or overwritten.
 *
 * `scope` comes from the signed-in account, never from the request: { school, branch: null } for a
 * School Owner (the whole school) or { school, branch } for a Manager (their branch only). Every id in
 * a request is looked up inside that scope; anything else is not found (404).
 *
 * Writes run in one transaction with a per-branch advisory lock (one change at a time per branch,
 * Student IDs are numbered per school under a school lock taken first) and need the school and branch ACTIVE (409
 * BRANCH_NOT_OPERATING). Each change and its audit event are written together.
 */

const day = (date) => date.toISOString().slice(0, 10);
const lower = (value) => value?.toLowerCase() ?? null;
const isUniqueViolation = (error) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Interactive transactions here wait for locks and run several queries: allow up to 20 s (Prisma's default is 5 s). */
export const TX = { timeout: 20000, maxWait: 10000 };
const transaction = (work) => getPrisma().$transaction(work, TX);

const ALREADY_ENROLLED = (year) => conflict('ALREADY_ENROLLED', `This student is already enrolled in ${year?.name ?? 'this academic year'}. A student has one enrollment per academic year.`);

// ---- locking ------------------------------------------------------------------------------------

/** Locks the branch's student records and requires the school and branch to be ACTIVE. */
export async function lockBranchForStudents(tx, scope, branchId) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`students:${branchId}`}))`;
  const [school] = await tx.$queryRaw`SELECT "status"::text AS "status" FROM "School" WHERE "id" = ${scope.school.id} FOR SHARE`;
  const [branch] = await tx.$queryRaw`SELECT "status"::text AS "status" FROM "Branch" WHERE "id" = ${branchId} AND "schoolId" = ${scope.school.id} FOR SHARE`;
  if (!branch) throw notFound('Branch not found.');
  const { operating, reasons } = operatingState(branch, school ?? { status: 'SUSPENDED' });
  if (!operating) {
    const whose = reasons.includes('school_suspended') ? 'The school is suspended' : 'The branch is suspended';
    throw conflict('BRANCH_NOT_OPERATING', `${whose}. Its students can be viewed but not changed until it is reactivated.`, { reasons });
  }
}

// ---- shapes ---------------------------------------------------------------------------------------

const enrollmentInclude = {
  section: { include: { class: { select: { id: true, name: true, sequence: true } } } },
  academicYear: true,
  branch: { select: { id: true, name: true, code: true } },
};

export const fullName = (s) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

/** An enrollment as the web app shows it ("Grade 7A"). */
export const toEnrollment = (e) => ({
  id: e.id,
  studentId: e.studentId,
  status: lower(e.status),
  entry: lower(e.entry),
  result: lower(e.result),
  enrolledAt: e.enrolledAt.toISOString(),
  endedAt: e.endedAt?.toISOString() ?? null,
  academicYear: { id: e.academicYear.id, name: e.academicYear.name, status: lower(e.academicYear.status), startDate: day(e.academicYear.startDate) },
  class: { id: e.section.class.id, name: e.section.class.name, sequence: e.section.class.sequence },
  section: { id: e.section.id, name: e.section.name, displayName: sectionDisplayName(e.section.class.name, e.section.name) },
  branch: e.branch,
  previousEnrollmentId: e.previousEnrollmentId ?? null,
});

export const toStudent = (s, extra = {}) => ({
  id: s.id,
  studentNumber: s.studentNumber,
  firstName: s.firstName,
  middleName: s.middleName ?? '',
  lastName: s.lastName,
  fullName: fullName(s),
  gender: lower(s.gender),
  dateOfBirth: day(s.dateOfBirth),
  phone: s.phone ?? '',
  address: s.address ?? '',
  guardianName: s.guardianName,
  guardianPhone: s.guardianPhone,
  guardianRelationship: s.guardianRelationship ?? '',
  emergencyContactName: s.emergencyContactName ?? '',
  emergencyContactPhone: s.emergencyContactPhone ?? '',
  status: lower(s.status),
  statusReason: s.statusReason ?? null,
  statusChangedAt: s.statusChangedAt?.toISOString() ?? null,
  registeredAt: s.registeredAt.toISOString(),
  branch: s.branch ? { id: s.branch.id, name: s.branch.name, code: s.branch.code } : undefined,
  ...extra,
});

// ---- lookups --------------------------------------------------------------------------------------

const studentWhere = (scope, id) => ({ id, schoolId: scope.school.id, ...(scope.branch && { branchId: scope.branch.id }) });

async function findStudent(client, scope, id) {
  const student = isUuid(id) ? await client.student.findFirst({ where: studentWhere(scope, id), include: { branch: { select: { id: true, name: true, code: true } } } }) : null;
  // A student of another school, or (Manager) of another branch, is reported like one that does not exist.
  if (!student) throw notFound('Student not found.');
  return student;
}

async function findEnrollment(client, scope, id) {
  const where = { id, schoolId: scope.school.id, ...(scope.branch && { branchId: scope.branch.id }) };
  const enrollment = isUuid(id) ? await client.enrollment.findFirst({ where, include: { ...enrollmentInclude, student: true } }) : null;
  if (!enrollment) throw notFound('Enrollment not found.');
  return enrollment;
}

/** A section a student can be placed in: of the branch, active, of an active class, in a planned or current year. */
export async function findPlaceableSection(client, scope, branchId, id) {
  const section = isUuid(id)
    ? await client.section.findFirst({ where: { id, schoolId: scope.school.id, branchId }, include: { class: true, academicYear: true } })
    : null;
  if (!section) throw notFound('Section not found in this branch.');
  if (section.status !== 'ACTIVE') throw conflict('SECTION_INACTIVE', `${sectionDisplayName(section.class.name, section.name)} is inactive and cannot take students.`);
  if (section.class.status !== 'ACTIVE') throw conflict('CLASS_INACTIVE', `${section.class.name} is inactive.`);
  if (section.academicYear.status === 'CLOSED') throw conflict('YEAR_CLOSED', `${section.academicYear.name} is closed. Students cannot be enrolled in it.`);
  return section;
}

// ---- audit ----------------------------------------------------------------------------------------

export const actorOf = (user) => ({ id: user.id, name: user.name, role: user.role });
export const studentTarget = (s) => ({ type: 'student', id: s.id, name: `${fullName(s)} (${s.studentNumber})` });
const LABELS = {
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  gender: 'Gender',
  dateOfBirth: 'Date of birth',
  phone: 'Phone',
  address: 'Address',
  guardianName: 'Guardian name',
  guardianPhone: 'Guardian phone',
  guardianRelationship: 'Guardian relationship',
  emergencyContactName: 'Emergency contact name',
  emergencyContactPhone: 'Emergency contact phone',
};
const shown = (value) => (value instanceof Date ? day(value) : value === null || value === undefined || value === '' ? 'Not set' : String(value));
const same = (a, b) => (a instanceof Date || b instanceof Date ? a?.getTime?.() === b?.getTime?.() : (a ?? null) === (b ?? null));

function audit(tx, action, student, { scope, user, req, description, fields }) {
  return recordAuditEvent({ client: tx, action, actor: actorOf(user), target: studentTarget(student), schoolId: scope.school.id, description, change: { fields }, req });
}

// ---- reads ----------------------------------------------------------------------------------------

/**
 * The student directory: students in scope (an Owner may filter one branch), searched by name or
 * Student ID, with their enrollment in the academic year (default: current, else newest).
 */
export async function listStudents(scope, { q, academicYear, branch, classId, sectionId, status, enrollment, page, pageSize }) {
  const prisma = getPrisma();
  const year = await resolveYear(scope, academicYear, prisma);
  const words = q?.split(/\s+/).filter(Boolean) ?? [];
  const contains = (value) => ({ contains: value, mode: 'insensitive' });
  const inYear = year
    ? { academicYearId: year.id, ...(classId && { section: { classId } }), ...(sectionId && { sectionId }) }
    : null;
  const where = {
    schoolId: scope.school.id,
    ...(scope.branch ? { branchId: scope.branch.id } : branch && { branchId: branch }),
    ...(status && { status: status.toUpperCase() }),
    // Every word must match a name part or the Student ID (or a former Student ID typed in full).
    ...(words.length && { AND: words.map((w) => ({ OR: [{ firstName: contains(w) }, { middleName: contains(w) }, { lastName: contains(w) }, { studentNumber: contains(w) }, formerNumberMatch(w)] })) }),
    ...((classId || sectionId || enrollment === 'enrolled') && inYear && { enrollments: { some: inYear } }),
    ...(enrollment === 'not_enrolled' && year && { enrollments: { none: { academicYearId: year.id } } }),
  };
  if ((classId || sectionId || enrollment === 'enrolled') && !year) return { academicYear: null, items: [], total: 0, page: 1, pageSize, pageCount: 0 };
  const total = await prisma.student.count({ where });
  const { skip, take, meta } = pageWindow(total, page, pageSize);
  const rows = await prisma.student.findMany({
    where,
    include: {
      branch: { select: { id: true, name: true, code: true } },
      ...(year && { enrollments: { where: { academicYearId: year.id }, include: enrollmentInclude } }),
    },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { studentNumber: 'asc' }],
    skip,
    take,
  });
  return {
    academicYear: year && { id: year.id, name: year.name, status: lower(year.status) },
    items: rows.map((s) => toStudent(s, { enrollment: s.enrollments?.[0] ? toEnrollment(s.enrollments[0]) : null })),
    ...meta,
  };
}

/** One student with the full enrollment history (oldest year first) and each promotion decision. */
export async function getStudent(scope, id) {
  const prisma = getPrisma();
  const student = await findStudent(prisma, scope, id);
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: student.id },
    include: enrollmentInclude,
    orderBy: { academicYear: { startDate: 'asc' } },
  });
  const decisions = await prisma.promotionItem.findMany({
    where: { studentId: student.id, status: { in: ['DONE', 'EXCLUDED'] } },
    include: { batch: { include: { toYear: true } } },
  });
  return toStudent(student, {
    enrollments: enrollments.map((e) => {
      const decision = decisions.find((d) => d.fromEnrollmentId === e.id);
      return { ...toEnrollment(e), decision: decision ? { decision: lower(decision.decision), status: lower(decision.status), toYear: decision.batch.toYear.name, at: decision.processedAt?.toISOString() ?? null } : null };
    }),
  });
}

// ---- profile changes (School Owner: any branch of the school; Manager: own branch) -----------------

/**
 * Registers a student (PENDING_ENROLLMENT: no class or section is chosen here). The Student ID is
 * the school's next number (studentNumber.js: e.g. C0001, shared by all branches). A student with the same full name and date of birth already in the
 * school is reported (409 POSSIBLE_DUPLICATE, with their Student IDs) unless `confirmDuplicate`.
 */
export async function registerStudent(scope, { profile, branchId, confirmDuplicate }, user, req) {
  const branch = scope.branch?.id ?? branchId;
  const key = studentNameKey(profile);
  const created = await transaction(async (tx) => {
    // School lock before the branch lock: registrations in different branches share one sequence.
    await lockStudentNumbers(tx, scope.school.id);
    await lockBranchForStudents(tx, scope, branch);
    if (!confirmDuplicate) {
      const twins = await tx.student.findMany({ where: { schoolId: scope.school.id, nameKey: key, dateOfBirth: profile.dateOfBirth }, select: { studentNumber: true }, take: 5 });
      if (twins.length) {
        throw conflict(
          'POSSIBLE_DUPLICATE',
          `A student with this name and date of birth is already registered (${twins.map((t) => t.studentNumber).join(', ')}). Check that this is a different student, then confirm to register anyway.`,
          { studentNumbers: twins.map((t) => t.studentNumber) },
        );
      }
    }
    const studentNumber = await nextStudentNumber(tx, scope.school.id);
    const student = await tx.student.create({
      data: { schoolId: scope.school.id, branchId: branch, studentNumber, ...profile, nameKey: key, status: 'PENDING_ENROLLMENT' },
      include: { branch: { select: { id: true, name: true, code: true } } },
    });
    await audit(tx, AUDIT_ACTIONS.STUDENT_REGISTERED, student, {
      scope,
      user,
      req,
      description: `Student registered with Student ID ${studentNumber} in ${student.branch.name} (${student.branch.code}); pending enrollment.`,
      fields: [{ field: 'Status', from: null, to: 'Pending enrollment' }, ...Object.keys(LABELS).map((f) => ({ field: LABELS[f], from: null, to: shown(student[f]) }))],
    });
    return student;
  });
  return toStudent(created);
}

/** Edits profile fields. Unchanged values are ignored; nothing changed → no event. */
export async function updateStudent(scope, id, values, user, req) {
  const prisma = getPrisma();
  const existing = await findStudent(prisma, scope, id);
  const result = await transaction(async (tx) => {
    await lockBranchForStudents(tx, scope, existing.branchId);
    const current = await findStudent(tx, scope, id);
    const changed = Object.keys(values).filter((f) => !same(current[f], values[f]));
    if (!changed.length) return current;
    const data = Object.fromEntries(changed.map((f) => [f, values[f]]));
    if (changed.some((f) => ['firstName', 'middleName', 'lastName'].includes(f))) data.nameKey = studentNameKey({ ...current, ...data });
    const updated = await tx.student.update({ where: { id: current.id }, data, include: { branch: { select: { id: true, name: true, code: true } } } });
    await audit(tx, AUDIT_ACTIONS.STUDENT_UPDATED, updated, {
      scope,
      user,
      req,
      description: `Student details updated: ${changed.map((f) => LABELS[f]).join(', ')}.`,
      fields: changed.map((f) => ({ field: LABELS[f], from: shown(current[f]), to: shown(updated[f]) })),
    });
    return updated;
  });
  return toStudent(result);
}

// ---- enrollment (Manager, own branch) ------------------------------------------------------------

/**
 * Enrolls a student in a section (its academic year, class and branch follow from the section). One
 * enrollment per student and year (409 ALREADY_ENROLLED; the database enforces it too). A graduated
 * student cannot be enrolled; a transferred-out student can (re-admission). The Manager of the branch,
 * or the School Owner (in a section of the student's own branch). A student with the same full name
 * already actively enrolled in the class that year is reported (409 POSSIBLE_DUPLICATE, with their
 * Student IDs) unless `confirmDuplicate`: usually the same child registered twice.
 */
export async function enrollStudent(scope, studentId, { sectionId, confirmDuplicate = false }, user, req) {
  const prisma = getPrisma();
  try {
    const enrollment = await transaction(async (tx) => {
      const branchId = scope.branch?.id ?? (await findStudent(tx, scope, studentId)).branchId;
      await lockBranchForStudents(tx, scope, branchId);
      const student = await findStudent(tx, scope, studentId);
      if (student.status === 'GRADUATED') throw conflict('STUDENT_GRADUATED', `${fullName(student)} has graduated and cannot be enrolled again.`);
      const section = await findPlaceableSection(tx, scope, student.branchId, sectionId);
      const existing = await tx.enrollment.findUnique({ where: { studentId_academicYearId: { studentId: student.id, academicYearId: section.academicYearId } } });
      if (existing) throw ALREADY_ENROLLED(section.academicYear);
      if (!confirmDuplicate) {
        const twins = (await classmatesNamed(tx, { academicYearId: section.academicYearId, classId: section.classId, nameKeys: [student.nameKey], exceptStudentId: student.id })).get(student.nameKey);
        if (twins?.length) {
          throw conflict(
            'POSSIBLE_DUPLICATE',
            `A student named ${fullName(student)} is already in ${section.class.name} (${twins.join(', ')}). If this is the same child registered twice, delete this registration instead; otherwise confirm to enroll anyway.`,
            { studentNumbers: twins },
          );
        }
      }
      const created = await tx.enrollment.create({
        data: { schoolId: scope.school.id, branchId: student.branchId, studentId: student.id, academicYearId: section.academicYearId, sectionId: section.id, entry: 'NEW' },
        include: enrollmentInclude,
      });
      if (student.status !== 'ENROLLED') {
        await tx.student.update({ where: { id: student.id }, data: { status: 'ENROLLED', statusReason: null, statusChangedAt: new Date() } });
      }
      const label = sectionDisplayName(section.class.name, section.name);
      await audit(tx, AUDIT_ACTIONS.STUDENT_ENROLLED, student, {
        scope,
        user,
        req,
        description: `Enrolled in ${label} for ${section.academicYear.name}.`,
        fields: [
          { field: 'Academic year', from: null, to: section.academicYear.name },
          { field: 'Section', from: null, to: label },
          ...(student.status !== 'ENROLLED' ? [{ field: 'Status', from: STATUS_LABELS[student.status], to: STATUS_LABELS.ENROLLED }] : []),
        ],
      });
      return created;
    });
    return toEnrollment(enrollment);
  } catch (error) {
    if (isUniqueViolation(error)) throw ALREADY_ENROLLED(null);
    throw error;
  }
}

const STATUS_LABELS = { PENDING_ENROLLMENT: 'Pending enrollment', ENROLLED: 'Enrolled', TRANSFERRED_OUT: 'Transferred out', GRADUATED: 'Graduated' };
const RESULT_LABELS = { PASSED: 'Passed', FAILED: 'Failed' };

/**
 * Changes an ACTIVE enrollment: its section (a correction within the same academic year and branch,
 * not in a closed year) and/or its year-end result (Passed / Failed / none), which promotion uses.
 * The Manager of the branch, or the School Owner (any branch: the enrollment's own).
 */
export async function updateEnrollment(scope, id, values, user, req) {
  const result = await transaction(async (tx) => {
    const branchId = scope.branch?.id ?? (await findEnrollment(tx, scope, id)).branchId;
    await lockBranchForStudents(tx, scope, branchId);
    const current = await findEnrollment(tx, scope, id);
    if (current.status !== 'ACTIVE') throw conflict('ENROLLMENT_ENDED', 'This enrollment has ended and is kept as it is.');
    const fields = [];
    const data = {};
    if (values.sectionId !== undefined && values.sectionId !== current.sectionId) {
      if (current.academicYear.status === 'CLOSED') throw conflict('YEAR_CLOSED', `${current.academicYear.name} is closed. Its enrollments are kept as they are.`);
      const section = await findPlaceableSection(tx, scope, current.branchId, values.sectionId);
      if (section.academicYearId !== current.academicYearId) {
        throw conflict('WRONG_YEAR', `Choose a section of ${current.academicYear.name}. A new academic year needs a new enrollment.`);
      }
      data.sectionId = section.id;
      fields.push({ field: 'Section', from: toEnrollment(current).section.displayName, to: sectionDisplayName(section.class.name, section.name) });
    }
    if (values.result !== undefined && values.result !== current.result) {
      data.result = values.result;
      fields.push({ field: 'Year-end result', from: RESULT_LABELS[current.result] ?? 'Not set', to: RESULT_LABELS[values.result] ?? 'Not set' });
    }
    if (!fields.length) return current;
    const updated = await tx.enrollment.update({ where: { id: current.id }, data, include: enrollmentInclude });
    await audit(tx, AUDIT_ACTIONS.ENROLLMENT_UPDATED, current.student, {
      scope,
      user,
      req,
      description: `Enrollment in ${current.academicYear.name} updated: ${fields.map((f) => f.field).join(', ')}.`,
      fields,
    });
    return updated;
  });
  return toEnrollment(result);
}

/**
 * Transfer out: the student leaves the school. Their ACTIVE enrollment ends as TRANSFERRED_OUT and the
 * profile becomes TRANSFERRED_OUT with the reason. Everything is kept; they leave promotion lists.
 */
export async function transferOutStudent(scope, id, { reason }, user, req) {
  const result = await transaction(async (tx) => {
    // The Manager's branch, or (School Owner) the student's own branch.
    await lockBranchForStudents(tx, scope, scope.branch?.id ?? (await findStudent(tx, scope, id)).branchId);
    const student = await findStudent(tx, scope, id);
    if (!['ENROLLED', 'PENDING_ENROLLMENT'].includes(student.status)) {
      const name = fullName(student);
      throw conflict(
        'INVALID_STATUS',
        student.status === 'GRADUATED' ? `${name} is graduated and cannot be transferred out.` : `${name} has already been transferred out.`,
      );
    }
    const now = new Date();
    const ended = await tx.enrollment.updateMany({ where: { studentId: student.id, status: 'ACTIVE' }, data: { status: 'TRANSFERRED_OUT', endedAt: now } });
    const updated = await tx.student.update({
      where: { id: student.id },
      data: { status: 'TRANSFERRED_OUT', statusReason: reason, statusChangedAt: now },
      include: { branch: { select: { id: true, name: true, code: true } } },
    });
    await audit(tx, AUDIT_ACTIONS.STUDENT_TRANSFERRED_OUT, updated, {
      scope,
      user,
      req,
      description: `Transferred out: ${reason}${ended.count ? '' : ' (no active enrollment)'}.`,
      fields: [
        { field: 'Status', from: STATUS_LABELS[student.status], to: STATUS_LABELS.TRANSFERRED_OUT },
        { field: 'Reason', from: null, to: reason },
      ],
    });
    return updated;
  });
  return toStudent(result);
}

/**
 * Undo a transfer out made by mistake (School Owner or the branch's Manager), with a reason. The
 * enrollment the transfer out ended (same timestamp) becomes ACTIVE again in the same section, and the
 * student is ENROLLED again; a student transferred out before being enrolled goes back to Pending
 * enrollment. Refused when that academic year is closed, or when the student has been enrolled in
 * another year since. Fees cancelled by the transfer out are restored by the caller (fees module).
 * → { student, since } (since: when the transfer out happened).
 */
export async function undoTransferOut(scope, id, { reason }, user, req) {
  const prisma = getPrisma();
  const existing = await findStudent(prisma, scope, id);
  const result = await transaction(async (tx) => {
    await lockBranchForStudents(tx, scope, existing.branchId);
    const student = await findStudent(tx, scope, id);
    if (student.status !== 'TRANSFERRED_OUT') throw conflict('NOT_TRANSFERRED_OUT', `${fullName(student)} is not transferred out.`);
    const since = student.statusChangedAt;
    const ended = since
      ? await tx.enrollment.findFirst({
          where: { studentId: student.id, status: 'TRANSFERRED_OUT', endedAt: since },
          include: { academicYear: { select: { id: true, name: true, status: true } }, section: { select: { name: true, class: { select: { name: true } } } } },
        })
      : null;
    if (ended) {
      if (ended.academicYear.status === 'CLOSED') {
        throw conflict('YEAR_CLOSED', `${ended.academicYear.name} is closed. Its enrollments are kept as they are; enroll the student in the current academic year instead.`);
      }
      const later = await tx.enrollment.findFirst({ where: { studentId: student.id, id: { not: ended.id }, OR: [{ status: 'ACTIVE' }, { createdAt: { gt: ended.createdAt } }] }, select: { id: true } });
      if (later) throw conflict('ENROLLED_SINCE', `${fullName(student)} has another enrollment since. Undo is only possible for the latest enrollment.`);
      await tx.enrollment.update({ where: { id: ended.id }, data: { status: 'ACTIVE', endedAt: null } });
    }
    const status = ended ? 'ENROLLED' : 'PENDING_ENROLLMENT';
    const updated = await tx.student.update({
      where: { id: student.id },
      data: { status, statusReason: null, statusChangedAt: new Date() },
      include: { branch: { select: { id: true, name: true, code: true } } },
    });
    const section = ended ? sectionDisplayName(ended.section.class.name, ended.section.name) : null;
    await audit(tx, AUDIT_ACTIONS.STUDENT_TRANSFER_OUT_UNDONE, updated, {
      scope,
      user,
      req,
      description: `Transfer out undone${section ? ` (back in ${section}, ${ended.academicYear.name})` : ''}. Reason: ${reason}`,
      fields: [
        { field: 'Status', from: STATUS_LABELS.TRANSFERRED_OUT, to: STATUS_LABELS[status] },
        { field: 'Transfer out reason', from: student.statusReason ?? 'Not set', to: null },
        { field: 'Reason', from: null, to: reason },
      ],
    });
    return { student: updated, since };
  });
  return { student: toStudent(result.student), since: result.since };
}

// What keeps a student from being deleted: any record that is part of the school's history.
const DELETE_BLOCKERS = [
  ['attendance', (tx, studentId) => tx.studentAttendanceEntry.count({ where: { studentId } })],
  ['attendance', (tx, studentId) => tx.studentExcuse.count({ where: { studentId } })],
  ['examinations', (tx, studentId) => tx.examSeat.count({ where: { studentId } })],
  ['examinations', (tx, studentId) => tx.examMark.count({ where: { studentId } })],
  ['examinations', (tx, studentId) => tx.examResult.count({ where: { studentId } })],
  ['promotion', (tx, studentId) => tx.promotionItem.count({ where: { studentId } })],
  ['fees', (tx, studentId) => tx.feePayment.count({ where: { studentId } })],
  ['fees', (tx, studentId) => tx.feeInvoice.count({ where: { studentId } })],
  ['fees', (tx, studentId) => tx.studentDiscount.count({ where: { studentId } })],
  ['fees', (tx, studentId) => tx.studentFeeAdjustment.count({ where: { studentId } })],
  ['fees', (tx, studentId) => tx.feeClearanceException.count({ where: { studentId } })],
  ['fees', (tx, studentId) => tx.feeReminderLog.count({ where: { studentId } })],
  // Fees someone paid, invoiced or changed by hand (generated fees nobody touched go with the student).
  [
    'fees',
    (tx, studentId) =>
      tx.feeObligation.count({
        where: { studentId, OR: [{ paidAmount: { gt: 0 } }, { allocations: { some: {} } }, { invoiceLines: { some: {} } }, { changes: { some: { actorId: { not: null } } } }] },
      }),
  ],
];

/**
 * Delete a student registered by mistake (School Owner or the branch's Manager), with a reason. Only
 * while nothing is recorded for them: no attendance, examinations, promotion, payments, invoices,
 * discounts or fees changed by hand; otherwise 409 STUDENT_HAS_RECORDS (transfer them out instead).
 * Their enrollments and the fees generated automatically go with them. The audit log keeps who deleted
 * whom (name, Student ID), when and why; the Student ID is never reused.
 */
export async function deleteStudent(scope, id, { reason }, user, req) {
  const prisma = getPrisma();
  const existing = await findStudent(prisma, scope, id);
  await transaction(async (tx) => {
    await lockBranchForStudents(tx, scope, existing.branchId);
    const student = await findStudent(tx, scope, id);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fee-account:${student.id}`}))`;
    const found = new Set();
    for (const [kind, count] of DELETE_BLOCKERS) if (!found.has(kind) && (await count(tx, student.id)) > 0) found.add(kind);
    if (found.size) {
      throw conflict(
        'STUDENT_HAS_RECORDS',
        `${fullName(student)} already has attendance, examination, promotion or fee records, so the registration cannot be deleted. Transfer the student out instead.`,
        { records: [...found] },
      );
    }
    const obligations = (await tx.feeObligation.findMany({ where: { studentId: student.id }, select: { id: true } })).map((o) => o.id);
    if (obligations.length) {
      await tx.feeObligationDiscount.deleteMany({ where: { obligationId: { in: obligations } } });
      await tx.feeObligationChange.deleteMany({ where: { obligationId: { in: obligations } } });
      await tx.feeObligation.deleteMany({ where: { id: { in: obligations } } });
    }
    const enrollments = await tx.enrollment.deleteMany({ where: { studentId: student.id } });
    await tx.student.delete({ where: { id: student.id } });
    await audit(tx, AUDIT_ACTIONS.STUDENT_DELETED, student, {
      scope,
      user,
      req,
      description: `Registration of ${fullName(student)} (${student.studentNumber}) deleted. Reason: ${reason}`,
      fields: [
        { field: 'Student', from: `${fullName(student)} (${student.studentNumber})`, to: null },
        { field: 'Status', from: STATUS_LABELS[student.status], to: null },
        { field: 'Enrollments removed', from: null, to: String(enrollments.count) },
        { field: 'Unpaid generated fees removed', from: null, to: String(obligations.length) },
        { field: 'Reason', from: null, to: reason },
      ],
    });
  });
  return { id: existing.id };
}

// ---- possible duplicates: keep one registration -----------------------------------------------------

const DUPLICATE_BLOCKED = (numbers) =>
  conflict(
    'DUPLICATE_HAS_PAYMENTS',
    `Payments, invoices or a promotion are never deleted, and these registrations have them: ${numbers.join(', ')}. Keep that registration instead, or reverse its payments first.`,
    { studentNumbers: numbers },
  );

/**
 * Possible duplicates → keep one (School Owner or the branch's Manager), with a reason and
 * `confirm: 'REMOVE'`: each of `remove` must be the same full name actively enrolled in the same class
 * and year as the kept student (else 409 NOT_DUPLICATES). They are deleted with what is recorded only
 * for them — attendance marks and excuses, examination seats, marks and results, discounts, fee
 * adjustments and fees nobody paid — all together or none. Money is never deleted: a copy with
 * payments, invoices, paid fees or a promotion stops it (409 DUPLICATE_HAS_PAYMENTS). Audited per copy.
 */
const mergeFields = (other, kept, m, reason) => [
  { field: 'Student', from: `${fullName(other)} (${other.studentNumber})`, to: null },
  { field: 'Merged into', from: null, to: kept.studentNumber },
  { field: 'Payments moved', from: null, to: String(m.payments) },
  { field: 'Invoices moved', from: null, to: String(m.invoices) },
  { field: 'Fees moved', from: null, to: String(m.feesMoved) },
  { field: 'Fees charged twice removed', from: null, to: String(m.feesDropped) },
  { field: 'Attendance records moved', from: null, to: String(m.attendance) },
  { field: 'Examination records moved', from: null, to: String(m.examinations) },
  { field: 'Reason', from: null, to: reason },
];

export async function keepDuplicate(scope, keepId, { remove, reason, merge = false }, user, req) {
  const prisma = getPrisma();
  const kept = await findStudent(prisma, scope, keepId);
  if (remove.includes(kept.id)) throw badRequest('The registration to keep cannot also be removed.');
  const removed = await getPrisma().$transaction(
    async (tx) => {
      const others = [];
      for (const id of remove) others.push(await findStudent(tx, scope, id));
      for (const branchId of [...new Set([kept.branchId, ...others.map((o) => o.branchId)])].sort()) await lockBranchForStudents(tx, scope, branchId);
      for (const s of [kept, ...others]) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fee-account:${s.id}`}))`;
      // Same name, actively enrolled in the same class and year as the kept registration.
      const places = await tx.enrollment.findMany({ where: { studentId: kept.id, status: 'ACTIVE' }, select: { academicYearId: true, section: { select: { classId: true } } } });
      const keptName = (await tx.student.findUnique({ where: { id: kept.id }, select: { nameKey: true } })).nameKey;
      const notTwins = [];
      for (const other of others) {
        const same =
          other.nameKey === keptName &&
          places.length > 0 &&
          (await tx.enrollment.count({ where: { studentId: other.id, status: 'ACTIVE', OR: places.map((p) => ({ academicYearId: p.academicYearId, section: { classId: p.section.classId } })) } })) > 0;
        if (!same) notTwins.push(other.studentNumber);
      }
      if (notTwins.length) throw conflict('NOT_DUPLICATES', `Not the same name in the same class as ${kept.studentNumber}: ${notTwins.join(', ')}.`, { studentNumbers: notTwins });
      const records = await duplicateRecords(tx, others.map((o) => o.id));
      // Merge (the same child: same parent phone too): payments, fees, attendance and examination
      // records move to the kept registration (studentMerge.js). A promotion is never merged.
      if (merge) assertSameParent(kept, others);
      const blocked = others.filter((o) => (!merge && records[o.id].payments) || records[o.id].promotion).map((o) => o.studentNumber);
      if (blocked.length) throw DUPLICATE_BLOCKED(blocked);
      // Per academic year, the kept registration's enrollment (the active one, else the latest).
      const keptEnrollments = new Map();
      if (merge) {
        const rows = await tx.enrollment.findMany({ where: { studentId: kept.id }, select: { id: true, academicYearId: true, status: true }, orderBy: { createdAt: 'asc' } });
        for (const e of rows) if (keptEnrollments.get(e.academicYearId)?.status !== 'ACTIVE') keptEnrollments.set(e.academicYearId, e);
      }

      for (const other of others) {
        const studentId = other.id;
        const merged = merge ? await mergeStudent(tx, kept, other, keptEnrollments) : null;
        const obligations = (await tx.feeObligation.findMany({ where: { studentId }, select: { id: true } })).map((o) => o.id);
        await tx.studentAttendanceChange.deleteMany({ where: { entry: { studentId } } });
        await tx.studentAttendanceEntry.deleteMany({ where: { studentId } });
        await tx.studentExcuse.deleteMany({ where: { studentId } });
        await tx.examMark.deleteMany({ where: { studentId } });
        await tx.examResult.deleteMany({ where: { studentId } });
        await tx.examSeat.deleteMany({ where: { studentId } });
        if (obligations.length) {
          await tx.feeObligationDiscount.deleteMany({ where: { obligationId: { in: obligations } } });
          await tx.feeObligationChange.deleteMany({ where: { obligationId: { in: obligations } } });
          await tx.feeObligation.deleteMany({ where: { id: { in: obligations } } });
        }
        await tx.studentDiscount.deleteMany({ where: { studentId } });
        await tx.studentFeeAdjustment.deleteMany({ where: { studentId } });
        await tx.feeClearanceException.deleteMany({ where: { studentId } });
        await tx.feeReminderLog.deleteMany({ where: { studentId } });
        await tx.enrollment.updateMany({ where: { studentId }, data: { previousEnrollmentId: null } });
        const enrollments = await tx.enrollment.deleteMany({ where: { studentId } });
        await tx.student.delete({ where: { id: studentId } });
        const r = records[studentId];
        await audit(tx, AUDIT_ACTIONS.STUDENT_DELETED, other, {
          scope,
          user,
          req,
          description: merged
            ? `Duplicate registration ${fullName(other)} (${other.studentNumber}) merged into ${kept.studentNumber}: ${merged.payments} payments, ${merged.invoices} invoices, ${merged.feesMoved} fees, ${merged.attendance} attendance and ${merged.examinations} examination records moved. Reason: ${reason}`
            : `Duplicate registration ${fullName(other)} (${other.studentNumber}) removed, keeping ${kept.studentNumber}. Reason: ${reason}`,
          fields: merged ? mergeFields(other, kept, merged, reason) : [
            { field: 'Student', from: `${fullName(other)} (${other.studentNumber})`, to: null },
            { field: 'Kept registration', from: null, to: kept.studentNumber },
            { field: 'Enrollments removed', from: null, to: String(enrollments.count) },
            { field: 'Attendance records removed', from: null, to: String(r.attendance) },
            { field: 'Examination records removed', from: null, to: String(r.examinations) },
            { field: 'Unpaid fees removed', from: null, to: String(r.unpaidFees) },
            { field: 'Reason', from: null, to: reason },
          ],
        });
      }
      return others.map((o) => o.studentNumber);
    },
    { timeout: 60000, maxWait: 10000 },
  );
  return { kept: { id: kept.id, studentNumber: kept.studentNumber }, removed, merged: merge };
}

/**
 * Moves an enrolled student to another branch of the school (School Owner), with a reason: their
 * ACTIVE enrollment moves to a section of the same academic year in the other branch, and the profile
 * belongs to that branch from now on. Their Student ID, history and financial account stay with them
 * (fees already charged keep the branch they were charged in; later ones go to the new branch).
 */
export async function transferStudentBranch(scope, id, { sectionId, reason }, user, req) {
  const result = await transaction(async (tx) => {
    const found = await findStudent(tx, scope, id);
    const target = isUuid(sectionId) ? await tx.section.findFirst({ where: { id: sectionId, schoolId: scope.school.id }, select: { branchId: true } }) : null;
    if (!target) throw notFound('Section not found.');
    if (target.branchId === found.branchId) throw conflict('SAME_BRANCH', 'Choose a section in another branch. To change section in the same branch, edit the enrollment.');
    // Both branches locked, in a fixed order (no deadlock with a move the other way).
    for (const branchId of [found.branchId, target.branchId].sort()) await lockBranchForStudents(tx, scope, branchId);
    const student = await findStudent(tx, scope, id);
    if (student.status !== 'ENROLLED') throw conflict('INVALID_STATUS', `${fullName(student)} is ${STATUS_LABELS[student.status].toLowerCase()}: only an enrolled student moves between branches.`);
    const current = await tx.enrollment.findFirst({ where: { studentId: student.id, status: 'ACTIVE' }, include: enrollmentInclude });
    if (!current) throw conflict('NOT_ENROLLED', `${fullName(student)} has no active enrollment.`);
    const section = await findPlaceableSection(tx, scope, target.branchId, sectionId);
    if (section.academicYearId !== current.academicYearId) throw conflict('WRONG_YEAR', `Choose a section of ${current.academicYear.name}.`);
    await tx.enrollment.update({ where: { id: current.id }, data: { sectionId: section.id, branchId: section.branchId } });
    const updated = await tx.student.update({ where: { id: student.id }, data: { branchId: section.branchId }, include: { branch: { select: { id: true, name: true, code: true } } } });
    const from = `${student.branch.name} · ${toEnrollment(current).section.displayName}`;
    const to = `${updated.branch.name} · ${sectionDisplayName(section.class.name, section.name)}`;
    await audit(tx, AUDIT_ACTIONS.STUDENT_BRANCH_TRANSFERRED, updated, {
      scope,
      user,
      req,
      description: `Moved from ${from} to ${to}. Reason: ${reason}`,
      fields: [
        { field: 'Branch', from: student.branch.name, to: updated.branch.name },
        { field: 'Section', from: toEnrollment(current).section.displayName, to: sectionDisplayName(section.class.name, section.name) },
        { field: 'Reason', from: null, to: reason },
      ],
    });
    return updated;
  });
  return result;
}
