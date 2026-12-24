import { randomBytes } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { conflict, HttpError, notFound } from '../../common/httpError.js';
import { env } from '../../config/env.js';
import { getPrisma } from '../../config/prisma.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { recordAuditEvent } from '../audit-logs/auditService.js';

/*
 * School domains (docs/branding/domains.md).
 *
 *   Subdomain  {slug}.BRAND_BASE_DOMAIN — one reserved slug per school (Super Admin).
 *   Custom     one host name per school: PENDING → (TXT + CNAME found) VERIFIED → (added to the web
 *              project through the Vercel Domains API; Vercel issues HTTPS) ACTIVE. A later failed
 *              check makes it FAILED; removal keeps the record (REMOVED).
 *
 * A host name only chooses which branding a page shows. It never decides whose data a request may
 * read: that always comes from the signed-in account.
 */

const TXT_PREFIX = '_edutrack-verify';
const TXT_VALUE = (token) => `edutrack-verify=${token}`;
// Vercel's address for apex domains (which cannot have a CNAME).
const APEX_ADDRESS = (process.env.CUSTOM_DOMAIN_A_RECORD || '76.76.21.21').trim();

let deps = { resolveTxt: (h) => dns.resolveTxt(h), resolveCname: (h) => dns.resolveCname(h), resolve4: (h) => dns.resolve4(h), fetch: (...a) => globalThis.fetch(...a) };
/** Tests only: replaces DNS lookups and the Vercel API (null restores the real ones). */
export function setDomainDeps(next) {
  deps = next ? { ...deps, ...next } : { resolveTxt: (h) => dns.resolveTxt(h), resolveCname: (h) => dns.resolveCname(h), resolve4: (h) => dns.resolve4(h), fetch: (...a) => globalThis.fetch(...a) };
  invalidateOrigins();
}

const actorOf = (user) => ({ id: user.id, name: user.name, role: user.role });
const hostOf = (origin) => {
  try {
    const u = new URL(origin);
    return u.host.toLowerCase();
  } catch {
    return null;
  }
};
export const centralOrigin = () => env.webOrigin.replace(/\/$/, '');
/** Every address of the central web app: WEB_ORIGIN and its aliases (WEB_ORIGIN_ALIASES). */
export const centralOrigins = () => [centralOrigin(), ...env.webOriginAliases];
const isCentralHost = (host) => centralOrigins().some((o) => hostOf(o)?.replace(/:\d+$/, '') === host);
export const subdomainHost = (slug) => (env.brandBaseDomain && slug ? `${slug}.${env.brandBaseDomain}` : null);

// ---- resolving hosts and origins ---------------------------------------------------------------------------

/** The school a host name belongs to: { schoolId, via } or null (the central app or unknown). */
export async function resolveHost(rawHost) {
  const host = typeof rawHost === 'string' ? rawHost.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '') : '';
  if (!host || host.length > 253 || isCentralHost(host)) return null;
  const prisma = getPrisma();
  const base = env.brandBaseDomain;
  if (base && host.endsWith(`.${base}`)) {
    const slug = host.slice(0, -(base.length + 1));
    if (!/^[a-z0-9-]+$/.test(slug)) return null;
    const school = await prisma.school.findUnique({ where: { slug }, select: { id: true } });
    return school ? { schoolId: school.id, via: 'subdomain' } : null;
  }
  const domain = await prisma.schoolDomain.findFirst({ where: { hostname: host, status: 'ACTIVE' }, select: { schoolId: true } });
  return domain ? { schoolId: domain.schoolId, via: 'custom' } : null;
}

/** Where a school's users work: its active custom domain, else its subdomain, else the central app. */
export async function homeOriginOf(schoolId, client = getPrisma()) {
  if (!schoolId) return centralOrigin();
  const [school, domain] = await Promise.all([
    client.school.findUnique({ where: { id: schoolId }, select: { slug: true } }),
    client.schoolDomain.findFirst({ where: { schoolId, status: 'ACTIVE' }, select: { hostname: true } }),
  ]);
  if (domain) return `https://${domain.hostname}`;
  if (school?.slug && env.brandBaseDomain) return `https://${subdomainHost(school.slug)}`;
  return centralOrigin();
}

