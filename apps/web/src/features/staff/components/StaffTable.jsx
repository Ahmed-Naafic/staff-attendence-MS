import { SearchX, Users } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  LinkButton,
  Pagination,
  Table,
  TableActions,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../../components/ui';
import { PAGE_SIZE } from '../utils/staffRules.js';

import { t } from '../../../i18n/index.js';
const COLUMNS = 6;
export const staffStatuses = {
  active: { label: t('Active'), variant: 'success' },
  suspended: { label: t('Suspended'), variant: 'error' },
};

export function StaffStatusBadge({ status }) {
  const { label, variant } = staffStatuses[status] ?? { label: status, variant: 'neutral' };
  return <Badge variant={variant}>{label}</Badge>;
}

/** The branch's staff with View (opens the details panel, where the actions are) and pagination. */
export function StaffTable({ rows, total, page, onPageChange, selectedId, search, isFiltered, onReset, onAdd, addUnavailable }) {
  return (
    <Card className="overflow-hidden">
      <div role="region" aria-label={t('Staff')} tabIndex={0} className="relative overflow-x-auto focus-visible:outline-offset-[-2px]">
        <Table caption={t('Staff of your branch')}>
          <TableHead>
            <TableRow interactive={false}>
              <TableHeaderCell>{t('Staff ID')}</TableHeaderCell>
              <TableHeaderCell>{t('Name')}</TableHeaderCell>
              <TableHeaderCell>{t('Job title')}</TableHeaderCell>
              <TableHeaderCell>{t('Phone')}</TableHeaderCell>
              <TableHeaderCell>{t('Status')}</TableHeaderCell>
              <TableHeaderCell align="right">{t('Actions')}</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 &&
              (isFiltered ? (
                <TableEmpty
                  columns={COLUMNS}
                  icon={SearchX}
                  title={t('No staff found')}
                  description={t('No staff match your search and filter.')}
                  action={
                    <Button variant="outline" size="sm" onClick={onReset}>
                      {t('Clear search and filter')}
                    </Button>
                  }
                />
              ) : (
                <TableEmpty
                  columns={COLUMNS}
                  icon={Users}
                  title={t('No staff yet')}
                  description={addUnavailable ?? t('Add your branch’s staff. Each account is active at once; staff sign in with their phone number.')}
                  action={
                    !addUnavailable && (
                      <Button size="sm" onClick={onAdd}>
                        {t('Add Staff')}
                      </Button>
                    )
                  }
                />
              ))}
            {rows.map((s) => (
              <TableRow key={s.id} selected={s.id === selectedId}>
                <TableCell className="whitespace-nowrap tabular-nums text-fg-secondary">{s.staffId}</TableCell>
                <TableCell className="font-medium whitespace-nowrap">{s.name}</TableCell>
                <TableCell className="whitespace-nowrap text-fg-secondary">{s.jobTitle}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums text-fg-secondary">{s.phone}</TableCell>
                <TableCell>
                  <StaffStatusBadge status={s.status} />
                </TableCell>
                <TableCell align="right">
                  <TableActions>
                    <LinkButton to={{ pathname: `/staff/${s.id}`, search }} size="sm" variant="outline" aria-label={t('View {name}', { name: s.name })} className="min-w-[4.5rem]">
                      {t('View')}
                    </LinkButton>
                  </TableActions>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {total > 0 && <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={onPageChange} itemLabel={t('staff')} />}
    </Card>
  );
}
