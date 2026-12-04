import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Alert, Button, Input } from '../../components/ui';
import { getRoleProfile } from '../../app/config/navigation.js';
import { useSession } from './SessionProvider.jsx';

import { t } from '../../i18n/index.js';
// Only same-app paths are followed after sign-in (no "//host" or absolute URLs).
export const safeNext = (value) => (value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/login') ? value : null);

/**
 * The sign-in form: email (or, for staff, phone number) and password. After signing in it opens `next`
 * (a same-app path, e.g. the page that asked for a session) or the role's start page. Shown in the
 * landing page's Sign In dialog.
 */
export function SignInForm({ next, autoFocus = true }) {
  const { ended, signIn } = useSession();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  // A teacher of several schools (same phone): the schools to choose from after a correct password.
  const [schools, setSchools] = useState(null);

  async function submit(schoolId) {
    setError('');
    setSubmitting(schoolId ?? true);
    try {
      const signedIn = await signIn(email.trim(), password, schoolId);
      navigate(safeNext(next) ?? getRoleProfile(signedIn.role)?.home ?? '/', { replace: true });
    } catch (failure) {
      setSubmitting(false);
      if (failure.code === 'CHOOSE_SCHOOL' && Array.isArray(failure.details?.schools)) {
        setSchools(failure.details.schools);
        return;
      }
      setPassword('');
      setSchools(null);
      setError(failure.status === 401 || failure.status === 429 ? failure.message : t('Sign-in is unavailable right now. Check your connection and try again.'));
    }
  }

  function onSubmit(event) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError(t('Enter your email or phone number, and your password.'));
      return;
    }
    submit();
  }

  if (schools) {
    return (
      <div className="flex flex-col gap-4">
        {error && <Alert variant="error">{error}</Alert>}
        <div>
          <h2 className="text-lg font-semibold text-fg">{t('Choose your school')}</h2>
          <p className="mt-1 text-sm text-fg-secondary">{t('You work in more than one school. Choose the school to sign in to.')}</p>
        </div>
        <div className="flex flex-col gap-2">
          {schools.map((school) => (
            <Button key={school.id} variant="secondary" className="w-full justify-start" loading={submitting === school.id} disabled={Boolean(submitting)} onClick={() => submit(school.id)}>
              {school.name}
            </Button>
          ))}
        </div>
        <Button
          variant="ghost"
          disabled={Boolean(submitting)}
          onClick={() => {
            setSchools(null);
            setPassword('');
          }}
        >
          {t('Back')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {ended && !error && <Alert variant="info">{t('Your session ended. Sign in again to continue.')}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Input
          label={t('Email or phone number')}
          type="text"
          inputMode="email"
          autoComplete="username"
          hint={t('Staff sign in with their phone number.')}
          autoFocus={autoFocus}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Input label={t('Password')} type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        <Button type="submit" loading={submitting === true} className="mt-2 w-full">
         {t('Sign in')}
        </Button>
      </form>
    </div>
  );
}
