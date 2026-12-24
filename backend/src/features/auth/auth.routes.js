import { Router } from 'express';
import { badRequest, conflict, forbidden, HttpError, unauthorized } from '../../common/httpError.js';
import { isUuid, jsonBody, requiredString } from '../../common/validate.js';
import { getPrisma } from '../../config/prisma.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { clientIp, recordAuditEvent } from '../audit-logs/auditService.js';
import { readDeviceInfo, registerForSignIn } from '../devices/devices.service.js';
import { brandingOfSchool } from '../school-branding/branding.service.js';
import { centralOrigin, homeOriginOf, resolveHost } from '../school-branding/domains.service.js';
import { requestHost } from '../school-branding/pwaManifest.js';
import { schoolIdOf } from './accountSchool.js';
import { sessionLifetime } from './authPolicy.js';
import { createHandoff, useHandoff } from './handoff.service.js';
import { hashPassword, passwordProblem, verifyAgainstDummy, verifyPassword } from './password.js';
import { isValidPhone, phoneKey } from '../schools/schoolInput.js';
import { assertNotLimited, clearFailures, recordFailure } from './rateLimit.js';
import {
  clearSessionCookie,
  createSession,
  deleteExpiredSessions,
  deleteSession,
  readSessionToken,
  setSessionCookie,
} from './sessions.js';

export const authRouter = Router();

// feeAccess: a STAFF member the School Owner gave Fee Management access (the Accountant web workspace).
const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  role: user.role,
  mustChangePassword: user.mustChangePassword === true,
  theme: user.theme === 'DARK' ? 'dark' : 'light',
  language: user.language ? user.language.toLowerCase() : null,
  ...(user.role === 'STAFF' && { feeAccess: user.feeAccess === true }),
});
const WEB_APP = { type: 'system', name: 'Kormeer platform web app' };
const MOBILE_APP = { type: 'system', name: 'Kormeer platform mobile app' };
// Roles of the mobile app (docs/architecture.md → Applications).
// Staff (Teacher workspace, and Accountant with Fee Management access), Managers and Accountants.
const MOBILE_ROLES = ['STAFF', 'MANAGER', 'ACCOUNTANT'];
// Sign-in events of school owners, Managers and staff are linked to their school (for the audit log's
// school filter): schoolIdOf (accountSchool.js) reads it from the account.

export const LANGUAGE_CODES = ['so', 'ar', 'en'];

/**
 * What the apps need about the account's school besides the user: its published branding (null:
 * EduTrack's — always for the Super Admin) and the address its users work at (`homeOrigin`: the
 * school's custom domain, subdomain or the central app). Both come from the account, never the host.
 */
export async function accountContext(user) {
  if (user.role === 'SUPER_ADMIN') return { homeOrigin: centralOrigin(), branding: null };
  const schoolId = await schoolIdOf(user);
  const [homeOrigin, branding] = await Promise.all([homeOriginOf(schoolId), brandingOfSchool(schoolId)]);
  return { homeOrigin, branding };
}
// One message for every failure, so the response does not reveal which accounts exist.
const SIGN_IN_FAILED = 'The email, phone number or password is incorrect.';

/**
 * A sign-in identifier: an email (any account) or a phone number (STAFF only, compared by phoneKey).
 * { key, kind }: `key` is the normalized identifier, used for the limiter and the lookup.
 */
function readIdentifier(identifier) {
  if (identifier.includes('@')) return { key: identifier.toLowerCase(), kind: 'email' };
  if (isValidPhone(identifier)) return { key: phoneKey(identifier), kind: 'phone' };
  return { key: identifier, kind: 'none' };
}

// A teacher may work in several schools, each with its own staff account and the same phone.
const MAX_PHONE_ACCOUNTS = 5;

async function findAccounts({ key, kind }) {
  if (kind === 'email') {
    const user = await getPrisma().user.findUnique({ where: { email: key } });
    return user ? [user] : [];
  }
  if (kind === 'phone') return getPrisma().user.findMany({ where: { role: 'STAFF', phoneKey: key }, orderBy: { createdAt: 'asc' }, take: MAX_PHONE_ACCOUNTS });
  return [];
}

/**
 * The account a sign-in is for → { user, passwordOk }. `user` is also what a failure is recorded
 * against (null when unknown). A staff phone used in several schools: the accounts whose password
 * matches; more than one active → the school chosen (`schoolId`, only among those accounts), else the
 * school of the address signed in at, else 409 CHOOSE_SCHOOL with those schools' names. The schools are
 * shown only after a correct password, so the answer reveals nothing to someone without it.
 */
