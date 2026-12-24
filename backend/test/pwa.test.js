/*
 * Installable web app (docs/pwa.md): the manifest of each address (central, unknown, a school's own
 * address with ACTIVE or DISABLED branding; the address comes from the request's Referer/Host, never
 * a query parameter), and Web Push — subscriptions per signed-in session (register, replace, move to
 * another account, remove, sign-out, expired session), delivery through the existing queue (generic
 * text, opaque link, 201 → accepted, 410 → subscription removed, 429 → retried), school isolation,
 * Super Admin platform alerts, and the Staff app's Expo push unchanged. The push services are replaced
 * by test functions: these are not real-browser tests. Runs on the Neon dev branch; everything it
 * creates is removed.
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import webpush from 'web-push';
import app from '../src/app.js';
import { getPrisma } from '../src/config/prisma.js';
import { hashPassword } from '../src/features/auth/password.js';
import { resetLimiter } from '../src/features/auth/rateLimit.js';
import { createNotifications } from '../src/features/notifications/notify.js';
import { notifySuperAdmins } from '../src/features/notifications/platformAlerts.js';
import { sendPendingPush } from '../src/features/notifications/push.js';
import { webPushPayload } from '../src/features/notifications/webPush.js';

if (process.env.EDUTRACK_DB_BRANCH !== 'dev') throw new Error('PWA tests only run against the Neon dev branch (npm test).');

const prisma = getPrisma();
const tag = randomBytes(3).toString('hex').toUpperCase();
const lower = tag.toLowerCase();
const ORIGIN = 'http://localhost:5173';
const phone = `+93${String(parseInt(randomBytes(3).toString('hex'), 16)).padStart(8, '0')}1`;
const savedEnv = { pub: process.env.WEB_PUSH_VAPID_PUBLIC_KEY, priv: process.env.WEB_PUSH_VAPID_PRIVATE_KEY, subject: process.env.WEB_PUSH_SUBJECT };
const people = {};
const schools = {};
const cookies = {};
const createdSchoolIds = [];
let server;
let base;
let branchA;

async function call(path, { method = 'GET', body, cookie, auth, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(cookie && { cookie }), ...(auth && { authorization: `Bearer ${auth}` }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed, headers: response.headers };
}
async function webSignIn(person) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email: person.email, password: person.password }) });
  assert.equal(res.status, 200, `${person.email} sign-in`);
  return res.headers.get('set-cookie').split(';')[0];
}
const subscription = (name) => ({ endpoint: `https://push.example.test/${lower}/${name}/${randomUUID()}`, keys: { p256dh: `BP${randomBytes(30).toString('base64url')}`, auth: randomBytes(16).toString('base64url') } });
const subscribe = (cookie, sub) => call('/api/notifications/web-push', { method: 'POST', body: sub, cookie });
const onlyPending = (ids) => prisma.pushMessage.updateMany({ where: { status: 'PENDING', id: { notIn: ids } }, data: { status: 'SKIPPED' } });
async function notify(person, type = 'FEE_GENERATION_FAILED') {
  const [n] = await createNotifications([{ type, recipientId: person.id, schoolId: person.schoolId ?? null, params: { month: 'November 2026', failures: 3 }, dedupeKey: `pwa-${tag}-${randomUUID()}` }]);
  return prisma.pushMessage.findUnique({ where: { userId_sourceKey: { userId: person.id, sourceKey: `notification:${n.id}` } } });
}
/** A fake push service: records each (subscription, payload) and answers with `result(sub)`. */
function fakeWeb(result = () => ({ ok: true })) {
  const sent = [];
  return { sent, sendWeb: async (sub, payload) => (sent.push({ endpoint: sub.endpoint, payload }), result(sub)) };
}

