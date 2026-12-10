import { useEffect } from 'react';
import { School } from 'lucide-react';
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
 *
 * Wide screens: a panel in the school's primary colour (logo, name, tagline) beside the form.
 * Phones and tablets: the form alone, under the school's logo and name.
 */
export function SchoolSignInPage({ next }) {
  const { displayName, tagline, logo, platformName, schoolSource, forgetDeviceSchool } = useBranding();

  useEffect(() => {
    document.title = t('Sign in · {name}', { name: displayName });
  }, [displayName]);

  return (
    <main className="grid min-h-dvh bg-page lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* The school's panel (decorative circles in its accent colour). */}
      {/* Dark mode: the primary colour is as dark as the page, so the panel takes the lighter surface tone
          (and its text) to stay distinct. */}
      <section
        aria-label={displayName}
        className="relative hidden overflow-hidden bg-primary text-on-primary lg:flex lg:flex-col lg:p-12 dark:border-e dark:border-border dark:bg-surface dark:text-fg"
      >
        <span aria-hidden="true" className="absolute -end-24 -top-24 size-80 rounded-pill border-[3rem] border-accent/15" />
        <span aria-hidden="true" className="absolute -bottom-32 -start-20 size-96 rounded-pill bg-accent/10" />
        <span aria-hidden="true" className="absolute bottom-24 end-16 size-24 rounded-pill border-2 border-accent/30" />

        <div className="relative my-auto flex flex-col items-start gap-8">
          <SchoolLogo logo={logo} className="size-28" />
          <div className="flex max-w-md flex-col gap-3">
            <p className="text-display wrap-anywhere">{displayName}</p>
            {tagline && <p className="text-section-title font-normal opacity-85">{tagline}</p>}
            <span aria-hidden="true" className="mt-2 h-1 w-16 rounded-pill bg-accent" />
          </div>
        </div>
        <p className="relative text-small opacity-75">{t('Powered by {name}', { name: platformName })}</p>
      </section>

      {/* The form. */}
      <div className="flex min-h-dvh flex-col">
        <div className="flex justify-end gap-2 p-4">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
        <div className="grid flex-1 place-items-center px-4 pb-12 sm:px-8">
          <div className="flex w-full max-w-sm flex-col gap-7">
            <div className="flex flex-col items-center gap-3 text-center lg:hidden">
              <SchoolLogo logo={logo} className="size-20" />
              <p className="text-section-title text-fg">{displayName}</p>
              {tagline && <p className="text-small text-fg-secondary">{tagline}</p>}
            </div>
            <div className="flex flex-col gap-1.5 text-center lg:text-start">
              <h1 className="text-page-title text-fg">{t('Welcome back')}</h1>
              <p className="text-body text-fg-secondary">{t('Sign in to continue to {name}.', { name: displayName })}</p>
            </div>
            <SignInForm next={next} />
            {schoolSource === 'device' && (
              <button type="button" onClick={forgetDeviceSchool} className="self-center text-small text-fg-secondary underline underline-offset-2 hover:text-fg">
                {t('Not your school? Use the {name} sign-in', { name: platformName })}
              </button>
            )}
          </div>
        </div>
        <p className="pb-6 text-center text-caption text-fg-muted lg:hidden">{t('Powered by {name}', { name: platformName })}</p>
      </div>
    </main>
  );
}

/** The logo on a white tile (logos are usually drawn for a light background), else a school icon. */
function SchoolLogo({ logo, className }) {
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-lg border border-accent/40 bg-logo-tile p-2 shadow-medium ${className}`}>
      {logo ? <img src={logo} alt="" className="size-full object-contain" /> : <School aria-hidden="true" className="size-1/2 text-primary" />}
    </span>
  );
}
