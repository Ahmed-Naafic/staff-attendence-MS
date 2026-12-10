import { badRequest, conflict, forbidden, notFound } from '../../common/httpError.js';
import { isUuid } from '../../common/validate.js';
import { getPrisma } from '../../config/prisma.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { recordAuditEvent } from '../audit-logs/auditService.js';
import { calendarToday } from '../academic-calendar/calendar.service.js';
import { guardianPhoneKey, studentIdsByPhoneKey } from '../students/guardianPhone.js';
import { fail, fullName, readMonth, readReason } from './feeAccounts.service.js';
import { actorOf, findScopedStudent, lockOperating, permissions, TX, yearOf } from './feeAccess.js';
import { regenerate } from './feeGeneration.service.js';
import { monthlyFees, shownMonth } from './feeLevels.js';
import { feeSettingsOf } from './feeSettings.js';
import { addMonths, asDbDate, formatMoney, fromDbDate, monthLabel, monthOf, monthsBetween } from './feeRules.js';

/*
 * Section and family fees (docs/business-rules.md → Fee Management → Fee structures; how they are
 * charged: feeLevels.js). Set by the School Owner, and by Managers when the school lets them set fee
 * structures (sections of their branch; families whose children are all in their branch). A fee runs
 * from a month until it is ended; a new fee for the same section or family takes over from its first
 * month (the earlier one stops the month before). Months already charged keep their amounts. The
 * students' own fees (the STUDENT level) are the existing individual adjustments.
 */

const AMOUNT_MAX = 100_000_000;
const LEVEL_INCLUDE = { section: { include: { class: { select: { id: true, name: true } }, branch: { select: { id: true, name: true } } } } };
const sectionName = (section) => `${section.class.name}${section.name}`;
const levelFeeName = (f) => (f.level === 'FAMILY' ? f.familyName || f.familyPhone : sectionName(f.section));

const audit = (tx, action, scope, user, req, f, description) =>
  recordAuditEvent({ client: tx, action, actor: actorOf(user), target: { type: f.level === 'FAMILY' ? 'family' : 'section', id: f.familyKey ?? f.sectionId, name: levelFeeName(f) }, schoolId: scope.school.id, description, req });

function assertCanSet(scope, settings) {
  if (!permissions(scope, settings).setStructures) throw forbidden('Your school does not let Managers set fee structures. Ask your School Owner.');
}

/** A family's children in the school (any branch), with their current enrollment and branch. */
async function familyMembers(client, schoolId, key, yearId) {
  const ids = await studentIdsByPhoneKey(client, { schoolId, key });
  return client.student.findMany({
    where: { id: { in: ids } },
    include: { branch: { select: { id: true, name: true } }, enrollments: { where: { academicYearId: yearId }, include: { section: { include: { class: { select: { name: true } } } } } } },
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
  });
}

/** A Manager sets a family fee only when every child of the family is in their branch. */
const familyInScope = (scope, members) => !scope.branch || members.every((m) => m.branchId === scope.branch.id);

// ---- reading ---------------------------------------------------------------------------------------

/**
 * The section, family and student fees of a year (the role's branch), each with what its students pay
 * this month and what they would pay without it. → { academicYear, months, sections, families,
 * students, sectionOptions, canEdit, canAdjust }.
 */
