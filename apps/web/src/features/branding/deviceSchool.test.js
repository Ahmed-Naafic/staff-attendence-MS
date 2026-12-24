// The installed app's school on this device (deviceSchool.js). Run with `npm test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseSchool, readDeviceSchool, saveDeviceSchool } from './deviceSchool.js';

const school = (id) => ({ id, version: 1, identity: { displayName: { en: id } } });

test('the address’s school first; signed in, the account’s; signed out in the installed app, the device’s', () => {
  const device = { token: 't', branding: school('device') };
  assert.deepEqual(chooseSchool({ host: school('host'), account: undefined, device, standalone: true }), { school: school('host'), source: 'host' });
  assert.deepEqual(chooseSchool({ host: null, account: school('acct'), device, standalone: true }), { school: school('acct'), source: 'account' });
  assert.deepEqual(chooseSchool({ host: null, account: null, device, standalone: true }), { school: null, source: null }, 'Super Admin: platform');
  assert.deepEqual(chooseSchool({ host: null, account: undefined, device, standalone: true }), { school: school('device'), source: 'device' });
  assert.deepEqual(chooseSchool({ host: null, account: undefined, device, standalone: false }), { school: null, source: null }, 'a browser tab keeps Kormeer platform’s landing page');
  assert.deepEqual(chooseSchool({ host: null, account: undefined, device: null, standalone: true }), { school: null, source: null });
});

test('stored safely: unreadable or incomplete values are ignored; removed with null', () => {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  assert.equal(readDeviceSchool(storage), null);
  saveDeviceSchool({ token: 'abc', branding: school('s') }, storage);
  assert.equal(readDeviceSchool(storage).token, 'abc');
  map.set('edutrack-device-school', '{not json');
  assert.equal(readDeviceSchool(storage), null);
  map.set('edutrack-device-school', JSON.stringify({ token: 5 }));
  assert.equal(readDeviceSchool(storage), null);
  saveDeviceSchool(null, storage);
  assert.equal(map.size, 0);
  assert.equal(readDeviceSchool({ getItem: () => { throw new Error('blocked'); } }), null);
});