before(async () => {
  const keys = webpush.generateVAPIDKeys();
  process.env.WEB_PUSH_VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.WEB_PUSH_VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.WEB_PUSH_SUBJECT = 'mailto:pwa-tests@test.edutrack.example';
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  resetLimiter();
  const user = async (key, role, extra = {}) => {
    const password = randomBytes(12).toString('base64url');
    const email = `test-pwa-${key.toLowerCase()}-${lower}@test.edutrack.example`;
    const u = await prisma.user.create({ data: { name: `PWA ${key} ${tag}`, email, role, passwordHash: await hashPassword(password), ...extra } });
    people[key] = { ...u, password };
    return people[key];
  };
  for (const s of ['A', 'B']) {
    const owner = await user(`OWNER_${s}`, 'OWNER');
    schools[s] = await prisma.school.create({ data: { code: `PWA${tag}${s}`, name: `PWA School ${s} ${tag}`, location: 'Mogadishu', ownerId: owner.id } });
    people[`OWNER_${s}`].schoolId = schools[s].id;
  }
  branchA = await prisma.branch.create({ data: { schoolId: schools.A.id, number: 1, code: `PWA${tag}A-B001`, name: `PWA ${tag}`, nameKey: `pwa ${lower}`, address: 'Road', city: 'Mogadishu' } });
  await user('STAFF', 'STAFF', { branchId: branchA.id, staffId: `${branchA.code}-ST001`, phone, phoneKey: phone, jobTitle: 'Teacher' });
  await user('SA1', 'SUPER_ADMIN');
  await user('SA2', 'SUPER_ADMIN');
  for (const key of ['OWNER_A', 'OWNER_B', 'SA1', 'SA2']) cookies[key] = await webSignIn(people[key]);
  // School A answers on its own custom domain; its branding is published (ACTIVE).
  await prisma.schoolDomain.create({ data: { schoolId: schools.A.id, hostname: `portal-${lower}.school-a.test`, status: 'ACTIVE', verificationToken: randomUUID(), activatedAt: new Date() } });
  await prisma.schoolDomain.create({ data: { schoolId: schools.B.id, hostname: `portal-${lower}.school-b.test`, status: 'ACTIVE', verificationToken: randomUUID(), activatedAt: new Date() } });
  const config = (name) => ({ identity: { displayName: { en: name, so: `${name} (so)`, ar: '' }, shortName: { en: name.split(' ')[0], so: '', ar: '' }, tagline: { en: 'Learning first', so: '', ar: '' } }, font: 'inter-noto-arabic', colors: { primary: '#0a5c36', secondary: '#73819a', accent: '#d6982d' }, palettes: null });
  for (const [s, status] of [['A', 'ACTIVE'], ['B', 'DISABLED']]) {
    const v = await prisma.schoolBrandingVersion.create({ data: { schoolId: schools[s].id, version: 1, config: config(`Hilaal Academy ${s}`), summary: 'Test branding.' } });
    await prisma.schoolBranding.create({ data: { schoolId: schools[s].id, status, activeVersionId: v.id } });
  }
});

after(async () => {
  Object.assign(process.env, { WEB_PUSH_VAPID_PUBLIC_KEY: savedEnv.pub ?? '', WEB_PUSH_VAPID_PRIVATE_KEY: savedEnv.priv ?? '', WEB_PUSH_SUBJECT: savedEnv.subject ?? '' });
  const userIds = Object.values(people).map((p) => p.id);
  const schoolIds = [...Object.values(schools).map((s) => s.id), ...createdSchoolIds];
  // Alerts the tests caused for any Super Admin of the dev database (dedupe keys name the event).
  const alerts = await prisma.notification.findMany({ where: { OR: [{ recipientId: { in: userIds } }, ...createdSchoolIds.map((id) => ({ dedupeKey: { startsWith: `school-registered:${id}:` } })), { dedupeKey: { startsWith: `pwa-alert-${tag}` } }] }, select: { id: true } });
  await prisma.pushMessage.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { sourceKey: { in: alerts.map((a) => `notification:${a.id}`) } }] } });
  await prisma.notification.deleteMany({ where: { id: { in: alerts.map((a) => a.id) } } });
  await prisma.schoolBranding.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.schoolBrandingVersion.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.schoolDomain.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.auditEvent.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { schoolId: { in: schoolIds } }] } });
  await prisma.school.updateMany({ where: { id: { in: schoolIds } }, data: { ownerId: null } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.branch.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.school.deleteMany({ where: { id: { in: schoolIds } } });
  server.close();
  await prisma.$disconnect();
});

