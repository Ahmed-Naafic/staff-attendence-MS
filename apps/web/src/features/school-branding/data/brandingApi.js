import { apiRequest } from '../../../lib/api.js';

/* Super Admin school branding and domains (backend: features/school-branding/branding.routes.js). */
const base = (schoolId) => `/platform/schools/${encodeURIComponent(schoolId)}`;

export const loadBranding = (schoolId) => apiRequest(`${base(schoolId)}/branding`);
export const saveDraft = (schoolId, revision, draft) => apiRequest(`${base(schoolId)}/branding/draft`, { method: 'PUT', body: { revision, draft } });
export const publishBranding = (schoolId, revision) => apiRequest(`${base(schoolId)}/branding/publish`, { method: 'POST', body: { revision } });
export const rollbackBranding = (schoolId, version, reason) => apiRequest(`${base(schoolId)}/branding/rollback`, { method: 'POST', body: { version, reason } });
export const setBrandingStatus = (schoolId, status) => apiRequest(`${base(schoolId)}/branding/status`, { method: 'PUT', body: { status } });
export const loadVersion = (schoolId, version) => apiRequest(`${base(schoolId)}/branding/versions/${version}`);

/**
 * Uploads one branding image: asks for a one-time upload link, PUTs the file there (straight to
 * storage), then asks the server to check it → the confirmed asset (or throws with the reason).
 */
export async function uploadAsset(schoolId, kind, file, fileName = file.name) {
  const start = await apiRequest(`${base(schoolId)}/branding/assets`, { method: 'POST', body: { kind, fileName, contentType: file.type || '', size: file.size } });
  const put = await fetch(start.upload.url, { method: 'PUT', headers: start.upload.headers, body: file });
  if (!put.ok) throw new Error('The file could not be uploaded. Try again.');
  return (await apiRequest(`${base(schoolId)}/branding/assets/${start.asset.id}/confirm`, { method: 'POST' })).asset;
}

export const loadDomains = (schoolId) => apiRequest(`${base(schoolId)}/domains`);
export const setSlug = (schoolId, slug) => apiRequest(`${base(schoolId)}/slug`, { method: 'PUT', body: { slug } });
export const addDomain = (schoolId, hostname) => apiRequest(`${base(schoolId)}/domains`, { method: 'POST', body: { hostname } });
export const verifyDomain = (schoolId, id) => apiRequest(`${base(schoolId)}/domains/${id}/verify`, { method: 'POST' });
export const activateDomain = (schoolId, id) => apiRequest(`${base(schoolId)}/domains/${id}/activate`, { method: 'POST' });
export const removeDomain = (schoolId, id) => apiRequest(`${base(schoolId)}/domains/${id}`, { method: 'DELETE' });
