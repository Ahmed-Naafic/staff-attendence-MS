import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { getRoleProfile } from '../../app/config/navigation.js';
import { Alert, Button, Spinner } from '../../components/ui';
import { t } from '../../i18n/index.js';
import { useSession } from './SessionProvider.jsx';

/**
 * /auth/continue#code=… — the end of a one-time sign-in hand-off from another EduTrack address
 * (docs/branding/domains.md). The code is read from the URL fragment (never sent to a server in the
 * URL), removed from the address bar at once, and exchanged for a session on this host.
 */
export default function HandoffPage() {
  const { continueWith } = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = new URLSearchParams(window.location.hash.slice(1)).get('code');
    window.history.replaceState(null, '', window.location.pathname);
    if (!code) {
      setError(t('This sign-in link is not complete. Sign in again.'));
      return;
    }
    continueWith(code).then(
      (user) => navigate(getRoleProfile(user.role)?.home ?? '/', { replace: true }),
      (e) => setError(e.message || t('This sign-in link has expired or was already used. Sign in again.')),
    );
  }, [continueWith, navigate]);

  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        {error ? (
          <>
            <Alert variant="error">{error}</Alert>
            <Button onClick={() => navigate('/login', { replace: true })}>{t('Sign in')}</Button>
          </>
        ) : (
          <>
            <Spinner />
            <p className="text-body text-fg-secondary">{t('Signing you in…')}</p>
          </>
        )}
      </div>
    </main>
  );
}
