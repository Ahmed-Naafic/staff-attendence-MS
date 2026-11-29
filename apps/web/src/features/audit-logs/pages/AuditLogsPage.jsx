import { Link, useNavigate, useParams } from 'react-router';
import { PageContainer, PageHeader } from '../../../components/layout';
import { Alert, Badge, Card, ErrorState } from '../../../components/ui';
import { AuditEventDrawer } from '../components/AuditEventDrawer.jsx';
import { AuditFilters } from '../components/AuditFilters.jsx';
import { AuditSkeleton } from '../components/AuditSkeleton.jsx';
import { AuditSummary } from '../components/AuditSummary.jsx';
import { AuditTable } from '../components/AuditTable.jsx';
import { useAuditFilters } from '../hooks/useAuditFilters.js';
import { useAuditEventDetails, useAuditLogs } from '../hooks/useAuditLogs.js';
import { dateBounds } from '../utils/filterAuditLogs.js';

import { t } from '../../../i18n/index.js';
/**
 * Super Admin Audit Logs: read-only history of platform actions with search, filters, a date
 * range, pagination and a details panel. /audit-logs/:logId opens the panel for that event.
 */
export default function AuditLogsPage() {
  const { logId } = useParams();
  const navigate = useNavigate();
  const { filters, page, pageSize, isFiltered, setFilter, setPage, setPageSize, reset, search } = useAuditFilters();
  // Search, filters and pagination run on the server; `data` is the current page.
  const { status, data, retry } = useAuditLogs(filters, page, pageSize);
  const { event: selected, notFound } = useAuditEventDetails(logId, data?.items);
  const dateError = dateBounds(filters).invalid ? t('The end date must be on or after the start date.') : undefined;
  const closeDetails = () => navigate({ pathname: '/audit-logs', search });

  return (
    <PageContainer>
      <PageHeader
        title={t('Audit Logs')}
        description={t('Track and monitor all important actions performed on the platform.')}
        secondaryActions={
          data?.isDemo && (
            <Badge variant="warning" dot>
              {t('Demo data')}<span className="sr-only">{t(': sample audit events, not recorded from the platform yet')}</span>
            </Badge>
          )
        }
      />

      {status === 'error' && (
        <Card>
          <ErrorState
            title={t('Audit logs could not be loaded')}
            description={t('The audit log is unavailable right now. Check your connection and try again.')}
            onRetry={retry}
          />
        </Card>
      )}

      {status === 'loading' && !data && <AuditSkeleton />}

      {data && status !== 'error' && (
        <>
          {notFound && (
            <Alert variant="warning" title={t('Audit event not found')}>
              {t('That audit event does not exist or is no longer available.')}{' '}
              <Link to={{ pathname: '/audit-logs', search }} className="font-medium underline">
                {t('Back to all audit logs')}
              </Link>
            </Alert>
          )}

          <AuditSummary summary={data.summary} />

          <AuditFilters
            filters={filters}
            users={data.users}
            schools={data.schools}
            dateError={dateError}
            onChange={setFilter}
            onReset={reset}
            isFiltered={isFiltered}
          />

          {/* Announces the result count after searching or filtering. */}
          <p aria-live="polite" className="sr-only">
            {isFiltered && status === 'success' ? t('{total} {v2} found', { total: data.total, v2: data.total === 1 ? 'audit event' : 'audit events' }) : ''}
          </p>

          <AuditTable
            rows={data.items}
            total={data.total}
            page={data.page}
            pageSize={pageSize}
            offset={(data.page - 1) * pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            selectedId={selected?.id}
            search={search}
            isFiltered={isFiltered}
            onReset={reset}
          />

          <AuditEventDrawer event={selected} open={Boolean(selected)} onClose={closeDetails} />
        </>
      )}
    </PageContainer>
  );
}
