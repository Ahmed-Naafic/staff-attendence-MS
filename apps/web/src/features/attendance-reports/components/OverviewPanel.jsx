import { CalendarCheck, Clock3, LogIn, LogOut, TimerOff, UserCheck } from 'lucide-react';
import { BarChart } from '../../../components/charts';
import { Alert, Card, CardContent, CardHeader, KpiCard } from '../../../components/ui';
import { formatDay, formatFullDay } from '../../../lib/format.js';

import { t } from '../../../i18n/index.js';
const CARDS = [
  { key: 'checkIns', label: t('Check-ins'), icon: LogIn, tone: 'info', note: t('Accepted check-ins') },
  { key: 'present', label: t('Present'), icon: CalendarCheck, tone: 'success', note: t('Recorded as Present') },
  { key: 'late', label: t('Late'), icon: Clock3, tone: 'warning', note: t('Recorded as Late') },
  { key: 'checkedOut', label: t('Checked out'), icon: LogOut, tone: 'success', note: t('Check-ins with a check-out') },
  { key: 'checkOutMissing', label: t('No check-out'), icon: TimerOff, tone: 'error', note: t('Check-out time has passed') },
  { key: 'staffCheckedIn', label: t('Staff checked in'), icon: UserCheck, tone: 'info', note: t('Different staff members') },
];

/**
 * Overview: counts of accepted check-ins for the filters (Present and Late as stored at check-in;
 * check-out states D9) and Present / Late by day. No rates, percentages, scheduled totals or absence
 * (D19, D20): absence is not calculated yet.
 */
export function OverviewPanel({ summary }) {
  const { totals, byDay } = summary;
  const labelEvery = Math.max(1, Math.ceil(byDay.length / 10));
  const chart = (key) => byDay.map((d) => ({ label: formatDay(d.date), fullLabel: formatFullDay(d.date), value: d[key] }));
  // Counts are whole numbers: with small values, use fewer axis ticks so none repeat (e.g. 0, 1, 2).
  const ticks = (key) => Math.min(4, Math.max(1, ...byDay.map((d) => d[key])));
  const extra = [
    totals.checkOutOpen > 0 && t('{count} not checked out yet (a check-out can still be recorded or uploaded)', { count: totals.checkOutOpen.toLocaleString() }),
    totals.checkOutNotRequired > 0 && t('{count} on days when check-out was not required', { count: totals.checkOutNotRequired.toLocaleString() }),
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-4">
      <Alert variant="info" title={t('Absence is not calculated yet')}>
       {t('These figures count recorded check-ins and check-outs only. Days without a check-in are not counted as absent.')}
      </Alert>
      <ul aria-label={t('Attendance summary')} className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {CARDS.map((card) => (
          <KpiCard key={card.key} label={card.label} icon={card.icon} tone={card.tone} value={totals[card.key]} note={card.note} />
        ))}
      </ul>
      {extra.length > 0 && <p className="text-small text-fg-secondary">{t('Also:')} {extra.join('; ')}.</p>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('Present by day')} description={t('Check-ins recorded as Present')} />
          <CardContent className="pt-4">
            <BarChart data={chart('present')} label={t('Present check-ins by day')} color="var(--color-success)" labelEvery={labelEvery} ticks={ticks('present')} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('Late by day')} description={t('Check-ins recorded as Late')} />
          <CardContent className="pt-4">
            <BarChart data={chart('late')} label={t('Late check-ins by day')} color="var(--color-warning)" labelEvery={labelEvery} ticks={ticks('late')} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
