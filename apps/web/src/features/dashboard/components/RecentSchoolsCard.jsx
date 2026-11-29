import { School } from 'lucide-react';
import {
  Card,
  CardHeader,
  LinkButton,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../../components/ui';
import { formatDate } from '../../../lib/format.js';
import { SchoolStatusBadge } from '../../schools';
import { ViewAllLink } from './ViewAllLink.jsx';

import { t } from '../../../i18n/index.js';
/** Most recently registered schools. "View" opens the Schools area (details arrive in Phase 4). */
export function RecentSchoolsCard({ schools }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader titleAs="h2" title={t('Recent Schools')} action={<ViewAllLink to="/schools" context="schools" />} />
      {/* The card is the frame; this wrapper only scrolls the table on narrow screens. */}
      <div role="region" aria-label={t('Recent schools')} tabIndex={0} className="relative mt-4 overflow-x-auto border-t border-border focus-visible:outline-offset-[-2px]">
        <Table caption={t('Recently registered schools')}>
          <TableHead>
            <TableRow interactive={false}>
              <TableHeaderCell className="w-10">#</TableHeaderCell>
              <TableHeaderCell>{t('School name')}</TableHeaderCell>
              <TableHeaderCell>{t('Location')}</TableHeaderCell>
              <TableHeaderCell>{t('Owner')}</TableHeaderCell>
              <TableHeaderCell>{t('Status')}</TableHeaderCell>
              <TableHeaderCell>{t('Registered')}</TableHeaderCell>
              <TableHeaderCell align="right">
                <span className="sr-only">{t('Actions')}</span>
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {schools.length === 0 ? (
              <TableEmpty columns={7} icon={School} title={t('No schools yet')} description={t('Newly registered schools will appear here.')} />
            ) : (
              schools.map((school, index) => (
                <TableRow key={school.id}>
                  <TableCell className="text-fg-muted">{index + 1}</TableCell>
                  <TableCell className="font-medium whitespace-nowrap">{school.name}</TableCell>
                  <TableCell className="whitespace-nowrap text-fg-secondary">{school.location}</TableCell>
                  <TableCell className="whitespace-nowrap text-fg-secondary">{school.ownerName ?? <><span aria-hidden="true">—</span><span className="sr-only">{t('No owner linked')}</span></>}</TableCell>
                  <TableCell>
                    <SchoolStatusBadge status={school.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-fg-secondary">
                    <time dateTime={school.registeredAt}>{formatDate(school.registeredAt)}</time>
                  </TableCell>
                  <TableCell align="right">
                    <LinkButton to="/schools" size="sm" variant="outline" aria-label={t('View {name}', { name: school.name })}>
                      {t('View')}
                    </LinkButton>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}
