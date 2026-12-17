import { useState } from 'react';
import { CircleDollarSign, Clock, FileSpreadsheet, FileText, Percent, Wallet } from 'lucide-react';
import { Alert, Button, Card, CardHeader, ErrorState, Select, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeaderCell, TableLoading, TableRow, Tabs } from '../../../components/ui';
import { DonutChart } from '../../../components/charts';
import { useApiData } from '../../../hooks/useApiData.js';
import { requestFailure } from '../../../hooks/useDialogForm.js';
import { saveFile } from '../../attendance-reports/utils/exportRules.js';
import { FeeFilters, FeePage, Stat, StatRow, useFeeRole } from '../components/FeeShell.jsx';
import { downloadReport, loadReport } from '../data/feeApi.js';
import { dayText, money, rate } from '../utils/feeFormat.js';

import { t } from '../../../i18n/index.js';
const cell = (col, value, currency) => {
  if (value === null || value === undefined || value === '') return '—';
  if (col.kind === 'money') return money(value, currency);
  if (col.kind === 'percent') return rate(value);
  if (col.kind === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(value) ? dayText(value) : value;
  return String(value);
};

/** Monthly fee sheet: each month's state in its colour (Paid, Owes …, Unpaid, Overdue, Waived). */
const SHEET_TONES = { Paid: 'text-success-fg', Overdue: 'text-error-fg font-medium', Unpaid: 'text-warning-fg' };
const sheetTone = (value) => (typeof value === 'string' ? (SHEET_TONES[value] ?? (value.startsWith('Owes ') ? 'text-warning-fg' : 'text-fg-muted')) : '');

/** Bars per row for the series keys of a report's chart (expected / collected, or on time / late / unpaid). */
function ReportChart({ chart, currency }) {
  if (!chart?.series?.length) return null;
  const keys = Object.keys(chart.series[0]).filter((k) => k !== 'label');
  const colors = ['var(--color-chart-1)', 'var(--color-chart-2)', 'var(--color-warning)', 'var(--color-error)'];
  const max = Math.max(1, ...chart.series.flatMap((s) => keys.map((k) => s[k] ?? 0)));
  const isMoney = !keys.includes('onTime');
  return (
    <figure className="px-5 pb-4">
      <div className="flex h-44 items-end gap-2 border-b border-border-subtle" aria-hidden="true">
        {chart.series.map((s) => (
          <div key={s.label} className="flex h-full flex-1 items-end justify-center gap-0.5" title={`${s.label}: ${keys.map((k) => `${k} ${isMoney ? money(s[k], currency) : s[k]}`).join(', ')}`}>
            {keys.map((k, i) => <span key={k} className="w-full max-w-4 rounded-t" style={{ height: `${((s[k] ?? 0) / max) * 100}%`, background: colors[i], opacity: i === 0 && keys.length > 1 && isMoney ? 0.45 : 1 }} />)}
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-2 text-center text-caption text-fg-muted" aria-hidden="true">{chart.series.map((s) => <span key={s.label} className="flex-1 truncate">{s.label}</span>)}</div>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-caption text-fg-muted">
        {keys.map((k, i) => <span key={k} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: colors[i], opacity: i === 0 && keys.length > 1 && isMoney ? 0.45 : 1 }} />{k.replace(/([A-Z])/g, ' $1').replace(/^\w/, (c) => c.toUpperCase())}</span>)}
      </figcaption>
    </figure>
  );
}

function Reports({ status }) {
  const role = useFeeRole();
  const reports = status.reports;
  const [group, setGroup] = useState('basic');
  const [name, setName] = useState('collection');
  const [filters, setFilters] = useState({ academicYear: '', branch: '', class: '', section: '', month: '', from: '', to: '', status: 'all', kind: 'all' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  // The Month choice only fills from and to; the API gets the dates.
  const { month: _month, ...apiFilters } = filters;
  const data = useApiData(() => loadReport(role, name, apiFilters), `report|${name}|${JSON.stringify(apiFilters)}`);
  const r = data.data;
  const currency = status.currency;
  const query = apiFilters;
  const exportAs = async (format) => {
    setBusy(format);
    setError('');
    try {
      const f = await downloadReport(role, name, format, query);
      saveFile(f.blob, f.filename);
    } catch (e) {
      setError(requestFailure(e));
    } finally {
      setBusy('');
    }
  };
  const list = reports.filter((x) => x.group === group);
  const meta = reports.find((x) => x.key === name);
  const paymentReport = ['daily', 'history'].includes(name);
  const sheet = name === 'sheet';
  return (
    <div className="flex flex-col gap-4">
      <Tabs id="report-groups" label={t('Report groups')} value={group} onChange={(g) => { setGroup(g); setName(reports.find((x) => x.group === g).key); }} tabs={[{ value: 'basic', label: t('Basic reports') }, { value: 'advanced', label: t('Advanced reports') }]} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('Reports')}>
        {list.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={name === x.key} onClick={() => setName(x.key)} className={`rounded-full border px-3 py-1.5 text-small font-medium ${name === x.key ? 'border-accent bg-accent-soft text-accent-fg' : 'border-border-subtle text-fg-secondary hover:bg-muted'}`}>
            {x.label}
          </button>
        ))}
      </div>
      <Card className="p-4">
        <FeeFilters status={status} value={filters} onChange={setFilters} show={['academicYear', 'branch', 'class', 'section', 'months']}>
          {sheet ? null : paymentReport ? (
            <Select label={t('Payment status')} size="sm" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} options={[{ value: 'all', label: t('All') }, { value: 'recorded', label: t('Recorded') }, { value: 'reversed', label: t('Reversed') }]} />
          ) : (
            <Select label={t('Fee kind')} size="sm" value={filters.kind} onChange={(e) => setFilters((f) => ({ ...f, kind: e.target.value }))} options={[{ value: 'all', label: t('All fees') }, { value: 'monthly', label: t('Monthly fees') }, { value: 'exam', label: t('Examination fees') }, { value: 'other', label: t('Other charges') }]} />
          )}
        </FeeFilters>
        <p className="mt-2 text-caption text-fg-muted">{paymentReport ? t('Dates are the days payments were received.') : sheet ? t('Monthly fees only, one column per month. Choose a month, or All months for the whole year.') : t('Dates filter fees by their due date.')}</p>
      </Card>
      {r?.summary && name === 'collection' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_16rem]">
          <StatRow>
            <Stat icon={CircleDollarSign} tone="accent" label={t('Total expected')} value={money(r.summary.expected, currency)} />
            <Stat icon={Wallet} tone="success" label={t('Collected')} value={money(r.summary.collected, currency)} />
            <Stat icon={Clock} tone="warning" label={t('Outstanding')} value={money(r.summary.outstanding, currency)} note={t('{money} overdue', { money: money(r.summary.overdue, currency) })} />
            <Stat icon={Percent} tone="info" label={t('Collection rate')} value={rate(r.summary.rate)} />
          </StatRow>
          <Card className="flex items-center justify-center p-4">
            <DonutChart segments={[{ key: 'collected', value: r.summary.collected, color: 'var(--color-chart-2)' }, { key: 'outstanding', value: Math.max(0, r.summary.outstanding), color: 'var(--color-border)' }]} centerValue={rate(r.summary.rate)} centerLabel={t('Collected')} />
          </Card>
        </div>
      )}
      <Card className="overflow-hidden">
        <CardHeader
          title={meta?.label}
          description={meta?.description}
          action={
            <div className="flex gap-2">
              <Button size="sm" variant="outline" leftIcon={FileText} loading={busy === 'pdf'} onClick={() => exportAs('pdf')}>{t('PDF')}</Button>
              <Button size="sm" variant="outline" leftIcon={FileSpreadsheet} loading={busy === 'xlsx'} onClick={() => exportAs('xlsx')}>{t('Excel')}</Button>
            </div>
          }
        />
        {error && <Alert variant="error" className="mx-5 mt-3">{error}</Alert>}
        {r?.chart && <div className="mt-4"><ReportChart chart={r.chart} currency={currency} /></div>}
        {data.status === 'error' && !r ? (
          <ErrorState title={t('The report could not be loaded')} description={data.error?.message} onRetry={data.retry} />
        ) : (
          <div className="mt-2 overflow-x-auto" role="region" aria-label={meta?.label} tabIndex={0}>
            <Table caption={meta?.label}>
              <TableHead>
                <TableRow interactive={false}>{(r?.columns ?? []).map((c) => <TableHeaderCell key={c.key} align={c.align}>{c.label}</TableHeaderCell>)}</TableRow>
              </TableHead>
              <TableBody>
                {!r && <TableLoading columns={6} />}
                {r && !r.rows.length && <TableEmpty columns={Math.max(1, r.columns.length)} icon={FileText} title={r.academicYear || paymentReport ? t('No records match these filters') : t('No current academic year')} />}
                {r?.rows.map((row, i) => (
                  <TableRow key={i} interactive={false}>
                    {r.columns.map((c) => <TableCell key={c.key} align={c.align} className={c.bold ? 'font-medium' : c.kind === 'money' || c.kind === 'int' || c.kind === 'percent' ? 'tabular-nums' : c.narrow ? `whitespace-nowrap ${sheetTone(row[c.key])}` : ''}>{cell(c, row[c.key], currency)}</TableCell>)}
                  </TableRow>
                ))}
                {r?.totals && r.rows.length > 0 && (
                  <TableRow interactive={false} className="bg-muted font-semibold">
                    {r.columns.map((c) => <TableCell key={c.key} align={c.align} className="tabular-nums">{r.totals[c.key] === undefined ? '' : cell(c, r.totals[c.key], currency)}</TableCell>)}
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
        {r && <p className="px-5 py-3 text-caption text-fg-muted">{r.academicYear?.name ?? ''} {t('· generated')} {new Date(r.generatedAt).toLocaleString('en-GB')} {t('· from payments, allocations, reversals, discounts and the amounts charged.')}</p>}
      </Card>
    </div>
  );
}

export default function FeeReportsPage() {
  return (
    <FeePage title={t('Reports')} description={t('Fee collection, outstanding and overdue fees, payments and cash closing; trends, comparisons and discount analysis.')}>
      {(status) => <Reports status={status} />}
    </FeePage>
  );
}
