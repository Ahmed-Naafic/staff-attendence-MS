import { useEffect, useState, useSyncExternalStore } from 'react';
import { BellRing, Copy, Download, Globe, RefreshCw, Share, SquarePlus, Smartphone, X } from 'lucide-react';
import { Alert, Button, buttonClassName, Card, CardContent, CardHeader, Modal, Switch } from '../components/ui';
import { applyUpdate, getPwaState, installMode, iosBrowser, isStandalone, promptInstall, subscribePwa } from './pwaState.js';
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

/** The phone app's name on the home screen (apps/mobile/app.json). */
export const MOBILE_APP_NAME = 'Naafic APP';

/** One choice in the Install app dialog. */
function InstallChoice({ icon: Icon, title, description, children }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-interactive-soft text-interactive">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="font-semibold text-fg">{title}</h3>
          <p className="text-small text-fg-secondary">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/**
 * iPhone and iPad: the web app from the home screen (Safari → Share → Add to Home Screen), step by
 * step with the icons Safari shows. In another iOS browser the page is first opened in Safari (Copy
 * link). The native phone app is Android only for now (an iOS build needs an Apple Developer account).
 */
function IphoneChoice({ appName }) {
  const [copied, setCopied] = useState(false);
  const inSafari = iosBrowser(globalThis.navigator?.userAgent ?? '') === 'safari';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const step = (Icon, text) => (
    <li className="flex items-center gap-2">
      {Icon && <Icon className="size-4 shrink-0 text-interactive" aria-hidden="true" />}
      <span>{text}</span>
    </li>
  );
  return (
    <InstallChoice icon={Smartphone} title={t('iPhone and iPad')} description={t('Add {name} to your home screen: it opens full screen like an app, with check-in and notifications.', { name: appName })}>
      {!inSafari && (
        <Alert variant="warning" action={<Button size="sm" variant="outline" leftIcon={Copy} onClick={copy}>{copied ? t('Copied') : t('Copy link')}</Button>}>
          {t('Open this page in Safari first: copy the link, then paste it in Safari.')}
        </Alert>
      )}
      <ol className="flex list-decimal flex-col gap-2 ps-5 text-fg">
        {!inSafari && step(Globe, t('Open this page in Safari.'))}
        {step(Share, t('Tap the Share button (the square with an arrow, at the bottom or top of Safari).'))}
        {step(SquarePlus, t('Scroll down and choose Add to Home Screen.'))}
        {step(null, t('Tap Add. Open {name} from its new icon and sign in.', { name: appName }))}
      </ol>
      <p className="text-caption text-fg-muted">{t('Notifications on iPhone need iOS 16.4 or newer and the app opened from the home screen.')}</p>
    </InstallChoice>
  );
}

/**
 * "Install app": two choices — the web app (the browser's own install, or short instructions for
 * this browser) and the phone app (the Android download link from Platform Settings → General, when
 * set). On an iPhone or iPad the iPhone steps come first. Installing only adds an icon: it gives no
 * new access; every account still signs in.
 */
export function InstallAppDialog({ open, onClose, appName, androidAppUrl }) {
  const mode = useInstallMode();
  const [showSteps, setShowSteps] = useState(false);
  const steps = STEPS[mode]?.() ?? [];
  const installWeb = async () => {
    if (mode === 'prompt' && (await promptInstall()) !== 'unavailable') return onClose();
    setShowSteps(true);
  };
  const ios = mode === 'ios';
  return (
    <Modal open={open} onClose={onClose} title={t('Install app')} description={t('Choose how to open {name} on this device. You still sign in, and you see only what your account allows.', { name: appName })}>
      <div className="flex flex-col gap-3 text-small">
        {ios && <IphoneChoice appName={appName} />}
        {!ios && <InstallChoice icon={Globe} title={t('Web app')} description={t('For computers and phones: opens {name} from your home screen or desktop like an app.', { name: appName })}>
          {mode === 'installed' ? (
            <Alert variant="success">{t('This app is already installed on this device.')}</Alert>
          ) : mode === 'unsupported' ? (
            <Alert variant="info">{t('This browser cannot install apps. Use Chrome or Edge on a computer, or your phone’s browser.')}</Alert>
          ) : (
            <>
              <Button variant="outline" leftIcon={Download} onClick={installWeb} className="self-start">
                {t('Install web app')}
              </Button>
              {(showSteps || mode !== 'prompt') && steps.length > 0 && (
                <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-fg">
                  {steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              )}
            </>
          )}
        </InstallChoice>}
        <InstallChoice icon={Smartphone} title={t('Phone app · {name}', { name: MOBILE_APP_NAME })} description={ios ? t('For Android phones only for now. On iPhone, use the steps above.') : t('For Android phones: staff check-in, class attendance and marks, also offline.')}>
          {ios ? null : androidAppUrl ? (
            <>
              <a href={androidAppUrl} target="_blank" rel="noopener noreferrer" className={buttonClassName({ variant: 'primary', className: 'self-start' })}>
                <Smartphone className="size-[1.125rem]" aria-hidden="true" />
                {t('Download for Android')}
              </a>
              <p className="text-caption text-fg-muted">{t('Open the downloaded file on your Android phone to install it. If the phone asks, allow installing from this source.')}</p>
            </>
          ) : (
            <Alert variant="info">{t('The phone app is not available for download yet.')}</Alert>
          )}
        </InstallChoice>
        <p className="text-caption text-fg-muted">{t('An internet connection is needed to use the school’s information. Nothing private is kept on the device.')}</p>
      </div>
    </Modal>
  );
}

const IOS_HINT_KEY = 'edutrack-ios-install-hint';

/**
 * On an iPhone or iPad where the app is not on the home screen yet: a small hint at the bottom,
 * "Install on your iPhone" with Show me (the Install app dialog) and close. Closed once, it stays
 * closed on this device (a convenience kept in this browser only).
 */
export function IosInstallHint({ onShow }) {
  const mode = useInstallMode();
  const [hidden, setHidden] = useState(() => {
    try {
      return globalThis.localStorage?.getItem(IOS_HINT_KEY) === 'closed';
    } catch {
      return false;
    }
  });
  if (mode !== 'ios' || hidden) return null;
  const close = () => {
    setHidden(true);
    try {
      globalThis.localStorage?.setItem(IOS_HINT_KEY, 'closed');
    } catch {
      // Private browsing: shown again next time.
    }
  };
  return (
    <div role="status" className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex w-full max-w-lg items-center gap-3 rounded-lg border border-border-subtle bg-surface p-3 shadow-lg">
        <SquarePlus className="size-5 shrink-0 text-interactive" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-small text-fg">{t('Install on your iPhone: add it to your home screen to open it like an app.')}</p>
        <Button size="sm" onClick={onShow}>
          {t('Show me')}
        </Button>
        <Button size="sm" variant="ghost" iconOnly aria-label={t('Close')} onClick={close}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

/** The user-menu item "Install app" ({ label, icon, onSelect }) and its dialog with the two choices. */
export function useInstallMenuItem(appName, androidAppUrl = null) {
  const [dialog, setDialog] = useState(false);
  const item = { label: t('Install app'), icon: Download, onSelect: () => setDialog(true) };
  return { item, dialog: <InstallAppDialog open={dialog} onClose={() => setDialog(false)} appName={appName} androidAppUrl={androidAppUrl} /> };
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
        <p className="min-w-0 flex-[1_1_12rem] text-small text-fg">{t('A new version of Kormeer platform is ready. Save your work, then reload.')}</p>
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
