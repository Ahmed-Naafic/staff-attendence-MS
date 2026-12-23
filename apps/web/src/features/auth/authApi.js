import { apiRequest } from '../../lib/api.js';

/**
 * The session: { user ({ id, name, role, theme, language }) or null, context ({ homeOrigin, branding })
 * or null }. Not an error when signed out.
 */
export async function fetchSession() {
  const data = await apiRequest('/auth/session', { quietUnauthorized: true });
  return { user: data?.user ?? null, context: data?.context ?? null };
}

/**
 * identifier: an email (any account) or a phone number (staff). → { user, context }. A teacher's phone
 * in several schools fails with 409 CHOOSE_SCHOOL (details.schools); then again with that `schoolId`.
 */
export const signIn = async (identifier, password, schoolId) => {
  const data = await apiRequest('/auth/login', { method: 'POST', body: { identifier, password, ...(schoolId && { schoolId }) }, quietUnauthorized: true });
  return { user: data.user, context: data.context ?? null };
};

/** Saves the signed-in account's theme ('light' | 'dark'), shared with the mobile app. */
export const saveTheme = (theme) => apiRequest('/auth/preferences', { method: 'PUT', body: { theme } });

/** Saves the signed-in account's language ('so' | 'ar' | 'en'), shared with the mobile app. */
export const saveLanguage = (language) => apiRequest('/auth/preferences', { method: 'PUT', body: { language } });

export const signOut = () => apiRequest('/auth/logout', { method: 'POST', quietUnauthorized: true });

/** Replaces a temporary password (first sign-in or after a reset) → the user, now without mustChangePassword. */
export const changePassword = async (currentPassword, newPassword) =>
  (await apiRequest('/auth/password', { method: 'POST', body: { currentPassword, newPassword } })).user;

/** Moves the session to another address of the user's school (one-time code) → { url }. Ends this host's session. */
export const startHandoff = (target) => apiRequest('/auth/handoff', { method: 'POST', body: { target } });

/** Uses a hand-off code on this host → { user, context } and a session cookie. */
export const exchangeHandoff = (code) => apiRequest('/auth/handoff/exchange', { method: 'POST', body: { code }, quietUnauthorized: true });

/** The signed-in account's own details (Profile page) → { name, role, email, phone, staffId, jobTitle, school, branch, lastSignInAt, createdAt }. */
export const loadProfile = async () => (await apiRequest('/auth/profile')).profile;

/** Changes the signed-in account's own password (Profile); the account's other sessions end. */
export const changeOwnPassword = (currentPassword, newPassword) => apiRequest('/auth/password/change', { method: 'POST', body: { currentPassword, newPassword } });
