import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickedMonth, presetRange } from './reportRange.js';

test('quick date ranges end today; last month is the whole previous month', () => {
  assert.deepEqual(presetRange('this_month', '2026-12-11'), { from: '2026-12-01', to: '2026-12-11' });
  assert.deepEqual(presetRange('last_7', '2026-12-11'), { from: '2026-12-05', to: '2026-12-11' });
  assert.deepEqual(presetRange('last_month', '2026-03-15'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(presetRange('last_month', '2027-01-04'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(presetRange('unknown', '2026-12-11'), { from: '2026-12-01', to: '2026-12-11' });
  assert.deepEqual(presetRange('last_30', '2026-12-11'), { from: '2026-12-01', to: '2026-12-11' }, 'removed: an old link shows this month');
});

test('a picked month: the whole month, up to today for the current one', () => {
  assert.deepEqual(presetRange('month', '2026-12-11', '2026-02'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(presetRange('month', '2028-03-10', '2028-02'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(presetRange('month', '2026-12-11', '2026-12'), { from: '2026-12-01', to: '2026-12-11' });
  assert.equal(pickedMonth('2027-01', '2026-12-11'), '2026-12', 'a future month is not picked');
  assert.equal(pickedMonth('nonsense', '2026-12-11'), '2026-12');
  assert.equal(pickedMonth(undefined, '2026-12-11'), '2026-12');
});
