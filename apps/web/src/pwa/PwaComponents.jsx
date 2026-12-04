import { useEffect, useState, useSyncExternalStore } from 'react';
import { BellRing, Download, RefreshCw, X } from 'lucide-react';
import { Alert, Button, Card, CardContent, CardHeader, Modal, Switch } from '../components/ui';
import { applyUpdate, getPwaState, installMode, isStandalone, promptInstall, subscribePwa } from './pwaState.js';
import { disablePush, enablePush, pushStatus } from './webPushClient.js';

import { t } from '../i18n/index.js';

/** The installable app's state: { updateReady, canPrompt, installed }. */
export const usePwa = () => useSyncExternalStore(subscribePwa, getPwaState, getPwaState);

/** How this browser installs the app (see installMode). */
export function useInstallMode() {
  const { canPrompt, installed } = usePwa();
  return installMode({ standalone: installed || isStandalone(), canPrompt, userAgent: globalThis.navigator?.userAgent ?? '', maxTouchPoints: globalThis.navigator?.maxTouchPoints ?? 0 });
}

const STEPS = {
  ios: () => [t('Open this page in Safari.'), t('Tap the Share button.'), t('Choose Add to Home Screen, then Add.')],
  safari: () => [t('In the Safari menu bar, choose File.'), t('Choose Add to Dock, then Add.')],
  manual: () => [t('Open your browser’s menu (⋮ or …).'), t('Choose Install app or Add to Home screen.')],
};

/**
 * "Install EduTrack": the browser's own dialog where it offers one, else short instructions for this
 * browser, or a note that it cannot install. Installing only adds an icon: it gives no new access.
 */
export function InstallAppDialog({ open, onClose, appName }) {
  const mode = useInstallMode();
  const steps = STEPS[mode]?.() ?? [];
  return (
    <Modal open={open} onClose={onClose} title={t('Install {name}', { name: appName })} description={t('Open it from your home screen or desktop like an app. You still sign in, and you see only what your account allows.')}>
      <div className="flex flex-col gap-3 text-small">
        {mode === 'installed' && <Alert variant="success">{t('This app is already installed on this device.')}</Alert>}
        {mode === 'unsupported' && <Alert variant="info">{t('This browser cannot install apps. Use Chrome or Edge on a computer, or your phone’s browser.')}</Alert>}
        {steps.length > 0 && (
          <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-fg">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        )}
        <p className="text-caption text-fg-muted">{t('An internet connection is needed to use the school’s information. Nothing private is kept on the device.')}</p>
      </div>
    </Modal>
  );
}

/** The user-menu item: { label, icon, onSelect } or null when there is nothing to do (already installed). */
export function useInstallMenuItem(appName) {
  const mode = useInstallMode();
  const [dialog, setDialog] = useState(false);
  const item =
    mode === 'installed'
      ? null
      : {
          label: t('Install app'),
          icon: Download,
          onSelect: async () => {
            if (mode === 'prompt' && (await promptInstall()) !== 'unavailable') return;
            setDialog(true);
          },
        };
  return { item, dialog: <InstallAppDialog open={dialog} onClose={() => setDialog(false)} appName={appName} /> };
}

/**
 * "A new version is ready": shown once a new build has installed in the background. Nothing reloads
 * until the user chooses Reload, so a form being filled in is never lost.
 */
export function PwaUpdateBanner() {
  const { updateReady } = usePwa();
  const [hidden, setHidden] = useState(false);
  useEffect(() => setHidden(false), [updateReady]);
  if (!updateReady || hidden) return null;
  return (
    <div role="status" className="fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex w-full max-w-lg flex-wrap items-center gap-3 rounded-lg border border-border-subtle bg-surface p-3 shadow-lg">
        <RefreshCw className="size-5 shrink-0 text-interactive" aria-hidden="true" />
        <p className="min-w-0 flex-[1_1_12rem] text-small text-fg">{t('A new version of EduTrack is ready. Save your work, then reload.')}</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => applyUpdate()}>{t('Reload')}</Button>
          <Button size="sm" variant="ghost" leftIcon={X} onClick={() => setHidden(true)} aria-label={t('Later')}>{t('Later')}</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Notifications on this device (Web Push): on or off for this browser and this sign-in. Hidden when
 * the platform has not configured web push.
 */
export function DevicePushCard() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    pushStatus()
      .then((s) => active && setStatus(s))
      .catch(() => active && setStatus(null));
    return () => {
      active = false;
    };
  }, []);
  if (!status?.available) return null;
  const toggle = async (on) => {
    setBusy(true);
    setMessage('');
    try {
      if (on) {
        const result = await enablePush(status.publicKey);
        if (result === 'denied') setMessage(t('Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.'));
        if (result === 'unsupported' || result === 'no-worker') setMessage(t('This browser cannot receive notifications here. On iPhone and iPad, install the app first.'));
      } else await disablePush();
      setStatus(await pushStatus());
    } catch {
      setMessage(t('The change could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader title={t('Notifications on this device')} description={t('Alerts show a short general message only. Open them to see the details after signing in.')} action={<BellRing className="size-5 text-fg-muted" aria-hidden="true" />} />
      <CardContent className="flex flex-col gap-3">
        {!status.supported ? (
          <p className="text-small text-fg-muted">{t('This browser cannot receive notifications here. On iPhone and iPad, install the app first.')}</p>
        ) : (
          <Switch label={t('Send notifications to this browser')} checked={status.subscribed && status.permission === 'granted'} disabled={busy} onChange={(next) => toggle(next)} />
        )}
        {message && <Alert variant="warning">{message}</Alert>}
        <p className="text-caption text-fg-muted">{t('Signing out turns them off on this device.')}</p>
      </CardContent>
    </Card>
  );
}
