import { env } from '../config/env.js';
import { forbidden } from '../common/httpError.js';
import { isAllowedOrigin } from '../features/school-branding/domains.service.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cross-site request forgery guard for the cookie session: a state-changing request must come
 * from an EduTrack web origin (Origin header) and carry JSON. Browsers always send Origin on
 * cross-site POSTs, and a plain HTML form cannot send application/json.
 * EduTrack origins: the central web app (WEB_ORIGIN), a school's subdomain and an ACTIVE custom
 * domain — exact https origins only, never a pattern (domains.service.js → isAllowedOrigin).
 */
export async function sameOrigin(req, res, next) {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin && origin !== env.webOrigin) {
    try {
      if (!(await isAllowedOrigin(origin))) return next(forbidden('Requests from this origin are not allowed.'));
    } catch (error) {
      return next(error);
    }
  }
  if (req.get('content-length') !== '0' && req.get('content-length') && !req.is('application/json')) {
    return next(forbidden('Send JSON.'));
  }
  next();
}
