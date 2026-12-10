import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstName, greeting, greetingKey, platformHour, todayText } from './greeting.js';

test('greeting: morning from 05:00, afternoon from 12:00, evening from 17:00 (and through the night)', () => {
  assert.deepEqual([4, 5, 11, 12, 16, 17, 23, 0].map(greetingKey), ['evening', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'evening']);
});

test('greeting: uses the first name, or none', () => {
  assert.equal(firstName('  Faarah Husein Ali '), 'Faarah');
  assert.equal(greeting('Faarah Husein Ali', 9), 'Good morning, Faarah');
  assert.equal(greeting('', 14), 'Good afternoon');
  assert.equal(greeting(null, 20), 'Good evening');
});

test('greeting: the hour and date follow the platform time zone, not the computer', () => {
  const instant = new Date('2026-12-10T22:30:00Z');
  assert.equal(platformHour(instant, 'UTC'), 22);
  assert.equal(platformHour(instant, 'Africa/Mogadishu'), 1, 'UTC+3: already 01:30 the next day');
  assert.equal(todayText(instant, 'en', 'UTC'), 'Thursday, December 10');
  assert.equal(todayText(instant, 'en', 'Africa/Mogadishu'), 'Friday, December 11');
});
