import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';
import { schoolIdOf } from '../auth/accountSchool.js';
import { brandingOfSchool } from './branding.service.js';

/*
 * The installed app's school, for a device used at the central address (docs/pwa.md → Installed app
 * at the central address). After a school account signs in inside the installed app, the server gives
 * the device a token naming that school, signed by the server. Signed out, the app shows that school's
 * sign-in page and asks for its manifest with the token, so the installed app keeps the school's name
 * and icon instead of falling back to EduTrack's.
 *
 * The token carries only a school id and when it was issued; it is accepted only when the server's own
 * signature matches (never an id a client chose), and it opens nothing but that school's public display
 * branding: names, logos, colours. Signing in still decides the account, its role and its school.
 */

const MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
let cachedKey = null;

/** The signing key: DEVICE_SCHOOL_SECRET, else one derived (HKDF) from the server's database URL. */
function key() {
  if (cachedKey) return cachedKey;
  const secret = env.deviceSchoolSecret || env.databaseUrl;
  if (!secret) throw new Error('No secret to sign device school tokens.');
  cachedKey = Buffer.from(hkdfSync('sha256', secret, 'edutrack', 'device-school-token-v1', 32));
  return cachedKey;
}

const sign = (payload) => createHmac('sha256', key()).update(`device-school:${payload}`).digest('base64url');

/** A token naming a school: "<schoolId>.<issued base36>.<signature>". */
export function deviceToken(schoolId, now = Date.now()) {
  const payload = `${schoolId}.${now.toString(36)}`;
  return `${payload}.${sign(payload)}`;
}

/** The school a token names when its signature is the server's and it is under a year old; else null. */
export function verifyDeviceToken(token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 200) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [schoolId, issued, signature] = parts;
  if (!/^[0-9a-f-]{36}$/i.test(schoolId) || !/^[0-9a-z]{1,12}$/.test(issued)) return null;
  const expected = Buffer.from(sign(`${schoolId}.${issued}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const at = parseInt(issued, 36);
  if (!Number.isFinite(at) || at > now + 60_000 || now - at > MAX_AGE_MS) return null;
  return schoolId;
}

/** GET /api/pwa/device-token (signed in): a token for the account's school, or null (Super Admin, no school). */
export async function serveDeviceToken(req, res) {
  const schoolId = await schoolIdOf(req.user);
  res.json({ token: schoolId ? deviceToken(schoolId) : null });
}

/** GET /api/pwa/device-branding?device=<token> (public): that school's public display branding, or null. */
export async function serveDeviceBranding(req, res) {
  const schoolId = verifyDeviceToken(typeof req.query.device === 'string' ? req.query.device : null);
  res.json({ school: schoolId ? await brandingOfSchool(schoolId) : null });
}

