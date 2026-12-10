import { badRequest, conflict, forbidden, notFound } from '../../common/httpError.js';
import { isUuid } from '../../common/validate.js';
import { getPrisma } from '../../config/prisma.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { recordAuditEvent } from '../audit-logs/auditService.js';
import { calendarToday } from '../academic-calendar/calendar.service.js';
import { fullName } from './feeAccounts.service.js';
import { feeFields, monthlyFees } from './feeLevels.js';
import { actorOf, lockOperating, permissions, TX, yearOf } from './feeAccess.js';
import { feeSettingsOf } from './feeSettings.js';
import { guardianPhoneKey, studentIdsByPhoneKey } from '../students/guardianPhone.js';
import { asDbDate, discountFor, discountRows, formatMoney, fromDbDate, monthLabel, monthlyDueDate, monthOf } from './feeRules.js';

/*
 * Monthly fees charged by hand (docs/business-rules.md → Fee Management → Charge monthly fee): one month
 * of the current year, charged by class, section, family (the children with the same guardian phone as
 * a chosen student) or one student — the students enrolled this year (in the caller's branch) and not
 * charged for that month yet. Each student pays their usual monthly fee
 * (feeLevels.js: student, family, section or class fee) with their discounts; never twice (one monthly fee per student
 * and month, cancelled ones included). A preview lists who would be charged and who is skipped and why;
 * the charge recomputes the list and charges only students still chargeable. One audit event.
 */

const MAX_STUDENTS = 500;

export const CHARGE_BY = ['class', 'section', 'family', 'student'];

/**
 * { by: 'class' | 'section' | 'family' | 'student' (default: class, or section when one is given), class,
 * section, student (the student, or for a family any of its children), month 'YYYY-MM', students? }.
 */
export function readClassMonthlyCharge(body, { preview = false } = {}) {
  const errors = {};
  const by = body.by ?? (body.section ? 'section' : 'class');
  if (!CHARGE_BY.includes(by)) errors.by = 'Choose class, section, family or student.';
  if ((by === 'class' || by === 'section') && !isUuid(body.class)) errors.class = 'Choose a class.';
  if (by === 'section' && !isUuid(body.section)) errors.section = 'Choose a section.';
  else if (by === 'class' && body.section !== undefined && body.section !== null && body.section !== '' && !isUuid(body.section)) errors.section = 'Choose a section.';
  if ((by === 'family' || by === 'student') && !isUuid(body.student)) errors.student = by === 'family' ? 'Choose a child of the family.' : 'Choose a student.';
  if (typeof body.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month)) errors.month = 'Choose a month.';
  let students = null;
  if (!preview && body.students !== undefined && body.students !== null) {
    if (!Array.isArray(body.students) || !body.students.length || body.students.length > MAX_STUDENTS || !body.students.every(isUuid)) errors.students = 'Choose the students to charge.';
    else students = [...new Set(body.students)];
  }
  if (Object.keys(errors).length) throw badRequest('Check the highlighted fields.', errors);
  const group = by === 'class' || by === 'section';
  return { by, classId: group ? body.class : null, sectionId: group ? body.section || null : null, studentId: group ? null : body.student, month: `${body.month}-01`, students };
}

/**
 * Who is charged: the enrollments of the current year to look at and the group's name (for messages and
 * the audit event): a class or section, a family (the children with the chosen student's guardian
 * phone; one child when the phone cannot link children) or one student.
 */
