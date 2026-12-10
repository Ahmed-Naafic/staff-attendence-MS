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

test('device school tokens: only the server’s signature, for a year; never a chosen or altered id', async () => {
  const { deviceToken, verifyDeviceToken } = await import('../src/features/school-branding/deviceSchool.js');
  const id = '11111111-2222-3333-4444-555555555555';
  const other = '99999999-2222-3333-4444-555555555555';
  const now = Date.now();
  const token = deviceToken(id, now);
  assert.equal(verifyDeviceToken(token, now), id);
  assert.equal(verifyDeviceToken(token.replace(id, other), now), null, 'another school id with the same signature');
  assert.equal(verifyDeviceToken(`${id}.${now.toString(36)}.forged`, now), null);
  assert.equal(verifyDeviceToken(id, now), null, 'a bare school id');
  assert.equal(verifyDeviceToken(token, now + 366 * 24 * 3600 * 1000), null, 'over a year old');
  assert.equal(verifyDeviceToken(deviceToken(id, now + 3600_000), now), null, 'issued in the future');
  assert.equal(verifyDeviceToken(null, now), null);
});
