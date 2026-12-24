import { useEffect } from 'react';
import { CalendarCheck, GraduationCap, School, ShieldCheck, Wallet } from 'lucide-react';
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
 * Wide screens: the school's panel (a gradient of its primary colour with a glow of its accent, the
 * logo, name, tagline and what the platform holds) beside the form in a card.
 * Phones and tablets: a header in the school's colour with the logo and name; the form card overlaps it.
 * Every colour comes from the school's palette (bg-primary, accent…), so each school keeps its own look.
 */
export function SchoolSignInPage({ next }) {
  const { displayName, tagline, logo, platformName, schoolSource, forgetDeviceSchool } = useBranding();

  useEffect(() => {
    document.title = t('Sign in · {name}', { name: displayName });
  }, [displayName]);

  const line = tagline || t('Attendance, classes, exams and fees of your school in one place.');
  const features = [
    { icon: CalendarCheck, label: t('Attendance') },
    { icon: GraduationCap, label: t('Exams and results') },
    { icon: Wallet, label: t('Fees') },
  ];

  return (
    <main className="relative grid min-h-dvh bg-page lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* The school's panel (wide screens). Dark mode: the primary colour is as dark as the page, so
          the panel takes the lighter surface tone (and its text) to stay distinct. */}
      <section
        aria-label={displayName}
        className="relative hidden overflow-hidden bg-primary text-on-primary lg:flex lg:flex-col lg:p-12 xl:p-16 dark:border-e dark:border-border dark:bg-surface dark:text-fg"
      >
        <Backdrop />
        <div className="relative my-auto flex max-w-lg flex-col items-start gap-8">
          <SchoolLogo logo={logo} className="size-32 rounded-[1.75rem] p-3 ring-8 ring-white/10" />
          <div className="flex flex-col gap-4">
            <p className="text-[2.5rem] leading-[1.1] font-bold tracking-[-0.02em] text-balance wrap-anywhere">{displayName}</p>
            <span aria-hidden="true" className="h-1.5 w-20 rounded-pill bg-accent" />
            <p className="max-w-md text-section-title font-normal text-pretty opacity-90">{line}</p>
          </div>
          <ul className="flex flex-wrap gap-2">
            {features.map(({ icon: Icon, label }) => (
              <li key={label} className="inline-flex items-center gap-2 rounded-pill border border-white/15 bg-white/10 px-3.5 py-1.5 text-small font-medium backdrop-blur-sm dark:border-border dark:bg-muted">
                <Icon aria-hidden="true" className="size-4 text-accent" />
                {label}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-small opacity-75">{t('Powered by {name}', { name: platformName })}</p>
      </section>

      {/* The form side. */}
      <div className="relative flex min-h-dvh flex-col">
        {/* Phones and tablets: the school's header band. */}
        <header className="relative overflow-hidden rounded-b-[2rem] bg-primary px-6 pt-20 pb-20 text-center text-on-primary lg:hidden dark:bg-surface dark:text-fg">
          <Backdrop />
          <div className="relative flex flex-col items-center gap-4">
            <SchoolLogo logo={logo} className="size-24 rounded-[1.5rem] p-2.5 ring-[6px] ring-white/15" />
            <p className="max-w-md text-[1.5rem] leading-tight font-bold text-balance wrap-anywhere">{displayName}</p>
            <p className="max-w-sm text-small text-pretty opacity-85">{line}</p>
          </div>
        </header>

        {/* Language and theme: a small pill, readable on the band and on the page. */}
        <div className="absolute end-4 top-4 z-10 flex items-center gap-1 rounded-pill border border-border-subtle bg-surface/90 py-1 ps-3 pe-1 shadow-subtle backdrop-blur-sm">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>

        <div className="relative -mt-12 flex flex-1 justify-center px-4 pb-10 sm:px-8 lg:mt-0 lg:items-center lg:py-20">
          {/* A soft glow of the school's accent behind the card (wide screens). */}
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 hidden size-[28rem] -translate-1/2 rounded-pill bg-accent/10 blur-3xl lg:block" />
          <div className="relative flex h-fit w-full max-w-md flex-col gap-7 rounded-[1.5rem] border border-border-subtle bg-surface p-6 shadow-large sm:p-9">
            <div className="flex flex-col gap-2">
              <span className="inline-flex size-11 items-center justify-center rounded-lg bg-accent/15 text-accent-fg">
                <ShieldCheck aria-hidden="true" className="size-6" />
              </span>
              <h1 className="text-page-title text-fg">{t('Welcome back')}</h1>
              <p className="text-body text-fg-secondary">{t('Sign in to your school account.')}</p>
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

/** The panel's depth: a darker corner, a glow and rings in the school's accent, a fine dot grid. */
function Backdrop() {
  return (
    <>
      <span aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_100%,rgb(0_0_0/0.28),transparent_60%)] dark:hidden" />
      <span aria-hidden="true" className="absolute -end-28 -top-28 size-96 rounded-pill bg-accent/25 blur-3xl" />
      <span aria-hidden="true" className="absolute -bottom-24 -start-24 size-80 rounded-pill border-[2.5rem] border-accent/15" />
      <span aria-hidden="true" className="absolute end-14 bottom-28 hidden size-24 rounded-pill border-2 border-accent/35 lg:block" />
      <span aria-hidden="true" className="absolute inset-0 opacity-[0.12] [background-image:radial-gradient(currentColor_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" />
    </>
  );
}

/** The logo on a white tile (logos are usually drawn for a light background), else a school icon. */
function SchoolLogo({ logo, className }) {
  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden bg-logo-tile shadow-large ${className}`}>
      {logo ? <img src={logo} alt="" className="size-full object-contain" /> : <School aria-hidden="true" className="size-1/2 text-primary" />}
    </span>
  );
}
