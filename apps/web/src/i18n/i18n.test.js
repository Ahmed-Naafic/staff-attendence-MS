import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import ar from './ar.js';
import so from './so.js';
import { dirOf, hasTranslation, LANGUAGES, pick, translate } from './index.js';

describe('languages', () => {
  test('three languages; Arabic is right to left, Somali and English left to right', () => {
    assert.deepEqual(LANGUAGES.map((l) => l.code), ['en', 'so', 'ar']);
    assert.equal(dirOf('ar'), 'rtl');
    assert.equal(dirOf('so'), 'ltr');
    assert.equal(dirOf('en'), 'ltr');
  });

  test('English is the key; a missing translation shows English, filled', () => {
    assert.equal(translate('Save changes', null, 'en'), 'Save changes');
    assert.equal(translate('A text no dictionary has {n}', { n: 3 }, 'ar'), 'A text no dictionary has 3');
    assert.equal(translate('', null, 'so'), '');
  });

  test('translations exist for the core screens', () => {
    for (const key of ['Sign in', 'Password', 'Dashboard', 'Students', 'Save', 'Cancel', 'Language']) {
      assert.ok(hasTranslation(key, 'so'), `so: ${key}`);
      assert.ok(hasTranslation(key, 'ar'), `ar: ${key}`);
    }
    assert.equal(translate('Sign in', null, 'ar'), ar['Sign in']);
    assert.equal(translate('Sign in', null, 'so'), so['Sign in']);
  });

  test('templates translate messages with values, also from the API', () => {
    const key = Object.keys(ar).find((k) => k === 'At most {max} characters.');
    assert.ok(key, 'the dictionary has the template');
    assert.equal(translate('At most 120 characters.', null, 'ar'), ar[key].replace('{max}', '120'));
    assert.equal(translate('{count} students', { count: 5 }, 'so'), (so['{count} students'] ?? '{count} students').replace('{count}', '5'));
  });

  test('every translation keeps the placeholders of its key', () => {
    for (const [name, dict] of [['so', so], ['ar', ar]]) {
      for (const [key, value] of Object.entries(dict)) {
        const want = (key.match(/\{\w+\}/g) ?? []).sort().join();
        const got = (value.match(/\{\w+\}/g) ?? []).sort().join();
        assert.equal(got, want, `${name}: "${key}" → "${value}"`);
      }
    }
  });

  test('school identity: the reader\'s language, English when missing', () => {
    const names = { en: 'Al-Noor Academy', ar: 'أكاديمية النور', so: '' };
    assert.equal(pick(names, 'ar'), 'أكاديمية النور');
    assert.equal(pick(names, 'so'), 'Al-Noor Academy');
    assert.equal(pick(null, 'so'), '');
  });
});