async function pickAccount(candidates, password, { schoolChoice, req }) {
  const matched = [];
  for (const account of candidates) if (account.passwordHash && (await verifyPassword(password, account.passwordHash))) matched.push(account);
  if (!candidates.length) await verifyAgainstDummy(password);
  if (!matched.length) return { user: candidates.length === 1 ? candidates[0] : null, passwordOk: false };
  const active = matched.filter((account) => account.status === 'ACTIVE');
  if (active.length <= 1) return { user: active[0] ?? matched[0], passwordOk: true };
  const withSchool = await Promise.all(active.map(async (account) => ({ account, schoolId: await schoolIdOf(account) })));
  const inSchool = (schoolId) => withSchool.filter((entry) => entry.schoolId === schoolId);
  if (schoolChoice && inSchool(schoolChoice).length === 1) return { user: inSchool(schoolChoice)[0].account, passwordOk: true };
  const host = schoolChoice ? null : await resolveHost(requestHost(req)).catch(() => null);
  if (host && inSchool(host.schoolId).length === 1) return { user: inSchool(host.schoolId)[0].account, passwordOk: true };
  const schools = await getPrisma().school.findMany({ where: { id: { in: withSchool.map((entry) => entry.schoolId).filter(Boolean) } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  throw new HttpError(409, 'CHOOSE_SCHOOL', 'You work in more than one school. Choose the school to sign in to.', { schools });
}

/**
 * POST /api/auth/login { identifier (email or staff phone) | email, password, schoolId? } → { user } and a
 * session cookie. A staff phone of several schools → 409 CHOOSE_SCHOOL { schools }; send `schoolId` again.
 */
authRouter.post('/login', async (req, res) => {
  const body = jsonBody(req);
  const identifier = requiredString(body, body.identifier === undefined ? 'email' : 'identifier', { max: 254 });
  if (body.client !== undefined && body.client !== 'mobile') throw badRequest('"client" must be "mobile" when given.');
  if (body.schoolId !== undefined && !isUuid(body.schoolId)) throw badRequest('"schoolId" must be a school id when given.');
  const mobile = body.client === 'mobile';
  const app = mobile ? MOBILE_APP : WEB_APP;
  const password = typeof body.password === 'string' && body.password.length <= 1024 ? body.password : '';
  if (!password) throw unauthorized(SIGN_IN_FAILED);
  const ip = clientIp(req);
  const signInId = readIdentifier(identifier);
  // `email` is the limiter key: the normalized email or phone.
  const email = signInId.key;
  assertNotLimited(email, ip);

  const { user, passwordOk } = await pickAccount(await findAccounts(signInId), password, { schoolChoice: body.schoolId ?? null, req });

  if (!user || !passwordOk || user.status !== 'ACTIVE') {
    recordFailure(email, ip);
    await recordAuditEvent({
      action: AUDIT_ACTIONS.SIGN_IN,
      result: 'FAILURE',
      // Linked to the account only when it exists; the typed email is never stored.
      actor: user ? publicUser(user) : null,
      target: app,
      schoolId: await schoolIdOf(user),
      description: !user
        ? 'Sign-in failed: no account matches the details given.'
        : !passwordOk
          ? 'Sign-in failed: the password was incorrect.'
          : 'Sign-in refused: the account is not active.',
      req,
    });
    throw unauthorized(SIGN_IN_FAILED);
  }

  clearFailures(email, ip);
  if (mobile && !MOBILE_ROLES.includes(user.role)) {
    await recordAuditEvent({
      action: AUDIT_ACTIONS.SIGN_IN,
      result: 'FAILURE',
      actor: publicUser(user),
      target: app,
      schoolId: await schoolIdOf(user),
      description: 'Sign-in refused: this account uses the web app, not the mobile app.',
      req,
    });
    throw forbidden('This account signs in on the Kormeer platform web app.');
  }
  await deleteExpiredSessions();
  // The lifetime in force at sign-in (Platform Settings → Authentication); it never changes afterwards.
  const { hours } = await sessionLifetime();
  // The phone of a mobile sign-in (docs/mobile/devices.md): its registration, a new one, or a refusal
  // (403 DEVICE_LIMIT) with a request for an administrator. Apps without device details (earlier
  // versions) sign in without a registration.
  const deviceInfo = mobile ? readDeviceInfo(body.device) : null;
  const registration = deviceInfo ? await registerForSignIn(user, deviceInfo, req) : null;
  const { token, expiresAt } = await createSession(user.id, { ipAddress: ip, userAgent: req.get('user-agent'), lifetimeHours: hours, deviceId: registration?.device.id ?? null });
  await getPrisma().user.update({ where: { id: user.id }, data: { lastSignInAt: new Date() } });
  await recordAuditEvent({
    action: AUDIT_ACTIONS.SIGN_IN,
    actor: publicUser(user),
    target: app,
    schoolId: await schoolIdOf(user),
    description: mobile ? 'Signed in to the Kormeer platform mobile app.' : 'Signed in to the Kormeer platform web app.',
    req,
  });

  // The mobile app gets the same session as a token, once, to keep in secure storage (no cookie).
  if (mobile) {
    const device = registration ? { id: registration.device.id, ...(registration.secret && { secret: registration.secret }) } : null;
    return res.json({ user: publicUser(user), token, expiresAt: expiresAt.toISOString(), device, context: await accountContext(user) });
  }
  setSessionCookie(res, token, expiresAt);
  res.json({ user: publicUser(user), context: await accountContext(user) });
});

/**
 * GET /api/auth/session → { user } for a valid session, { user: null } otherwise. Not an error
 * when signed out: it is how the web app finds out whether to show the sign-in page.
 */
authRouter.get('/session', async (req, res) => {
  const session = await requireAuth.lookup(req);
  res.json({ user: session ? publicUser(session.user) : null, context: session ? await accountContext(session.user) : null });
});

/**
 * POST /api/auth/handoff { target } (signed in) → { url, expiresAt }: moves the user to another EduTrack
 * address of their own school (or the central app) with a one-time code (handoff.service.js). The
 * session on this host ends: the user continues on the target host.
 */
authRouter.post('/handoff', requireAuth, async (req, res) => {
  const body = jsonBody(req);
  const unknown = Object.keys(body).filter((key) => key !== 'target');
  if (unknown.length) throw badRequest(`Unknown field: ${unknown[0]}.`);
  const handoff = await createHandoff(req.user, body.target);
  await deleteSession(readSessionToken(req));
  clearSessionCookie(res);
  res.json(handoff);
});

/**
 * POST /api/auth/handoff/exchange { code } (no session) → { user, context } and a session cookie for this
 * host. Only from the exact origin the code was made for (the browser's Origin header).
 */
authRouter.post('/handoff/exchange', async (req, res) => {
  const body = jsonBody(req);
  const unknown = Object.keys(body).filter((key) => key !== 'code');
  if (unknown.length) throw badRequest(`Unknown field: ${unknown[0]}.`);
  const ip = clientIp(req);
  assertNotLimited('handoff', ip);
  let user;
  try {
    user = await useHandoff(body.code, req.get('origin') ?? '');
  } catch (error) {
    recordFailure('handoff', ip);
    throw error;
  }
  const { hours } = await sessionLifetime();
  const { token, expiresAt } = await createSession(user.id, { ipAddress: ip, userAgent: req.get('user-agent'), lifetimeHours: hours });
  await recordAuditEvent({ action: AUDIT_ACTIONS.SIGN_IN, actor: publicUser(user), target: WEB_APP, schoolId: await schoolIdOf(user), description: `Signed in to the Kormeer platform web app at ${req.get('origin')} (moved from another Kormeer platform address).`, req });
  setSessionCookie(res, token, expiresAt);
  res.json({ user: publicUser(user), context: await accountContext(user) });
});

/** POST /api/auth/logout → ends the session, cookie or bearer token (idempotent). */
authRouter.post('/logout', async (req, res) => {
  const token = readSessionToken(req);
  const session = await requireAuth.lookup(req);
  await deleteSession(token);
  clearSessionCookie(res);
  if (session) {
    await recordAuditEvent({
      action: AUDIT_ACTIONS.SIGN_OUT,
      actor: publicUser(session.user),
      target: WEB_APP,
      schoolId: await schoolIdOf(session.user),
      description: 'Signed out of the Kormeer platform web app.',
      req,
    });
  }
  res.status(204).end();
});

/**
 * POST /api/auth/password { currentPassword, newPassword } → { user }. Only for an account that
 * must change its password (a Manager's temporary password, at first sign-in or after a reset): it
 * is not a general password change. Wrong current passwords count towards the sign-in limiter.
 * The new hash, clearing the flag, ending the account's other sessions and the PASSWORD_CHANGED
 * security event are written in one transaction. Passwords are never logged or recorded.
 */
/**
 * PUT /api/auth/preferences { theme?: 'light' | 'dark', language?: 'so' | 'ar' | 'en' } → { user }. The account's theme, shared by the
 * web and mobile apps: each app applies the stored theme when it reads the session.
 */
authRouter.put('/preferences', requireAuth, async (req, res) => {
  const body = jsonBody(req);
  const unknown = Object.keys(body).filter((key) => key !== 'theme' && key !== 'language');
  if (unknown.length) throw badRequest(`Unknown field: ${unknown[0]}.`);
  if (body.theme === undefined && body.language === undefined) throw badRequest('Send "theme" or "language".');
  if (body.theme !== undefined && body.theme !== 'light' && body.theme !== 'dark') throw badRequest('"theme" must be "light" or "dark".');
  if (body.language !== undefined && !LANGUAGE_CODES.includes(body.language)) throw badRequest('"language" must be "so", "ar" or "en".');
  const data = {};
  if (body.theme !== undefined) data.theme = body.theme === 'dark' ? 'DARK' : 'LIGHT';
  if (body.language !== undefined) data.language = body.language.toUpperCase();
  const user = await getPrisma().user.update({ where: { id: req.user.id }, data });
  res.json({ user: publicUser(user) });
});

/**
 * POST /api/auth/verify-password { password } → 204 when it is the signed-in account's password.
 * The mobile app's lock asks for it after three failed PIN or fingerprint attempts (the app lock is
 * a convenience on the phone; this keeps the account password as the real check). Failures count
 * towards the same limiter as sign-in (429 when limited) and answer 422 WRONG_PASSWORD (not 401:
 * the session itself is still valid).
 */
authRouter.post('/verify-password', requireAuth, async (req, res) => {
  const body = jsonBody(req);
  const unknown = Object.keys(body).filter((key) => key !== 'password');
  if (unknown.length) throw badRequest(`Unknown field: ${unknown[0]}.`);
  if (typeof body.password !== 'string' || !body.password || body.password.length > 1024) throw badRequest('Enter your password.', { password: 'Enter your password.' });
  const limiterKey = `unlock:${req.user.id}`;
  const ip = clientIp(req);
  assertNotLimited(limiterKey, ip);
  const account = await getPrisma().user.findUnique({ where: { id: req.user.id }, select: { passwordHash: true } });
  if (!account?.passwordHash || !(await verifyPassword(body.password, account.passwordHash))) {
    recordFailure(limiterKey, ip);
    throw new HttpError(422, 'WRONG_PASSWORD', 'That is not your password.');
  }
  clearFailures(limiterKey, ip);
  res.status(204).end();
});

authRouter.post('/password', requireAuth.allowingPasswordChange, async (req, res) => {
  if (!req.user.mustChangePassword) throw forbidden('Your password cannot be changed here.');
  const body = jsonBody(req);
  const unknown = Object.keys(body).filter((key) => key !== 'currentPassword' && key !== 'newPassword');
  if (unknown.length) throw badRequest(`Unknown fields: ${unknown.join(', ')}.`);
  const { currentPassword, newPassword } = body;
  const limiterKey = `password-change:${req.user.id}`;
  const ip = clientIp(req);
  assertNotLimited(limiterKey, ip);

  const errors = {};
  if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 1024) errors.currentPassword = 'Enter your temporary password.';
  const problem = passwordProblem(newPassword);
  if (problem) errors.newPassword = problem;
  else if (newPassword === currentPassword) errors.newPassword = 'Choose a password different from the temporary one.';
  if (Object.keys(errors).length) throw badRequest('Check the highlighted fields.', errors);

  const account = await getPrisma().user.findUnique({ where: { id: req.user.id }, select: { passwordHash: true } });
  if (!account?.passwordHash || !(await verifyPassword(currentPassword, account.passwordHash))) {
    recordFailure(limiterKey, ip);
    throw badRequest('Check the highlighted fields.', { currentPassword: 'The temporary password is incorrect.' });
  }
  clearFailures(limiterKey, ip);

  const passwordHash = await hashPassword(newPassword);
  const schoolId = await schoolIdOf(req.user);
  await getPrisma().$transaction(async (tx) => {
    // Conditional: two simultaneous changes cannot both succeed, and a reset in between is not lost.
    const { count } = await tx.user.updateMany({
      where: { id: req.user.id, status: 'ACTIVE', mustChangePassword: true, passwordHash: account.passwordHash },
      data: { passwordHash, mustChangePassword: false },
    });
    if (count === 0) throw conflict('INVALID_STATUS', 'Your password was changed in the meantime. Sign in again.');
    await tx.session.deleteMany({ where: { userId: req.user.id, id: { not: req.sessionId } } });
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      actor: publicUser(req.user),
      target: { type: 'user', id: req.user.id, name: req.user.name },
      schoolId,
      description: 'Temporary password replaced by the account holder.',
      req,
    });
  });
  res.json({ user: { ...publicUser(req.user), mustChangePassword: false } });
});