async function groupOf(client, scope, year, { by, classId, sectionId, studentId }) {
  if (by === 'class' || by === 'section') {
    const cls = await client.schoolClass.findFirst({ where: { id: classId, schoolId: scope.school.id }, select: { id: true, name: true } });
    if (!cls) throw notFound('Class not found.');
    let section = null;
    if (sectionId) {
      section = await client.section.findFirst({ where: { id: sectionId, schoolId: scope.school.id, classId, academicYearId: year.id, ...(scope.branch && { branchId: scope.branch.id }) }, select: { id: true, name: true } });
      if (!section) throw notFound('Section not found.');
    }
    return { cls, section, where: { section: { classId }, ...(sectionId && { sectionId }) }, target: { type: 'class', id: cls.id, name: section ? `${cls.name}${section.name}` : cls.name } };
  }
  const student = await client.student.findFirst({
    where: { id: studentId, schoolId: scope.school.id, ...(scope.branch && { branchId: scope.branch.id }) },
    select: { id: true, firstName: true, middleName: true, lastName: true, studentNumber: true, guardianName: true, guardianPhone: true },
  });
  if (!student) throw notFound('Student not found.');
  if (by === 'student') return { cls: null, section: null, where: { studentId: student.id }, target: { type: 'student', id: student.id, name: `${fullName(student)} (${student.studentNumber})` } };
  const key = guardianPhoneKey(student.guardianPhone);
  const ids = key ? await studentIdsByPhoneKey(client, { schoolId: scope.school.id, key }) : [student.id];
  return { cls: null, section: null, where: { studentId: { in: ids } }, target: { type: 'family', id: key ?? student.id, name: `Family of ${student.guardianName} (${student.guardianPhone})` }, family: { guardianName: student.guardianName, guardianPhone: student.guardianPhone } };
}

/** Who in the group would be charged the month, and who is skipped (with the reason). */
async function candidatesOf(client, scope, settings, today, values) {
  const { month } = values;
  const year = await yearOf(client, scope, 'current');
  if (!year) throw conflict('NO_CURRENT_YEAR', 'There is no current academic year.');
  if (month < monthOf(fromDbDate(year.startDate)) || month > fromDbDate(year.endDate)) throw conflict('OUTSIDE_YEAR', `Choose a month of ${year.name}.`);
  const { cls, section, where, target, family = null } = await groupOf(client, scope, year, values);
  const enrollments = await client.enrollment.findMany({
    where: { schoolId: scope.school.id, academicYearId: year.id, ...where, ...(scope.branch && { branchId: scope.branch.id }) },
    include: { student: { select: { id: true, firstName: true, middleName: true, lastName: true, studentNumber: true } }, section: { select: { id: true, name: true, classId: true, class: { select: { name: true } } } } },
  });
  const ids = enrollments.map((e) => e.studentId);
  const [charged, pricing, discounts] = await Promise.all([
    client.feeObligation.findMany({ where: { studentId: { in: ids }, kind: 'MONTHLY', billingMonth: asDbDate(month) }, select: { studentId: true, status: true } }),
    monthlyFees(client, { schoolId: scope.school.id, year, settings, studentIds: ids }),
    client.studentDiscount.findMany({ where: { studentId: { in: ids }, revokedAt: null }, include: { policy: true } }),
  ]);
  const chargedOf = new Map(charged.map((o) => [o.studentId, o.status]));
  // Classes whose fee structure leaves this month without a fee (a warning: charge only if owed).
  const excludedClasses = [...new Set(enrollments.filter((e) => pricing.structure(e.section.classId)?.excludedMonths.includes(month.slice(0, 7))).map((e) => e.section.class.name))];
  const students = [];
  const skipped = [];
  for (const e of enrollments.sort((a, b) => fullName(a.student).localeCompare(fullName(b.student)))) {
    const who = { id: e.student.id, name: fullName(e.student), studentNumber: e.student.studentNumber, section: `${e.section.class.name}${e.section.name}` };
    const status = chargedOf.get(e.studentId);
    if (status) {
      skipped.push({ ...who, reason: status === 'CANCELLED' ? 'cancelled' : 'charged' });
      continue;
    }
    if (e.status !== 'ACTIVE' && e.endedAt && monthOf(fromDbDate(e.endedAt)) < month) {
      skipped.push({ ...who, reason: 'left' });
      continue;
    }
    const fee = await pricing.feeOf(e.studentId, month);
    if (!fee) {
      skipped.push({ ...who, reason: 'no_fee' });
      continue;
    }
    const disc = discountFor(fee.amount, discounts.filter((d) => d.studentId === e.studentId), { month, kind: 'MONTHLY', classId: e.section.classId, branchId: e.branchId }, settings);
    students.push({ ...who, amount: fee.amount, level: fee.level.toLowerCase(), discount: disc.total, net: fee.amount - disc.total, enrolledAfter: monthOf(fromDbDate(e.enrolledAt)) > month, _enrollment: e, _fee: fee, _applied: disc.applied });
  }
  return {
    year,
    cls,
    section,
    target,
    family,
    month,
    excludedMonth: excludedClasses.length > 0,
    excludedClasses,
    dueDate: [monthlyDueDate(month, settings.dueDay), today].sort().at(-1),
    students,
    skipped,
  };
}

