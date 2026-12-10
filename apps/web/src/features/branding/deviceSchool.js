/*
 * The installed app's school on this device (docs/pwa.md → Installed app at the central address): kept
 * after a school account signs in inside the installed app, so that signed out the app shows that
 * school's sign-in page and keeps its name and icon. Stored: the server-signed token and the school's
 * public display branding (names, logo and colour links) — nothing private, and it grants no access.
 */

export const DEVICE_SCHOOL_KEY = 'edutrack-device-school';

/** { token, branding } or null. */
export function readDeviceSchool(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(DEVICE_SCHOOL_KEY) ?? 'null');
    return value && typeof value.token === 'string' && value.branding && typeof value.branding === 'object' ? value : null;
  } catch {
    return null;
  }
}

export function saveDeviceSchool(value, storage = globalThis.localStorage) {
  try {
    if (value) storage?.setItem(DEVICE_SCHOOL_KEY, JSON.stringify(value));
    else storage?.removeItem(DEVICE_SCHOOL_KEY);
  } catch {
    // Without storage the installed app simply shows EduTrack's pages when signed out.
  }
}

/**
 * Which school a page shows: the address's school, else (signed in) the account's, else (signed out in
 * the installed app) the device's → { school, source: 'host' | 'account' | 'device' | null }.
 * account: undefined when signed out, null for an account without school branding.
 */
export function chooseSchool({ host, account, device, standalone }) {
  if (account !== undefined) return { school: account, source: account ? 'account' : null };
  if (host) return { school: host, source: 'host' };
  if (standalone && device?.branding) return { school: device.branding, source: 'device' };
  return { school: null, source: null };
}
