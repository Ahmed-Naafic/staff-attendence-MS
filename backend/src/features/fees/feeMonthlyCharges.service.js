import { badRequest, conflict, forbidden, notFound } from '../../common/httpError.js';
import { isUuid } from '../../common/validate.js';
import { getPrisma } from '../../config/prisma.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { recordAuditEvent } from '../audit-logs/auditService.js';
import { calendarToday } from '../academic-calendar/calendar.service.js';
import { adjustmentFor, fullName } from './feeAccounts.service.js';
import { actorOf, lockOperating, permissions, TX, yearOf } from './feeAccess.js';
import { feeSettingsOf } from './feeSettings.js';
import { applyDiscounts, asDbDate, discountCovers, formatMoney, fromDbDate, monthLabel, monthlyDueDate, monthOf } from './feeRules.js';

/*
 * Monthly fees charged by hand to a whole class or section (docs/business-rules.md → Fee Management →
 * Individual adjustments → Add a charge): one month of the current year, for the students of the class
 * (in the caller's branch) not charged for that month yet. Each student pays their usual monthly fee
 * (their adjustment, else the class fee) with their discounts; never twice (one monthly fee per student
 * and month, cancelled ones included). A preview lists who would be charged and who is skipped and why;
 * the charge recomputes the list and charges only students still chargeable. One audit event.
 */

const MAX_STUDENTS = 500;

export function readClassMonthlyCharge(body, { preview = false } = {}) {
  const errors = {};
  if (!isUuid(body.class)) errors.class = 'Choose a class.';
  if (body.section !== undefined && body.section !== null && body.section !== '' && !isUuid(body.section)) errors.section = 'Choose a section.';
  if (typeof body.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month)) errors.month = 'Choose a month.';
  let students = null;
  if (!preview && body.students !== undefined && body.students !== null) {
    if (!Array.isArray(body.students) || !body.students.length || body.students.length > MAX_STUDENTS || !body.students.every(isUuid)) errors.students = 'Choose the students to charge.';
    else students = [...new Set(body.students)];
  }
  if (Object.keys(errors).length) throw badRequest('Check the highlighted fields.', errors);
  return { classId: body.class, sectionId: body.section || null, month: `${body.month}-01`, students };
}

/** Who in the class would be charged the month, and who is skipped (with the reason). */
async function candidatesOf(client, scope, settings, today, { classId, sectionId, month }) {
  const year = await yearOf(client, scope, 'current');
  if (!year) throw conflict('NO_CURRENT_YEAR', 'There is no current academic year.');
  if (month < monthOf(fromDbDate(year.startDate)) || month > fromDbDate(year.endDate)) throw conflict('OUTSIDE_YEAR', `Choose a month of ${year.name}.`);
  const cls = await client.schoolClass.findFirst({ where: { id: classId, schoolId: scope.school.id }, select: { id: true, name: true } });
  if (!cls) throw notFound('Class not found.');
  let section = null;
  if (sectionId) {
    section = await client.section.findFirst({ where: { id: sectionId, schoolId: scope.school.id, classId, academicYearId: year.id, ...(scope.branch && { branchId: scope.branch.id }) }, select: { id: true, name: true } });
    if (!section) throw notFound('Section not found.');
  }
  const enrollments = await client.enrollment.findMany({
    where: { schoolId: scope.school.id, academicYearId: year.id, section: { classId }, ...(sectionId && { sectionId }), ...(scope.branch && { branchId: scope.branch.id }) },
    include: { student: { select: { id: true, firstName: true, middleName: true, lastName: true, studentNumber: true } }, section: { select: { id: true, name: true } } },
  });
  const ids = enrollments.map((e) => e.studentId);
  const [charged, structure, adjustments, discounts] = await Promise.all([
    client.feeObligation.findMany({ where: { studentId: { in: ids }, kind: 'MONTHLY', billingMonth: asDbDate(month) }, select: { studentId: true, status: true } }),
    client.feeStructure.findUnique({ where: { academicYearId_classId: { academicYearId: year.id, classId } }, include: { rates: { orderBy: { effectiveMonth: 'desc' } } } }),
    client.studentFeeAdjustment.findMany({ where: { studentId: { in: ids }, academicYearId: year.id, endedAt: null }, orderBy: { createdAt: 'desc' } }),
    client.studentDiscount.findMany({ where: { studentId: { in: ids }, revokedAt: null }, include: { policy: true } }),
  ]);
  const chargedOf = new Map(charged.map((o) => [o.studentId, o.status]));
  const rate = structure?.rates.find((r) => fromDbDate(r.effectiveMonth) <= month) ?? null;
  const students = [];
  const skipped = [];
  for (const e of enrollments.sort((a, b) => fullName(a.student).localeCompare(fullName(b.student)))) {
    const who = { id: e.student.id, name: fullName(e.student), studentNumber: e.student.studentNumber, section: `${cls.name}${e.section.name}` };
    const status = chargedOf.get(e.studentId);
    if (status) {
      skipped.push({ ...who, reason: status === 'CANCELLED' ? 'cancelled' : 'charged' });
      continue;
    }
    if (e.status !== 'ACTIVE' && e.endedAt && monthOf(fromDbDate(e.endedAt)) < month) {
      skipped.push({ ...who, reason: 'left' });
      continue;
    }
    const adjustment = adjustmentFor(adjustments.filter((a) => a.studentId === e.studentId), month);
    const amount = adjustment ? adjustment.amount : (rate?.amount ?? null);
    if (!amount) {
      skipped.push({ ...who, reason: 'no_fee' });
      continue;
    }
    const disc = applyDiscounts(
      amount,
      discounts
        .filter((d) => d.studentId === e.studentId && discountCovers(d, d.policy, { month, kind: 'MONTHLY', classId, branchId: e.branchId }))
        .map((d) => ({ id: d.id, name: d.policy.name, category: d.policy.category, type: d.policy.type, value: d.policy.value, maxAmount: d.policy.maxAmount, combinable: d.policy.combinable })),
      { combination: settings.discountCombination, maxCombinedPercent: settings.maxCombinedDiscount },
    );
    students.push({ ...who, amount, discount: disc.total, net: amount - disc.total, enrolledAfter: monthOf(fromDbDate(e.enrolledAt)) > month, _enrollment: e, _rate: rate, _adjustment: adjustment, _applied: disc.applied });
  }
  return {
    year,
    cls,
    section,
    month,
    excludedMonth: Boolean(structure?.excludedMonths.includes(month.slice(0, 7))),
    dueDate: [monthlyDueDate(month, settings.dueDay), today].sort().at(-1),
    students,
    skipped,
  };
}

