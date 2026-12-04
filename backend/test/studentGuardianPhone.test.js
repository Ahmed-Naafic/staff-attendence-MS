/*
 * The parent phone key that links students of the same parent (no database).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardianPhoneKey, phoneSearchKey } from '../src/features/students/guardianPhone.js';

test('every usual way of typing the same number gives the same key', () => {
  for (const phone of ['617234312', '0617234312', '+252617234312', '+252 61 7234312', '252-61-723-4312', ' +252 61 723 4312 ']) {
    assert.equal(guardianPhoneKey(phone), '617234312', phone);
  }
  assert.notEqual(guardianPhoneKey('+252 61 7234313'), guardianPhoneKey('+252 61 7234312'));
});

test('short numbers match in full; too short or empty never links anyone', () => {
  assert.equal(guardianPhoneKey('1234567'), '1234567');
  assert.equal(guardianPhoneKey('12345678'), '12345678');
  assert.equal(guardianPhoneKey('123456'), null);
  assert.equal(guardianPhoneKey(''), null);
  assert.equal(guardianPhoneKey(null), null);
});

test('a search is a phone number only when it is digits (with + spaces or hyphens)', () => {
  assert.equal(phoneSearchKey('61 723 4312'), '617234312');
  assert.equal(phoneSearchKey('+252-617234312'), '617234312');
  assert.equal(phoneSearchKey('Hamdi 617234312'), null);
  assert.equal(phoneSearchKey('C0042'), null);
  assert.equal(phoneSearchKey('0042'), null);
});