/** Every origin a school's pages may be served from (exact https origins), central app first. */
export async function originsOfSchool(schoolId, client = getPrisma()) {
  const out = [centralOrigin()];
  if (!schoolId) return out;
  const [school, domain] = await Promise.all([
    client.school.findUnique({ where: { id: schoolId }, select: { slug: true } }),
    client.schoolDomain.findFirst({ where: { schoolId, status: 'ACTIVE' }, select: { hostname: true } }),
  ]);
  if (school?.slug && env.brandBaseDomain) out.push(`https://${subdomainHost(school.slug)}`);
  if (domain) out.push(`https://${domain.hostname}`);
  return out;
}

const originCache = new Map(); // origin → { ok, until }
const ORIGIN_CACHE_MS = 60_000;
export function invalidateOrigins() {
  originCache.clear();
}

/**
 * Whether a browser Origin may send state-changing requests: the central web app, a school's
 * subdomain, or an ACTIVE custom domain — exact `https://host` origins only (no ports, paths or
 * patterns). Answers are cached for a minute and dropped whenever a slug or domain changes.
 */
export async function isAllowedOrigin(origin) {
  if (typeof origin !== 'string') return false;
  if (centralOrigins().includes(origin)) return true;
  const cached = originCache.get(origin);
  if (cached && cached.until > Date.now()) return cached.ok;
  let ok = false;
  const m = /^https:\/\/([a-z0-9.-]+)$/.exec(origin);
  if (m) {
    const host = m[1];
    const base = env.brandBaseDomain;
    if (base && host.endsWith(`.${base}`)) {
      const slug = host.slice(0, -(base.length + 1));
      ok = /^[a-z0-9-]+$/.test(slug) && Boolean(await getPrisma().school.findUnique({ where: { slug }, select: { id: true } }));
    } else {
      ok = Boolean(await getPrisma().schoolDomain.findFirst({ where: { hostname: host, status: 'ACTIVE' }, select: { id: true } }));
    }
  }
  if (originCache.size > 2000) originCache.clear();
  originCache.set(origin, { ok, until: Date.now() + ORIGIN_CACHE_MS });
  return ok;
}

// ---- slug ---------------------------------------------------------------------------------------------------

/** PUT /api/platform/schools/:id/slug { slug }: the school's subdomain (null removes it). */
export async function setSlug(schoolId, { slug }, user, req) {
  const prisma = getPrisma();
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true, slug: true } });
  if (!school) throw notFound('School not found.');
  if (school.slug === slug) return domainsOf(schoolId);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.school.update({ where: { id: schoolId }, data: { slug } });
      await recordAuditEvent({
        client: tx,
        action: AUDIT_ACTIONS.SCHOOL_SLUG_CHANGED,
        actor: actorOf(user),
        target: { type: 'school', id: school.id, name: school.name },
        schoolId,
        description: slug ? `Subdomain of ${school.name} set to ${slug}${env.brandBaseDomain ? `.${env.brandBaseDomain}` : ''}.` : `Subdomain of ${school.name} removed.`,
        change: { field: 'slug', from: school.slug, to: slug },
        req,
      });
    });
  } catch (error) {
    if (error?.code === 'P2002') throw conflict('SLUG_TAKEN', `"${slug}" is used by another school. Choose another.`, { slug: 'Already used by another school.' });
    throw error;
  }
  invalidateOrigins();
  return domainsOf(schoolId);
}

// ---- custom domains -----------------------------------------------------------------------------------------

