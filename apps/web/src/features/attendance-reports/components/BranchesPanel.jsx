import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { Alert, Badge, Button, Card, Table, TableActions, TableBody, TableCell, TableEmpty, TableHead, TableHeaderCell, TableRow } from '../../../components/ui';

import { t } from '../../../i18n/index.js';
const COLUMNS = [
  { key: 'checkIns', label: t('Check-ins') },
  { key: 'present', label: t('Present') },
  { key: 'late', label: t('Late') },
  { key: 'checkedOut', label: t('Checked out') },
  { key: 'checkOutMissing', label: t('No check-out') },
  { key: 'staffCheckedIn', label: t('Staff checked in') },
];

/**
 * Owner branch comparison: the same counts for every branch of the school (suspended branches and
 * branches with no records included). Raw counts only: no rates, percentages or ranking (D19).
 * "View" switches the whole report to that branch; the combined view is restored from the filter bar.
 */
export function BranchesPanel({ summary, view, update }) {
  const [sort, setSort] = useState({ key: 'code', dir: 'asc' });

  if (view.branch) {
    return (
      <Alert variant="info" title={t('One branch is selected')} action={<Button size="sm" variant="outline" onClick={() => update({ branch: '' })}>{t('Compare all branches')}</Button>}>
        {t('The comparison lists every branch. Clear the branch filter to see it.')}
      </Alert>
    );
  }

  const rows = [...(summary.byBranch ?? [])].sort((a, b) => {
    const order = sort.key === 'code' ? a.branch.code.localeCompare(b.branch.code) : a[sort.key] - b[sort.key] || a.branch.code.localeCompare(b.branch.code);
    return sort.dir === 'asc' ? order : -order;
  });
  const toggle = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));
  const sortButton = (key, label) => (
    <button type="button" onClick={() => toggle(key)} className="inline-flex items-center gap-1 font-semibold hover:text-fg" aria-label={t('Sort by {label}', { label })}>
      {label}
      {sort.key === key && <span aria-hidden="true">{sort.dir === 'asc' ? '▲' : '▼'}</span>}
    </button>
  );
  const ariaSort = (key) => (sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-fg-secondary">{t('Counts for the selected dates and filters. Counts are not adjusted for branch size.')}</p>
      <Card className="overflow-hidden">
        <div role="region" aria-label={t('Branch comparison')} tabIndex={0} className="relative overflow-x-auto focus-visible:outline-offset-[-2px]">
          <Table caption={t('Attendance by branch')}>
            <TableHead>
              <TableRow interactive={false}>
                <TableHeaderCell aria-sort={ariaSort('code')}>{sortButton('code', 'Branch')}</TableHeaderCell>
                {COLUMNS.map((c) => (
                  <TableHeaderCell key={c.key} align="right" aria-sort={ariaSort(c.key)}>
                    {sortButton(c.key, c.label)}
                  </TableHeaderCell>
                ))}
                <TableHeaderCell align="right">{t('Report')}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.length === 0 && <TableEmpty columns={COLUMNS.length + 2} icon={Building2} title={t('No branches yet')} description={t('Branches you create appear here.')} />}
              {rows.map((row) => (
                <TableRow key={row.branch.id}>
                  <TableCell className="whitespace-nowrap">
                    <span className="font-medium">{row.branch.name}</span> <span className="text-fg-secondary tabular-nums">{row.branch.code}</span>
                    {row.branch.status === 'suspended' && (
                      <Badge variant="error" className="ms-2">
                        {t('Suspended')}
                      </Badge>
                    )}
                  </TableCell>
                  {COLUMNS.map((c) => (
                    <TableCell key={c.key} align="right">
                      {row[c.key].toLocaleString()}
                    </TableCell>
                  ))}
                  <TableCell align="right">
                    <TableActions>
                      <Button size="sm" variant="outline" onClick={() => update({ branch: row.branch.id, tab: 'records' })} aria-label={t('View records of {name}', { name: row.branch.name })}>
                        {t('View')}
                      </Button>
                    </TableActions>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