describe('manifest per address', () => {
  const manifest = (headers) => call('/api/pwa/manifest.webmanifest', { headers });

  test('the central or an unknown address installs Kormeer platform, with its icons', async () => {
    for (const referer of ['http://localhost:5173/dashboard', 'https://unknown-host.test/']) {
      const res = await manifest({ referer });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /^application\/manifest\+json/);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.body.display, 'standalone');
      assert.equal(res.body.start_url, '/');
      assert.equal(res.body.scope, '/');
      assert.deepEqual(res.body.icons.map((i) => [i.src, i.sizes, i.purpose]), [['/icons/icon-192.png', '192x192', 'any'], ['/icons/icon-512.png', '512x512', 'any'], ['/icons/maskable-512.png', '512x512', 'maskable']]);
      assert.notEqual(res.body.name, 'Hilaal Academy A');
    }
  });

  test('a school address with ACTIVE branding installs that school: name, short name, colour, language', async () => {
    const res = await manifest({ referer: `https://portal-${lower}.school-a.test/fees`, 'accept-language': 'so,en;q=0.5' });
    assert.equal(res.body.name, 'Hilaal Academy A (so)');
    assert.equal(res.body.theme_color, '#0a5c36');
    assert.match(res.body.background_color, /^#[0-9a-f]{6}$/i);
    assert.equal(res.body.lang, 'so');
    const en = await manifest({ referer: `https://portal-${lower}.school-a.test/` });
    assert.equal(en.body.name, 'Hilaal Academy A');
    assert.equal(en.body.short_name, 'Hilaal');
    assert.equal(en.body.description, 'Learning first');
    // No App icon published: EduTrack's icons, never another school's.
    assert.equal(en.body.icons[0].src, '/icons/icon-192.png');
  });

  test('DISABLED branding installs Kormeer platform; the address decides, never a query or a forged parameter', async () => {
    const disabled = await manifest({ referer: `https://portal-${lower}.school-b.test/` });
    assert.notEqual(disabled.body.name, 'Hilaal Academy B');
    // School B's page asking for school A by query still gets its own (EduTrack) manifest.
    const res = await call(`/api/pwa/manifest.webmanifest?host=portal-${lower}.school-a.test&schoolId=${schools.A.id}`, { headers: { referer: `https://portal-${lower}.school-b.test/` } });
    assert.notEqual(res.body.name, 'Hilaal Academy A');
    // Without a Referer the forwarded host (the web host's proxy) decides.
    const forwarded = await manifest({ 'x-forwarded-host': `portal-${lower}.school-a.test` });
    assert.equal(forwarded.body.name, 'Hilaal Academy A');
  });
});

describe('manifest for the signed-in account', () => {
  const manifest = (cookie, referer = 'http://localhost:5173/dashboard') => call('/api/pwa/manifest.webmanifest?v=anything', { cookie, headers: { referer } });

  test('at the central address a signed-in school account installs its own school; visitors and Super Admins Kormeer platform', async () => {
    const owner = await manifest(cookies.OWNER_A);
    assert.equal(owner.body.name, 'Hilaal Academy A');
    assert.equal(owner.body.theme_color, '#0a5c36');
    assert.match(owner.headers.get('vary'), /Cookie/);
    assert.notEqual((await manifest(undefined)).body.name, 'Hilaal Academy A', 'signed out');
    assert.notEqual((await manifest(cookies.SA1)).body.name, 'Hilaal Academy A', 'Super Admin: platform');
    assert.notEqual((await manifest(cookies.OWNER_B)).body.name, 'Hilaal Academy B', 'DISABLED branding: Kormeer platform');
    assert.notEqual((await manifest('edutrack_session=forged-token')).body.name, 'Hilaal Academy A', 'an invalid session is nobody');
  });

  test('a school’s own address always names that school, whoever is signed in', async () => {
    const res = await manifest(cookies.OWNER_A, `https://portal-${lower}.school-b.test/`);
    assert.notEqual(res.body.name, 'Hilaal Academy A', 'school B’s address never shows school A');
  });
});

