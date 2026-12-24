import { useEffect } from 'react';
import { t } from '../../i18n/index.js';
import { useBranding } from '../branding/BrandingProvider.jsx';
import { BrandedSignIn } from './BrandedSignIn.jsx';

/**
 * The sign-in page of a school's own address (its subdomain or custom domain): the school's logo,
 * name and tagline in its colours (docs/branding/branding.md → Sign-in pages), in the shared layout
 * (BrandedSignIn). The central address has its own page (CentralSignInPage), except in the installed
 * app of a school (docs/pwa.md): there this page shows the device's school, with "Not your school?" to
 * forget it. Anyone can sign in here; the account decides the school.
 */
export function SchoolSignInPage({ next }) {
  const { displayName, tagline, logo, platformName, schoolSource, forgetDeviceSchool } = useBranding();

  useEffect(() => {
    document.title = t('Sign in · {name}', { name: displayName });
  }, [displayName]);

  return (
    <BrandedSignIn
      name={displayName}
      line={tagline || t('Attendance, classes, exams and fees of your school in one place.')}
      logo={logo}
      welcome={t('Sign in to your school account.')}
      footer={t('Powered by {name}', { name: platformName })}
      next={next}
      after={
        schoolSource === 'device' && (
          <button type="button" onClick={forgetDeviceSchool} className="self-center text-small text-fg-secondary underline underline-offset-2 hover:text-fg">
            {t('Not your school? Use the {name} sign-in', { name: platformName })}
          </button>
        )
      }
    />
  );
}
