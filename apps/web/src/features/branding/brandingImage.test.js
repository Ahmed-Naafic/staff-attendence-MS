import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dataUrlBytes, fitWithin, pickedFileProblem } from './brandingImage.js';
import { validImagePath } from './brandingRules.js';

test('pickedFileProblem accepts PNG, JPEG and WebP up to 5 MB', () => {
  assert.equal(pickedFileProblem({ type: 'image/png', size: 1000 }), null);
  assert.equal(pickedFileProblem({ type: 'image/webp', size: 5 * 1024 * 1024 }), null);
  assert.match(pickedFileProblem({ type: 'image/svg+xml', size: 10 }), /PNG, JPEG or WebP/);
  assert.match(pickedFileProblem({ type: 'image/png', size: 5 * 1024 * 1024 + 1 }), /too large/);
  assert.match(pickedFileProblem(null), /Choose an image/);
});

test('dataUrlBytes counts the decoded image bytes', () => {
  const bytes = Buffer.from('hello world!!');
  assert.equal(dataUrlBytes(`data:image/png;base64,${bytes.toString('base64')}`), bytes.length);
  assert.equal(dataUrlBytes(`data:image/png;base64,${Buffer.from('ab').toString('base64')}`), 2);
});

test('fitWithin keeps the shape and never enlarges', () => {
  assert.deepEqual(fitWithin(1000, 500, 320), { width: 320, height: 160 });
  assert.deepEqual(fitWithin(100, 50, 320), { width: 100, height: 50 });
  assert.deepEqual(fitWithin(10, 4000, 320), { width: 1, height: 320 });
});

test('validImagePath accepts only branding image paths', () => {
  assert.equal(validImagePath('/branding/logo?v=abc123'), '/branding/logo?v=abc123');
  assert.equal(validImagePath('/branding/favicon'), '/branding/favicon');
  assert.equal(validImagePath('https://evil.example/x.png'), null);
  assert.equal(validImagePath('/branding/logo?v=1&x=2'), null);
  assert.equal(validImagePath(null), null);
});
