/**
 * Where an account works (docs/branding/domains.md): when the session names another EduTrack address
 * as the account's home (its school's custom domain or subdomain, or the central app), the user is moved
 * there with a one-time code. Only between https addresses; local development stays where it is.
 */
export function shouldMoveTo(homeOrigin, here = typeof window === 'undefined' ? '' : window.location.origin) {
  return typeof homeOrigin === 'string' && homeOrigin.startsWith('https://') && typeof here === 'string' && here.startsWith('https://') && homeOrigin !== here;
}
