import { useRef, useState } from 'react';
import { BookOpen, ImageUp, Trash2 } from 'lucide-react';
import { Alert, Button, Card, CardContent, CardHeader } from '../../../components/ui';
import { IMAGE_ACCEPT, prepareBrandingImage, useBranding } from '../../branding';
import { saveBrandingImage } from '../data/saveBranding.js';

const LABELS = { logo: 'Logo', favicon: 'Favicon' };

/**
 * Platform logo and favicon (Super Admin). Picking a file shrinks it in the browser (logo: at most
 * 320 px, favicon: 64×64) and uploads it at once; Remove goes back to the built-in mark (logo) or no
 * icon (favicon). Every save is recorded in the audit log. The whole app shows the change without
 * reloading (useBranding). The buttons never submit the General settings form around this card.
 */
export function PlatformLogoCard() {
  const { logoUrl, faviconUrl, setBrandingImages } = useBranding();
  // { kind, variant: 'success' | 'error', text } shown at the top of the card.
  const [notice, setNotice] = useState(null);
  // 'logo:upload' | 'logo:remove' | 'favicon:upload' | 'favicon:remove' while saving.
  const [busy, setBusy] = useState(null);

  async function run(kind, action, work) {
    if (busy) return;
    setBusy(`${kind}:${action}`);
    setNotice(null);
    try {
      const image = await work();
      setBrandingImages(await saveBrandingImage(kind, image));
      setNotice({ variant: 'success', text: image === null ? `${LABELS[kind]} removed.` : `${LABELS[kind]} saved. It is now shown across the platform.` });
    } catch (failure) {
      if (failure.status === 401) return; // The session ended: the app returns to the sign-in page.
      const text =
        failure.status === 403
          ? `Only a Super Admin can change the ${kind}.`
          : (failure.details?.image ?? (failure.status === undefined || failure.status === 0 ? failure.message : `The ${kind} could not be saved. Try again.`));
      setNotice({ variant: 'error', text });
    } finally {
      setBusy(null);
    }
  }

  const upload = (kind, file) => run(kind, 'upload', () => prepareBrandingImage(kind, file));
  const remove = (kind) => run(kind, 'remove', async () => null);

  return (
    <Card as="section" aria-labelledby="settings-logo">
      <CardHeader
        titleAs="h2"
        title={<span id="settings-logo">Platform Logo</span>}
        description="Shown in the sidebar, on the landing page and in the sign-in dialog."
      />
      <CardContent className="flex flex-col gap-5">
        {notice && (
          <Alert variant={notice.variant} onDismiss={() => setNotice(null)}>
            {notice.text}
          </Alert>
        )}

        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border-strong bg-muted/40 px-4 py-6 text-center">
          <ImageTile src={logoUrl} alt="Current platform logo" />
          <p className="text-caption text-fg-muted">
            {logoUrl ? 'PNG, JPEG or WebP. Shrunk to at most 320 px.' : 'No logo uploaded: the built-in mark is shown. PNG, JPEG or WebP; a square image works best.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PickButton label={logoUrl ? 'Change Logo' : 'Upload Logo'} loading={busy === 'logo:upload'} disabled={Boolean(busy)} onPick={(file) => upload('logo', file)} />
          {logoUrl && (
            <Button variant="danger" leftIcon={Trash2} loading={busy === 'logo:remove'} disabled={Boolean(busy)} onClick={() => remove('logo')} aria-label="Remove logo">
              Remove
            </Button>
          )}
        </div>

        <section aria-labelledby="settings-favicon" className="flex flex-col gap-3 border-t border-border-subtle pt-5">
          <div className="flex flex-col gap-0.5">
            <h3 id="settings-favicon" className="text-card-title text-fg">
              Favicon
            </h3>
            <p className="text-small text-fg-muted">The icon shown in the browser tab. Saved as a 64×64 PNG; a square image works best.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ImageTile src={faviconUrl} alt="Current favicon" size="sm" />
            <PickButton label={faviconUrl ? 'Change Favicon' : 'Upload Favicon'} loading={busy === 'favicon:upload'} disabled={Boolean(busy)} onPick={(file) => upload('favicon', file)} />
            {faviconUrl && (
              <Button variant="danger" leftIcon={Trash2} loading={busy === 'favicon:remove'} disabled={Boolean(busy)} onClick={() => remove('favicon')} aria-label="Remove favicon">
                Remove
              </Button>
            )}
          </div>
        </section>
      </CardContent>
    </Card>
  );
}

/** The current image, or the built-in mark when none is set. */
function ImageTile({ src, alt, size = 'lg' }) {
  const box = size === 'lg' ? 'size-20 rounded-lg' : 'size-12 rounded-md';
  if (src) {
    return (
      <span className={`grid ${box} place-items-center overflow-hidden border border-border-subtle bg-surface p-1`}>
        <img src={src} alt={alt} className="size-full object-contain" />
      </span>
    );
  }
  return (
    <span className={`grid ${box} place-items-center border border-accent/50 bg-sidebar text-accent`}>
      <BookOpen aria-hidden="true" className={size === 'lg' ? 'size-9' : 'size-6'} />
    </span>
  );
}

/** A button that opens the file picker and passes the chosen file to `onPick`. */
function PickButton({ label, loading, disabled, onPick }) {
  const inputRef = useRef(null);
  return (
    <>
      <Button variant="outline" leftIcon={ImageUp} loading={loading} disabled={disabled} onClick={() => inputRef.current?.click()}>
        {label}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared so picking the same file again still triggers a change.
          event.target.value = '';
          if (file) onPick(file);
        }}
      />
    </>
  );
}