/**
 * GET /api/auth/profile → { profile }: the signed-in account's own details for its Profile page
 * (name, role, email, phone, Staff ID, job title, school, branch, last sign-in). Read only: an
 * administrator changes these (School Owner, Super Admin). Never the password or other accounts.
 */
authRouter.get('/profile', requireAuth, async (req, res) => {
  const account = await getPrisma().user.findUnique({
    where: { id: req.user.id },
    select: {
      name: true, email: true, phone: true, role: true, staffId: true, jobTitle: true, lastSignInAt: true, createdAt: true,
      branch: { select: { name: true, code: true, school: { select: { name: true } } } },
      ownedSchool: { select: { name: true } },
    },
  });
  res.json({
    profile: {
      name: account.name,
      role: account.role,
      email: account.email ?? null,
      phone: account.phone ?? null,
      staffId: account.staffId ?? null,
      jobTitle: account.jobTitle ?? null,
      school: account.ownedSchool?.name ?? account.branch?.school?.name ?? null,
      branch: account.branch ? { name: account.branch.name, code: account.branch.code } : null,
      lastSignInAt: account.lastSignInAt?.toISOString() ?? null,
      createdAt: account.createdAt.toISOString(),
    },
  });
});

/**
 * POST /api/auth/password/change { currentPassword, newPassword } (signed in, any role): the account
 * holder changes their own password from the Profile page. The current password is required and
 * failures are rate-limited; on success the account's other sessions end (this one stays) and
 * PASSWORD_CHANGED is audited. A temporary password is replaced through POST /password instead.
 */
