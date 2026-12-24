import { useEffect } from 'react';
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { t } from '../../i18n/index.js';
import { useBranding } from '../branding/BrandingProvider.jsx';
import { EduTrackMark } from '../landing/components/LandingArt.jsx';
import { BrandedSignIn } from './BrandedSignIn.jsx';

/**
 * The central address's sign-in page (/login): the platform's name and logo in EduTrack's (Naafic)
 * colours, in the same layout as a school's sign-in page (BrandedSignIn), with Back to home (the
 * landing page). Every account signs in here; the account decides the school and the workspace.
 */
export function CentralSignInPage({ next }) {
  const { platformName, logoUrl } = useBranding();

  useEffect(() => {
    document.title = t('Sign in · {name}', { name: platformName });
  }, [platformName]);

  const back = (
    <Link to="/" className="inline-flex items-center gap-1.5 rounded-pill border border-white/20 bg-white/10 px-3 py-2 text-small font-medium backdrop-blur-sm hover:bg-white/20 dark:border-border dark:bg-muted">
      <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
      <span className="max-sm:sr-only">{t('Back to home')}</span>
    </Link>
  );

  return (
    <BrandedSignIn
      name={platformName}
      line={t('One platform for your school: attendance, classes, examinations and fees, on the web and on the phone.')}
      logo={logoUrl}
      fallbackMark={<EduTrackMark className="size-3/5" />}
      welcome={t('Sign in to your account.')}
      top={back}
      next={next}
    />
  );
}
