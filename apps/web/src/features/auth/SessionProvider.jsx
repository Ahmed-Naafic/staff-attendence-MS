import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTheme } from '../../app/providers/ThemeProvider.jsx';
import { getLanguage, isLanguage, storeLanguage } from '../../i18n/index.js';
import { onUnauthorized } from '../../lib/api.js';
import { useBranding } from '../branding/BrandingProvider.jsx';
import { changePassword as apiChangePassword, exchangeHandoff, fetchSession, signIn as apiSignIn, signOut as apiSignOut, startHandoff } from './authApi.js';
import { shouldMoveTo } from './homeOrigin.js';
import { workspaceUser } from './workspaceUser.js';
import { reconcilePush, unsubscribeBrowser } from '../../pwa/webPushClient.js';

// Single source of "who is signed in" for the web app: the API session (an httpOnly cookie the
// browser sends with every /api request). The browser never sees the session token itself.
const SessionContext = createContext(null);

const LANGUAGE_SYNC = 'edutrack-language-synced';


/**
 * status: 'checking' (restoring the session on load) | 'signed-in' | 'signed-out' | 'unavailable'
 * (the API could not be reached while checking; `retry` checks again) | 'moving' (being handed to the
 * account's own address).
 */
export function SessionProvider({ children }) {
  const [state, setState] = useState({ status: 'checking', user: null, context: null, ended: false });
  const [attempt, setAttempt] = useState(0);
  const { setTheme } = useTheme();
  const { setAccountBranding } = useBranding();

  // The account's theme (shared with the mobile app) applies whenever the session is read or changes.
  const accountTheme = state.user?.theme;
  useEffect(() => {
    if (accountTheme === 'light' || accountTheme === 'dark') setTheme(accountTheme);
  }, [accountTheme, setTheme]);

  // The account's language (shared with the mobile app): the page reloads once to apply it everywhere.
  const accountLanguage = state.user?.language;
  useEffect(() => {
    if (!isLanguage(accountLanguage) || accountLanguage === getLanguage()) return;
    storeLanguage(accountLanguage);
    try {
      if (sessionStorage.getItem(LANGUAGE_SYNC) === accountLanguage) return;
      sessionStorage.setItem(LANGUAGE_SYNC, accountLanguage);
    } catch {
      // Without session storage the reload still happens at most once per language change.
    }
    window.location.reload();
  }, [accountLanguage]);

  // The branding of the account's own school (null: EduTrack's); undefined when signed out (the host decides).
  const signedIn = state.status === 'signed-in';
  const accountBranding = state.context?.branding ?? null;
  // A browser subscription left by another account that never signed out here is ended (web push).
  const signedInId = signedIn ? state.user?.id : null;
  useEffect(() => {
    if (signedInId) reconcilePush();
  }, [signedInId]);
  useEffect(() => {
    setAccountBranding(signedIn ? accountBranding : undefined);
  }, [signedIn, accountBranding, setAccountBranding]);

  const settle = useCallback(async ({ user, context }) => {
    if (user && shouldMoveTo(context?.homeOrigin)) {
      setState({ status: 'moving', user: null, context: null, ended: false });
      try {
        const { url } = await startHandoff(context.homeOrigin);
        window.location.assign(url);
        return;
      } catch {
        // Could not move (e.g. the address is not reachable yet): stay here, signed in.
      }
    }
    setState({ status: user ? 'signed-in' : 'signed-out', user, context, ended: false });
  }, []);

  useEffect(() => {
    let active = true;
    fetchSession().then(
      (session) => active && settle(session),
      () => active && setState({ status: 'unavailable', user: null, context: null, ended: false }),
    );
    return () => {
      active = false;
    };
  }, [attempt, settle]);

  // Any API call answered with 401 means the session expired or was revoked.
  useEffect(
    () =>
      onUnauthorized(() =>
        setState((current) => (current.status === 'signed-in' ? { status: 'signed-out', user: null, context: null, ended: true } : current)),
      ),
    [],
  );

  const signIn = useCallback(
    async (email, password, schoolId) => {
      const session = await apiSignIn(email, password, schoolId);
      await settle(session);
      return workspaceUser(session.user);
    },
    [settle],
  );

  /** Signs in on this host with a hand-off code (the /auth/continue page). */
  const continueWith = useCallback(async (code) => {
    const session = await exchangeHandoff(code);
    setState({ status: 'signed-in', user: session.user, context: session.context ?? null, ended: false });
    return workspaceUser(session.user);
  }, []);

  const signOut = useCallback(async () => {
    try {
      // This browser stops receiving the account's notifications (the server ends them with the session).
      await unsubscribeBrowser();
      await apiSignOut();
    } finally {
      setState({ status: 'signed-out', user: null, context: null, ended: false });
    }
  }, []);

  // Replaces a temporary password; the signed-in user no longer has to change it.
  const changePassword = useCallback(async (currentPassword, newPassword) => {
    const user = await apiChangePassword(currentPassword, newPassword);
    setState((s) => ({ status: 'signed-in', user, context: s.context, ended: false }));
    return workspaceUser(user);
  }, []);

  /** Updates the signed-in user after a preference change (theme, language). */
  const updateUser = useCallback((user) => setState((s) => (s.user ? { ...s, user: { ...s.user, ...user } } : s)), []);

  const retry = useCallback(() => {
    setState({ status: 'checking', user: null, context: null, ended: false });
    setAttempt((n) => n + 1);
  }, []);

  // A staff member with Fee Management access works in the Accountant workspace (workspaceUser).
  const value = useMemo(
    () => ({ ...state, user: workspaceUser(state.user), signIn, continueWith, signOut, changePassword, updateUser, retry }),
    [state, signIn, continueWith, signOut, changePassword, updateUser, retry],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** { status, user, context: { homeOrigin, branding } | null, ended, signIn, continueWith, signOut, changePassword, updateUser, retry }. */
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside <SessionProvider>.');
  return session;
}
