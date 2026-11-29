import { useState } from 'react';
import { Building2, CircleOff, Landmark, Users } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import { Badge, Card, ErrorState, KpiCard, Select } from '../../../components/ui';
import { NewSchoolsCard, SchoolsGrowthCard, StatusDistributionCard } from '../components/ChartCards.jsx';
import { DashboardLayout } from '../components/DashboardLayout.jsx';
import { DashboardSkeleton } from '../components/DashboardSkeleton.jsx';
import { QuickActionsCard, RecentActivityCard, SchoolsByLocationCard } from '../components/RailCards.jsx';
import { RecentSchoolsCard } from '../components/RecentSchoolsCard.jsx';
import { useDashboardData } from '../hooks/useDashboardData.js';

import { t } from '../../../i18n/index.js';
const ranges = [
  { value: '30d', label: t('Last 30 days') },
  { value: '90d', label: t('Last 90 days') },
  { value: '12m', label: t('Last 12 months') },
];

// Key figure cards, in reference order. `key` points into data.summary.
const kpiCards = [
  { key: 'totalSchools', label: t('Total Schools'), icon: Landmark, tone: 'info' },
  { key: 'activeSchools', label: t('Active Schools'), icon: Building2, tone: 'success' },
  { key: 'suspendedSchools', label: t('Suspended Schools'), icon: CircleOff, tone: 'error' },
  { key: 'totalOwners', label: t('Total School Owners'), icon: Users, tone: 'info' },
];

/** Super Admin platform dashboard: a platform-wide overview (not a school or branch dashboard). */
export default function DashboardPage() {
  const [range, setRange] = useState('30d');
  const { status, data, retry } = useDashboardData(range);

  return (
    <PageContainer>
      <PageHeader
        title={t('Platform Overview')}
        description={t('Monitor and manage all schools on the platform.')}
        secondaryActions={
          <>
            {data?.isDemo && (
              <Badge variant="warning" dot>
                {t('Demo data')}<span className="sr-only">{t(': sample figures, not connected to platform data yet')}</span>
              </Badge>
            )}
            <Select
              label={t('Time period')}
              hideLabel
              size="sm"
              value={range}
              onChange={(event) => setRange(event.target.value)}
              options={ranges}
              fieldClassName="w-40"
            />
          </>
        }
      />

      {status === 'error' && (
        <Card>
          <ErrorState
            title={t('The dashboard could not be loaded')}
            description={t('Platform figures are unavailable right now. Check your connection and try again.')}
            onRetry={retry}
          />
        </Card>
      )}

      {status === 'loading' && !data && <DashboardSkeleton />}

      {data && status !== 'error' && (
        <div aria-busy={status === 'loading' || undefined} className="transition-opacity aria-busy:opacity-60">
          <DashboardLayout
            kpis={kpiCards.map((card) => {
              const figure = data.summary[card.key];
              return (
                <KpiCard
                  key={card.key}
                  label={card.label}
                  icon={card.icon}
                  tone={card.tone}
                  value={figure.value}
                  changePercent={figure.changePercent}
                  note={figure.newInPeriod ? t('+{newInPeriod} new', { newInPeriod: figure.newInPeriod }) : undefined}
                  trend={figure.trend}
                />
              );
            })}
            growth={<SchoolsGrowthCard growth={data.schoolsGrowth} />}
            status={<StatusDistributionCard distribution={data.statusDistribution} />}
            newSchools={<NewSchoolsCard newSchools={data.newSchools} />}
            recentSchools={<RecentSchoolsCard schools={data.recentSchools} />}
            activity={<RecentActivityCard activity={data.recentActivity} />}
            quickActions={<QuickActionsCard />}
            locations={<SchoolsByLocationCard locations={data.schoolsByLocation} />}
          />
        </div>
      )}
    </PageContainer>
  );
}
