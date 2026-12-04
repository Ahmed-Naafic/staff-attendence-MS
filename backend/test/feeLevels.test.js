/*
 * Fee level rules without a database (src/features/fees/feeLevels.js): splitting a family total,
 * which dated fee applies to a month, the level of fees charged before levels existed, and the
 * fields a monthly fee stores. Charging by level end to end: test/fees.test.js.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeFor, feeFields, levelOf, splitEvenly } from '../src/features/fees/feeLevels.js';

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
