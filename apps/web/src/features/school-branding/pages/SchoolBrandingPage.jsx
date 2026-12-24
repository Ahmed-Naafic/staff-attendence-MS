import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CheckCircle2, Eye, History, ImageUp, Palette, RotateCcw, ShieldCheck, Sparkles, Type, Upload } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import { Alert, Badge, Button, Card, CardHeader, ConfirmModal, ErrorState, Input, Modal, Select, Skeleton, Tabs, Textarea } from '../../../components/ui';
import { LANGUAGES, t } from '../../../i18n/index.js';
import { colorsFromImage, jpegForDocuments, loadImage } from '../colorExtraction.js';
import { BrandingPreview } from '../components/BrandingPreview.jsx';
import { DomainsPanel } from '../components/DomainsPanel.jsx';
import { loadBranding, loadVersion, publishBranding, rollbackBranding, saveDraft, setBrandingStatus, uploadAsset } from '../data/brandingApi.js';
import { contrastFailures, generatePalettes, normalizeHex, PALETTE_KEYS } from '../palette.js';

/*
 * Platform → Schools → school → Branding (Super Admin only; docs/branding/branding.md). The draft is
 * edited here, previewed in an isolated container, and published as a new immutable version. The
 * platform itself keeps EduTrack's branding: nothing of the draft is applied outside the preview.
 */

