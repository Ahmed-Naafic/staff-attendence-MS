import { studentIdsByPhoneKey } from '../students/guardianPhone.js';
import { asDbDate, chargeableMonth, fromDbDate, monthOf } from './feeRules.js';

/*
 * Monthly fee levels (docs/business-rules.md → Fee Management → Fee structures). A student's monthly
 * fee comes from the most specific level that has one for the month:
 *   STUDENT  the student's own fee (StudentFeeAdjustment)
 *   FAMILY   a fee agreed with their family (FeeLevelFee, children with the same guardian phone key)
 *   SECTION  a fee for their section (FeeLevelFee)
 *   CLASS    the class fee (FeeStructureRate), which every student needs to be charged at all
 * The class's months without a fee still apply, and discounts come off afterwards. Every monthly fee
 * (generated, charged by hand, charged to a class) and every "usual fee" shown is worked out here.
 *
 * A family fee is either the same amount for each child (EACH) or one total a month for the family
 * (TOTAL): what is not charged yet of the total is split evenly between the children who pay and are
 * not charged for that month yet. Children marked free pay 0; a child with their own fee pays that
 * instead and takes no share. So the family pays exactly the total each month, whichever order the
 * children are charged in (a child who joins once the others are charged pays what is left, often 0).
 */

export const LEVELS = ['STUDENT', 'FAMILY', 'SECTION', 'CLASS'];

/** Whether a dated fee (adjustment or level fee) applies to a month. */
const covers = (fee, month) => !fee.endedAt && fromDbDate(fee.fromMonth) <= month && (!fee.toMonth || fromDbDate(fee.toMonth) >= month);

/** The newest of `fees` that applies to the month, or null. */
export const activeFor = (fees, month) => fees.filter((f) => covers(f, month)).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;

/** The level a monthly fee came from (fees charged before levels existed store none). */
export const levelOf = (o) => o.feeLevel ?? (o.adjustmentId ? 'STUDENT' : 'CLASS');

/** An amount split evenly in whole cents, the first ones taking the remainder: (7000, 3) → [2334, 2333, 2333]. */
export function splitEvenly(total, count) {
  if (count <= 0) return [];
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => base + (i < total - base * count ? 1 : 0));
}

const nameOf = (s) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
const byName = (a, b) => nameOf(a).localeCompare(nameOf(b)) || a.id.localeCompare(b.id);
const dayOf = (date) => date?.toISOString().slice(0, 10) ?? null;

/**
 * The FeeObligation fields of a monthly fee: its amount and where it came from. `amount` other than
 * the usual one (a fee charged by hand with another amount) keeps the class rate only.
 */
export function feeFields(fee, amount = fee?.amount) {
  const usual = Boolean(fee) && amount === fee.amount;
  return {
    standardAmount: fee?.standard ?? amount,
    amount,
    structureRateId: fee?.structureRateId ?? null,
    feeLevel: usual ? fee.level : null,
    adjustmentId: usual ? fee.adjustmentId : null,
    levelFeeId: usual ? fee.levelFeeId : null,
  };
}

/**
 * Loads what the levels need for some students of a school year, once, and answers their monthly fee
 * for any month: feeOf(studentId, month, { skip }) → { amount, level, standard, structureRateId,
 * adjustmentId, levelFeeId, excluded, structureActive } or null (no enrollment, or no fee at any level
 * for the month). A class fee is not needed: a student, family or section fee applies on its own (the
 * class's months without a fee and status still apply when the class has a fee structure). `skip`: levels to leave out (e.g. ['STUDENT'] for what the student would otherwise pay).
 * Use it inside the transaction that charges, so a family's shares see the fees already charged.
 */
