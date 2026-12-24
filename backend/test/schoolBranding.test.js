/*
 * School branding and domains (docs/branding/): Super Admin only; asset uploads checked from their bytes;
 * drafts with optimistic concurrency; publishing (completeness and WCAG contrast), immutable versions and
 * rollback; DEFAULT / ACTIVE / DISABLED; the public branding of a host and its published images only;
 * school isolation; custom domains (DNS verification, hosting activation, removal); exact-origin checks;
 * the one-time sign-in hand-off (expiry, replay, wrong origin, wrong school); documents keep the branding
 * they were issued with. Supabase, DNS and the Vercel API are replaced by in-memory stand-ins.
 * Dev branch only; everything created is removed afterwards.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import app from '../src/app.js';
import { setStorageBackend } from '../src/common/storage/storageService.js';
import { StorageBackendError } from '../src/common/storage/supabaseBackend.js';
import { env } from '../src/config/env.js';
import { getPrisma } from '../src/config/prisma.js';
import { hashPassword } from '../src/features/auth/password.js';
import { resetLimiter } from '../src/features/auth/rateLimit.js';
import { receiptPdf } from '../src/features/fees/feeDocuments.js';
import { documentIdentity } from '../src/features/fees/feeSettings.js';
import { isAllowedOrigin, setDomainDeps } from '../src/features/school-branding/domains.service.js';
import { generatePalettes } from '../src/features/school-branding/palette.js';
import { branchFor, removeTestBranches } from './support/testBranch.js';

if (process.env.EDUTRACK_DB_BRANCH !== 'dev') throw new Error('Branding tests only run against the Neon dev branch.');

const prisma = getPrisma();
const ORIGIN = 'http://localhost:5173';
const BASE = 'brand-test.example';
const tag = randomBytes(3).toString('hex');
const schools = {};
const cookies = {};
const accounts = {};
const saved = {};
let server;
let base;

// ---- stand-ins -----------------------------------------------------------------------------------
const objects = new Map();
const uploads = new Map();
const fake = {
  async getBucket() {
    return { public: false };
  },
  async createUploadUrl(bucket, key) {
    const url = `https://storage.test/upload/${key}?t=${randomBytes(3).toString('hex')}`;
    uploads.set(url, `${bucket}/${key}`);
    return { url };
  },
  async stat(bucket, key) {
    const o = objects.get(`${bucket}/${key}`);
    return o ? { size: o.length, contentType: null } : null;
  },
  async readHead(bucket, key, n) {
    const o = objects.get(`${bucket}/${key}`);
    if (!o) throw new StorageBackendError('not_found', 'read');
    return o.subarray(0, n);
  },
  async createDownloadUrl(bucket, key) {
    return `https://storage.test/signed/${key}`;
  },
  async remove() {},
  async upload(bucket, key, body) {
    objects.set(`${bucket}/${key}`, body);
  },
};
const dnsRecords = { txt: new Map(), cname: new Map(), a: new Map() };
const vercelCalls = [];
const served = new Set(); // hosts whose https://<host>/api/health answers as Kormeer platform
const fakeDns = {
  resolveTxt: async (h) => dnsRecords.txt.get(h) ?? [],
  resolveCname: async (h) => dnsRecords.cname.get(h) ?? [],
  resolve4: async (h) => dnsRecords.a.get(h) ?? [],
  fetch: async (url, init) => {
    const health = url.match(/^https:\/\/([^/]+)\/api\/health$/);
    if (health) return served.has(health[1]) ? new Response(JSON.stringify({ status: 'ok', storage: { configured: true } }), { status: 200 }) : new Response('Not found', { status: 404 });
    vercelCalls.push([init.method, url]);
    if (init.method === 'GET' && url.includes('/config')) return new Response(JSON.stringify({ misconfigured: false }), { status: 200 });
    return new Response(JSON.stringify({ name: 'ok' }), { status: init.method === 'POST' ? 200 : 200 });
  },
};

// ---- images --------------------------------------------------------------------------------------
function png(w, h) {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  b.write(randomBytes(8).toString('hex'), 30, 'latin1');
  return b;
}
function jpeg(w, h, fill = 0) {
  const b = Buffer.alloc(80, fill);
  Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]).copy(b, 0);
  b.writeUInt16BE(h, 7);
  b.writeUInt16BE(w, 9);
  b.writeUInt8(3, 11);
  b.write(randomBytes(6).toString('hex'), 40, 'latin1');
  return b;
}

// ---- HTTP ----------------------------------------------------------------------------------------
async function call(path, { method = 'GET', body, cookie, origin } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(method !== 'GET' && { origin: origin ?? ORIGIN }), ...(cookie && { cookie }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = response.headers.get('content-type') ?? '';
  const buffer = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, buffer, body: type.includes('json') && buffer.length ? JSON.parse(buffer.toString()) : null };
}
const as = (who) => (path, options = {}) => call(path, { ...options, cookie: cookies[who] });
const admin = as('ADMIN');
const owner = as('OWNER_A');
const P = (school = 'A') => `/api/platform/schools/${schools[school].id}`;

async function upload(kind, bytes, fileName, school = 'A') {
  const start = await admin(`${P(school)}/branding/assets`, { method: 'POST', body: { kind, fileName, contentType: '', size: bytes.length } });
  if (start.status !== 201) return { start };
  objects.set(uploads.get(start.body.upload.url), bytes);
  const confirm = await admin(`${P(school)}/branding/assets/${start.body.asset.id}/confirm`, { method: 'POST' });
  return { start, confirm, id: start.body.asset.id };
}

async function signIn(key, email, password) {
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200, `${key} sign-in`);
  cookies[key] = login.headers.get('set-cookie').split(';')[0];
  return login.json();
}

before(async () => {
  saved.url = env.supabaseUrl;
  saved.key = env.supabaseSecretKey;
  saved.base = env.brandBaseDomain;
  saved.token = env.vercelApiToken;
  saved.project = env.vercelProjectId;
  env.supabaseUrl = 'https://storage.test';
  env.supabaseSecretKey = `sb_secret_test_${tag}`;
  env.brandBaseDomain = BASE;
  setStorageBackend(fake);
  setDomainDeps(fakeDns);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  resetLimiter();
  for (const key of ['A', 'B']) schools[key] = await prisma.school.create({ data: { code: `TBR${tag}-${key}`, name: `Brand School ${key} ${tag}`, location: 'Mogadishu', slug: `tb${tag}${key.toLowerCase()}` } });
  for (const [key, role, school] of [['ADMIN', 'SUPER_ADMIN'], ['OWNER_A', 'OWNER', 'A'], ['OWNER_B', 'OWNER', 'B'], ['MANAGER', 'MANAGER']]) {
    const password = randomBytes(12).toString('base64url');
    const email = `test-brand-${key.toLowerCase().replace('_', '-')}-${tag}@test.edutrack.example`;
    const user = await prisma.user.create({ data: { name: `Brand ${key} ${tag}`, email, role, ...(await branchFor(role)), passwordHash: await hashPassword(password) } });
    if (school) await prisma.school.update({ where: { id: schools[school].id }, data: { ownerId: user.id } });
    if (role === 'MANAGER') await prisma.managerAssignment.create({ data: { managerId: user.id, branchId: user.branchId } });
    accounts[key] = { id: user.id, email, password };
    await signIn(key, email, password);
  }
});

beforeEach(() => {
  env.supabaseUrl = 'https://storage.test';
  env.supabaseSecretKey = `sb_secret_test_${tag}`;
  env.brandBaseDomain = BASE;
  setStorageBackend(fake);
});

after(async () => {
  setStorageBackend(null);
  setDomainDeps(null);
  env.supabaseUrl = saved.url;
  env.supabaseSecretKey = saved.key;
  env.brandBaseDomain = saved.base;
  env.vercelApiToken = saved.token;
  env.vercelProjectId = saved.project;
  const ids = Object.values(schools).map((s) => s.id);
  const userIds = Object.values(accounts).map((a) => a.id);
  await prisma.loginHandoff.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.schoolBranding.deleteMany({ where: { schoolId: { in: ids } } });
  await prisma.schoolBrandingVersion.deleteMany({ where: { schoolId: { in: ids } } });
  await prisma.brandingAsset.deleteMany({ where: { schoolId: { in: ids } } });
  await prisma.schoolDomain.deleteMany({ where: { schoolId: { in: ids } } });
  await prisma.auditEvent.deleteMany({ where: { OR: [{ schoolId: { in: ids } }, { actorId: { in: userIds } }] } });
  await prisma.managerAssignment.deleteMany({ where: { managerId: { in: userIds } } });
  await prisma.school.updateMany({ where: { id: { in: ids } }, data: { ownerId: null } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.school.deleteMany({ where: { id: { in: ids } } });
  await removeTestBranches();
  server.close();
  await prisma.$disconnect();
});

const state = {};

describe('branding management', () => {
  test('only the Super Admin can read or change school branding and domains', async () => {
    for (const who of ['OWNER_A', 'MANAGER']) {
      assert.equal((await as(who)(`${P()}/branding`)).status, 403);
      assert.equal((await as(who)(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 0, draft: {} } })).status, 403);
      assert.equal((await as(who)(`${P()}/branding/status`, { method: 'PUT', body: { status: 'ACTIVE' } })).status, 403);
      assert.equal((await as(who)(`${P()}/domains`, { method: 'POST', body: { hostname: 'x.example.com' } })).status, 403);
    }
    // The Owner keeps the receipt's business details, but not its name and logo.
    const fee = await owner('/api/owner/fees/branding', { method: 'PUT', body: { schoolName: 'Mine' } });
    assert.ok([400, 403].includes(fee.status));
    const res = await admin(`${P()}/branding`);
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'DEFAULT', 'a school starts with Kormeer platform branding');
    assert.equal(res.body.draftRevision, 0);
    assert.deepEqual(res.body.contrast, []);
  });

  test('uploads are checked from their bytes: type, size and pixels; SVG is refused', async () => {
    const svg = await admin(`${P()}/branding/assets`, { method: 'POST', body: { kind: 'LOGO_LIGHT', fileName: 'logo.svg', contentType: 'image/svg+xml', size: 100 } });
    assert.equal(svg.status, 400);
    const fakePng = await upload('LOGO_LIGHT', Buffer.from('<svg onload="alert(1)"></svg>'.padEnd(80, ' ')), 'logo.png');
    assert.equal(fakePng.confirm.status, 400);
    assert.equal((await prisma.brandingAsset.findUnique({ where: { id: fakePng.id } })).status, 'REJECTED');
    const tiny = await upload('LOGO_LIGHT', png(10, 10), 'tiny.png');
    assert.equal(tiny.confirm.status, 400);
    assert.match(tiny.confirm.body.error, /at least 64/);
    const notSquare = await upload('FAVICON', png(64, 32), 'fav.png');
    assert.equal(notSquare.confirm.status, 400);
    const wrongIcon = await upload('APP_ICON', png(512, 512), 'icon.png');
    assert.equal(wrongIcon.confirm.status, 400);
    assert.equal((await prisma.auditEvent.count({ where: { schoolId: schools.A.id, action: 'BRANDING_ASSET_REJECTED' } })), 4);

    const light = await upload('LOGO_LIGHT', png(400, 200), 'logo.png');
    assert.equal(light.confirm.status, 200, JSON.stringify(light.confirm.body));
    assert.equal(light.confirm.body.asset.width, 400);
    const pdf = await upload('LOGO_PDF', jpeg(400, 200, 1), 'logo.jpg');
    assert.equal(pdf.confirm.status, 200);
    const fav = await upload('FAVICON', png(64, 64), 'fav.png');
    const icon = await upload('APP_ICON', png(1024, 1024), 'icon.png');
    assert.equal(icon.confirm.status, 200);
    const other = await upload('LOGO_LIGHT', png(300, 300), 'b.png', 'B');
    Object.assign(state, { light: light.id, pdf: pdf.id, fav: fav.id, icon: icon.id, otherSchool: other.id });
    const row = await prisma.brandingAsset.findUnique({ where: { id: light.id } });
    assert.match(row.storageKey, new RegExp(`^schools/${schools.A.id}/branding/logos/`));
    assert.match(row.sha256, /^[0-9a-f]{64}$/);
  });

  test('drafts: shape checked, assets of the same school only, optimistic concurrency', async () => {
    const draft = {
      identity: { displayName: { en: 'Al-Noor Academy', ar: 'أكاديمية النور', so: 'Akadeemiyada Al-Noor' }, shortName: { en: 'Al-Noor' }, tagline: { en: 'Learning with light' } },
      font: 'noto',
      colors: { primary: '#0B3D2E', secondary: '#3a7d44', accent: '#E0A100' },
      assets: { logoLight: state.light, logoPdf: state.pdf, favicon: state.fav, appIcon: state.icon },
    };
    assert.equal((await admin(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 0, draft: { ...draft, font: 'comic-sans' } } })).status, 400);
    assert.equal((await admin(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 0, draft: { ...draft, colors: { primary: 'red' } } } })).status, 400);
    const foreign = await admin(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 0, draft: { ...draft, assets: { logoLight: state.otherSchool } } } });
    assert.equal(foreign.status, 400, 'another school\'s file');
    const saved1 = await admin(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 0, draft } });
    assert.equal(saved1.status, 200, JSON.stringify(saved1.body));
    assert.equal(saved1.body.draftRevision, 1);
    assert.equal(saved1.body.draft.colors.primary, '#0b3d2e');
    const stale = await admin(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 0, draft } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'STALE_DRAFT');
    state.draft = draft;
  });

  test('publishing: refuses unreadable palettes, names each failure; creates an immutable version; DEFAULT → ACTIVE', async () => {
    const bad = generatePalettes(state.draft.colors);
    bad.light.fg = '#cccccc';
    const withBad = await admin(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 1, draft: { ...state.draft, palettes: bad } } });
    assert.equal(withBad.status, 200);
    assert.ok(withBad.body.contrast.some((f) => f.mode === 'light' && f.foreground === 'fg'));
    const refused = await admin(`${P()}/branding/publish`, { method: 'POST', body: { revision: 2 } });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, 'CONTRAST_FAILED');
    assert.ok(refused.body.details.failures.some((f) => f.label === 'Text on the page' && f.required === 4.5));
    // Back to the generated palettes.
    assert.equal((await admin(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 2, draft: { ...state.draft, palettes: null } } })).status, 200);
    assert.equal((await admin(`${P()}/branding/publish`, { method: 'POST', body: { revision: 2 } })).body.code, 'STALE_DRAFT', 'the previewed revision only');
    const published = await admin(`${P()}/branding/publish`, { method: 'POST', body: { revision: 3 } });
    assert.equal(published.status, 200, JSON.stringify(published.body));
    assert.equal(published.body.status, 'ACTIVE');
    assert.equal(published.body.active.version, 1);
    assert.equal(published.body.active.summary, 'First published branding.');
    const v1 = await prisma.schoolBrandingVersion.findFirst({ where: { schoolId: schools.A.id, version: 1 } });
    assert.match(v1.pdfLogo, /^data:image\/jpeg;base64,/);
    assert.equal(v1.publishedById, accounts.ADMIN.id);
    await assert.rejects(prisma.schoolBrandingVersion.update({ where: { id: v1.id }, data: { summary: 'changed' } }), /cannot be changed/);
    state.v1 = v1;
  });

  test('the public branding of a host: published only, never drafts; images of the active version only', async () => {
    const host = `${schools.A.slug}.${BASE}`;
    const pub = await call(`/api/branding?host=${host}`);
    assert.equal(pub.status, 200);
    assert.equal(pub.body.school.identity.displayName.ar, 'أكاديمية النور');
    assert.equal(pub.body.school.version, 1);
    assert.equal(JSON.stringify(pub.body).includes('storageKey'), false);
    assert.equal(JSON.stringify(pub.body).includes(schools.A.id), false, 'no internal school id');
    assert.equal((await call(`/api/branding?host=${schools.B.slug}.${BASE}`)).body.school, null, 'school B: default');
    assert.equal((await call('/api/branding?host=unknown.example.org')).body.school, null);
    const image = await call(pub.body.school.assets.logoLight);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
    assert.match(image.headers.get('cache-control'), /immutable/);
    assert.equal(image.headers.get('content-type'), 'image/png');
    // A newer draft and its images stay private.
    const draftLogo = await upload('LOGO_LIGHT', png(500, 250), 'new.png');
    const asset = await prisma.brandingAsset.findUnique({ where: { id: draftLogo.id } });
    assert.equal((await call(`/api/branding/assets/${asset.id}/${asset.sha256}.png`)).status, 404, 'an unpublished image');
    const sb = await admin(`${P()}/branding/draft`, { method: 'PUT', body: { revision: 3, draft: { ...state.draft, identity: { ...state.draft.identity, displayName: { en: 'Draft Name' } }, assets: { ...state.draft.assets, logoLight: draftLogo.id } } } });
    assert.equal(sb.status, 200);
    assert.equal((await call(`/api/branding?host=${host}`)).body.school.identity.displayName.en, 'Al-Noor Academy', 'drafts never reach schools');
    // The account's branding comes from the account, whatever host it uses.
    const session = await owner('/api/auth/session');
    assert.equal(session.body.context.branding.version, 1);
    assert.equal(session.body.context.homeOrigin, `https://${host}`);
    assert.equal((await as('OWNER_B')('/api/auth/session')).body.context.branding, null);
    assert.equal((await admin('/api/auth/session')).body.context.branding, null, 'the Super Admin keeps Kormeer platform branding');
    state.publicLogo = pub.body.school.assets.logoLight;
    state.draftLogo = draftLogo.id;
  });

  test('versions and rollback; disabling keeps everything and shows Kormeer platform; enabling restores the latest', async () => {
    const v2 = await admin(`${P()}/branding/publish`, { method: 'POST', body: { revision: 4 } });
    assert.equal(v2.status, 200, JSON.stringify(v2.body));
    assert.equal(v2.body.active.version, 2);
    assert.match(v2.body.active.summary, /displayName \(en\)/);
    const back = await admin(`${P()}/branding/rollback`, { method: 'POST', body: { version: 1, reason: 'Board asked for the old name' } });
    assert.equal(back.status, 200);
    assert.equal(back.body.active.version, 3);
    assert.equal(back.body.active.restoredFromVersion, 1);
    assert.equal(back.body.versions.length, 3, 'history kept');
    assert.equal(back.body.draft.identity.displayName.en, 'Al-Noor Academy', 'the draft continues from the restored version');
    const v3 = await prisma.schoolBrandingVersion.findFirst({ where: { schoolId: schools.A.id, version: 3 } });
    assert.equal(v3.logoLightId, state.v1.logoLightId);
    assert.equal(v3.pdfLogo, state.v1.pdfLogo);

    const off = await admin(`${P()}/branding/status`, { method: 'PUT', body: { status: 'DISABLED' } });
    assert.equal(off.body.status, 'DISABLED');
    assert.equal((await call(`/api/branding?host=${schools.A.slug}.${BASE}`)).body.school, null);
    assert.equal((await call(state.publicLogo)).status, 404, 'images of a disabled branding are not served');
    assert.equal((await owner('/api/auth/session')).body.context.branding, null);
    assert.equal(await prisma.schoolBrandingVersion.count({ where: { schoolId: schools.A.id } }), 3, 'nothing deleted');
    const on = await admin(`${P()}/branding/status`, { method: 'PUT', body: { status: 'ACTIVE' } });
    assert.equal(on.body.status, 'ACTIVE');
    assert.equal((await call(`/api/branding?host=${schools.A.slug}.${BASE}`)).body.school.version, 3);
    assert.equal((await admin(`${P('B')}/branding/status`, { method: 'PUT', body: { status: 'ACTIVE' } })).body.code, 'NOTHING_PUBLISHED');
    const audit = await prisma.auditEvent.findMany({ where: { schoolId: schools.A.id, action: { startsWith: 'SCHOOL_BRANDING_' } }, select: { action: true } });
    for (const a of ['SCHOOL_BRANDING_DRAFT_SAVED', 'SCHOOL_BRANDING_PUBLISHED', 'SCHOOL_BRANDING_ROLLED_BACK', 'SCHOOL_BRANDING_DISABLED', 'SCHOOL_BRANDING_ENABLED']) assert.ok(audit.some((e) => e.action === a), a);
  });

  test('documents: new ones use the current published identity; old ones keep the branding they were issued with', async () => {
    const identity = await documentIdentity(schools.A.id);
    assert.equal(identity.source, 'school-branding');
    assert.equal(identity.name, 'Al-Noor Academy');
    const v2 = await prisma.schoolBrandingVersion.findFirst({ where: { schoolId: schools.A.id, version: 2 } });
    assert.notEqual(identity.versionId, v2.id);
    // A receipt issued under version 1 prints version 1's logo, not today's.
    const content = { number: 'R-1', currency: 'USD', brand: { primary: '#0b3d2e' }, school: { name: 'Al-Noor Academy', showSignature: false }, branch: { name: 'Main' }, student: { name: 'Axmed Cali', studentNumber: 'S1' }, payment: { amount: 1000, receivedAt: new Date().toISOString(), method: 'cash' }, lines: [], receivedBy: { name: 'X' }, balanceAfter: 0 };
    const v1 = await prisma.schoolBrandingVersion.findFirst({ where: { schoolId: schools.A.id, version: 1 } });
    const pdf = receiptPdf({ content, issuedAt: new Date(), voidedAt: null, schoolBrandingVersionId: v1.id, schoolBrandingVersion: v1, branding: { logo: 'data:image/jpeg;base64,' + jpeg(64, 64, 9).toString('base64') } }, { format: 'a5' }).buffer;
    const logo = Buffer.from(v1.pdfLogo.split(',')[1], 'base64');
    assert.ok(pdf.includes(logo), 'the version 1 logo is embedded');
    // Without school branding (older documents), the receipt design's logo of that time.
    const old = jpeg(64, 64, 7);
    const legacy = receiptPdf({ content: { ...content, brand: null }, issuedAt: new Date(), voidedAt: null, schoolBrandingVersionId: null, branding: { logo: 'data:image/jpeg;base64,' + old.toString('base64') } }, { format: 'a5' }).buffer;
    assert.ok(legacy.includes(old));
    assert.equal((await documentIdentity(schools.B.id)).source, 'school');
  });
});

describe('domains and origins', () => {
  test('subdomain slugs: unique, reserved words refused', async () => {
    assert.equal((await admin(`${P('B')}/slug`, { method: 'PUT', body: { slug: 'admin' } })).status, 400);
    assert.equal((await admin(`${P('B')}/slug`, { method: 'PUT', body: { slug: schools.A.slug } })).body.code, 'SLUG_TAKEN');
    const ok = await admin(`${P('B')}/slug`, { method: 'PUT', body: { slug: `${schools.B.slug}x` } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.subdomain, `${schools.B.slug}x.${BASE}`);
    schools.B.slug = `${schools.B.slug}x`;
  });

  test('custom domain: DNS ownership and routing, activation through the hosting API, one per school, removal', async () => {
    const host = `portal-${tag}.school-a.example`;
    const added = await admin(`${P()}/domains`, { method: 'POST', body: { hostname: host.toUpperCase() } });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const d = added.body.domains[0];
    assert.equal(d.status, 'PENDING');
    assert.equal(d.hostname, host);
    assert.match(d.records.txt.value, /^edutrack-verify=/);
    assert.equal((await admin(`${P()}/domains`, { method: 'POST', body: { hostname: `other-${tag}.example` } })).body.code, 'DOMAIN_EXISTS');
    assert.equal((await admin(`${P('B')}/domains`, { method: 'POST', body: { hostname: host } })).body.code, 'DOMAIN_TAKEN');
    assert.equal((await admin(`${P('B')}/domains`, { method: 'POST', body: { hostname: `x.${BASE}` } })).body.code, 'DOMAIN_RESERVED');
    // Not yet: no records.
    let check = await admin(`${P()}/domains/${d.id}/verify`, { method: 'POST' });
    assert.equal(check.body.domains[0].status, 'PENDING');
    assert.match(check.body.domains[0].lastError, /TXT record/);
    assert.equal(await isAllowedOrigin(`https://${host}`), false);
    dnsRecords.txt.set(`_edutrack-verify.${host}`, [[d.records.txt.value]]);
    dnsRecords.cname.set(host, ['cname.vercel-dns.com.']);
    check = await admin(`${P()}/domains/${d.id}/verify`, { method: 'POST' });
    assert.equal(check.body.domains[0].status, 'VERIFIED');
    env.vercelApiToken = undefined;
    env.vercelProjectId = undefined;
    const noHosting = await admin(`${P()}/domains/${d.id}/activate`, { method: 'POST' });
    assert.equal(noHosting.status, 409, 'no hosting connection and not added in Vercel by hand');
    assert.equal(noHosting.body.code, 'DOMAIN_NOT_SERVED');
    assert.equal(await isAllowedOrigin(`https://${host}`), false);
    env.vercelApiToken = 'test-token';
    env.vercelProjectId = 'prj_test';
    const active = await admin(`${P()}/domains/${d.id}/activate`, { method: 'POST' });
    assert.equal(active.status, 200, JSON.stringify(active.body));
    assert.equal(active.body.domains[0].status, 'ACTIVE');
    assert.ok(vercelCalls.some(([m, u]) => m === 'POST' && u.includes('/projects/prj_test/domains')));
    assert.equal(await isAllowedOrigin(`https://${host}`), true);
    assert.equal((await call(`/api/branding?host=${host}`)).body.school.version, 3);
    assert.equal((await owner('/api/auth/session')).body.context.homeOrigin, `https://${host}`, 'the custom domain becomes home');
    state.custom = { id: d.id, host };
  });

  test('without the hosting connection: activated once the domain added in Vercel by hand opens Kormeer platform', async () => {
    const host = `manual-${tag}.example`;
    const d = (await admin(`${P('B')}/domains`, { method: 'POST', body: { hostname: host } })).body.domains[0];
    dnsRecords.txt.set(`_edutrack-verify.${host}`, [[d.records.txt.value]]);
    dnsRecords.cname.set(host, ['cname.vercel-dns.co.']);
    assert.equal((await admin(`${P('B')}/domains/${d.id}/verify`, { method: 'POST' })).body.domains[0].status, 'PENDING', 'a typo is not Vercel');
    dnsRecords.cname.set(host, ['31bfa55ed9220195.vercel-dns-017.com.']);
    assert.equal((await admin(`${P('B')}/domains/${d.id}/verify`, { method: 'POST' })).body.domains[0].status, 'VERIFIED', "Vercel's project-specific target");
    env.vercelApiToken = undefined;
    env.vercelProjectId = undefined;
    try {
      const notYet = await admin(`${P('B')}/domains/${d.id}/activate`, { method: 'POST' });
      assert.equal(notYet.body.code, 'DOMAIN_NOT_SERVED');
      assert.equal((await admin(`${P('B')}/domains`)).body.domains[0].status, 'VERIFIED', 'nothing changed');
      served.add(host);
      const calls = vercelCalls.length;
      const active = await admin(`${P('B')}/domains/${d.id}/activate`, { method: 'POST' });
      assert.equal(active.status, 200, JSON.stringify(active.body));
      assert.equal(active.body.domains[0].status, 'ACTIVE');
      assert.equal(vercelCalls.length, calls, 'no Vercel API call');
      assert.equal(await isAllowedOrigin(`https://${host}`), true);
      const removed = await admin(`${P('B')}/domains/${d.id}`, { method: 'DELETE' });
      assert.equal(removed.status, 200, 'removed without the hosting connection (the Super Admin removes it in Vercel)');
      assert.equal(vercelCalls.length, calls);
    } finally {
      env.vercelApiToken = 'test-token';
      env.vercelProjectId = 'prj_test';
    }
  });

  test('state-changing requests: exact Kormeer platform https origins only', async () => {
    assert.equal(await isAllowedOrigin(`https://${schools.A.slug}.${BASE}`), true);
    assert.equal(await isAllowedOrigin(`http://${schools.A.slug}.${BASE}`), false, 'http');
    assert.equal(await isAllowedOrigin(`https://${schools.A.slug}.${BASE}:8443`), false, 'port');
    assert.equal(await isAllowedOrigin(`https://nobody-${tag}.${BASE}`), false, 'unknown slug');
    assert.equal(await isAllowedOrigin(`https://evil.example.com`), false);
    assert.equal(await isAllowedOrigin(`https://${schools.A.slug}.${BASE}.evil.com`), false);
    const evil = await call('/api/auth/preferences', { method: 'PUT', body: { theme: 'dark' }, cookie: cookies.OWNER_A, origin: 'https://evil.example.com' });
    assert.equal(evil.status, 403);
    const school = await call('/api/auth/preferences', { method: 'PUT', body: { language: 'ar' }, cookie: cookies.OWNER_A, origin: `https://${schools.A.slug}.${BASE}` });
    assert.equal(school.status, 200);
    assert.equal(school.body.user.language, 'ar');
  });

  test('WEB_ORIGIN_ALIASES: another address of the central app is accepted, and is no school domain', async () => {
    const alias = `https://old-central-${tag}.example.org`;
    assert.equal(await isAllowedOrigin(alias), false, 'not an alias yet');
    const saved = env.webOriginAliases;
    env.webOriginAliases = [alias];
    try {
      assert.equal(await isAllowedOrigin(alias), true);
      const res = await call('/api/auth/preferences', { method: 'PUT', body: { language: 'so' }, cookie: cookies.OWNER_A, origin: alias });
      assert.equal(res.status, 200);
      assert.equal(await isAllowedOrigin(`http://old-central-${tag}.example.org`), false, 'http');
    } finally {
      env.webOriginAliases = saved;
    }
  });
});

describe('one-time sign-in hand-off', () => {
  test('moves a user to their own school\'s address once, within 60 seconds, from that origin only', async () => {
    const target = `https://${schools.A.slug}.${BASE}`;
    assert.equal((await owner('/api/auth/handoff', { method: 'POST', body: { target: `https://${schools.B.slug}.${BASE}` } })).status, 400, 'another school');
    assert.equal((await owner('/api/auth/handoff', { method: 'POST', body: { target: 'https://evil.example.com' } })).status, 400);
    const made = await owner('/api/auth/handoff', { method: 'POST', body: { target } });
    assert.equal(made.status, 200);
    const code = made.body.url.split('#code=')[1];
    assert.ok(made.body.url.startsWith(`${target}/auth/continue#code=`), 'a fragment, never a query string');
    assert.equal((await owner('/api/auth/session')).body.user, null, 'the session on this host ended');
    const row = await prisma.loginHandoff.findFirst({ where: { userId: accounts.OWNER_A.id }, orderBy: { createdAt: 'desc' } });
    assert.notEqual(row.codeHash, code, 'only a hash is stored');
    assert.equal((await call('/api/auth/handoff/exchange', { method: 'POST', body: { code }, origin: `https://${schools.B.slug}.${BASE}` })).status, 401, 'another origin');
    const used = await call('/api/auth/handoff/exchange', { method: 'POST', body: { code }, origin: target });
    assert.equal(used.status, 200, JSON.stringify(used.body));
    assert.equal(used.body.user.id, accounts.OWNER_A.id);
    assert.match(used.headers.get('set-cookie'), /edutrack_session=/);
    assert.equal((await call('/api/auth/handoff/exchange', { method: 'POST', body: { code }, origin: target })).status, 401, 'replay');
    cookies.OWNER_A = used.headers.get('set-cookie').split(';')[0];
    // Expired.
    const again = await owner('/api/auth/handoff', { method: 'POST', body: { target: ORIGIN } });
    const code2 = again.body.url.split('#code=')[1];
    await prisma.loginHandoff.updateMany({ where: { userId: accounts.OWNER_A.id, usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await call('/api/auth/handoff/exchange', { method: 'POST', body: { code: code2 }, origin: ORIGIN })).status, 401, 'expired');
    assert.equal((await call('/api/auth/handoff/exchange', { method: 'POST', body: { code: 'x'.repeat(43) }, origin: ORIGIN })).status, 401);
    await signIn('OWNER_A', accounts.OWNER_A.email, accounts.OWNER_A.password);
  });

  test('a sign-in on another school\'s address says where the account belongs (the host never changes the school)', async () => {
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `https://${schools.A.slug}.${BASE}` }, body: JSON.stringify({ email: accounts.OWNER_B.email, password: accounts.OWNER_B.password }) });
    const body = await login.json();
    assert.equal(login.status, 200);
    assert.equal(body.context.homeOrigin, `https://${schools.B.slug}.${BASE}`);
    assert.equal(body.context.branding, null, 'school B branding (default), not school A\'s');
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const moved = await call('/api/auth/handoff', { method: 'POST', body: { target: body.context.homeOrigin }, cookie, origin: `https://${schools.A.slug}.${BASE}` });
    assert.equal(moved.status, 200);
  });

  test('removing the custom domain: the record is kept, the origin is no longer allowed', async () => {
    const removed = await admin(`${P()}/domains/${state.custom.id}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    assert.equal(removed.body.domains[0].status, 'REMOVED');
    assert.ok(vercelCalls.some(([m]) => m === 'DELETE'));
    assert.equal(await isAllowedOrigin(`https://${state.custom.host}`), false);
    const actions = (await prisma.auditEvent.findMany({ where: { schoolId: schools.A.id, action: { startsWith: 'SCHOOL_DOMAIN_' } } })).map((e) => e.action);
    for (const a of ['SCHOOL_DOMAIN_ADDED', 'SCHOOL_DOMAIN_VERIFIED', 'SCHOOL_DOMAIN_ACTIVATED', 'SCHOOL_DOMAIN_REMOVED']) assert.ok(actions.includes(a), a);
  });
});
