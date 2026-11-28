import { apiRequest } from '../../../lib/api.js';

/** Saves the platform name (PUT /api/platform/settings/branding) and returns the saved name. */
export async function saveBranding(platformName) {
  return (await apiRequest('/platform/settings/branding', { method: 'PUT', body: { platformName } })).branding.platformName;
}

/**
 * Uploads (`image` a data URL) or removes (`image` null) the platform logo or favicon
 * (PUT / DELETE /api/platform/settings/branding/{kind}) and returns the new public branding.
 */
export async function saveBrandingImage(kind, image) {
  const path = `/platform/settings/branding/${kind}`;
  const response = image === null ? await apiRequest(path, { method: 'DELETE' }) : await apiRequest(path, { method: 'PUT', body: { image } });
  return response.branding;
}
