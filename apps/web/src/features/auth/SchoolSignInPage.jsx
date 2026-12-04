import { useEffect } from 'react';
import { LanguageSwitcher } from '../../components/layout/LanguageSwitcher.jsx';
import { ThemeToggle } from '../../components/layout/ThemeToggle.jsx';
import { t } from '../../i18n/index.js';
import { useBranding } from '../branding/BrandingProvider.jsx';
import { SignInForm } from './SignInForm.jsx';

/**
 * The sign-in page of a school's own address (its subdomain or custom domain): the school's logo,
 * name and tagline in its colours (docs/branding/branding.md → Sign-in pages). The central address
 * keeps EduTrack's landing page, except in the installed app of a school (docs/pwa.md): there it shows
 * the device's school, with "Not your school?" to forget it. Anyone can sign in here; the account
 * decides the school.
 */
export function SchoolSignInPage({ next }) {
  const { displayName, tagline, logo, platformName, schoolSource, forgetDeviceSchool } = useBranding();

  useEffect(() => {
    document.title = t('Sign in · {name}', { name: displayName });
  }, [displayName]);

  return (
    <main className="flex min-h-dvh flex-col bg-page">
      <div className="flex justify-end gap-2 p-4">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <div className="grid flex-1 place-items-center px-4 pb-12">
        <div className="flex w-full max-w-md flex-col gap-6 rounded-lg border border-border bg-surface p-6 shadow-medium sm:p-8">
          <div className="flex flex-col items-center gap-3 text-center">
            {logo ? <img src={logo} alt="" className="h-20 w-auto max-w-[70%] object-contain" /> : null}
            <h1 className="text-page-title text-fg">{displayName}</h1>
            {tagline && <p className="text-body text-fg-secondary">{tagline}</p>}
          </div>
          <SignInForm next={next} />
          {schoolSource === 'device' && (
            <button type="button" onClick={forgetDeviceSchool} className="self-center text-small text-fg-secondary underline underline-offset-2 hover:text-fg">
              {t('Not your school? Use the {name} sign-in', { name: platformName })}
            </button>
          )}
        </div>
      </div>
      <p className="pb-6 text-center text-caption text-fg-muted">{t('Powered by {name}', { name: platformName })}</p>
    </main>
  );
}
