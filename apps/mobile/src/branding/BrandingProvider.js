/*
 * The signed-in account's school branding on this phone (docs/branding/branding.md → Mobile).
 *
 * - Source: the session's context.branding (sign-in, start, the 5-minute and foreground account
 *   checks): the published branding of the account's own school, or null for EduTrack's.
 * - A new version (its id changed): its logos are downloaded once and everything is stored in the
 *   encrypted database (kv `branding:<userId>`), so the branding shows offline and at the next start
 *   before the server answers.
 * - Offline: the last stored branding. Signed out: EduTrack's (account caches are cleared at sign-out).
 */
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useSession } from '../auth/SessionProvider';
import { getDatabase, readValue, writeValue } from '../db/database';
import { pick } from '../i18n';
import { useTheme } from '../theme/ThemeProvider';
import { logoDataUri } from './brandingTheme';

const BrandingContext = createContext({ branding: null, logo: null, displayName: 'Kormeer platform', shortName: 'Kormeer platform', tagline: '' });
export const useBranding = () => useContext(BrandingContext);
const cacheKey = (userId) => `branding:${userId}`;

export function BrandingProvider({ children, openDatabase = getDatabase }) {
  const { user, context, baseUrl, fetchImpl = globalThis.fetch } = useSession();
  const { setBrand, scheme } = useTheme();
  const [state, setState] = useState({ branding: null, logos: {} });
  const userId = user?.id ?? null;

  // The stored branding of this account (offline, and at start before the server answers).
  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setState({ branding: null, logos: {} });
      return undefined;
    }
    openDatabase()
      .then((db) => readValue(db, cacheKey(userId)))
      .then((stored) => {
        if (cancelled || !stored) return;
        const parsed = JSON.parse(stored);
        setState((s) => (s.branding ? s : parsed));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, openDatabase]);

  // The server's answer: a new version is downloaded and stored; null means EduTrack's branding.
  const serverBranding = context === undefined ? undefined : (context?.branding ?? null);
  const serverId = serverBranding === undefined ? undefined : (serverBranding?.id ?? null);
  useEffect(() => {
    if (!userId || serverId === undefined) return undefined;
    let cancelled = false;
    (async () => {
      const db = await openDatabase();
      if (serverId === null) {
        await writeValue(db, cacheKey(userId), '');
        if (!cancelled) setState({ branding: null, logos: {} });
        return;
      }
      const stored = await readValue(db, cacheKey(userId)).catch(() => null);
      const previous = stored ? JSON.parse(stored) : null;
      if (previous?.branding?.id === serverId) {
        if (!cancelled) setState(previous);
        return;
      }
      const base = baseUrl ?? '';
      const [logoLight, logoDark] = await Promise.all([logoDataUri(base, serverBranding.assets?.logoLight, fetchImpl), logoDataUri(base, serverBranding.assets?.logoDark, fetchImpl)]);
      const next = { branding: serverBranding, logos: { logoLight, logoDark } };
      await writeValue(db, cacheKey(userId), JSON.stringify(next));
      if (!cancelled) setState(next);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
    // The branding is fetched again only when its id (version) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, serverId, openDatabase, fetchImpl, baseUrl]);

  useEffect(() => {
    setBrand(state.branding ? { palettes: state.branding.palettes, font: state.branding.font } : null);
  }, [state.branding, setBrand]);

  const value = useMemo(() => {
    const identity = state.branding?.identity;
    const displayName = (identity && pick(identity.displayName)) || 'Kormeer platform';
    return {
      branding: state.branding,
      logo: (scheme === 'dark' ? state.logos.logoDark || state.logos.logoLight : state.logos.logoLight) || null,
      displayName,
      shortName: (identity && (pick(identity.shortName) || pick(identity.displayName))) || 'Kormeer platform',
      tagline: (identity && pick(identity.tagline)) || '',
    };
  }, [state, scheme]);
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}
