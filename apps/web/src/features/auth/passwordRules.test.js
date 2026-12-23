import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateOwnPasswordChange } from './passwordRules.js';

test('changing one\'s own password: current password, a different new one, typed twice', () => {
  assert.deepEqual(Object.keys(validateOwnPasswordChange({ currentPassword: '', newPassword: 'abcdef', confirmPassword: 'abcdef' })), ['currentPassword']);
  assert.ok(validateOwnPasswordChange({ currentPassword: 'old-one', newPassword: 'old-one', confirmPassword: 'old-one' }).newPassword);
  assert.ok(validateOwnPasswordChange({ currentPassword: 'old-one', newPassword: 'abc', confirmPassword: 'abc' }).newPassword);
  assert.ok(validateOwnPasswordChange({ currentPassword: 'old-one', newPassword: 'new-one-1', confirmPassword: 'new-one-2' }).confirmPassword);
  assert.deepEqual(validateOwnPasswordChange({ currentPassword: 'old-one', newPassword: 'new-one-1', confirmPassword: 'new-one-1' }), {});
});
