import { useState } from 'react';
import { Languages } from 'lucide-react';
import { getLanguage, LANGUAGES, storeLanguage, t } from '../../i18n/index.js';
import { saveLanguage } from '../../features/auth/authApi.js';
import { useSession } from '../../features/auth/SessionProvider.jsx';

/**
 * The application language (English, Somali, Arabic). Signed in, the choice is saved on the account
 * (shared with the mobile app); the page then reloads so every text, the direction (Arabic: right to
 * left) and the fonts follow it.
 */
export function LanguageSwitcher({ className = '' }) {
  const session = useSessionSafe();
  const [busy, setBusy] = useState(false);
  const current = getLanguage();

  async function choose(code) {
    if (code === current || busy) return;
    setBusy(true);
    storeLanguage(code);
    if (session?.status === 'signed-in') {
      try {
        await saveLanguage(code);
      } catch {
        // Saved on this browser; the account keeps its earlier language until the next change.
      }
    }
    window.location.reload();
  }

  return (
    <label className={`inline-flex items-center gap-1.5 text-small text-fg-secondary ${className}`}>
      <Languages aria-hidden="true" className="size-4 shrink-0" />
      <span className="sr-only">{t('Language')}</span>
      <select
        aria-label={t('Language')}
        className="rounded-md border border-border bg-surface px-2 py-1 text-small text-fg focus-visible:outline-2 focus-visible:outline-focus"
        value={current}
        disabled={busy}
        onChange={(e) => choose(e.target.value)}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code} lang={l.code} dir={l.dir}>
            {l.nativeLabel}
          </option>
        ))}
      </select>
    </label>
  );
}

// The switcher also appears on public pages; the session may be unavailable there.
function useSessionSafe() {
  try {
    return useSession();
  } catch {
    return null;
  }
}
