/*
 * The installed app's icon for a school (pwaManifest.js → schoolIcons), without a database: its App
 * icon, else its favicon when browsers can install with it, else EduTrack's (null here).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIN_INSTALL_ICON, schoolIcons } from '../src/features/school-branding/pwaManifest.js';

const asset = (id, width, height, extension = 'png') => ({ id, sha256: `${id}sha`, extension, width, height });

test('the App icon (the mobile app icon) comes first', () => {
  assert.deepEqual(schoolIcons({ appIcon: asset('app', 1024, 1024), favicon: asset('fav', 512, 512) }), [{ src: '/api/branding/assets/app/appsha.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' }]);
});

test('without an App icon, a square PNG favicon of 144 px or more', () => {
  assert.deepEqual(schoolIcons({ appIcon: null, favicon: asset('fav', 512, 512) }), [{ src: '/api/branding/assets/fav/favsha.png', sizes: '512x512', type: 'image/png', purpose: 'any' }]);
  assert.equal(schoolIcons({ favicon: asset('fav', MIN_INSTALL_ICON - 1, MIN_INSTALL_ICON - 1) }), null, 'too small to install');
  assert.equal(schoolIcons({ favicon: asset('fav', 512, 256) }), null, 'not square');
  assert.equal(schoolIcons({ favicon: { id: 'x', sha256: null, extension: 'png', width: 512, height: 512 } }), null, 'not published');
  assert.equal(schoolIcons(null), null);
});
