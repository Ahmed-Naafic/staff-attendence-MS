import { ChartColumn, ChartPie } from 'lucide-react';
import { BarChart, DonutChart } from '../../../components/charts';
import { Card, CardContent, CardHeader, EmptyState } from '../../../components/ui';
import { formatMonth, formatMonthYear } from '../../../lib/format.js';
import { schoolStatuses } from '../../schools';
import { ViewAllLink } from './ViewAllLink.jsx';

import { t } from '../../../i18n/index.js';
const toBars = (points, key) => points.map((p) => ({ label: formatMonth(p.month), value: p[key], month: p.month }));

/** Cumulative number of schools over the last 12 months. */
export function SchoolsGrowthCard({ growth }) {
  const latest = growth.at(-1)?.total ?? 0;
  const hasData = growth.some((p) => p.total > 0);
  return (
    <Card className="h-full">
      <CardHeader
        titleAs="h2"
        title={t('Schools Growth')}
        action={<span className="text-small text-fg-muted">{t('Total schools:')} {latest.toLocaleString()}</span>}
      />
      <CardContent className="pt-5">
        {hasData ? (
          <BarChart
            label={t('Total schools at the end of each month, {formatMonthYear} to {formatMonthYear2}', { formatMonthYear: formatMonthYear(growth[0].month), formatMonthYear2: formatMonthYear(growth.at(-1).month) })}
            data={toBars(growth, 'total')}
            color="var(--color-chart-1)"
          />
        ) : (
          <EmptyState compact icon={ChartColumn} title={t('No schools yet')} description={t('Growth appears once schools join the platform.')} />
        )}
      </CardContent>
    </Card>
  );
}

/** Schools by status: donut plus a legend that states every value (the accessible summary). */
export function StatusDistributionCard({ distribution }) {
  const total = Object.values(distribution).reduce((sum, n) => sum + n, 0);
  const rows = Object.entries(schoolStatuses).map(([key, status]) => ({
    key,
    label: status.label,
    color: status.color,
    value: distribution[key] ?? 0,
    percent: total ? Math.round(((distribution[key] ?? 0) / total) * 100) : 0,
  }));

  return (
    <Card className="h-full">
      <CardHeader titleAs="h2" title={t('School Status Distribution')} />
      <CardContent className="flex flex-1 flex-col pt-5">
        {total > 0 ? (
          <>
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
              <DonutChart segments={rows} centerValue={total} centerLabel={t('Total schools')} size={124} thickness={18} />
              <ul aria-label={t('School status, {total} schools in total', { total })} className="flex min-w-36 flex-1 flex-col gap-2.5">
                {rows.map((row) => (
                  <li key={row.key} className="flex items-center gap-2.5 text-small">
                    <span aria-hidden="true" className="size-2.5 shrink-0 rounded-pill" style={{ backgroundColor: row.color }} />
                    <span className="flex-1 text-fg-secondary">{row.label}</span>
                    <span className="w-8 text-end font-semibold text-fg tabular-nums">{row.value}</span>
                    <span className="w-10 text-end text-fg-muted tabular-nums">
                      {row.percent}%<span className="sr-only"> {t('of schools')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-auto flex justify-end pt-4">
              <ViewAllLink to="/schools" context="about school statuses" withArrow>
                {t('View details')}
              </ViewAllLink>
            </div>
          </>
        ) : (
          <EmptyState compact icon={ChartPie} title={t('No schools yet')} description={t('Status breakdown appears once schools join.')} />
        )}
      </CardContent>
    </Card>
  );
}

/** Schools registered per month, last 6 months. */
export function NewSchoolsCard({ newSchools }) {
  const hasData = newSchools.some((p) => p.count > 0);
  return (
    <Card className="h-full">
      <CardHeader titleAs="h2" title={t('New Schools')} description={t('Last 6 months')} />
      <CardContent className="pt-5">
        {hasData ? (
          <BarChart
            label={t('New schools per month, {formatMonthYear} to {formatMonthYear2}', { formatMonthYear: formatMonthYear(newSchools[0].month), formatMonthYear2: formatMonthYear(newSchools.at(-1).month) })}
            data={toBars(newSchools, 'count')}
            color="var(--color-chart-2)"
            showValues
            showAxis={false}
          />
        ) : (
          <EmptyState compact icon={ChartColumn} title={t('No new schools')} description={t('No schools registered in the last 6 months.')} />
        )}
      </CardContent>
    </Card>
  );
}
