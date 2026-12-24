// The sidebar's name (sidebarName.js). Run with `npm test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sidebarName } from './sidebarName.js';

test('a long display name gives way to the short name; a short one stays', () => {
  assert.equal(sidebarName('Hilaal International Primary and Secondary School', 'Hilaal School'), 'Hilaal School');
  assert.equal(sidebarName('Hilaal Academy', 'Hilaal'), 'Hilaal Academy');
  assert.equal(sidebarName('Hilaal International Primary and Secondary School', ''), 'Hilaal International Primary and Secondary School', 'no short name: the full name');
  assert.equal(sidebarName('Kormeer platform', 'Kormeer platform'), 'Kormeer platform');
});