export async function listLevelFees(scope, { academicYear }) {
  const prisma = getPrisma();
  const [settings, today] = await Promise.all([feeSettingsOf(scope.school.id), calendarToday()]);
  const year = await yearOf(prisma, scope, academicYear);
  const p = permissions(scope, settings);
  if (!year) return { academicYear: null, months: [], sections: [], families: [], students: [], sectionOptions: [], canEdit: false, canAdjust: false };
  const month = shownMonth(year, today);
  const branchOnly = scope.branch ? { branchId: scope.branch.id } : {};
  const [levelFees, adjustments, sections, structures] = await Promise.all([
    prisma.feeLevelFee.findMany({ where: { schoolId: scope.school.id, academicYearId: year.id, endedAt: null }, include: LEVEL_INCLUDE, orderBy: { createdAt: 'desc' } }),
    prisma.studentFeeAdjustment.findMany({ where: { schoolId: scope.school.id, academicYearId: year.id, endedAt: null, student: branchOnly }, include: { student: { select: { id: true, firstName: true, middleName: true, lastName: true, studentNumber: true } } }, orderBy: { createdAt: 'desc' } }),
    prisma.section.findMany({ where: { schoolId: scope.school.id, academicYearId: year.id, ...branchOnly }, include: { class: { select: { id: true, name: true, sequence: true } }, branch: { select: { id: true, name: true } }, _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } } }),
    prisma.feeStructure.findMany({ where: { schoolId: scope.school.id, academicYearId: year.id }, include: { rates: { orderBy: { effectiveMonth: 'desc' } } } }),
  ]);
  const classFeeOf = (classId, at = month) => structures.find((s) => s.classId === classId)?.rates.find((r) => fromDbDate(r.effectiveMonth) <= at)?.amount ?? null;
  const familyFees = levelFees.filter((f) => f.level === 'FAMILY');
  const membersOf = new Map(await Promise.all(familyFees.map(async (f) => [f.id, await familyMembers(prisma, scope.school.id, f.familyKey, year.id)])));
  const visibleFamilies = familyFees.filter((f) => !scope.branch || membersOf.get(f.id).some((m) => m.branchId === scope.branch.id));
  const pricing = await monthlyFees(prisma, {
    schoolId: scope.school.id,
    year,
    settings,
    studentIds: [...visibleFamilies.flatMap((f) => membersOf.get(f.id).map((m) => m.id)), ...adjustments.map((a) => a.studentId)],
  });
  const dated = (f) => ({ fromMonth: fromDbDate(f.fromMonth), toMonth: fromDbDate(f.toMonth), reason: f.reason, createdBy: f.createdByName, createdAt: f.createdAt.toISOString() });
  // What a fee's students pay: this month, or its first month when it starts later.
  const monthOfFee = (f) => [month, fromDbDate(f.fromMonth)].sort().at(-1);

  const sectionRows = levelFees
    .filter((f) => f.level === 'SECTION' && (!scope.branch || f.section.branchId === scope.branch.id))
    .map((f) => ({ id: f.id, section: { id: f.section.id, name: sectionName(f.section), branch: f.section.branch }, classFee: classFeeOf(f.section.classId, monthOfFee(f)), amount: f.amount, students: sections.find((s) => s.id === f.sectionId)?._count.enrollments ?? 0, ...dated(f) }));

  const families = [];
  for (const f of visibleFamilies) {
    const members = [];
    for (const m of membersOf.get(f.id)) {
      const e = m.enrollments[0];
      const [now, without] = await Promise.all([pricing.feeOf(m.id, monthOfFee(f)), pricing.feeOf(m.id, monthOfFee(f), { skip: ['FAMILY'] })]);
      members.push({ id: m.id, name: fullName(m), studentNumber: m.studentNumber, class: e ? sectionName(e.section) : null, branch: m.branch, free: f.freeStudentIds.includes(m.id), enrolled: Boolean(e && e.status === 'ACTIVE'), pays: now?.level === 'FAMILY' ? now.amount : null, usual: without?.amount ?? null, ownFee: now?.level === 'STUDENT' });
    }
    families.push({
      id: f.id,
      parent: f.familyName,
      phone: f.familyPhone,
      mode: f.familyMode.toLowerCase(),
      amount: f.amount,
      members,
      usualTotal: members.reduce((n, m) => n + (m.enrolled && m.usual ? m.usual : 0), 0),
      paysTotal: members.reduce((n, m) => n + (m.pays ?? 0), 0),
      canEdit: p.setStructures && familyInScope(scope, membersOf.get(f.id)),
      ...dated(f),
    });
  }

  const students = [];
  for (const a of adjustments) {
    const without = await pricing.feeOf(a.studentId, monthOfFee(a), { skip: ['STUDENT'] });
    students.push({ id: a.id, student: { id: a.student.id, name: fullName(a.student), studentNumber: a.student.studentNumber }, wouldPay: without?.amount ?? a.originalAmount, wouldPayLevel: without?.level.toLowerCase() ?? 'class', amount: a.amount, ...dated(a) });
  }

  return {
    currency: settings.currency,
    academicYear: { id: year.id, name: year.name, status: year.status.toLowerCase() },
    month,
    months: monthsBetween(fromDbDate(year.startDate), fromDbDate(year.endDate)).map((m) => ({ value: m.slice(0, 7), label: monthLabel(m) })),
    sections: sectionRows,
    families,
    students,
    sectionOptions: sections
      .sort((a, b) => a.class.sequence - b.class.sequence || a.name.localeCompare(b.name))
      .map((s) => ({ id: s.id, name: sectionName(s), branch: s.branch, classFee: classFeeOf(s.classId) })),
    canEdit: p.setStructures && year.status !== 'CLOSED',
    canAdjust: p.adjust && year.status !== 'CLOSED',
  };
}

