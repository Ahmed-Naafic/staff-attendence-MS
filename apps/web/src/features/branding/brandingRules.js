import { t } from '../../i18n/index.js';
// Branding rules, mirroring the API's (backend/src/features/platform-settings/brandingInput.js)
// so problems show immediately. The API validates again and has the final say.

/** Shown whenever no valid platform name is available (not set, or the request failed). */
export const DEFAULT_PLATFORM_NAME = 'Kormeer platform';
export const PLATFORM_NAME_MAX = 60;
const CONTROL = /\p{Cc}/u;

/** Length in characters (an emoji counts once), as the API counts it. */
export const nameLength = (value) => [...value.trim()].length;

/** Problem with a platform name, or null when it is valid: trimmed, 1–60 characters, no control characters. */
export function platformNameProblem(value) {
  if (typeof value !== 'string') return t('Platform name must be text.');
  const name = value.trim();
  if (!name) return t('Platform name is required.');
  if (nameLength(name) > PLATFORM_NAME_MAX) return t('Platform name must be at most {PLATFORM_NAME_MAX} characters.', { PLATFORM_NAME_MAX });
  if (CONTROL.test(name)) return t('Platform name cannot contain line breaks, tabs or other control characters.');
  return null;
}

/** A stored or received name when it meets the rules, otherwise null. */
export const validPlatformName = (value) => (platformNameProblem(value) ? null : value.trim());

/** A logo or favicon path from GET /api/branding (e.g. "/branding/logo?v=abc") when it is one, otherwise null. */
export const validImagePath = (value) => (typeof value === 'string' && /^\/branding\/(logo|favicon)(\?v=[a-z0-9]+)?$/.test(value) ? value : null);
