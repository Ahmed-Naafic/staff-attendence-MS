/*
 * Fee level rules without a database (src/features/fees/feeLevels.js): splitting a family total,
 * which dated fee applies to a month, the level of fees charged before levels existed, and the
 * fields a monthly fee stores. Charging by level end to end: test/fees.test.js.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeFor, feeFields, levelOf, monthlyFees, splitEvenly } from '../src/features/fees/feeLevels.js';

test('a family total is split evenly in whole cents, the first children taking the remainder', () => {
  assert.deepEqual(splitEvenly(7000, 3), [2334, 2333, 2333]);
  assert.deepEqual(splitEvenly(5000, 3), [1667, 1667, 1666]);
  assert.deepEqual(splitEvenly(0, 2), [0, 0]);
  assert.deepEqual(splitEvenly(100, 0), []);
  assert.equal(splitEvenly(12345, 7).reduce((a, b) => a + b, 0), 12345);
});

test('the newest fee covering a month applies; ended fees and other months do not', () => {
  const d = (day) => new Date(`${day}T00:00:00Z`);
  const fees = [
    { id: 'old', fromMonth: d('2026-09-01'), toMonth: null, endedAt: null, createdAt: d('2026-08-01') },
    { id: 'new', fromMonth: d('2026-11-01'), toMonth: d('2027-01-01'), endedAt: null, createdAt: d('2026-10-01') },
    { id: 'ended', fromMonth: d('2026-09-01'), toMonth: null, endedAt: d('2026-10-15'), createdAt: d('2026-10-10') },
  ];
  assert.equal(activeFor(fees, '2026-10-01').id, 'old');
  assert.equal(activeFor(fees, '2026-12-01').id, 'new');
  assert.equal(activeFor(fees, '2027-02-01').id, 'old');
  assert.equal(activeFor(fees, '2026-08-01'), null);
});

test('fees charged before levels existed read as the student or class level', () => {
  assert.equal(levelOf({ feeLevel: 'FAMILY', adjustmentId: null }), 'FAMILY');
  assert.equal(levelOf({ feeLevel: null, adjustmentId: 'a1' }), 'STUDENT');
  assert.equal(levelOf({ feeLevel: null, adjustmentId: null }), 'CLASS');
});

test('a monthly fee stores its level; another amount by hand keeps only the class rate', () => {
  const fee = { amount: 2500, standard: 3000, level: 'FAMILY', structureRateId: 'r1', adjustmentId: null, levelFeeId: 'f1' };
  assert.deepEqual(feeFields(fee), { standardAmount: 3000, amount: 2500, structureRateId: 'r1', feeLevel: 'FAMILY', adjustmentId: null, levelFeeId: 'f1' });
  assert.deepEqual(feeFields(fee, 2000), { standardAmount: 3000, amount: 2000, structureRateId: 'r1', feeLevel: null, adjustmentId: null, levelFeeId: null });
  assert.deepEqual(feeFields(null, 1500), { standardAmount: 1500, amount: 1500, structureRateId: null, feeLevel: null, adjustmentId: null, levelFeeId: null });
});

test('a family, section or student fee applies without a class fee; no fee at any level is none', async () => {
  const d = (day) => new Date(`${day}T00:00:00Z`);
  const fee = (o) => ({ endedAt: null, toMonth: null, fromMonth: d('2026-09-01'), createdAt: d('2026-09-01'), freeStudentIds: [], ...o });
  const enrollment = (studentId, sectionId) => ({ studentId, sectionId, status: 'ACTIVE', enrolledAt: d('2026-09-01'), endedAt: null, section: { classId: 'no-class-fee' } });
  const client = {
    feeStructure: { findMany: async () => [] },
    feeLevelFee: { findMany: async () => [fee({ id: 'fam', level: 'FAMILY', familyKey: '612345678', familyMode: 'TOTAL', amount: 6000 }), fee({ id: 'sec', level: 'SECTION', sectionId: 's2', amount: 2500 })] },
    $queryRaw: async () => [{ id: 'a' }, { id: 'b' }],
    student: { findMany: async ({ where }) => where.id.in.map((id) => ({ id, firstName: id, lastName: 'X' })) },
    enrollment: { findMany: async () => [enrollment('a', 's1'), enrollment('b', 's1'), enrollment('c', 's2'), enrollment('d', 's1'), enrollment('e', 's1')] },
    studentFeeAdjustment: { findMany: async () => [fee({ id: 'own', studentId: 'e', amount: 1000 })] },
    feeObligation: { findMany: async () => [] },
  };
  const pricing = await monthlyFees(client, { schoolId: 'sch', year: { id: 'y' }, settings: { withdrawalBilling: 'FULL_MONTH', withdrawalCutoffDay: 15 }, studentIds: ['a', 'b', 'c', 'd', 'e'] });
  const a = await pricing.feeOf('a', '2026-10-01');
  assert.deepEqual([a.level, a.amount, a.standard, a.structureRateId, a.structureActive, a.excluded], ['FAMILY', 3000, 3000, null, true, false]);
  assert.equal((await pricing.feeOf('b', '2026-10-01')).amount, 3000, 'the family total is split between the two children');
  assert.deepEqual([(await pricing.feeOf('c', '2026-10-01')).level, (await pricing.feeOf('c', '2026-10-01')).amount], ['SECTION', 2500]);
  assert.deepEqual([(await pricing.feeOf('e', '2026-10-01')).level, (await pricing.feeOf('e', '2026-10-01')).amount], ['STUDENT', 1000]);
  assert.equal(await pricing.feeOf('d', '2026-10-01'), null, 'no fee at any level');
  assert.equal(await pricing.feeOf('nobody', '2026-10-01'), null, 'not enrolled');
});
