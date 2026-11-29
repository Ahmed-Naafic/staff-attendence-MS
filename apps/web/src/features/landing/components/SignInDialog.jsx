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
    <Modal open={open} onClose={onClose} size="sm" title={t('Sign in')} description={t('{name} — school management', { name })}>
      <div className="flex flex-col gap-5">
        <span className="mx-auto grid size-12 place-items-center overflow-hidden rounded-md border border-accent/50 bg-primary" aria-hidden="true">
          {logoUrl ? <img src={logoUrl} alt="" className="size-full bg-white object-contain p-1" /> : <EduTrackMark className="size-8" />}
        </span>
        {open && <SignInForm next={next} />}
      </div>
    </Modal>
  );
}