const hostingConfigured = () => Boolean(env.vercelApiToken && env.vercelProjectId);
const vercelUrl = (path) => `${env.vercelApiUrl}${path}${env.vercelTeamId ? `${path.includes('?') ? '&' : '?'}teamId=${encodeURIComponent(env.vercelTeamId)}` : ''}`;
async function vercel(method, path, body) {
  let response;
  try {
    response = await deps.fetch(vercelUrl(path), { method, headers: { authorization: `Bearer ${env.vercelApiToken}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new HttpError(502, 'HOSTING_UNAVAILABLE', 'The hosting provider did not answer. Try again in a moment.');
  }
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data };
}

const domainView = (d) => ({
  id: d.id,
  hostname: d.hostname,
  status: d.status,
  verifiedAt: d.verifiedAt?.toISOString() ?? null,
  activatedAt: d.activatedAt?.toISOString() ?? null,
  sslStatus: d.sslStatus,
  lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
  lastError: d.lastError,
  createdAt: d.createdAt.toISOString(),
  createdBy: d.createdByName,
  removedAt: d.removedAt?.toISOString() ?? null,
  removedBy: d.removedByName,
  records:
    d.status === 'REMOVED'
      ? null
      : {
          txt: { type: 'TXT', name: `${TXT_PREFIX}.${d.hostname}`, value: TXT_VALUE(d.verificationToken) },
          cname: { type: 'CNAME', name: d.hostname, value: env.customDomainCnameTarget, apexAlternative: { type: 'A', value: APEX_ADDRESS } },
        },
});

/** GET /api/platform/schools/:id/domains → the slug, the subdomain and the custom domains (with history). */
export async function domainsOf(schoolId) {
  const prisma = getPrisma();
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, slug: true } });
  if (!school) throw notFound('School not found.');
  const domains = await prisma.schoolDomain.findMany({ where: { schoolId }, orderBy: { createdAt: 'desc' } });
  return {
    slug: school.slug,
    baseDomain: env.brandBaseDomain ?? null,
    subdomain: subdomainHost(school.slug),
    centralOrigin: centralOrigin(),
    homeOrigin: await homeOriginOf(schoolId, prisma),
    hostingConfigured: hostingConfigured(),
    cnameTarget: env.customDomainCnameTarget,
    domains: domains.map(domainView),
  };
}

async function liveDomain(prisma, schoolId, id) {
  const d = await prisma.schoolDomain.findFirst({ where: { id, schoolId } });
  if (!d || d.status === 'REMOVED') throw notFound('Domain not found.');
  return d;
}

async function audit(tx, action, user, school, description, change, req) {
  await recordAuditEvent({ client: tx, action, actor: actorOf(user), target: { type: 'school', id: school.id, name: school.name }, schoolId: school.id, description, change, req });
}

/** POST …/domains { hostname }: one custom domain per school; it starts PENDING with its DNS records to create. */
export async function addDomain(schoolId, { hostname }, user, req) {
  const prisma = getPrisma();
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
  if (!school) throw notFound('School not found.');
  const base = env.brandBaseDomain;
  if ((base && (hostname === base || hostname.endsWith(`.${base}`))) || isCentralHost(hostname)) throw conflict('DOMAIN_RESERVED', 'This domain is Kormeer platform\'s own. Use the school\'s subdomain instead.', { hostname: 'Kormeer platform\'s own domain.' });
  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.schoolDomain.findFirst({ where: { schoolId, status: { not: 'REMOVED' } } });
      if (existing) throw conflict('DOMAIN_EXISTS', `${school.name} already has the custom domain ${existing.hostname}. Remove it first.`);
      const d = await tx.schoolDomain.create({ data: { schoolId, hostname, verificationToken: randomBytes(18).toString('hex'), createdById: user.id, createdByName: user.name } });
      await audit(tx, AUDIT_ACTIONS.SCHOOL_DOMAIN_ADDED, user, school, `Custom domain ${hostname} added for ${school.name} (waiting for DNS verification).`, { domainId: d.id, hostname }, req);
    });
  } catch (error) {
    if (error?.code === 'P2002') throw conflict('DOMAIN_TAKEN', 'This domain is used by another school.', { hostname: 'Used by another school.' });
    throw error;
  }
  return domainsOf(schoolId);
}

const flat = (records) => records.map((r) => (Array.isArray(r) ? r.join('') : String(r)));
async function lookup(fn, host) {
  try {
    return await fn(host);
  } catch {
    return [];
  }
}

/** Vercel's own CNAME targets: cname.vercel-dns.com and a project's, e.g. 31bfa55ed9220195.vercel-dns-017.com. */
const VERCEL_TARGET = /^[a-z0-9-]+\.vercel-dns(-\d+)?\.com$/;
const routesHere = (cname) => cname === env.customDomainCnameTarget || VERCEL_TARGET.test(cname);

/** Whether the domain's DNS records are in place: { txt, routing, problems }. */
async function checkDns(d) {
  const txt = flat(await lookup(deps.resolveTxt, `${TXT_PREFIX}.${d.hostname}`)).includes(TXT_VALUE(d.verificationToken));
  const cnames = (await lookup(deps.resolveCname, d.hostname)).map((c) => c.toLowerCase().replace(/\.$/, ''));
  const addresses = cnames.length ? [] : await lookup(deps.resolve4, d.hostname);
  const routing = cnames.some(routesHere) || addresses.includes(APEX_ADDRESS);
  const problems = [];
  if (!txt) problems.push(`The TXT record ${TXT_PREFIX}.${d.hostname} with the value ${TXT_VALUE(d.verificationToken)} was not found.`);
  if (!routing) problems.push(`${d.hostname} does not point to ${env.customDomainCnameTarget} (CNAME) or ${APEX_ADDRESS} (A record).`);
  return { txt, routing, problems };
}

/** POST …/domains/:domainId/verify: checks the TXT (ownership) and CNAME/A (routing) records. */
export async function verifyDomain(schoolId, domainId, user, req) {
  const prisma = getPrisma();
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
  const d = await liveDomain(prisma, schoolId, domainId);
  const { txt, routing, problems } = await checkDns(d);
  const now = new Date();
  if (txt && routing) {
    if (d.status === 'PENDING' || d.status === 'FAILED') {
      await prisma.$transaction(async (tx) => {
        await tx.schoolDomain.update({ where: { id: d.id }, data: { status: d.hostingAdded ? 'ACTIVE' : 'VERIFIED', verifiedAt: d.verifiedAt ?? now, lastCheckedAt: now, lastError: null } });
        await audit(tx, AUDIT_ACTIONS.SCHOOL_DOMAIN_VERIFIED, user, school, `Custom domain ${d.hostname} of ${school.name} verified (DNS records found).`, { domainId: d.id, hostname: d.hostname }, req);
      });
      invalidateOrigins();
    } else await prisma.schoolDomain.update({ where: { id: d.id }, data: { lastCheckedAt: now, lastError: null } });
  } else {
    const failed = d.status === 'ACTIVE' || d.status === 'VERIFIED';
    await prisma.$transaction(async (tx) => {
      await tx.schoolDomain.update({ where: { id: d.id }, data: { status: failed ? 'FAILED' : d.status, lastCheckedAt: now, lastError: problems.join(' ') } });
      if (failed) await audit(tx, AUDIT_ACTIONS.SCHOOL_DOMAIN_FAILED, user, school, `Custom domain ${d.hostname} of ${school.name} failed its check: ${problems.join(' ')}`, { domainId: d.id, hostname: d.hostname }, req);
    });
    if (failed) invalidateOrigins();
  }
  return domainsOf(schoolId);
}

/**
 * Whether https://<hostname> already serves EduTrack (the web app proxies /api to this server): its
 * /api/health answers as ours. Used when the Super Admin added the domain to the web project in Vercel
 * by hand (no hosting connection).
 */
async function servesEduTrack(hostname) {
  try {
    const response = await deps.fetch(`https://${hostname}/api/health`, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return false;
    const body = await response.json().catch(() => null);
    return body?.status === 'ok' && typeof body?.storage?.configured === 'boolean';
  } catch {
    return false;
  }
}

/**
 * POST …/domains/:domainId/activate: makes a VERIFIED domain the school's address.
 *   - With the hosting connection (VERCEL_API_TOKEN and VERCEL_WEB_PROJECT_ID): adds it to the web
 *     project through the Vercel Domains API; Vercel then issues its HTTPS certificate.
 *   - Without it: the Super Admin adds the domain to the web project in Vercel by hand (Settings →
 *     Domains); activation then checks that https://<domain> already opens EduTrack (409
 *     DOMAIN_NOT_SERVED otherwise, nothing changed). The DNS ownership check (TXT) applies either way.
 */
export async function activateDomain(schoolId, domainId, user, req) {
  const prisma = getPrisma();
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
  const d = await liveDomain(prisma, schoolId, domainId);
  if (d.status !== 'VERIFIED') throw conflict('DOMAIN_NOT_VERIFIED', 'Verify the DNS records first.');
  if (!hostingConfigured()) {
    if (!(await servesEduTrack(d.hostname))) {
      const message = `https://${d.hostname} does not open Kormeer platform yet. Add the domain to the web project in Vercel (Settings → Domains), wait until Vercel shows it as valid, then try again.`;
      await prisma.schoolDomain.update({ where: { id: d.id }, data: { lastCheckedAt: new Date(), lastError: message } });
      throw conflict('DOMAIN_NOT_SERVED', message);
    }
    await prisma.$transaction(async (tx) => {
      await tx.schoolDomain.update({ where: { id: d.id }, data: { status: 'ACTIVE', hostingAdded: false, activatedAt: new Date(), sslStatus: 'ISSUED_BY_HOSTING', lastCheckedAt: new Date(), lastError: null } });
      await audit(tx, AUDIT_ACTIONS.SCHOOL_DOMAIN_ACTIVATED, user, school, `Custom domain ${d.hostname} of ${school.name} activated (added to the hosting by hand).`, { domainId: d.id, hostname: d.hostname, sslStatus: 'ISSUED_BY_HOSTING', manual: true }, req);
    });
    invalidateOrigins();
    return domainsOf(schoolId);
  }
  const added = await vercel('POST', `/v10/projects/${encodeURIComponent(env.vercelProjectId)}/domains`, { name: d.hostname });
  // 409: the domain is already on a project — fine when it is this one (an earlier activation).
  const already = added.status === 409 && (await vercel('GET', `/v9/projects/${encodeURIComponent(env.vercelProjectId)}/domains/${encodeURIComponent(d.hostname)}`)).ok;
  if (!added.ok && !already) {
    const message = added.data?.error?.message ?? `The hosting provider refused the domain (${added.status}).`;
    await prisma.schoolDomain.update({ where: { id: d.id }, data: { lastCheckedAt: new Date(), lastError: message } });
    throw new HttpError(502, 'HOSTING_REFUSED', message);
  }
  const config = await vercel('GET', `/v6/domains/${encodeURIComponent(d.hostname)}/config`);
  const sslStatus = config.ok && config.data?.misconfigured === false ? 'ISSUED_BY_HOSTING' : 'WAITING_FOR_DNS';
  await prisma.$transaction(async (tx) => {
    await tx.schoolDomain.update({ where: { id: d.id }, data: { status: 'ACTIVE', hostingAdded: true, activatedAt: new Date(), sslStatus, lastCheckedAt: new Date(), lastError: null } });
    await audit(tx, AUDIT_ACTIONS.SCHOOL_DOMAIN_ACTIVATED, user, school, `Custom domain ${d.hostname} of ${school.name} activated.`, { domainId: d.id, hostname: d.hostname, sslStatus }, req);
  });
  invalidateOrigins();
  return domainsOf(schoolId);
}

/** DELETE …/domains/:domainId: removes it from the hosting project (when added) and keeps the record as REMOVED. */
export async function removeDomain(schoolId, domainId, user, req) {
  const prisma = getPrisma();
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
  const d = await liveDomain(prisma, schoolId, domainId);
  if (d.hostingAdded && hostingConfigured()) {
    const removed = await vercel('DELETE', `/v9/projects/${encodeURIComponent(env.vercelProjectId)}/domains/${encodeURIComponent(d.hostname)}`);
    if (!removed.ok && removed.status !== 404) throw new HttpError(502, 'HOSTING_REFUSED', removed.data?.error?.message ?? 'The hosting provider did not remove the domain. Try again.');
  }
  await prisma.$transaction(async (tx) => {
    await tx.schoolDomain.update({ where: { id: d.id }, data: { status: 'REMOVED', removedAt: new Date(), removedByName: user.name } });
    await audit(tx, AUDIT_ACTIONS.SCHOOL_DOMAIN_REMOVED, user, school, `Custom domain ${d.hostname} of ${school.name} removed.`, { domainId: d.id, hostname: d.hostname }, req);
  });
  invalidateOrigins();
  return domainsOf(schoolId);
}
