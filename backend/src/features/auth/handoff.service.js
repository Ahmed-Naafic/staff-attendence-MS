import { createHash, randomBytes } from 'node:crypto';
import { badRequest, HttpError } from '../../common/httpError.js';
import { getPrisma } from '../../config/prisma.js';
import { centralOrigin, originsOfSchool } from '../school-branding/domains.service.js';
import { schoolIdOf } from './accountSchool.js';

/*
 * One-time sign-in hand-off between EduTrack hosts (docs/branding/domains.md → Central sign-in).
 * Session cookies belong to one host, so moving a signed-in user from the central web app to their
 * school's domain (or back) goes through a code:
 *
 *   1. On the current host: POST /api/auth/handoff { target } (signed in) → { url }. The target must be
 *      the central app or one of the user's own school's origins. The current session ends.
 *   2. The browser opens https://<target>/auth/continue#code=… (a fragment: never sent to servers,
 *      never in Referer headers or access logs).
 *   3. That page: POST /api/auth/handoff/exchange { code } → a new session cookie for that host.
 *
 * The code is 256 random bits; only its SHA-256 is stored; it lasts 60 seconds, is used once (an
 * atomic update), and is valid only from the exact origin it was made for. No password or session
 * token ever travels in a URL.
 */

export const HANDOFF_SECONDS = 60;
const hash = (code) => createHash('sha256').update(code).digest('hex');
const invalid = () => new HttpError(401, 'HANDOFF_INVALID', 'This sign-in link has expired or was already used. Sign in again.');

/** The origins this account may be handed to. */
export async function allowedTargets(user) {
  if (user.role === 'SUPER_ADMIN') return [centralOrigin()];
  return originsOfSchool(await schoolIdOf(user));
}

/** Creates a hand-off to `target` (an exact origin) → { url, expiresAt }. */
export async function createHandoff(user, target) {
  if (typeof target !== 'string' || !(await allowedTargets(user)).includes(target)) throw badRequest('You cannot be moved to that address.', { target: 'Not one of your school\'s addresses.' });
  const code = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + HANDOFF_SECONDS * 1000);
  const prisma = getPrisma();
  await prisma.loginHandoff.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 3600_000) } } });
  await prisma.loginHandoff.create({ data: { codeHash: hash(code), userId: user.id, targetOrigin: target, expiresAt } });
  return { url: `${target}/auth/continue#code=${code}`, expiresAt: expiresAt.toISOString() };
}

/**
 * Uses a hand-off code from the page at `origin` → the active user it was made for. Throws 401
 * HANDOFF_INVALID when the code is unknown, expired, already used, or made for another origin.
 */
export async function useHandoff(code, origin) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) throw invalid();
  const prisma = getPrisma();
  const row = await prisma.loginHandoff.findUnique({ where: { codeHash: hash(code) } });
  if (!row || row.targetOrigin !== origin) throw invalid();
  // Used at most once: only the request that flips usedAt from null wins.
  const { count } = await prisma.loginHandoff.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
  if (count !== 1) throw invalid();
  const user = await prisma.user.findUnique({ where: { id: row.userId } });
  if (!user || user.status !== 'ACTIVE') throw invalid();
  return user;
}
