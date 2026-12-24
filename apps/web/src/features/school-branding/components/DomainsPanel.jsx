import { useCallback, useEffect, useState } from 'react';
import { Copy, Globe, Link2, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardHeader, ConfirmModal, ErrorState, Input, Skeleton } from '../../../components/ui';
import { t } from '../../../i18n/index.js';
import { activateDomain, addDomain, loadDomains, removeDomain, setSlug, verifyDomain } from '../data/brandingApi.js';

/*
 * A school's addresses (docs/branding/domains.md): its subdomain ({slug}.<base domain>) and one custom
 * domain, verified by DNS (TXT for ownership, CNAME or A for routing) and activated on the hosting
 * project (HTTPS by the host). A domain only decides which branding visitors see before signing in.
 */
const STATUS = { PENDING: ['warning', 'Waiting for DNS'], VERIFIED: ['info', 'Verified'], ACTIVE: ['success', 'Active'], FAILED: ['error', 'Check failed'], REMOVED: ['neutral', 'Removed'] };

export function DomainsPanel({ schoolId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [slug, setSlugValue] = useState('');
  const [host, setHost] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [removing, setRemoving] = useState(null);

  const take = (d) => {
    setData(d);
    setSlugValue(d.slug ?? '');
  };
  const reload = useCallback(() => {
    setError(null);
    loadDomains(schoolId).then(take, setError);
  }, [schoolId]);
  useEffect(() => {
    reload();
  }, [reload]);

  async function act(name, fn, success) {
    setBusy(name);
    setNotice(null);
    setFieldErrors({});
    try {
      const d = await fn();
      take(d);
      if (success) setNotice({ variant: 'success', text: success });
      return d;
    } catch (e) {
      setFieldErrors(e.details ?? {});
      setNotice({ variant: 'error', text: e.message });
      throw e;
    } finally {
      setBusy('');
    }
  }

  if (error) return <ErrorState title={t('The domains could not be loaded')} description={error.message} onRetry={reload} />;
  if (!data) return <Skeleton className="h-64" />;
  const live = data.domains.find((d) => d.status !== 'REMOVED');
  const history = data.domains.filter((d) => d.status === 'REMOVED');
  const copy = (text) => navigator.clipboard?.writeText(text).catch(() => {});

  return (
    <div className="flex flex-col gap-4">
      {notice && <Alert variant={notice.variant} onDismiss={() => setNotice(null)}>{notice.text}</Alert>}
      <Card className="p-5">
        <CardHeader title={t('Subdomain')} description={data.baseDomain ? t('The school\'s own address under {base}. Reserved words (www, api, admin, login, app…) cannot be used.', { base: data.baseDomain }) : t('Subdomains are not configured on this server (BRAND_BASE_DOMAIN). The slug can be reserved now; it works once the base domain is set.')} />
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Input label={t('Slug')} value={slug} dir="ltr" maxLength={40} error={fieldErrors.slug} hint={data.baseDomain && slug ? `https://${slug}.${data.baseDomain}` : undefined} onChange={(e) => setSlugValue(e.target.value.toLowerCase())} />
          <Button loading={busy === 'slug'} disabled={Boolean(busy) || slug === (data.slug ?? '')} onClick={() => act('slug', () => setSlug(schoolId, slug || null), slug ? t('Subdomain saved.') : t('Subdomain removed.')).catch(() => {})}>{t('Save')}</Button>
        </div>
        <p className="mt-3 text-small text-fg-secondary">{t('Users of this school work at: {origin}', { origin: data.homeOrigin })}</p>
      </Card>

      <Card className="p-5">
        <CardHeader title={t('Custom domain')} description={t('One domain per school, e.g. portal.yourschool.edu.so. It needs two DNS records at the school\'s DNS provider, then activation.')} />
        {!data.hostingConfigured && <Alert variant="info" className="mt-3">{t('Add the domain in Vercel by hand: the web project → Settings → Domains → Add. When Vercel shows it as valid and the DNS records here are verified, press Activate: Kormeer platform checks that the domain opens it.')}</Alert>}
        {live ? (
          <div className="mt-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Globe aria-hidden="true" className="size-5 text-fg-secondary" />
              <span className="text-card-title text-fg" dir="ltr">{live.hostname}</span>
              <Badge variant={STATUS[live.status][0]} dot>{t(STATUS[live.status][1])}</Badge>
              {live.sslStatus && <Badge variant={live.sslStatus === 'ISSUED_BY_HOSTING' ? 'success' : 'warning'}>{live.sslStatus === 'ISSUED_BY_HOSTING' ? t('HTTPS by the host') : t('HTTPS waits for DNS')}</Badge>}
            </div>
            {live.lastError && <Alert variant="error">{live.lastError}</Alert>}
            {live.status !== 'ACTIVE' && live.records && (
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-small">
                  <thead>
                    <tr className="bg-muted text-fg-secondary">
                      <th className="px-3 py-2 text-start font-medium">{t('Type')}</th>
                      <th className="px-3 py-2 text-start font-medium">{t('Name')}</th>
                      <th className="px-3 py-2 text-start font-medium">{t('Value')}</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody dir="ltr">
                    {[live.records.txt, live.records.cname].map((r) => (
                      <tr key={r.type} className="border-t border-border">
                        <td className="px-3 py-2 font-mono">{r.type}</td>
                        <td className="px-3 py-2 font-mono break-all">{r.name}</td>
                        <td className="px-3 py-2 font-mono break-all">{r.value}</td>
                        <td className="px-3 py-2">
                          <Button size="sm" variant="ghost" iconOnly aria-label={t('Copy')} leftIcon={Copy} onClick={() => copy(r.value)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="border-t border-border px-3 py-2 text-caption text-fg-muted">{t('For a domain without a subdomain (apex), use an A record to {address} instead of the CNAME.', { address: live.records.cname.apexAlternative.value })}</p>
              </div>
            )}
            <p className="text-caption text-fg-muted">{t('Added {when} by {who} · last checked {checked}', { when: new Date(live.createdAt).toLocaleString(), who: live.createdBy ?? '—', checked: live.lastCheckedAt ? new Date(live.lastCheckedAt).toLocaleString() : '—' })}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" leftIcon={RefreshCw} loading={busy === 'verify'} disabled={Boolean(busy)} onClick={() => act('verify', () => verifyDomain(schoolId, live.id)).catch(() => {})}>{live.status === 'ACTIVE' ? t('Check again') : t('Verify DNS records')}</Button>
              {live.status === 'VERIFIED' && <Button leftIcon={ShieldCheck} loading={busy === 'activate'} disabled={Boolean(busy)} onClick={() => act('activate', () => activateDomain(schoolId, live.id), data.hostingConfigured ? t('Domain activated. HTTPS is issued by the host once DNS has spread.') : t("Domain activated. The school's users can work at it now.")).catch(() => {})}>{t('Activate')}</Button>}
              <Button variant="danger" leftIcon={Trash2} disabled={Boolean(busy)} onClick={() => setRemoving(live)}>{t('Remove')}</Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <Input label={t('Domain')} placeholder="portal.yourschool.edu.so" dir="ltr" value={host} error={fieldErrors.hostname} onChange={(e) => setHost(e.target.value)} />
            <Button leftIcon={Link2} loading={busy === 'add'} disabled={Boolean(busy) || !host.trim()} onClick={() => act('add', () => addDomain(schoolId, host.trim()), t('Domain added. Create the two DNS records, then verify.')).then(() => setHost(''), () => {})}>{t('Add domain')}</Button>
          </div>
        )}
        {history.length > 0 && (
          <details className="mt-4 text-small text-fg-secondary">
            <summary className="cursor-pointer">{t('Removed domains ({count})', { count: history.length })}</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {history.map((d) => <li key={d.id} dir="ltr">{d.hostname} · {new Date(d.removedAt).toLocaleDateString()} · {d.removedBy ?? '—'}</li>)}
            </ul>
          </details>
        )}
      </Card>
      <ConfirmModal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={t('Remove {host}?', { host: removing?.hostname ?? '' })}
        description={t('The domain stops working for the school at once. Its record is kept in the history.')}
        confirmLabel={t('Remove')}
        run={() => act('remove', () => removeDomain(schoolId, removing.id), t('Domain removed.'))}
        onDone={() => setRemoving(null)}
      />
    </div>
  );
}
