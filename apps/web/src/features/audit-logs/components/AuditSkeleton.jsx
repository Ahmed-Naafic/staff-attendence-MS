import { Card, Skeleton, Table, TableBody, TableHead, TableHeaderCell, TableLoading, TableRow } from '../../../components/ui';

import { t } from '../../../i18n/index.js';
const HEADERS = ['#', t('Date & Time'), 'User', 'Role', 'Action', t('Target Type'), 'Target', t('IP Address'), 'Status', 'Details'];

/** Loading placeholder matching the Audit Logs page layout. */
export function AuditSkeleton() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-6">
      <span className="sr-only">{t('Loading audit logs')}</span>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Card key={i} as="li" className="flex-row gap-3 p-4">
            <Skeleton className="size-10 shrink-0" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-7 w-14" />
              <Skeleton className="h-3 w-24" />
            </div>
          </Card>
        ))}
      </ul>
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_repeat(5,minmax(0,1fr))_auto]">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
          <Skeleton className="h-10 w-full xl:w-20" />
        </div>
      </Card>
      <Card className="overflow-hidden">
        <div className="relative overflow-x-auto">
          <Table caption={t('Loading audit events')}>
            <TableHead>
              <TableRow interactive={false}>
                {HEADERS.map((h) => (
                  <TableHeaderCell key={h}>{h}</TableHeaderCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              <TableLoading columns={HEADERS.length} rows={10} label={t('Loading audit events')} />
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