describe('installed app at the central address: the device keeps its school', () => {
  test('a school account gets a device token; signed out, the token keeps the school’s manifest and branding', async () => {
    assert.equal((await call('/api/pwa/device-token')).status, 401);
    assert.equal((await call('/api/pwa/device-token', { cookie: cookies.SA1 })).body.token, null, 'Super Admin: no school');
    const { token } = (await call('/api/pwa/device-token', { cookie: cookies.OWNER_A })).body;
    assert.match(token, /^[0-9a-f-]{36}\.[0-9a-z]+\.[A-Za-z0-9_-]+$/);
    const central = { referer: 'http://localhost:5173/' };
    const signedOut = await call(`/api/pwa/manifest.webmanifest?device=${encodeURIComponent(token)}`, { headers: central });
    assert.equal(signedOut.body.name, 'Hilaal Academy A');
    const branding = await call(`/api/pwa/device-branding?device=${encodeURIComponent(token)}`);
    assert.equal(branding.body.school.identity.displayName.en, 'Hilaal Academy A');
    // A school id instead of a token, or an altered token: EduTrack, nothing about the school.
    for (const forged of [schools.A.id, token.replace(schools.A.id, schools.B.id), `${token}x`]) {
      assert.notEqual((await call(`/api/pwa/manifest.webmanifest?device=${encodeURIComponent(forged)}`, { headers: central })).body.name, 'Hilaal Academy A');
      assert.equal((await call(`/api/pwa/device-branding?device=${encodeURIComponent(forged)}`)).body.school, null);
    }
  });

  test('the address and the signed-in account always come before the device token', async () => {
    const { token } = (await call('/api/pwa/device-token', { cookie: cookies.OWNER_A })).body;
    const onB = await call(`/api/pwa/manifest.webmanifest?device=${encodeURIComponent(token)}`, { headers: { referer: `https://portal-${lower}.school-b.test/` } });
    assert.notEqual(onB.body.name, 'Hilaal Academy A', 'school B’s address');
    const ownerB = await call(`/api/pwa/manifest.webmanifest?device=${encodeURIComponent(token)}`, { cookie: cookies.OWNER_B, headers: { referer: 'http://localhost:5173/' } });
    assert.notEqual(ownerB.body.name, 'Hilaal Academy A', 'owner B signed in: their school (branding off: Kormeer platform)');
  });
});