const STATUS_BADGE = { DEFAULT: ['neutral', 'Kormeer platform default'], ACTIVE: ['success', 'Active'], DISABLED: ['warning', 'Disabled'] };
const FIELDS = [
  ['displayName', 'Display name', 'The name shown in the app, on the sign-in page and on documents. English is required (used when a translation is missing).'],
  ['shortName', 'Short name', 'Used where space is short (the sidebar, small screens).'],
  ['tagline', 'Tagline', 'Shown under the name on the sign-in page.'],
];
const SLOT_LABELS = { logoLight: 'Light mode logo', logoDark: 'Dark mode logo', favicon: 'Website favicon', appIcon: 'Mobile app icon' };
const SLOT_KINDS = { logoLight: 'LOGO_LIGHT', logoDark: 'LOGO_DARK', favicon: 'FAVICON', appIcon: 'APP_ICON' };
const SLOT_HINTS = {
  logoLight: 'PNG, JPEG or WebP, at least 64 pixels on each side, at most 1 MB. Its colours are suggested from it; a JPEG copy is made for documents.',
  logoDark: 'Optional: shown in dark mode (else the light logo is used).',
  favicon: 'Square PNG, 32–512 pixels, at most 256 KB.',
  appIcon: 'PNG, exactly 1024 × 1024 pixels, at most 2 MB. The icon of the installed web app for this school (the shared Kormeer platform mobile app keeps its own icon).',
};
const label = (key) => t(key.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`).replace(/^./, (c) => c.toUpperCase()));
const dateTime = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

export default function SchoolBrandingPage() {
  const { schoolId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState('overview');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null); // { variant, text }
  const [fieldErrors, setFieldErrors] = useState({});
  const [logos, setLogos] = useState({});
  const [suggested, setSuggested] = useState(null);
  const [previewMode, setPreviewMode] = useState('light');
  const [previewLang, setPreviewLang] = useState('en');
  const [confirm, setConfirm] = useState(null); // 'publish' | 'enable' | 'disable'
  const [rollback, setRollback] = useState(null); // version number
  const [viewing, setViewing] = useState(null); // a loaded version

  const take = useCallback((result) => {
    setData(result);
    setDraft(result.draft);
    setDirty(false);
    setFieldErrors({});
    setLogos(Object.fromEntries(Object.entries(result.draftAssets ?? {}).map(([slot, a]) => [slot, a?.url ?? null])));
  }, []);

  const reload = useCallback(() => {
    setError(null);
    loadBranding(schoolId).then(take, setError);
  }, [schoolId, take]);
  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    document.title = data ? t('Branding · {school}', { school: data.school.name }) : t('Branding');
  }, [data]);

  const palettes = useMemo(() => (draft ? draft.palettes ?? generatePalettes(draft.colors) : null), [draft]);
  const failures = useMemo(() => (palettes ? contrastFailures(palettes) : []), [palettes]);

  const change = (next) => {
    setDraft((d) => ({ ...d, ...next }));
    setDirty(true);
  };
  const setIdentity = (field, lang, value) => change({ identity: { ...draft.identity, [field]: { ...draft.identity[field], [lang]: value } } });

  async function act(name, fn, success) {
    setBusy(name);
    setNotice(null);
    try {
      const result = await fn();
      if (result?.draft) take(result);
      if (success) setNotice({ variant: 'success', text: success });
      return result;
    } catch (e) {
      setFieldErrors(e.details && !e.details.failures ? e.details : {});
      setNotice({ variant: 'error', text: e.message, failures: e.details?.failures });
      throw e;
    } finally {
      setBusy('');
    }
  }

  const save = () => act('save', () => saveDraft(schoolId, data.draftRevision, draft), t('Draft saved. Preview it, then publish when it is ready.')).catch(() => {});

  async function upload(slot, file) {
    if (!file) return;
    setBusy(`upload-${slot}`);
    setNotice(null);
    try {
      const updates = {};
      let local = null;
      if (slot === 'logoLight') {
        const { img, url } = await loadImage(file);
        local = url;
        const colors = colorsFromImage(img);
        if (colors) setSuggested(colors);
        const jpeg = await jpegForDocuments(img);
        const pdfAsset = await uploadAsset(schoolId, 'LOGO_PDF', new File([jpeg], 'logo-documents.jpg', { type: 'image/jpeg' }));
        updates.logoPdf = pdfAsset.id;
      }
      const asset = await uploadAsset(schoolId, SLOT_KINDS[slot], file);
      updates[slot] = asset.id;
      setLogos((l) => ({ ...l, [slot]: asset.url ?? local ?? (typeof URL !== 'undefined' ? URL.createObjectURL(file) : null) }));
      setDraft((d) => ({ ...d, assets: { ...d.assets, ...updates } }));
      setDirty(true);
      setFieldErrors((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== `assets.${slot}`)));
      setNotice({ variant: 'success', text: t('{what} uploaded. Save the draft to keep it.', { what: t(SLOT_LABELS[slot]) }) });
    } catch (e) {
      // The server names what is wrong with the file (type, size, pixels): show that, not only the summary.
      const reasons = e.details && typeof e.details === 'object' ? Object.values(e.details).filter((v) => typeof v === 'string') : [];
      const text = reasons.length ? `${t(SLOT_LABELS[slot])}: ${reasons.join(' ')}` : e.message;
      setNotice({ variant: 'error', text });
      if (reasons.length) setFieldErrors((f) => ({ ...f, [`assets.${slot}`]: reasons.join(' ') }));
    } finally {
      setBusy('');
    }
  }

  if (error) return <PageContainer><ErrorState title={t('The branding could not be loaded')} description={error.message} onRetry={reload} /></PageContainer>;
  if (!data || !draft) return <PageContainer><Skeleton className="h-96" /></PageContainer>;

  const [badgeVariant, badgeText] = STATUS_BADGE[data.status];
  const active = data.active;
  const canPublish = !dirty && data.draftRevision > 0 && failures.length === 0 && Boolean(draft.identity.displayName.en) && Boolean(draft.assets.logoLight);

  return (
    <PageContainer>
      <PageHeader
        title={t('Branding')}
        description={t('{school} · how the school looks in the web app, the mobile app, sign-in pages, notifications and documents.', { school: data.school.name })}
        breadcrumbs={[{ label: t('Schools'), to: '/schools' }, { label: data.school.name, to: `/schools/${schoolId}` }, { label: t('Branding') }]}
        secondaryActions={
          <Link to={`/schools/${schoolId}`} className="inline-flex items-center gap-1 text-small text-interactive underline">
            <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            {t('Back to the school')}
          </Link>
        }
        primaryAction={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" leftIcon={CheckCircle2} loading={busy === 'save'} disabled={!dirty || Boolean(busy)} onClick={save}>{t('Save draft')}</Button>
            <Button leftIcon={Sparkles} disabled={!canPublish || Boolean(busy)} unavailableReason={dirty ? t('Save the draft first.') : failures.length ? t('Fix the colour combinations that are not readable.') : !draft.identity.displayName.en ? t('Enter the display name in English.') : !draft.assets.logoLight ? t('Upload the light mode logo.') : undefined} onClick={() => setConfirm('publish')}>{t('Publish')}</Button>
          </div>
        }
      />

      {notice && (
        <Alert variant={notice.variant} onDismiss={() => setNotice(null)} className="mb-4">
          {notice.text}
          {notice.failures?.length > 0 && (
            <ul className="mt-2 list-disc ps-5">
              {notice.failures.map((f, i) => <li key={i}>{t('{mode}: {label} — {ratio}:1, needs {required}:1', { mode: f.mode === 'dark' ? t('Dark mode') : t('Light mode'), label: t(f.label), ratio: f.ratio, required: f.required })}</li>)}
            </ul>
          )}
        </Alert>
      )}
      {!data.storageReady && <Alert variant="warning" className="mb-4">{t('File storage is not set up on this server: images cannot be uploaded yet.')}</Alert>}
      {dirty && <Alert variant="info" className="mb-4">{t('You have unsaved changes. Save the draft before you publish.')}</Alert>}

      <Tabs
        id="branding-tabs"
        label={t('Branding sections')}
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: t('Overview') },
          { value: 'identity', label: t('Identity') },
          { value: 'colors', label: t('Colours') },
          { value: 'preview', label: t('Preview') },
          { value: 'history', label: t('Version history') },
          { value: 'domains', label: t('Domains') },
        ]}
        className="mb-4"
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <CardHeader title={t('Status')} description={t('DEFAULT: Kormeer platform branding. ACTIVE: the school\'s branding. DISABLED: kept, but Kormeer platform\'s is shown.')} />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Badge variant={badgeVariant} dot>{t(badgeText)}</Badge>
              {data.statusChangedAt && <span className="text-small text-fg-muted">{t('Changed {when} by {who}', { when: dateTime(data.statusChangedAt), who: data.statusChangedBy ?? '—' })}</span>}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {data.status === 'ACTIVE' && <Button variant="danger" disabled={Boolean(busy)} onClick={() => setConfirm('disable')}>{t('Disable branding')}</Button>}
              {data.status === 'DISABLED' && <Button variant="secondary" disabled={Boolean(busy)} onClick={() => setConfirm('enable')}>{t('Enable branding')}</Button>}
              {data.status === 'DEFAULT' && <p className="text-small text-fg-secondary">{t('Publishing the first version turns the school\'s branding on.')}</p>}
            </div>
          </Card>
          <Card className="p-5">
            <CardHeader title={t('Published version')} />
            {active ? (
              <div className="mt-3 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  {active.assets.logoLight?.url ? <img src={active.assets.logoLight.url} alt="" className="h-12 w-auto max-w-40 object-contain" /> : null}
                  <div>
                    <p className="text-card-title text-fg">{active.identity.displayName.en}</p>
                    <p className="text-small text-fg-muted">{t('Version {version} · published {when} by {who}', { version: active.version, when: dateTime(active.publishedAt), who: active.publishedBy ?? '—' })}</p>
                  </div>
                </div>
                <Swatches colors={active.colors} />
                <div className="grid grid-cols-2 gap-2">
                  <MiniPalette title={t('Light mode')} palette={active.palettes?.light} />
                  <MiniPalette title={t('Dark mode')} palette={active.palettes?.dark} />
                </div>
              </div>
            ) : (
              <p className="mt-3 text-small text-fg-secondary">{t('Nothing is published yet: the school shows Kormeer platform\'s branding.')}</p>
            )}
            <p className="mt-4 text-caption text-fg-muted">{t('Draft last saved {when} by {who}.', { when: dateTime(data.draftUpdatedAt), who: data.draftUpdatedBy ?? '—' })}</p>
          </Card>
        </div>
      )}

      {tab === 'identity' && (
        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <CardHeader title={t('Images')} description={t('Images are checked from their contents (type, size, pixels). SVG files are not accepted.')} />
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {Object.keys(SLOT_LABELS).map((slot) => (
                <div key={slot} className="flex flex-col gap-2 rounded-md border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-small font-semibold text-fg">{t(SLOT_LABELS[slot])}</p>
                    {draft.assets[slot] ? <Badge variant="success">{t('Uploaded')}</Badge> : <Badge>{t('Not set')}</Badge>}
                  </div>
                  <div className={`grid h-24 place-items-center rounded-md ${slot === 'logoDark' ? 'bg-[#0c2739]' : 'bg-muted'}`}>
                    {logos[slot] ? <img src={logos[slot]} alt="" className="max-h-20 max-w-[80%] object-contain" /> : <ImageUp aria-hidden="true" className="size-8 text-fg-muted" />}
                  </div>
                  <p className="text-caption text-fg-muted">{t(SLOT_HINTS[slot])}</p>
                  <FileButton accept={slot === 'favicon' || slot === 'appIcon' ? 'image/png' : 'image/png,image/jpeg,image/webp'} busy={busy === `upload-${slot}`} disabled={!data.storageReady || Boolean(busy)} onFile={(f) => upload(slot, f)}>
                    {draft.assets[slot] ? t('Replace') : t('Upload')}
                  </FileButton>
                  {draft.assets[slot] && slot !== 'logoLight' && (
                    <Button size="sm" variant="ghost" onClick={() => { change({ assets: { ...draft.assets, [slot]: null } }); setLogos((l) => ({ ...l, [slot]: null })); }}>{t('Remove from the draft')}</Button>
                  )}
                  {fieldErrors[`assets.${slot}`] && <p className="text-caption text-error-fg">{fieldErrors[`assets.${slot}`]}</p>}
                </div>
              ))}
            </div>
            {suggested && (
              <Alert variant="info" className="mt-4" title={t('Colours suggested from the logo')}>
                <Swatches colors={suggested} />
                <Button size="sm" className="mt-2" leftIcon={Palette} onClick={() => { change({ colors: suggested, palettes: null }); setSuggested(null); setTab('colors'); }}>{t('Use these colours')}</Button>
              </Alert>
            )}
          </Card>
          <Card className="p-5">
            <CardHeader title={t('Names and tagline')} description={t('Each in Somali, Arabic and English. People see the one of their language; English when a translation is missing. The school\'s legal name (School profile) is not changed.')} />
            <div className="mt-4 flex flex-col gap-5">
              {FIELDS.map(([field, name, hint]) => (
                <fieldset key={field} className="flex flex-col gap-2">
                  <legend className="mb-1 text-small font-semibold text-fg">{t(name)}</legend>
                  <p className="text-caption text-fg-muted">{t(hint)}</p>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    {['en', 'so', 'ar'].map((lang) => {
                      const meta = LANGUAGES.find((l) => l.code === lang);
                      const props = { label: meta.nativeLabel, value: draft.identity[field][lang] ?? '', dir: meta.dir, lang, maxLength: data.limits[field], error: fieldErrors[`identity.${field}.${lang}`], required: field === 'displayName' && lang === 'en', onChange: (e) => setIdentity(field, lang, e.target.value) };
                      return field === 'tagline' ? <Textarea key={lang} rows={2} {...props} /> : <Input key={lang} {...props} />;
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
          </Card>
          <Card className="p-5">
            <CardHeader title={t('Font')} description={t('Approved fonts that cover Somali, English and Arabic. Fonts cannot be uploaded.')} />
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              {data.fonts.map((f) => (
                <label key={f.key} className={`flex cursor-pointer flex-col gap-1 rounded-md border p-3 ${draft.font === f.key ? 'border-interactive bg-interactive-soft' : 'border-border'}`}>
                  <span className="flex items-center gap-2 text-small font-semibold text-fg">
                    <input type="radio" name="font" value={f.key} checked={draft.font === f.key} onChange={() => change({ font: f.key })} />
                    <Type aria-hidden="true" className="size-4" />
                    {f.label}
                  </span>
                  <span style={{ fontFamily: `"${f.latin}", "${f.arabic}"` }} className="text-body text-fg">Ardayda · Students</span>
                  <span style={{ fontFamily: `"${f.arabic}"` }} className="text-body text-fg" dir="rtl" lang="ar">الطلاب والمدرسة</span>
                </label>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'colors' && (
        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <CardHeader title={t('Brand colours')} description={t('Suggested from the logo; change any of them. Light and dark palettes are generated from these three.')} />
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              {['primary', 'secondary', 'accent'].map((k) => (
                <ColorField key={k} label={t(k[0].toUpperCase() + k.slice(1))} value={draft.colors[k]} error={fieldErrors[`colors.${k}`]} onChange={(v) => change({ colors: { ...draft.colors, [k]: v } })} />
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="outline" leftIcon={RotateCcw} disabled={!draft.palettes} onClick={() => change({ palettes: null })}>{t('Restore generated palette')}</Button>
              {!draft.palettes && <Button variant="ghost" onClick={() => change({ palettes: generatePalettes(draft.colors) })}>{t('Adjust the palettes by hand')}</Button>}
            </div>
            <p className="mt-2 text-caption text-fg-muted">{draft.palettes ? t('The palettes are adjusted by hand: changing the brand colours no longer changes them. Restore the generated palette to follow the brand colours again.') : t('The palettes follow the brand colours.')}</p>
          </Card>
          <Card className="p-5">
            <CardHeader title={t('Readability (WCAG AA)')} description={t('Text needs 4.5:1 against its background; focus outlines and chart marks 3:1. A branding with an unreadable combination cannot be published.')} />
            {failures.length === 0 ? (
              <p className="mt-3 flex items-center gap-2 text-small text-success-fg"><ShieldCheck aria-hidden="true" className="size-4" />{t('Every essential combination is readable in both modes.')}</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-1 text-small text-error-fg">
                {failures.map((f, i) => <li key={i}>{t('{mode}: {label} — {ratio}:1, needs {required}:1', { mode: f.mode === 'dark' ? t('Dark mode') : t('Light mode'), label: t(f.label), ratio: f.ratio, required: f.required })}</li>)}
              </ul>
            )}
          </Card>
          {draft.palettes && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {['light', 'dark'].map((mode) => (
                <Card key={mode} className="p-5">
                  <CardHeader title={mode === 'dark' ? t('Dark mode palette') : t('Light mode palette')} />
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {PALETTE_KEYS.map((k) => (
                      <ColorField key={k} compact label={label(k)} value={draft.palettes[mode][k]} onChange={(v) => change({ palettes: { ...draft.palettes, [mode]: { ...draft.palettes[mode], [k]: v } } })} />
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'preview' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <Select label={t('Mode')} size="sm" value={previewMode} onChange={(e) => setPreviewMode(e.target.value)} options={[{ value: 'light', label: t('Light mode') }, { value: 'dark', label: t('Dark mode') }]} />
            <Select label={t('Language')} size="sm" value={previewLang} onChange={(e) => setPreviewLang(e.target.value)} options={LANGUAGES.map((l) => ({ value: l.code, label: l.nativeLabel }))} />
            <p className="text-small text-fg-muted">{dirty ? t('Showing your unsaved changes.') : t('Showing the saved draft (revision {revision}).', { revision: data.draftRevision })}</p>
          </div>
          <BrandingPreview draft={draft} palettes={palettes} logos={logos} mode={previewMode} lang={previewLang} />
        </div>
      )}

      {tab === 'history' && (
        <Card className="p-5">
          <CardHeader title={t('Version history')} description={t('Published versions are never changed or deleted. Rolling back publishes a copy of an earlier version as a new version.')} />
          {data.versions.length === 0 ? (
            <p className="mt-3 text-small text-fg-secondary">{t('Nothing is published yet.')}</p>
          ) : (
            <ul className="mt-3 flex flex-col divide-y divide-border">
              {data.versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-small font-semibold text-fg">
                      <History aria-hidden="true" className="size-4" />
                      {t('Version {version}', { version: v.version })}
                      {v.active && <Badge variant="success">{t('Current')}</Badge>}
                      {v.restoredFromVersion && <Badge variant="info">{t('Restored from {version}', { version: v.restoredFromVersion })}</Badge>}
                    </p>
                    <p className="text-caption text-fg-muted">{t('Published {when} by {who}', { when: dateTime(v.publishedAt), who: v.publishedBy ?? '—' })}</p>
                    <p className="text-small text-fg-secondary">{v.summary}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" leftIcon={Eye} loading={busy === `view-${v.version}`} onClick={() => act(`view-${v.version}`, () => loadVersion(schoolId, v.version)).then((r) => setViewing(r.version), () => {})}>{t('View')}</Button>
                    {!v.active && <Button size="sm" variant="secondary" leftIcon={RotateCcw} onClick={() => setRollback(v.version)}>{t('Roll back to this version')}</Button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === 'domains' && <DomainsPanel schoolId={schoolId} />}

      <ConfirmModal
        open={confirm === 'publish'}
        onClose={() => setConfirm(null)}
        title={t('Publish this branding?')}
        description={t('It becomes version {version} and {school} shows it at once (web, mobile app, sign-in pages, new receipts and invoices). Documents already issued keep their branding.', { version: (data.versions[0]?.version ?? 0) + 1, school: data.school.name })}
        confirmLabel={t('Publish')}
        variant="primary"
        run={() => act('publish', () => publishBranding(schoolId, data.draftRevision), t('Published. The school now shows this branding.'))}
        onDone={() => setConfirm(null)}
      />
      <ConfirmModal
        open={confirm === 'disable'}
        onClose={() => setConfirm(null)}
        title={t('Disable the school\'s branding?')}
        description={t('Kormeer platform\'s branding is shown instead. Nothing is deleted: enabling it again restores the latest published version.')}
        confirmLabel={t('Disable branding')}
        run={() => act('status', () => setBrandingStatus(schoolId, 'DISABLED'), t('Branding disabled.'))}
        onDone={() => setConfirm(null)}
      />
      <ConfirmModal
        open={confirm === 'enable'}
        onClose={() => setConfirm(null)}
        title={t('Enable the school\'s branding?')}
        description={t('The latest published version is shown again at once.')}
        confirmLabel={t('Enable branding')}
        variant="primary"
        run={() => act('status', () => setBrandingStatus(schoolId, 'ACTIVE'), t('Branding enabled.'))}
        onDone={() => setConfirm(null)}
      />
      <RollbackModal version={rollback} onClose={() => setRollback(null)} run={(reason) => act('rollback', () => rollbackBranding(schoolId, rollback, reason), t('Restored as a new version.'))} />
      <Modal open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? t('Version {version}', { version: viewing.version }) : ''} description={viewing?.summary} size="lg">
        {viewing && <BrandingPreview draft={viewing} palettes={viewing.palettes ?? generatePalettes(viewing.colors)} logos={{ logoLight: viewing.assets.logoLight?.url, logoDark: viewing.assets.logoDark?.url }} mode={previewMode} lang={previewLang} />}
      </Modal>
    </PageContainer>
  );
}

function RollbackModal({ version, onClose, run }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (version) {
      setReason('');
      setError('');
    }
  }, [version]);
  async function submit() {
    if (!reason.trim()) return setError(t('Give a reason.'));
    setBusy(true);
    try {
      await run(reason.trim());
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={Boolean(version)}
      onClose={onClose}
      title={t('Roll back to version {version}?', { version })}
      description={t('A copy of version {version} is published as a new version. The history is kept.', { version })}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
          <Button loading={busy} onClick={submit}>{t('Roll back')}</Button>
        </div>
      }
    >
      <Textarea label={t('Reason')} required value={reason} maxLength={300} error={error} onChange={(e) => setReason(e.target.value)} />
    </Modal>
  );
}

function FileButton({ accept, busy, disabled, onFile, children }) {
  const ref = useRef(null);
  return (
    <>
      <input ref={ref} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <Button size="sm" variant="outline" leftIcon={Upload} loading={busy} disabled={disabled} onClick={() => ref.current?.click()}>{children}</Button>
    </>
  );
}

function ColorField({ label: text, value, onChange, error, compact = false }) {
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped(value), [value]);
  return (
    <label className={`flex items-center gap-2 ${compact ? 'text-caption' : 'text-small'} text-fg`}>
      <input type="color" aria-label={text} value={normalizeHex(value) ?? '#000000'} onChange={(e) => onChange(e.target.value)} className={`${compact ? 'size-7' : 'size-10'} shrink-0 cursor-pointer rounded border border-border bg-surface`} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{text}</span>
        <input
          aria-label={t('{name} (hex)', { name: text })}
          dir="ltr"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            const hex = normalizeHex(e.target.value);
            if (hex) onChange(hex);
          }}
          className="w-28 rounded border border-border-input bg-surface px-1.5 py-0.5 font-mono text-caption text-fg"
        />
        {error && <span className="text-caption text-error-fg">{error}</span>}
      </span>
    </label>
  );
}

function Swatches({ colors }) {
  return (
    <div className="flex flex-wrap gap-3">
      {['primary', 'secondary', 'accent'].map((k) => (
        <span key={k} className="flex items-center gap-2 text-small text-fg">
          <span className="size-6 rounded border border-border" style={{ background: colors[k] }} />
          {t(k[0].toUpperCase() + k.slice(1))} <code dir="ltr" className="text-caption text-fg-muted">{colors[k]}</code>
        </span>
      ))}
    </div>
  );
}

function MiniPalette({ title, palette }) {
  if (!palette) return null;
  return (
    <div className="rounded-md border border-border p-2">
      <p className="mb-1 text-caption font-medium text-fg-secondary">{title}</p>
      <div className="flex flex-wrap gap-1">
        {['page', 'surface', 'fg', 'primaryAction', 'interactive', 'accent', 'sidebar', 'sidebarActive'].map((k) => (
          <span key={k} title={k} className="size-5 rounded border border-border" style={{ background: palette[k] }} />
        ))}
      </div>
    </div>
  );
}