authRouter.post('/password/change', requireAuth, async (req, res) => {
  const body = jsonBody(req);
  const unknown = Object.keys(body).filter((key) => key !== 'currentPassword' && key !== 'newPassword');
  if (unknown.length) throw badRequest(`Unknown fields: ${unknown.join(', ')}.`);
  const { currentPassword, newPassword } = body;
  const limiterKey = `password-change:${req.user.id}`;
  const ip = clientIp(req);
  assertNotLimited(limiterKey, ip);

  const errors = {};
  if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 1024) errors.currentPassword = 'Enter your current password.';
  const problem = passwordProblem(newPassword);
  if (problem) errors.newPassword = problem;
  else if (newPassword === currentPassword) errors.newPassword = 'Choose a password different from your current one.';
  if (Object.keys(errors).length) throw badRequest('Check the highlighted fields.', errors);

  const account = await getPrisma().user.findUnique({ where: { id: req.user.id }, select: { passwordHash: true } });
  if (!account?.passwordHash || !(await verifyPassword(currentPassword, account.passwordHash))) {
    recordFailure(limiterKey, ip);
    throw badRequest('Check the highlighted fields.', { currentPassword: 'The current password is incorrect.' });
  }
  clearFailures(limiterKey, ip);

  const passwordHash = await hashPassword(newPassword);
  const schoolId = await schoolIdOf(req.user);
  await getPrisma().$transaction(async (tx) => {
    // Conditional: a change or reset made meanwhile is not overwritten.
    const { count } = await tx.user.updateMany({
      where: { id: req.user.id, status: 'ACTIVE', passwordHash: account.passwordHash },
      data: { passwordHash },
    });
    if (count === 0) throw conflict('INVALID_STATUS', 'Your password was changed in the meantime. Sign in again.');
    await tx.session.deleteMany({ where: { userId: req.user.id, id: { not: req.sessionId } } });
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      actor: publicUser(req.user),
      target: { type: 'user', id: req.user.id, name: req.user.name },
      schoolId,
      description: 'Password changed by the account holder (Profile).',
      req,
    });
  });
  res.status(204).end();
});
