import { AlertTriangle, Banknote, ChevronRight, ClipboardCheck, Lock, RefreshCcw, Scale } from 'lucide-react';
import { Link } from 'react-router';
import { Card, CardHeader, ErrorState, Skeleton } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { loadMyClosing } from '../data/feeApi.js';
import { CLOSING_RESULT, dateTimeText, money } from '../utils/feeFormat.js';
import { Stat, StatRow } from './FeeShell.jsx';

import { t as tr } from '../../../i18n/index.js';
/**
 * The Accountant's own day at the top of the Fee overview: the cash they hold since their last closing
 * (GET /fees/closings/mine, their own payments only), whether they have closed today, their last
 * closing, and what is waiting for them. The branch figures follow below, as for Managers.
 * overview: the overview response (overdue students, the monthly generation state).
 */
export function AccountantDay({ role, currency, overview, version }) {
  const mine = useApiData(() => loadMyClosing(role), `my-closing|${version}`);
  if (mine.status === 'error' && !mine.data) return <ErrorState title={tr('Your cash could not be loaded')} onRetry={mine.retry} />;
  if (!mine.data) return <Skeleton className="h-24 w-full" />;
  const { open, closedToday, recent } = mine.data;
  const last = recent[0];
  const holding = open.paymentsCount > 0 || open.reversalsCount > 0;
  const closing = closedToday && !holding ? { label: tr('Closed'), tone: 'success' } : holding ? { label: tr('Not closed'), tone: 'warning' } : { label: tr('Nothing to close'), tone: 'info' };
  const lastMonth = overview?.generation?.months?.at(-1);

  const tasks = [
    holding && { key: 'close', icon: Lock, tone: 'text-warning-fg', to: '/fees/cash-closing', text: tr('Close your cash: {money} expected from {paymentsCount} payment{v3}', { money: money(open.expectedAmount, currency), paymentsCount: open.paymentsCount, v3: open.paymentsCount === 1 ? '' : 's' }) },
    overview?.overdueCount > 0 && { key: 'overdue', icon: AlertTriangle, tone: 'text-error-fg', to: '/fees/students?status=overdue', text: tr('{overdueCount} student{v2} with overdue fees', { overdueCount: overview.overdueCount, v2: overview.overdueCount === 1 ? '' : 's' }) },
    lastMonth && lastMonth.status !== 'succeeded' && { key: 'generation', icon: RefreshCcw, tone: 'text-warning-fg', to: '/fees', text: tr('Monthly fees of {label}: {v2}', { label: lastMonth.label, v2: lastMonth.status === 'failed' ? 'generation failed' : 'not generated yet' }) },
  ].filter(Boolean);

  return (
    <section aria-label={tr('Your cash')} className="flex flex-col gap-3">
      <StatRow>
        <Stat icon={Banknote} tone="accent" label={tr('Cash to close')} value={money(open.expectedAmount, currency)} note={open.since ? tr('Since your closing of {dateTimeText}', { dateTimeText: dateTimeText(open.since) }) : tr('All the cash you have recorded')} />
        <Stat icon={ClipboardCheck} tone="info" label={tr('Payments not closed')} value={open.paymentsCount.toLocaleString()} note={open.reversalsCount ? tr('{reversalsCount} reversal{v2} ({money})', { reversalsCount: open.reversalsCount, v2: open.reversalsCount === 1 ? '' : 's', money: money(open.reversedAmount, currency) }) : tr('{money} recorded by you', { money: money(open.recordedAmount, currency) })} />
        <Stat icon={Lock} tone={closing.tone} label={tr('Cash closing today')} value={closing.label} note={mine.data.today} />
        <Stat
          icon={Scale}
          tone={last ? (last.result === 'balanced' ? 'success' : last.result === 'shortage' ? 'error' : 'warning') : 'info'}
          label={tr('Your last closing')}
          value={last ? CLOSING_RESULT[last.result].label : 'None yet'}
          note={last ? `${dateTimeText(last.closedAt)}${last.difference ? ` · ${money(Math.abs(last.difference), currency)}` : ''}` : tr('Close your cash at the end of the day')}
        />
      </StatRow>
      <Card>
        <CardHeader title={tr('Your pending tasks')} />
        <ul className="divide-y divide-border-subtle px-5 pb-2 text-small">
          {!tasks.length && <li className="py-3 text-fg-muted">{tr('Nothing is waiting for you.')}</li>}
          {tasks.map((t) => (
            <li key={t.key}>
              <Link to={t.to} className="flex items-center gap-3 py-2.5 text-fg hover:text-interactive">
                <t.icon aria-hidden="true" className={`size-4 shrink-0 ${t.tone}`} />
                <span className="flex-1">{t.text}</span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-muted rtl:-scale-x-100" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