/** The family of a student, for setting a family fee: the parent, the children and what each pays now. */
export async function familyOfStudent(scope, studentId) {
  const prisma = getPrisma();
  const [settings, today] = await Promise.all([feeSettingsOf(scope.school.id), calendarToday()]);
  const student = await findScopedStudent(prisma, scope, studentId);
  const year = await yearOf(prisma, scope, 'current');
  if (!year) throw conflict('NO_CURRENT_YEAR', 'There is no current academic year.');
  const key = guardianPhoneKey(student.guardianPhone);
  if (!key) throw conflict('NO_PARENT_PHONE', `${fullName(student)} has no parent phone number. Add it to the student first: children of one family are linked by it.`);
  const members = await familyMembers(prisma, scope.school.id, key, year.id);
  const pricing = await monthlyFees(prisma, { schoolId: scope.school.id, year, settings, studentIds: members.map((m) => m.id) });
  const month = shownMonth(year, today);
  const current = await prisma.feeLevelFee.findFirst({ where: { schoolId: scope.school.id, academicYearId: year.id, level: 'FAMILY', familyKey: key, endedAt: null }, orderBy: { createdAt: 'desc' } });
  return {
    phone: student.guardianPhone,
    parent: student.guardianName,
    month,
    canEdit: permissions(scope, settings).setStructures && familyInScope(scope, members),
    current: current ? { id: current.id, mode: current.familyMode.toLowerCase(), amount: current.amount, free: current.freeStudentIds, fromMonth: fromDbDate(current.fromMonth), toMonth: fromDbDate(current.toMonth), reason: current.reason } : null,
    members: await Promise.all(
      members.map(async (m) => {
        const e = m.enrollments[0];
        const usual = await pricing.feeOf(m.id, month, { skip: ['FAMILY'] });
        return { id: m.id, name: fullName(m), studentNumber: m.studentNumber, class: e ? sectionName(e.section) : null, branch: m.branch, enrolled: Boolean(e && e.status === 'ACTIVE'), usual: usual?.amount ?? null, ownFee: usual?.level === 'STUDENT' };
      }),
    ),
  };
}

// ---- changes ---------------------------------------------------------------------------------------

/**
 * A section or family fee: { level: 'section', section, amount, fromMonth, toMonth?, reason? } or
 * { level: 'family', student (any child of the family), mode: 'total' | 'each', amount, free: [ids],
 * fromMonth, toMonth?, reason }. A family fee needs a reason.
 */
export function readLevelFee(body) {
  const errors = {};
  const level = body.level;
  if (!['section', 'family'].includes(level)) errors.level = 'Choose a section fee or a family fee.';
  if (!Number.isInteger(body.amount) || body.amount < 0 || body.amount > AMOUNT_MAX) errors.amount = 'Enter an amount of 0 or more.';
  const fromMonth = readMonth(body.fromMonth, errors, 'fromMonth');
  const toMonth = readMonth(body.toMonth, errors, 'toMonth', { required: false });
  if (fromMonth && toMonth && toMonth < fromMonth) errors.toMonth = 'The last month comes after the first.';
  const out = { level: level?.toUpperCase(), amount: body.amount, fromMonth, toMonth };
  if (level === 'section') {
    if (!isUuid(body.section)) errors.section = 'Choose a section.';
    out.sectionId = body.section;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length > 500) errors.reason = 'At most 500 characters.';
    out.reason = reason || null;
  }
  if (level === 'family') {
    if (!isUuid(body.student)) errors.student = 'Choose a child of the family.';
    if (!['total', 'each'].includes(body.mode)) errors.mode = 'Choose one total for the family or the same fee for each child.';
    const free = body.free ?? [];
    if (!Array.isArray(free) || free.length > 50 || !free.every(isUuid)) errors.free = 'Choose the children who pay nothing.';
    Object.assign(out, { studentId: body.student, familyMode: body.mode?.toUpperCase(), freeStudentIds: Array.isArray(free) ? [...new Set(free)] : [], reason: readReason(body, errors) });
  }
  fail(errors);
  return out;
}

/** The earlier fees of the same section or family stop where the new one starts (or end, if it starts as early). */
async function handOver(tx, previous, fromMonth, user) {
  for (const p of previous) {
    const lastMonth = addMonths(fromMonth, -1);
    if (fromDbDate(p.fromMonth) <= lastMonth) {
      if (!p.toMonth || fromDbDate(p.toMonth) > lastMonth) await tx.feeLevelFee.update({ where: { id: p.id }, data: { toMonth: asDbDate(lastMonth) } });
    } else {
      await tx.feeLevelFee.update({ where: { id: p.id }, data: { endedAt: new Date(), endedByName: user.name, endReason: 'Replaced by a new fee.' } });
    }
  }
}

