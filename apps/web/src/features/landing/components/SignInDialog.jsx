import { Modal } from '../../../components/ui';
import { SignInForm } from '../../auth';
import { EduTrackMark } from './LandingArt.jsx';

import { t } from '../../../i18n/index.js';
/**
 * Sign In on the landing page: the sign-in form in a dialog over the page (no separate page). Follows the
 * light or dark theme. After signing in, the app opens `next` or the role's start page.
 */
export function SignInDialog({ open, onClose, name, logoUrl, next }) {
  return (
    <Modal open={open} onClose={onClose} size="sm" title={t('Sign in')}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="grid size-16 place-items-center overflow-hidden rounded-lg border border-accent/50 bg-primary shadow-medium" aria-hidden="true">
            {logoUrl ? <img src={logoUrl} alt="" className="size-full bg-logo-tile object-contain p-1.5" /> : <EduTrackMark className="size-10" />}
          </span>
          <div className="flex flex-col gap-0.5">
            <p className="text-section-title text-fg">{t('Welcome back')}</p>
            <p className="text-small text-fg-muted">{t('Sign in to continue to {name}.', { name })}</p>
          </div>
        </div>
        {open && <SignInForm next={next} />}
      </div>
    </Modal>
  );
}
