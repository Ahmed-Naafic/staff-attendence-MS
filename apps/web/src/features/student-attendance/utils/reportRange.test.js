import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daysBetween, narrowToDay, pickedMonth, presetRange } from './reportRange.js';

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

test('today and yesterday are one day', () => {
  assert.deepEqual(presetRange('today', '2026-12-11'), { from: '2026-12-11', to: '2026-12-11' });
  assert.deepEqual(presetRange('yesterday', '2026-03-01'), { from: '2026-02-28', to: '2026-02-28' });
});

test('a day of the month: the days to pick, and the range narrowed to the picked day', () => {
  assert.deepEqual(daysBetween('2026-12-01', '2026-12-03'), ['2026-12-01', '2026-12-02', '2026-12-03']);
  const month = presetRange('this_month', '2026-12-11');
  assert.deepEqual(narrowToDay(month, '2026-12-05'), { from: '2026-12-05', to: '2026-12-05' });
  assert.deepEqual(narrowToDay(month, '2026-12-12'), month, 'not a day of the range (after today)');
  assert.deepEqual(narrowToDay(month, '2026-11-30'), month, 'another month');
  assert.deepEqual(narrowToDay(month, ''), month, 'All days');
});