const publicStudent = ({ _enrollment, _fee, _applied, ...s }) => s;

const assertCanCharge = (scope, settings) => {
  if (!permissions(scope, settings).charge) throw forbidden('Only the School Owner or a Manager adds charges.');
};

/** What charging the month to the group would do (nothing is changed). */
export async function previewClassMonthlyCharge(scope, values) {
  const settings = await feeSettingsOf(scope.school.id);
  assertCanCharge(scope, settings);
  const c = await candidatesOf(getPrisma(), scope, settings, await calendarToday(), values);
  return {
    academicYear: { id: c.year.id, name: c.year.name },
    by: values.by,
    class: c.cls,
    section: c.section,
    group: { type: c.target.type, name: c.target.name },
    family: c.family,
    month: c.month,
    monthLabel: monthLabel(c.month),
    excludedMonth: c.excludedMonth,
    excludedClasses: c.excludedClasses,
    dueDate: c.dueDate,
    students: c.students.map(publicStudent),
    skipped: c.skipped,
    total: c.students.reduce((n, s) => n + s.net, 0),
  };
}

/** Charges the month to the group's students still chargeable (optionally only some of them). */
export async function chargeClassMonthly(scope, values, user, req) {
  const prisma = getPrisma();
  const settings = await feeSettingsOf(scope.school.id);
  assertCanCharge(scope, settings);
  const today = await calendarToday();
  return prisma.$transaction(async (tx) => {
    await lockOperating(tx, scope);
    // The monthly run takes the same lock: the two never charge the same month at once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fees-gen:${scope.school.id}`}))`;
    const c = await candidatesOf(tx, scope, settings, today, values);
    const chosen = values.students ? c.students.filter((s) => values.students.includes(s.id)) : c.students;
    if (!chosen.length) throw conflict('NOTHING_TO_CHARGE', `Nobody in ${c.target.name} is left to charge for ${monthLabel(c.month)}.`);
    const title = `Monthly fee · ${monthLabel(c.month)}`;
    const created = await tx.feeObligation.createManyAndReturn({
      data: chosen.map((s) => ({
        schoolId: scope.school.id,
        branchId: s._enrollment.branchId,
        studentId: s.id,
        enrollmentId: s._enrollment.id,
        academicYearId: c.year.id,
        classId: s._enrollment.section.classId,
        sectionId: s._enrollment.sectionId,
        kind: 'MONTHLY',
        billingMonth: asDbDate(c.month),
        title,
        ...feeFields(s._fee),
        discountAmount: s.discount,
        netAmount: s.net,
        status: s.net === 0 ? 'PAID' : 'OPEN',
        dueDate: asDbDate(c.dueDate),
        source: 'MANUAL',
        createdById: user.id,
        createdByName: user.name,
      })),
      skipDuplicates: true,
      select: { id: true, studentId: true, netAmount: true },
    });
    const byStudent = new Map(chosen.map((s) => [s.id, s]));
    const discountData = created.flatMap((o) => discountRows(byStudent.get(o.studentId)._applied, o.id));
    if (discountData.length) await tx.feeObligationDiscount.createMany({ data: discountData });
    if (created.length) {
      await tx.feeObligationChange.createMany({ data: created.map((o) => ({ obligationId: o.id, type: 'CHARGED', toAmount: o.netAmount, reason: `Charged by hand (${c.target.type}: ${c.target.name})`, actorId: user.id, actorName: user.name, actorRole: user.role })) });
    }
    const total = created.reduce((n, o) => n + o.netAmount, 0);
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.FEE_CHARGE_ADDED,
      actor: actorOf(user),
      target: c.target,
      schoolId: scope.school.id,
      description: `${title} charged by hand (by ${values.by}) to ${created.length} student${created.length === 1 ? '' : 's'} of ${c.target.name}${scope.branch ? ` (${scope.branch.name})` : ''}: ${formatMoney(total, settings.currency)} in all.`,
      req,
    });
    return { charged: created.length, total, skipped: c.skipped.length + (chosen.length - created.length) + (c.students.length - chosen.length) };
  }, TX);
}
