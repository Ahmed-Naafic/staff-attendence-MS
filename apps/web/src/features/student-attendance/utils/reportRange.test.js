import assert from 'node:assert/strict';
import { test } from 'node:test';
import { presetRange } from './reportRange.js';

test('quick date ranges end today; last month is the whole previous month', () => {
  assert.deepEqual(presetRange('this_month', '2026-12-11'), { from: '2026-12-01', to: '2026-12-11' });
  assert.deepEqual(presetRange('last_7', '2026-12-11'), { from: '2026-12-05', to: '2026-12-11' });
  assert.deepEqual(presetRange('last_30', '2026-03-01'), { from: '2026-01-31', to: '2026-03-01' });
  assert.deepEqual(presetRange('last_month', '2026-03-15'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(presetRange('last_month', '2027-01-04'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(presetRange('unknown', '2026-12-11'), { from: '2026-12-01', to: '2026-12-11' });
});