export async function monthlyFees(client, { schoolId, year, settings, studentIds }) {
  const [structures, levelFees] = await Promise.all([
    client.feeStructure.findMany({ where: { schoolId, academicYearId: year.id }, include: { rates: { orderBy: { effectiveMonth: 'desc' } } } }),
    client.feeLevelFee.findMany({ where: { schoolId, academicYearId: year.id, endedAt: null } }),
  ]);
  const structureOf = new Map(structures.map((s) => [s.classId, s]));
  const families = levelFees.filter((f) => f.level === 'FAMILY');
  // Each family fee's children, today (a child who joins the family is in it from then on).
  const membersOf = new Map();
  for (const key of new Set(families.map((f) => f.familyKey))) membersOf.set(key, await studentIdsByPhoneKey(client, { schoolId, key }));
  const familyIds = [...membersOf.values()].flat();
  const ids = [...new Set([...studentIds, ...familyIds])];
  const [students, enrollments, adjustments] = await Promise.all([
    client.student.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, middleName: true, lastName: true } }),
    client.enrollment.findMany({ where: { academicYearId: year.id, studentId: { in: ids } }, select: { studentId: true, sectionId: true, status: true, enrolledAt: true, endedAt: true, section: { select: { classId: true } } } }),
    client.studentFeeAdjustment.findMany({ where: { academicYearId: year.id, studentId: { in: ids }, endedAt: null } }),
  ]);
  const studentOf = new Map(students.map((s) => [s.id, s]));
  const enrollmentOf = new Map(enrollments.map((e) => [e.studentId, e]));
  const familyKeyOf = new Map();
  for (const [key, members] of membersOf) for (const id of members) familyKeyOf.set(id, key);
  const withdrawal = { policy: settings.withdrawalBilling, cutoffDay: settings.withdrawalCutoffDay };

  const classFee = (studentId, month) => {
    const e = enrollmentOf.get(studentId);
    const s = e && structureOf.get(e.section.classId);
    const rate = s?.rates.find((r) => fromDbDate(r.effectiveMonth) <= month);
    return rate ? { e, s, rate } : null;
  };
  const ownFee = (studentId, month) => activeFor(adjustments.filter((a) => a.studentId === studentId), month);
  const familyFee = (studentId, month) => {
    const key = familyKeyOf.get(studentId);
    return key ? activeFor(families.filter((f) => f.familyKey === key), month) : null;
  };
  const sectionFee = (sectionId, month) => activeFor(levelFees.filter((f) => f.level === 'SECTION' && f.sectionId === sectionId), month);

  // Per family fee and month: what is already charged of the total, and who still takes a share.
  const shares = new Map();
  async function familyMonth(fee, month) {
    const cacheKey = `${fee.id}|${month}`;
    if (!shares.has(cacheKey)) {
      const members = membersOf.get(fee.familyKey);
      const charged = await client.feeObligation.findMany({ where: { kind: 'MONTHLY', billingMonth: asDbDate(month), studentId: { in: members } }, select: { studentId: true, levelFeeId: true, status: true, amount: true } });
      const already = charged.filter((o) => o.levelFeeId === fee.id && o.status !== 'CANCELLED').reduce((n, o) => n + o.amount, 0);
      const done = new Set(charged.map((o) => o.studentId));
      const pays = (id) => {
        if (done.has(id) || fee.freeStudentIds.includes(id) || ownFee(id, month)) return false;
        const e = enrollmentOf.get(id);
        if (!e) return false;
        const s = structureOf.get(e.section.classId);
        if (s && (s.status !== 'ACTIVE' || s.excludedMonths.includes(month.slice(0, 7)))) return false;
        return chargeableMonth(month, { enrolledDay: dayOf(e.enrolledAt), endedDay: dayOf(e.endedAt), status: e.status }, withdrawal);
      };
      shares.set(cacheKey, { left: Math.max(0, fee.amount - already), payers: members.filter(pays) });
    }
    return shares.get(cacheKey);
  }
  async function familyAmount(fee, studentId, month) {
    if (fee.freeStudentIds.includes(studentId)) return 0;
    if (fee.familyMode === 'EACH') return fee.amount;
    const { left, payers } = await familyMonth(fee, month);
    const list = [...new Set([...payers, studentId])].map((id) => studentOf.get(id) ?? { id }).sort(byName).map((s) => s.id);
    return splitEvenly(left, list.length)[list.indexOf(studentId)];
  }

  return {
    /** The class fee structure of a class this year (months without a fee, status), or undefined. */
    structure: (classId) => structureOf.get(classId),
    async feeOf(studentId, month, { skip = [] } = {}) {
      const e = enrollmentOf.get(studentId);
      if (!e) return null;
      // The class fee, when the class has one for the month; else the other levels stand alone (the
      // fee's own amount is then its standard amount).
      const c = classFee(studentId, month);
      const s = c?.s ?? structureOf.get(e.section.classId);
      const base = { standard: c?.rate.amount ?? null, structureRateId: c?.rate.id ?? null, excluded: Boolean(s?.excludedMonths.includes(month.slice(0, 7))), structureActive: s ? s.status === 'ACTIVE' : true, adjustmentId: null, levelFeeId: null };
      const withStandard = (fee) => ({ ...fee, standard: fee.standard ?? fee.amount });
      const own = !skip.includes('STUDENT') && ownFee(studentId, month);
      if (own) return withStandard({ ...base, level: 'STUDENT', amount: own.amount, adjustmentId: own.id });
      const family = !skip.includes('FAMILY') && familyFee(studentId, month);
      if (family) return withStandard({ ...base, level: 'FAMILY', amount: await familyAmount(family, studentId, month), levelFeeId: family.id });
      const section = !skip.includes('SECTION') && sectionFee(e.sectionId, month);
      if (section) return withStandard({ ...base, level: 'SECTION', amount: section.amount, levelFeeId: section.id });
      return c ? { ...base, level: 'CLASS', amount: c.rate.amount } : null;
    },
  };
}

/** The current month of a year for showing fees: today's month inside the year, else its first or last. */
export function shownMonth(year, today) {
  const month = monthOf(today);
  const first = monthOf(fromDbDate(year.startDate));
  const last = monthOf(fromDbDate(year.endDate));
  return month < first ? first : month > last ? last : month;
}
