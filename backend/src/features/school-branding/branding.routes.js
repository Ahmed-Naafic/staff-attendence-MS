import { Router } from 'express';
import { badRequest, notFound } from '../../common/httpError.js';
import { isUuid, jsonBody } from '../../common/validate.js';
import { readAssetUpload, readDomain, readDraftSave, readPublish, readRollback, readSlug, readStatus } from './brandingInput.js';
import { brandingOfSchool, confirmAsset, createAssetUpload, getBrandingVersion, getSchoolBranding, publishBranding, publishedAssetBytes, rollbackBranding, saveDraft, setBrandingStatus } from './branding.service.js';
import { activateDomain, addDomain, domainsOf, removeDomain, resolveHost, setSlug, verifyDomain } from './domains.service.js';
import { contrastFailures, generatePalettes } from './palette.js';

/**
 * Super Admin school branding and domains, mounted at /api/platform/schools/:schoolId (the platform
 * router already requires a signed-in SUPER_ADMIN). School Owners, Managers, Accountants and staff
 * have no route that changes branding: they only read their own school's published branding
 * (GET /api/auth/session → context.branding).
 */
export const schoolBrandingRouter = Router({ mergeParams: true });

// Not a school id (e.g. /schools/code-suggestion): leave this router so the platform routes handle it.
schoolBrandingRouter.use((req, res, next) => (isUuid(req.params.schoolId) ? next() : next('router')));
const sid = (req) => req.params.schoolId;

schoolBrandingRouter.get('/branding', async (req, res) => res.json(await getSchoolBranding(sid(req))));
schoolBrandingRouter.put('/branding/draft', async (req, res) => res.json(await saveDraft(sid(req), readDraftSave(jsonBody(req)), req.user, req)));
schoolBrandingRouter.post('/branding/publish', async (req, res) => res.json(await publishBranding(sid(req), readPublish(jsonBody(req)), req.user, req)));
schoolBrandingRouter.post('/branding/rollback', async (req, res) => res.json(await rollbackBranding(sid(req), readRollback(jsonBody(req)), req.user, req)));
schoolBrandingRouter.put('/branding/status', async (req, res) => res.json(await setBrandingStatus(sid(req), readStatus(jsonBody(req)), req.user, req)));
schoolBrandingRouter.get('/branding/versions/:version', async (req, res) => {
  const version = Number(req.params.version);
  if (!Number.isInteger(version) || version < 1) throw notFound('Version not found.');
  res.json(await getBrandingVersion(sid(req), version));
});
// Palettes and their contrast for given colours (the editor generates them itself too; this is the rule that counts).
schoolBrandingRouter.post('/branding/palettes', async (req, res) => {
  const body = jsonBody(req);
  const palettes = body.palettes ?? generatePalettes(body.colors);
  res.json({ palettes, generated: generatePalettes(body.colors), contrast: contrastFailures(palettes) });
});
schoolBrandingRouter.post('/branding/assets', async (req, res) => res.status(201).json(await createAssetUpload(sid(req), readAssetUpload(jsonBody(req)), req.user)));
schoolBrandingRouter.post('/branding/assets/:assetId/confirm', async (req, res) => {
  if (!isUuid(req.params.assetId)) throw notFound('File not found.');
  res.json(await confirmAsset(sid(req), req.params.assetId, req.user, req));
});

schoolBrandingRouter.get('/domains', async (req, res) => res.json(await domainsOf(sid(req))));
schoolBrandingRouter.put('/slug', async (req, res) => res.json(await setSlug(sid(req), readSlug(jsonBody(req)), req.user, req)));
schoolBrandingRouter.post('/domains', async (req, res) => res.status(201).json(await addDomain(sid(req), readDomain(jsonBody(req)), req.user, req)));
const domainId = (req) => {
  if (!isUuid(req.params.domainId)) throw notFound('Domain not found.');
  return req.params.domainId;
};
schoolBrandingRouter.post('/domains/:domainId/verify', async (req, res) => res.json(await verifyDomain(sid(req), domainId(req), req.user, req)));
schoolBrandingRouter.post('/domains/:domainId/activate', async (req, res) => res.json(await activateDomain(sid(req), domainId(req), req.user, req)));
schoolBrandingRouter.delete('/domains/:domainId', async (req, res) => res.json(await removeDomain(sid(req), domainId(req), req.user, req)));

/**
 * Public branding (no sign-in), mounted in app.js:
 *   GET /api/branding?host=<hostname>  → the platform name, plus `school`: the public display branding
 *       of the school that owns that host when its branding is ACTIVE (else null). Display only.
 *   GET /api/branding/assets/:assetId/:sha.:ext → a published image (immutable, cached for a year).
 */
export async function publicBrandingForHost(host) {
  if (typeof host !== 'string' || !host || host.length > 260) return null;
  const resolved = await resolveHost(host);
  return resolved ? brandingOfSchool(resolved.schoolId) : null;
}

export async function servePublishedAsset(req, res) {
  const m = /^([0-9a-f]{64})\.(png|jpg|webp)$/.exec(req.params.file ?? '');
  if (!isUuid(req.params.assetId) || !m) throw notFound();
  const { bytes, contentType } = await publishedAssetBytes(req.params.assetId, m[1], m[2]);
  res.set({
    'Content-Type': contentType,
    'Content-Length': String(bytes.length),
    // The URL changes with the content, so it can be cached for good (also by the CDN).
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  res.end(bytes);
}

export const assertHost = (value) => {
  if (value !== undefined && typeof value !== 'string') throw badRequest('"host" must be a host name.');
};