describe('web push subscriptions', () => {
  test('the public key is given; the subscription is this session’s, with the user and school from the session', async () => {
    const status = await call('/api/notifications/web-push', { cookie: cookies.OWNER_A });
    assert.equal(status.status, 200);
    assert.deepEqual([status.body.available, status.body.publicKey, status.body.subscribed], [true, process.env.WEB_PUSH_VAPID_PUBLIC_KEY, false]);
    assert.equal(JSON.stringify(status.body).includes(process.env.WEB_PUSH_VAPID_PRIVATE_KEY), false, 'never the private key');
    // Client-sent ids and anything that is not a browser subscription are refused.
    assert.equal((await subscribe(cookies.OWNER_A, { ...subscription('x'), userId: people.OWNER_B.id })).status, 400);
    assert.equal((await subscribe(cookies.OWNER_A, { ...subscription('x'), endpoint: 'http://insecure.test/x' })).status, 400);
    assert.equal((await subscribe(cookies.OWNER_A, { endpoint: subscription('x').endpoint, keys: { p256dh: 'not base64 !', auth: 'x' } })).status, 400);
    assert.equal((await call('/api/notifications/web-push', { method: 'POST', body: subscription('x') })).status, 401);
    const sub = subscription('owner-a');
    assert.equal((await subscribe(cookies.OWNER_A, sub)).status, 201);
    const rows = await prisma.webPushSubscription.findMany({ where: { userId: people.OWNER_A.id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].schoolId, schools.A.id);
    assert.equal(rows[0].endpoint, sub.endpoint);
    assert.equal((await call('/api/notifications/web-push', { cookie: cookies.OWNER_A })).body.subscribed, true);
  });

  test('a new subscription replaces the session’s earlier one; another account taking the browser moves it', async () => {
    const renewed = subscription('owner-a-renewed');
    await subscribe(cookies.OWNER_A, renewed);
    const rows = await prisma.webPushSubscription.findMany({ where: { userId: people.OWNER_A.id } });
    assert.deepEqual(rows.map((r) => r.endpoint), [renewed.endpoint]);
    // Owner B signs in on the same browser and turns notifications on: owner A no longer has it.
    await subscribe(cookies.OWNER_B, renewed);
    assert.equal(await prisma.webPushSubscription.count({ where: { userId: people.OWNER_A.id } }), 0);
    assert.equal((await prisma.webPushSubscription.findUnique({ where: { endpoint: renewed.endpoint } })).userId, people.OWNER_B.id);
  });

  test('turning off removes it; signing out removes it with the session; an ended session cannot subscribe', async () => {
    const removed = await call('/api/notifications/web-push', { method: 'DELETE', cookie: cookies.OWNER_B });
    assert.deepEqual(removed.body, { removed: 1 });
    assert.deepEqual((await call('/api/notifications/web-push', { method: 'DELETE', cookie: cookies.OWNER_B })).body, { removed: 0 });
    // Sign-out: a fresh session subscribes, then signs out.
    const cookie = await webSignIn(people.OWNER_B);
    await subscribe(cookie, subscription('owner-b-temp'));
    assert.equal(await prisma.webPushSubscription.count({ where: { userId: people.OWNER_B.id } }), 1);
    assert.equal((await call('/api/auth/logout', { method: 'POST', cookie, headers: { origin: ORIGIN } })).status < 300, true);
    assert.equal(await prisma.webPushSubscription.count({ where: { userId: people.OWNER_B.id } }), 0);
    assert.equal((await subscribe(cookie, subscription('owner-b-after'))).status, 401);
  });
});

describe('web push delivery', () => {
  test('a notification reaches only its recipient’s browsers, as a generic text with an opaque link', async () => {
    const subA = subscription('deliver-a');
    const subB = subscription('deliver-b');
    await subscribe(cookies.OWNER_A, subA);
    await subscribe(cookies.OWNER_B, subB);
    const message = await notify(people.OWNER_A);
    assert.ok(message, 'queued for an Owner with a browser subscription');
    await onlyPending([message.id]);
    const web = fakeWeb();
    const counts = await sendPendingPush({ sendWeb: web.sendWeb, send: async () => assert.fail('no Expo device') });
    assert.equal(counts.submitted, 1);
    assert.deepEqual(web.sent.map((s) => s.endpoint), [subA.endpoint], 'school B’s owner gets nothing');
    const { payload } = web.sent[0];
    assert.equal(payload.title, 'Kormeer platform');
    assert.equal(payload.url, `/notifications?item=${message.sourceKey}`);
    const text = JSON.stringify(payload);
    for (const secret of ['November', 'PWA School', schools.A.name, 'failures']) assert.equal(text.includes(secret), false, `no "${secret}" in the push`);
    const delivery = await prisma.pushDelivery.findFirst({ where: { pushMessageId: message.id } });
    assert.deepEqual([delivery.platform, delivery.status, delivery.token], ['web', 'ACCEPTED', subA.endpoint]);
    assert.equal((await prisma.pushMessage.findUnique({ where: { id: message.id } })).status, 'ACCEPTED');
  });

  test('a subscription the push service no longer knows (410) is removed; a busy service (429) is retried', async () => {
    const gone = await notify(people.OWNER_A);
    await onlyPending([gone.id]);
    await sendPendingPush({ sendWeb: fakeWeb(() => ({ ok: false, kind: 'device', code: 'HTTP_410', message: 'Gone' })).sendWeb });
    assert.equal(await prisma.webPushSubscription.count({ where: { userId: people.OWNER_A.id } }), 0);
    assert.equal((await prisma.pushDelivery.findFirst({ where: { pushMessageId: gone.id } })).status, 'FAILED');
    assert.equal((await prisma.pushMessage.findUnique({ where: { id: gone.id } })).status, 'FAILED');

    await subscribe(cookies.OWNER_A, subscription('retry-a'));
    const busy = await notify(people.OWNER_A);
    await onlyPending([busy.id]);
    const counts = await sendPendingPush({ sendWeb: fakeWeb(() => ({ ok: false, kind: 'transient', code: 'HTTP_429', message: 'Slow down' })).sendWeb });
    assert.equal(counts.retry, 1);
    const later = await prisma.pushMessage.findUnique({ where: { id: busy.id } });
    assert.equal(later.status, 'PENDING');
    assert.ok(later.nextAttemptAt > new Date());
    assert.equal(await prisma.pushDelivery.count({ where: { pushMessageId: busy.id } }), 0, 'nothing recorded as delivered');
    // The retry reaches it once the service answers again.
    await prisma.pushMessage.update({ where: { id: busy.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
    const web = fakeWeb();
    await sendPendingPush({ sendWeb: web.sendWeb });
    assert.equal(web.sent.length, 1);
  });

  test('an ended session’s browser gets nothing; the Staff app’s Expo push works as before', async () => {
    const sub = subscription('expired-a');
    const cookie = await webSignIn(people.OWNER_A);
    await subscribe(cookie, sub);
    const row = await prisma.webPushSubscription.findUnique({ where: { endpoint: sub.endpoint } });
    await prisma.session.update({ where: { id: row.sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    // Expo: the staff member's phone (mobile session).
    const login = await call('/api/auth/login', { method: 'POST', body: { identifier: phone, password: people.STAFF.password, client: 'mobile' } });
    assert.equal(login.status, 200);
    const expoToken = `ExponentPushToken[${lower}-pwa-staff-xxxxx]`;
    assert.equal((await call('/api/notifications/devices', { method: 'POST', body: { token: expoToken, platform: 'android' }, auth: login.body.token })).status, 201);
    const [ownerMsg, staffMsg] = [await notify(people.OWNER_A), await notify(people.STAFF, 'ASSIGNMENT_CANCELLED')];
    await onlyPending([ownerMsg.id, staffMsg.id].filter(Boolean));
    const web = fakeWeb();
    const expo = [];
    await sendPendingPush({ sendWeb: web.sendWeb, send: async (batch) => (expo.push(...batch), batch.map(() => ({ status: 'ok', id: randomUUID() }))) });
    assert.equal(web.sent.some((s) => s.endpoint === sub.endpoint), false, 'never to an ended session');
    assert.deepEqual(expo.map((m) => m.to), [expoToken]);
    assert.equal(expo[0].title, 'Kormeer platform');
  });
});

describe('Super Admin platform alerts', () => {
  test('Super Admins have a notification centre with platform alerts only, and web push', async () => {
    const prefs = await call('/api/notifications/preferences', { cookie: cookies.SA1 });
    assert.equal(prefs.status, 200);
    assert.deepEqual(prefs.body.categories.map((c) => [c.key, c.mandatory]), [['PLATFORM', true]]);
    assert.equal((await subscribe(cookies.SA1, subscription('sa1'))).status, 201);
    assert.equal((await subscribe(cookies.SA2, subscription('sa2'))).status, 201);
  });

  test('a new school tells the other Super Admins (not the one who registered it), never a School Owner', async () => {
    const res = await call('/api/platform/schools', { method: 'POST', cookie: cookies.SA1, headers: { origin: ORIGIN }, body: { name: `PWA New ${tag}`, code: `PWN${tag}`, phone: '+252 61 2345678', email: 'office@pwa-new.example', address: 'Road 1', city: 'Mogadishu', description: 'Created by the PWA tests.', website: 'https://pwa-new.example' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    createdSchoolIds.push(res.body.school.id);
    const forSa = async (key) => (await call('/api/notifications', { cookie: cookies[key] })).body.items;
    const sa2 = await forSa('SA2');
    const item = sa2.find((i) => i.type === 'SCHOOL_REGISTERED');
    assert.ok(item, 'SA2 is told');
    assert.equal(item.category, 'PLATFORM');
    assert.equal((await forSa('SA1')).some((i) => i.type === 'SCHOOL_REGISTERED' && i.title?.includes(`PWA New ${tag}`)), false, 'not the one who registered it');
    assert.equal((await call('/api/notifications', { cookie: cookies.OWNER_A })).body.items.some((i) => i.category === 'PLATFORM'), false);
    // Its push is queued for SA2's browser and carries only the generic text.
    const queued = await prisma.pushMessage.findFirst({ where: { userId: people.SA2.id, category: 'PLATFORM' } });
    assert.ok(queued);
    await onlyPending([queued.id]);
    const web = fakeWeb();
    await sendPendingPush({ sendWeb: web.sendWeb });
    assert.equal(web.sent.length, 1);
    assert.equal(JSON.stringify(web.sent[0].payload).includes(`PWA New ${tag}`), false);
  });

  test('backup and security alerts reach every Super Admin; the same event never twice', async () => {
    const dedupeKey = `pwa-alert-${tag}-backup`;
    await notifySuperAdmins('BACKUP_FAILED', { operation: 'backup', reason: 'Test failure.' }, { dedupeKey });
    await notifySuperAdmins('BACKUP_FAILED', { operation: 'backup', reason: 'Test failure.' }, { dedupeKey });
    for (const key of ['SA1', 'SA2']) assert.equal(await prisma.notification.count({ where: { recipientId: people[key].id, type: 'BACKUP_FAILED' } }), 1);
    assert.equal(await prisma.notification.count({ where: { recipientId: people.OWNER_A.id, category: 'PLATFORM' } }), 0);
  });

  test('the generic text names no person, school, amount or result, in every language', () => {
    for (const lang of ['so', 'en', 'ar']) {
      for (const category of ['FEES', 'PLATFORM', 'EXAMINATION', 'STUDENT_ATTENDANCE', 'ANNOUNCEMENT']) {
        const p = webPushPayload(category, 'notification:abc', lang);
        assert.deepEqual(Object.keys(p).sort(), ['body', 'id', 'source', 'tag', 'title', 'url']);
        assert.equal(p.url, '/notifications?item=notification:abc');
        assert.ok(p.body.length > 0);
      }
    }
  });
});
