import { useState } from 'react';
import { KeyRound, UserRound } from 'lucide-react';
import { getRoleProfile } from '../../app/config/navigation.js';
import { PageContainer, PageHeader, ThemeToggle } from '../../components/layout';
import { LanguageSwitcher } from '../../components/layout/LanguageSwitcher.jsx';
import { Alert, Avatar, Button, Card, Input, LoadingState } from '../../components/ui';
import { useApiData } from '../../hooks/useApiData.js';
import { formatDateTime } from '../../lib/format.js';
import { createSingleFlight } from '../../lib/singleFlight.js';
import { changeOwnPassword, loadProfile } from './authApi.js';
import { PASSWORD_MIN, validateOwnPasswordChange } from './passwordRules.js';
import { useSession } from './SessionProvider.jsx';

import { t } from '../../i18n/index.js';

function Detail({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="text-body break-words text-fg">{children || <span className="text-fg-muted">{t('Not provided')}</span>}</dd>
    </div>
  );
}

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

/** Change password: the current one, then the new one twice. The account's other sessions end. */
function PasswordCard() {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveOnce] = useState(createSingleFlight);

  const set = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    setDone(false);
    if (errors[field]) setErrors(({ [field]: _removed, ...rest }) => rest);
  };
  async function save() {
    setFormError('');
    setDone(false);
    const problems = validateOwnPasswordChange(values);
    setErrors(problems);
    if (Object.keys(problems).length) {
      document.getElementById(`profile-${Object.keys(problems)[0]}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      await changeOwnPassword(values.currentPassword, values.newPassword);
      setValues(EMPTY);
      setDone(true);
    } catch (error) {
      if (error.details) setErrors(error.details);
      else setFormError(error.status === 429 || error.status === 0 ? error.message : t('Your password could not be changed. Try again.'));
    } finally {
      setSaving(false);
    }
  }
  const field = (name) => ({ id: `profile-${name}`, value: values[name], onChange: set(name), error: errors[name] });

  return (
    <Card as="section" aria-labelledby="profile-password" className="gap-4 p-6">
      <div className="flex items-center gap-2">
        <KeyRound aria-hidden="true" className="size-5 text-fg-secondary" />
        <h2 id="profile-password" className="text-card-title text-fg">
          {t('Change Password')}
        </h2>
      </div>
      <p className="text-small text-fg-muted">{t('After the change, your account is signed out on your other devices.')}</p>
      {done && <Alert variant="success">{t('Your password was changed.')}</Alert>}
      {formError && <Alert variant="error">{formError}</Alert>}
      <form
        noValidate
        className="flex max-w-sm flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          return saveOnce(save);
        }}
      >
        <Input label={t('Current password')} type="password" autoComplete="current-password" required {...field('currentPassword')} />
        <Input label={t('New password')} type="password" autoComplete="new-password" required hint={t('At least {PASSWORD_MIN} characters.', { PASSWORD_MIN })} {...field('newPassword')} />
        <Input label={t('Confirm new password')} type="password" autoComplete="new-password" required {...field('confirmPassword')} />
        <Button type="submit" loading={saving} className="self-start">
          {t('Change Password')}
        </Button>
      </form>
    </Card>
  );
}

/**
 * The signed-in account's Profile (every role, from the account menu): its details (read only; an
 * administrator changes them), language and theme, and a password change.
 */
export default function ProfilePage() {
  const { user } = useSession();
  const { status, data: p, error, retry } = useApiData(loadProfile, `profile|${user.id}`);
  const roleLabel = getRoleProfile(user.role)?.label ?? user.role;
  return (
    <PageContainer>
      <PageHeader title={t('Profile')} description={t('Your account, language, theme and password.')} />

      {status === 'error' && (
        <Alert
          variant="error"
          title={t('Your profile could not be loaded')}
          action={
            <Button variant="outline" size="sm" onClick={retry}>
              {t('Try again')}
            </Button>
          }
        >
          {error?.message}
        </Alert>
      )}
      {!p && status !== 'error' && <LoadingState />}

      {p && (
        <Card as="section" aria-labelledby="profile-account" className="gap-5 p-6">
          <div className="flex items-center gap-4">
            <Avatar name={p.name} size="lg" decorative />
            <div className="flex min-w-0 flex-col">
              <h2 id="profile-account" className="truncate text-card-title text-fg">
                {p.name}
              </h2>
              <p className="text-small text-fg-muted">{[roleLabel, p.branch?.name, p.school].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Detail label={t('Name')}>{p.name}</Detail>
            <Detail label={t('Role')}>{p.jobTitle ? `${roleLabel} · ${p.jobTitle}` : roleLabel}</Detail>
            <Detail label={t('Email')}>{p.email}</Detail>
            <Detail label={t('Phone')}>{p.phone}</Detail>
            {p.staffId && <Detail label={t('Staff ID')}>{p.staffId}</Detail>}
            {p.school && <Detail label={t('School')}>{p.school}</Detail>}
            {p.branch && <Detail label={t('Branch')}>{p.branch.name}</Detail>}
            <Detail label={t('Last sign-in')}>{p.lastSignInAt ? formatDateTime(p.lastSignInAt) : ''}</Detail>
          </dl>
          <p className="flex items-center gap-1.5 text-caption text-fg-muted">
            <UserRound aria-hidden="true" className="size-3.5" />
            {user.role === 'SUPER_ADMIN' ? t('These details are part of the platform account.') : t('To change your name, email or phone, ask your administrator.')}
          </p>
        </Card>
      )}

      <Card as="section" aria-labelledby="profile-preferences" className="gap-4 p-6">
        <h2 id="profile-preferences" className="text-card-title text-fg">
          {t('Language and theme')}
        </h2>
        <p className="text-small text-fg-muted">{t('Saved on your account, for the web and the phone app.')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </Card>

      <PasswordCard />
    </PageContainer>
  );
}
