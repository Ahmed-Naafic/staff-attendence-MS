import assert from 'node:assert/strict';
import { test } from 'node:test';
import { navigationByRole } from '../../app/config/navigation.js';
import { flattenLinks, searchLinks, SEARCH_FROM } from './navSearch.js';

test('find a page: every link once, pages in a menu carry the menu name', () => {
  const links = flattenLinks(navigationByRole.OWNER);
  assert.equal(new Set(links.map((l) => l.to)).size, links.length);
  assert.equal(links.find((l) => l.to === '/fees').group, 'Fees');
  assert.equal(links.find((l) => l.to === '/dashboard').group, undefined);
});

test('find a page: matches the page or its menu, every word, any case and accents', () => {
  const links = flattenLinks(navigationByRole.MANAGER);
  const to = (q) => searchLinks(links, q).map((l) => l.to);
  assert.deepEqual(to('  '), []);
  assert.ok(to('PAYMENTS').includes('/fees/payments'));
  assert.deepEqual(to('fees overview'), ['/fees'], 'the menu name tells the two Overviews apart');
  assert.ok(to('examinations').includes('/examinations/rooms'), 'a menu name finds all its pages');
  assert.ok(to('tímetable').includes('/timetable'), 'accents are ignored');
  assert.deepEqual(to('no such page'), []);
});

test('find a page: shown for the long School Owner and Manager menus only', () => {
  assert.ok(flattenLinks(navigationByRole.OWNER).length >= SEARCH_FROM);
  assert.ok(flattenLinks(navigationByRole.MANAGER).length >= SEARCH_FROM);
  assert.ok(flattenLinks(navigationByRole.ACCOUNTANT).length < SEARCH_FROM);
  assert.ok(flattenLinks(navigationByRole.SUPER_ADMIN).length < SEARCH_FROM);
});
