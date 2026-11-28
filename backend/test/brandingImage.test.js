/*
 * Platform logo and favicon validation (brandingInput.js). Pure: no database, no server.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { decodeBrandingImage, readBrandingImage, sniffImageType } from '../src/features/platform-settings/brandingInput.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a464946', 'hex');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
const url = (type, bytes) => `data:${type};base64,${bytes.toString('base64')}`;

describe('sniffImageType', () => {
  test('detects PNG, JPEG and WebP from their bytes', () => {
    assert.equal(sniffImageType(PNG), 'image/png');
    assert.equal(sniffImageType(JPEG), 'image/jpeg');
    assert.equal(sniffImageType(WEBP), 'image/webp');
    assert.equal(sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  });
});

describe('decodeBrandingImage', () => {
  test('accepts PNG, JPEG and WebP logos and returns the detected type', () => {
    for (const [type, bytes] of [['image/png', PNG], ['image/jpeg', JPEG], ['image/webp', WEBP]]) {
      const image = decodeBrandingImage('logo', url(type, bytes));
      assert.equal(image.problem, undefined);
      assert.equal(image.type, type);
      assert.deepEqual(image.bytes, bytes);
    }
  });

  test('accepts only PNG favicons', () => {
    assert.equal(decodeBrandingImage('favicon', url('image/png', PNG)).problem, undefined);
    assert.match(decodeBrandingImage('favicon', url('image/jpeg', JPEG)).problem, /must be a PNG image/);
  });

  test('refuses SVG, mismatched types, non-data URLs and non-strings', () => {
    assert.match(decodeBrandingImage('logo', url('image/svg+xml', Buffer.from('<svg/>'))).problem, /must be a/);
    assert.match(decodeBrandingImage('logo', url('image/png', JPEG)).problem, /must be a/);
    assert.match(decodeBrandingImage('logo', 'https://example.com/logo.png').problem, /must be a/);
    assert.match(decodeBrandingImage('logo', 42).problem, /must be an image/);
  });

  test('refuses images over the size limit', () => {
    const big = Buffer.concat([PNG, Buffer.alloc(301 * 1024)]);
    assert.match(decodeBrandingImage('logo', url('image/png', big)).problem, /too large \(at most 300 KB\)/);
    const bigIcon = Buffer.concat([PNG, Buffer.alloc(46 * 1024)]);
    assert.match(decodeBrandingImage('favicon', url('image/png', bigIcon)).problem, /too large \(at most 45 KB\)/);
  });
});

describe('readBrandingImage', () => {
  test('returns the data URL for a valid body', () => {
    const image = url('image/png', PNG);
    assert.equal(readBrandingImage('logo', { image }), image);
  });

  test('refuses unknown fields and invalid images with a field detail', () => {
    assert.throws(() => readBrandingImage('logo', { image: url('image/png', PNG), extra: 1 }), /Unknown fields: extra/);
    assert.throws(
      () => readBrandingImage('logo', { image: 'nope' }),
      (error) => error.status === 400 && typeof error.details?.image === 'string',
    );
  });
});
