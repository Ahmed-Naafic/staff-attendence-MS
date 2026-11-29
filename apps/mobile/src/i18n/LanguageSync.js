/*
 * The account's language, shared with the web app (PUT /api/auth/preferences; the session user carries
 * `language`). When the server's language differs from this phone's, the phone takes it and restarts
 * in it — once per change (the last applied value is kept on the phone).
 */
import { useEffect } from 'react';
import { useSession } from '../auth/SessionProvider';
import { getDatabase, readValue, writeValue } from '../db/database';
import { changeLanguage, getLanguage, isLanguage } from './index';

const LAST = 'device:language-account';

export function LanguageSync({ openDatabase = getDatabase, restart = true }) {
  const { user } = useSession();
  const language = user?.language;
  useEffect(() => {
    if (!isLanguage(language) || language === getLanguage()) return undefined;
    let cancelled = false;
    (async () => {
      const db = await openDatabase();
      if ((await readValue(db, LAST)) === language) return;
      await writeValue(db, LAST, language);
      if (!cancelled) await changeLanguage(language, { restart });
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [language, openDatabase, restart]);
  return null;
}