export async function setLevelFee(scope, values, user, req) {
  const prisma = getPrisma();
  const settings = await feeSettingsOf(scope.school.id);
  assertCanSet(scope, settings);
  const result = await prisma.$transaction(async (tx) => {
    await lockOperating(tx, scope);
    const year = await yearOf(tx, scope, 'current');
    if (!year) throw conflict('NO_CURRENT_YEAR', 'There is no current academic year.');
    if (values.fromMonth < monthOf(fromDbDate(year.startDate)) || values.fromMonth > fromDbDate(year.endDate)) throw conflict('OUTSIDE_YEAR', `Choose a month of ${year.name}.`);
    const data = { schoolId: scope.school.id, academicYearId: year.id, level: values.level, amount: values.amount, fromMonth: asDbDate(values.fromMonth), toMonth: values.toMonth ? asDbDate(values.toMonth) : null, reason: values.reason, createdById: user.id, createdByName: user.name, createdByRole: user.role };
    let same;
    let affected;
    if (values.level === 'SECTION') {
      const section = await tx.section.findFirst({ where: { id: values.sectionId, schoolId: scope.school.id, academicYearId: year.id, ...(scope.branch && { branchId: scope.branch.id }) } });
      if (!section) throw notFound('Section not found.');
      data.sectionId = section.id;
      same = { level: 'SECTION', sectionId: section.id };
      affected = { classId: section.classId };
    } else {
      const student = await findScopedStudent(tx, scope, values.studentId);
      const key = guardianPhoneKey(student.guardianPhone);
      if (!key) throw conflict('NO_PARENT_PHONE', `${fullName(student)} has no parent phone number. Add it to the student first: children of one family are linked by it.`);
      const members = await familyMembers(tx, scope.school.id, key, year.id);
      if (!familyInScope(scope, members)) throw forbidden('Some children of this family are in another branch. Ask your School Owner to set their family fee.');
      if (values.freeStudentIds.some((id) => !members.some((m) => m.id === id))) throw badRequest('Only children of this family can be free.', { free: 'Only children of this family can be free.' });
      Object.assign(data, { familyKey: key, familyPhone: student.guardianPhone, familyName: student.guardianName, familyMode: values.familyMode, freeStudentIds: values.freeStudentIds });
      same = { level: 'FAMILY', familyKey: key };
      affected = { studentIds: members.map((m) => m.id) };
    }
    // One fee at a time per section or family: the same locks as generation, so neither sees half of it.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fees-gen:${scope.school.id}`}))`;
    await handOver(tx, await tx.feeLevelFee.findMany({ where: { schoolId: scope.school.id, academicYearId: year.id, endedAt: null, ...same } }), values.fromMonth, user);
    const created = await tx.feeLevelFee.create({ data, include: LEVEL_INCLUDE });
    const what = created.level === 'FAMILY' ? `${created.familyMode === 'TOTAL' ? `${formatMoney(created.amount, settings.currency)} a month for the family` : `${formatMoney(created.amount, settings.currency)} a month for each child`}${created.freeStudentIds.length ? ` (${created.freeStudentIds.length} free)` : ''}` : `${formatMoney(created.amount, settings.currency)} a month`;
    await audit(tx, AUDIT_ACTIONS.FEE_LEVEL_FEE_SET, scope, user, req, created, `${created.level === 'FAMILY' ? 'Family' : 'Section'} fee of ${levelFeeName(created)} set to ${what} from ${monthLabel(values.fromMonth)}${values.toMonth ? ` to ${monthLabel(values.toMonth)}` : ''}.${values.reason ? ` Reason: ${values.reason}` : ''}`);
    return { created, affected };
  }, TX);
  await regenerate(scope.school.id, result.affected);
  return { id: result.created.id };
}

export async function endLevelFee(scope, id, { reason }, user, req) {
  if (!isUuid(id)) throw notFound('Fee not found.');
  const prisma = getPrisma();
  const settings = await feeSettingsOf(scope.school.id);
  assertCanSet(scope, settings);
  const result = await prisma.$transaction(async (tx) => {
    await lockOperating(tx, scope);
    const f = await tx.feeLevelFee.findFirst({ where: { id, schoolId: scope.school.id }, include: LEVEL_INCLUDE });
    if (!f) throw notFound('Fee not found.');
    if (f.endedAt) throw conflict('ALREADY_ENDED', 'This fee has already ended.');
    let affected;
    if (f.level === 'SECTION') {
      if (scope.branch && f.section.branchId !== scope.branch.id) throw notFound('Fee not found.');
      affected = { classId: f.section.classId };
    } else {
      const members = await familyMembers(tx, scope.school.id, f.familyKey, f.academicYearId);
      if (!familyInScope(scope, members)) throw forbidden('Some children of this family are in another branch. Ask your School Owner to end their family fee.');
      affected = { studentIds: members.map((m) => m.id) };
    }
    await tx.feeLevelFee.update({ where: { id: f.id }, data: { endedAt: new Date(), endedByName: user.name, endReason: reason } });
    await audit(tx, AUDIT_ACTIONS.FEE_LEVEL_FEE_ENDED, scope, user, req, f, `${f.level === 'FAMILY' ? 'Family' : 'Section'} fee of ${levelFeeName(f)} ended: months charged from now on use the next fee that applies. Reason: ${reason}`);
    return affected;
  }, TX);
  await regenerate(scope.school.id, result);
}