const publicStudent = ({ _enrollment, _rate, _adjustment, _applied, ...s }) => s;

const assertCanCharge = (scope, settings) => {
  if (!permissions(scope, settings).charge) throw forbidden('Only the School Owner or a Manager adds charges.');
};

/** What charging the month to the class would do (nothing is changed). */
export async function previewClassMonthlyCharge(scope, values) {
  const settings = await feeSettingsOf(scope.school.id);
  assertCanCharge(scope, settings);
  const c = await candidatesOf(getPrisma(), scope, settings, await calendarToday(), values);
  return {
    academicYear: { id: c.year.id, name: c.year.name },
    class: c.cls,
    section: c.section,
    month: c.month,
    monthLabel: monthLabel(c.month),
    excludedMonth: c.excludedMonth,
    dueDate: c.dueDate,
    students: c.students.map(publicStudent),
    skipped: c.skipped,
    total: c.students.reduce((n, s) => n + s.net, 0),
  };
}

/** Charges the month to the class's students still chargeable (optionally only some of them). */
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
    if (!chosen.length) throw conflict('NOTHING_TO_CHARGE', `Nobody in ${c.section ? `${c.cls.name}${c.section.name}` : c.cls.name} is left to charge for ${monthLabel(c.month)}.`);
    const title = `Monthly fee · ${monthLabel(c.month)}`;
    const created = await tx.feeObligation.createManyAndReturn({
      data: chosen.map((s) => ({
        schoolId: scope.school.id,
        branchId: s._enrollment.branchId,
        studentId: s.id,
        enrollmentId: s._enrollment.id,
        academicYearId: c.year.id,
        classId: c.cls.id,
        sectionId: s._enrollment.sectionId,
        kind: 'MONTHLY',
        billingMonth: asDbDate(c.month),
        title,
        standardAmount: s._rate?.amount ?? s.amount,
        amount: s.amount,
        discountAmount: s.discount,
        netAmount: s.net,
        status: s.net === 0 ? 'PAID' : 'OPEN',
        dueDate: asDbDate(c.dueDate),
        structureRateId: s._rate?.id ?? null,
        adjustmentId: s._adjustment?.id ?? null,
        source: 'MANUAL',
        createdById: user.id,
        createdByName: user.name,
      })),
      skipDuplicates: true,
      select: { id: true, studentId: true, netAmount: true },
    });
    const byStudent = new Map(chosen.map((s) => [s.id, s]));
    const discountRows = created.flatMap((o) => byStudent.get(o.studentId)._applied.map((d) => ({ obligationId: o.id, studentDiscountId: d.id, name: d.name, category: d.category, type: d.type, value: d.value, amount: d.amount })));
    if (discountRows.length) await tx.feeObligationDiscount.createMany({ data: discountRows });
    if (created.length) {
      await tx.feeObligationChange.createMany({ data: created.map((o) => ({ obligationId: o.id, type: 'CHARGED', toAmount: o.netAmount, reason: `Charged to ${c.cls.name}${c.section ? c.section.name : ''} by hand`, actorId: user.id, actorName: user.name, actorRole: user.role })) });
    }
    const total = created.reduce((n, o) => n + o.netAmount, 0);
    const group = c.section ? `${c.cls.name}${c.section.name}` : c.cls.name;
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.FEE_CHARGE_ADDED,
      actor: actorOf(user),
      target: { type: 'class', id: c.cls.id, name: group },
      schoolId: scope.school.id,
      description: `${title} charged by hand to ${created.length} student${created.length === 1 ? '' : 's'} of ${group}${scope.branch ? ` (${scope.branch.name})` : ''}: ${formatMoney(total, settings.currency)} in all.`,
      req,
    });
    return { charged: created.length, total, skipped: c.skipped.length + (chosen.length - created.length) + (c.students.length - chosen.length) };
  }, TX);
}
