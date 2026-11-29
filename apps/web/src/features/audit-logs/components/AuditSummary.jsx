import { Building2, CalendarCheck, ClipboardList, ShieldAlert, ShieldCheck, UserRound } from 'lucide-react';
import { KpiCard } from '../../../components/ui';
import { t } from '../../../i18n/index.js';
/**
 * Six key figures for the whole log (not affected by search or filters), counted by the server.
 * No change percentages: each card states what it counts instead.
 * Admin / Owner Actions exclude sign-ins and sign-outs (Security Events).
 */
export function AuditSummary({ summary: s }) {
  const cards = [
    { key: 'total', label: t('Total Logs'), icon: ClipboardList, tone: 'info', value: s.total, note: t('{lastWeek} in the last 7 days', { lastWeek: s.lastWeek }) },
    { key: 'today', label: t('Today\'s Logs'), icon: CalendarCheck, tone: 'success', value: s.today, note: t('{yesterday} yesterday', { yesterday: s.yesterday }) },
    { key: 'admin', label: t('Admin Actions'), icon: ShieldCheck, tone: 'warning', value: s.admin, note: t('By Super Admins') },
    { key: 'school', label: t('School Actions'), icon: Building2, tone: 'success', value: s.school, note: t('On school records') },
    { key: 'owner', label: t('Owner Actions'), icon: UserRound, tone: 'warning', value: s.owner, note: t('By school owners') },
    { key: 'security', label: t('Security Events'), icon: ShieldAlert, tone: 'error', value: s.security, note: t('{failed} failed', { failed: s.failed }) },
  ];

  return (
    <section aria-labelledby="audit-summary">
      <h2 id="audit-summary" className="sr-only">
        {t('Summary')}
      </h2>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {cards.map(({ key, ...card }) => (
          <KpiCard key={key} {...card} />
        ))}
      </ul>
    </section>
  );
}
