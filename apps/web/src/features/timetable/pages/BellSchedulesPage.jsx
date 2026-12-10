import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { BellRing, Plus } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmModal,
  ErrorState,
  Select,
  Skeleton,
  Table,
  TableActions,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeaderCell,
  TableLoading,
  TableRow,
} from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { formatFullDay } from '../../../lib/format.js';
import { loadOwnerSchoolStatus } from '../../academic-years';
import { useSession } from '../../auth';
import { loadOwnerBranches } from '../../classes/data/classesApi.js';
import { WEEK, WEEKDAY_SHORT } from '../../academic-calendar/utils/calendarRules.js';
import { BellScheduleModal, BellTimesModal } from '../components/BellModals.jsx';
import { cancelBellTimes, loadBellSchedule, loadBellSchedules, loadSchoolWeek, setBellScheduleActive } from '../data/timetableApi.js';
import { bellWeekWarnings, summaryText, VERSION_STATES } from '../utils/timetableRules.js';

import { t } from '../../../i18n/index.js';
/** One version's lessons and breaks, by weekday. */
function TimesTable({ version }) {
  const days = WEEK.filter((d) => version.periods.some((p) => p.days.includes(d)));
  return (
    <div role="region" aria-label={t('Times by weekday')} tabIndex={0} className="overflow-x-auto">
      <table className="text-small">
        <tbody>
          {days.map((d) => (
            <tr key={d} className="border-t border-border first:border-t-0">
              <th scope="row" className="py-2 pe-3 text-start font-medium text-fg">
                {WEEKDAY_SHORT[d]}
              </th>
              <td className="py-2">
                <ul className="flex flex-wrap gap-1.5">
                  {version.periods
                    .filter((p) => p.days.includes(d))
                    .sort((a, b) => a.start.localeCompare(b.start))
                    .map((p) => (
                      <li
                        key={`${p.kind}${p.number}${p.start}`}
                        className={`rounded px-2 py-1 tabular-nums ${p.kind === 'lesson' ? 'bg-muted/50 text-fg' : p.mainBreak ? 'bg-warning-soft text-warning-fg' : 'bg-info-soft text-info-fg'}`}
                      >
                        {p.kind === 'lesson' ? `P${p.number}` : p.name || t('Break')} {p.start}–{p.end}
                        {p.mainBreak ? t(' · main') : ''}
                      </li>
                    ))}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Bell schedules: the times of a school day's lessons and breaks. School Owner: school-wide schedules
 * (every branch can use them) and each branch's own. Manager: reads the school-wide ones, manages
 * their branch's own. Times change from a date; days already under way keep theirs.
 */
export default function BellSchedulesPage() {
  const { user } = useSession();
  const role = user.role === 'OWNER' ? 'OWNER' : 'MANAGER';
  const owner = role === 'OWNER';
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('bell') ?? '';
  const select = (id) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id) next.set('bell', id);
    else next.delete('bell');
    return next;
  });
  const [status, setStatus] = useState('active');
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const [warnings, setWarnings] = useState([]);

  const list = useApiData(() => loadBellSchedules(role, { status }), `bells|${role}|${status}|${version}`);
  const detail = useApiData(() => (selectedId ? loadBellSchedule(role, selectedId) : Promise.resolve(null)), `bell|${selectedId}|${version}`);
  const branches = useApiData(() => (owner ? loadOwnerBranches() : Promise.resolve([])), `branches|${role}`);
  const school = useApiData(() => (owner ? loadOwnerSchoolStatus() : Promise.resolve(null)), `school|${version}`);
  const unavailable = school.data === 'suspended' ? t('Your school is suspended.') : undefined;
  const bell = detail.data?.bellSchedule.id === selectedId ? detail.data.bellSchedule : null;
  // The shown schedule's times against today's school week (school days and staff shifts).
  const week = useApiData(() => (bell ? loadSchoolWeek(role, { branch: bell.branch?.id }) : Promise.resolve(null)), `week|${role}|${bell?.id ?? ''}|${bell?.branch?.id ?? ''}|${version}`);
  const weekWarnings = bell?.current ? bellWeekWarnings(bell.current.periods, week.data) : [];
  const done = (message, extra = []) => {
    setDialog(null);
    setNotice(message);
    setWarnings(extra);
    setVersion((n) => n + 1);
  };
  const items = list.data?.items ?? [];

  return (
    <PageContainer>
      <PageHeader
        title={t('Bell Schedules')}
        description={
          owner
            ? t('The times of the school day: lessons, breaks and the main break that splits the day into two halves. School-wide schedules can be used by every branch; a branch can also have its own.')
            : t('The times of the school day. Your School Owner’s school-wide schedules can be used by your sections; you can also make your branch’s own.')
        }
        primaryAction={
          <Button leftIcon={Plus} onClick={() => setDialog({ type: 'create' })} unavailableReason={unavailable}>
           {t('Add Bell Schedule')}
          </Button>
        }
      />
      {notice && (
        <Alert variant="success" onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert variant="warning" title={t('Some lessons will not take place')} onDismiss={() => setWarnings([])}>
          <ul className="list-disc ps-5">
            {warnings.map((w) => (
              <li key={w.sectionId}>{w.message}</li>
            ))}
          </ul>
        </Alert>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-card-title text-fg">{t('Schedules')}</h2>
          <Select
            label={t('Show')}
            fieldClassName="w-48"
            options={[
              { value: 'active', label: t('Active') },
              { value: 'inactive', label: t('Inactive') },
              { value: 'all', label: t('All') },
            ]}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          />
        </div>
        {list.status === 'error' && !list.data ? (
          <ErrorState title={t('Bell schedules could not be loaded')} description={t('Check your connection and try again.')} onRetry={list.retry} />
        ) : (
          <div role="region" aria-label={t('Bell schedules')} tabIndex={0} className="relative overflow-x-auto focus-visible:outline-offset-[-2px]">
            <Table caption={t('Bell schedules')}>
              <TableHead>
                <TableRow interactive={false}>
                  <TableHeaderCell>{t('Name')}</TableHeaderCell>
                  <TableHeaderCell>{t('For')}</TableHeaderCell>
                  <TableHeaderCell>{t('Times now')}</TableHeaderCell>
                  <TableHeaderCell>{t('Sections')}</TableHeaderCell>
                  <TableHeaderCell>{t('Status')}</TableHeaderCell>
                  <TableHeaderCell align="right">{t('Actions')}</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!list.data && <TableLoading columns={6} />}
                {list.data && !items.length && <TableEmpty columns={6} icon={BellRing} title={t('No bell schedules yet')} description={t('Add one, then set its lessons and breaks.')} />}
                {items.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="font-medium">
                      <button type="button" className="text-interactive underline-offset-2 hover:underline" onClick={() => select(b.id)}>
                        {b.name}
                      </button>
                      {b.description && <span className="block text-caption font-normal text-fg-muted">{b.description}</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-fg-secondary">{b.branch ? b.branch.name : t('Whole school')}</TableCell>
                    <TableCell className="text-fg-secondary">
                      {b.current ? summaryText(b.current.summary) : <span className="text-warning-fg">{t('No times yet')}</span>}
                      {b.current && b.current.state === 'scheduled' && <span className="block text-caption">{t('From')} {formatFullDay(b.current.effectiveFrom)}</span>}
                      {b.scheduledChanges > 0 && b.current?.state === 'current' && <span className="block text-caption">{t('A change is scheduled')}</span>}
                    </TableCell>
                    <TableCell className="tabular-nums text-fg-secondary">{b.sectionsUsing ?? 0}</TableCell>
                    <TableCell>
                      <Badge variant={b.status === 'active' ? 'success' : 'neutral'}>{b.status === 'active' ? t('Active') : t('Inactive')}</Badge>
                    </TableCell>
                    <TableCell align="right">
                      {b.canManage ? (
                        <TableActions>
                          <Button size="sm" variant="ghost" onClick={() => setDialog({ type: 'edit', bell: b })} unavailableReason={unavailable}>
                           {t('Edit')}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setDialog({ type: b.status === 'active' ? 'deactivate' : 'reactivate', bell: b })} unavailableReason={unavailable}>
                            {b.status === 'active' ? t('Deactivate') : t('Reactivate')}
                          </Button>
                        </TableActions>
                      ) : (
                        <span className="text-small text-fg-muted">{t('Managed by your School Owner')}</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {selectedId && !bell && detail.status !== 'error' && <Skeleton className="h-48" />}
      {selectedId && detail.status === 'error' && !bell && (
        <Card>
          <ErrorState title={t('The bell schedule could not be loaded')} description={t('It may not exist, or not be part of your school.')} onRetry={detail.retry} />
        </Card>
      )}
      {bell && (
        <Card as="section" aria-labelledby="bell-detail" className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="bell-detail" className="text-card-title text-fg">
                {bell.name}
              </h2>
              <p className="text-small text-fg-secondary">{bell.branch ? t('{name}’s own schedule.', { name: bell.branch.name }) : t('School-wide: every branch can use it.')}</p>
            </div>
            <div className="flex gap-2">
              {bell.canManage && bell.status === 'active' && (
                <Button onClick={() => setDialog({ type: 'times' })} unavailableReason={unavailable}>
                  {bell.versions.length ? t('Change Times') : t('Set Times')}
                </Button>
              )}
              <Button variant="outline" onClick={() => select('')}>
               {t('Close')}
              </Button>
            </div>
          </div>
          {!bell.versions.length && <Alert variant="info">{t('No times yet. Set the lessons and breaks before sections use this schedule.')}</Alert>}
          {bell.current && <TimesTable version={bell.current} />}
          {weekWarnings.length > 0 && (
            <Alert variant="warning" title={t('These times do not fit the school week')}>
              <ul className="list-disc ps-5">
                {weekWarnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Alert>
          )}
          {bell.versions.length > 0 && (
            <div role="region" aria-label={t('Changes of times')} tabIndex={0} className="overflow-x-auto">
              <Table caption={t('Changes of {name}\'s times', { name: bell.name })}>
                <TableHead>
                  <TableRow interactive={false}>
                    <TableHeaderCell>{t('From')}</TableHeaderCell>
                    <TableHeaderCell>{t('Times')}</TableHeaderCell>
                    <TableHeaderCell>{t('Status')}</TableHeaderCell>
                    <TableHeaderCell align="right">{t('Actions')}</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {[...bell.versions].reverse().map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className="whitespace-nowrap">{formatFullDay(v.effectiveFrom)}</TableCell>
                      <TableCell className="text-fg-secondary">{summaryText(v.summary)}</TableCell>
                      <TableCell>
                        <Badge variant={VERSION_STATES[v.state].variant}>{VERSION_STATES[v.state].label}</Badge>
                      </TableCell>
                      <TableCell align="right">
                        {bell.canManage && v.state === 'scheduled' && (
                          <Button size="sm" variant="ghost" onClick={() => setDialog({ type: 'cancel-times', version: v })} unavailableReason={unavailable}>
                           {t('Cancel')}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Card>
      )}

      <BellScheduleModal
        role={role}
        bell={dialog?.type === 'edit' ? dialog.bell : null}
        branches={branches.data}
        open={dialog?.type === 'create' || dialog?.type === 'edit'}
        onClose={() => setDialog(null)}
        onSaved={(b, seed) => {
          const created = dialog?.type === 'create';
          done(created ? `${b.name} was added. ${seed ? 'Check the times filled in from the shift, then save them.' : 'Set its times next.'}` : t('{name} was saved.', { name: b.name }));
          if (created) select(b.id);
          // Started from a staff shift: open its times straight away, filled in from the shift.
          if (created && seed) setDialog({ type: 'times', seed });
        }}
      />
      {dialog?.type === 'times' && bell && (
        <BellTimesModal
          role={role}
          bell={bell}
          start={[...bell.versions].reverse().find((v) => v.state !== 'cancelled' && v.state !== 'past') ?? bell.current}
          seed={dialog.seed}
          earliest={detail.data.firstEditableDate}
          open
          onClose={() => setDialog(null)}
          onSaved={(res) => done(t('Times of {name} saved.', { name: bell.name }), res.warnings ?? [])}
        />
      )}
      <ConfirmModal
        open={dialog?.type === 'deactivate' || dialog?.type === 'reactivate'}
        onClose={() => setDialog(null)}
        title={dialog?.type === 'deactivate' ? t('Deactivate {v1}?', { v1: dialog?.bell?.name }) : t('Reactivate {v1}?', { v1: dialog?.bell?.name })}
        description={dialog?.type === 'deactivate' ? t('It can then not be chosen for timetables. A schedule still used by a section’s timetable cannot be deactivated.') : t('It can then be chosen for timetables again.')}
        confirmLabel={dialog?.type === 'deactivate' ? t('Deactivate') : t('Reactivate')}
        run={() => setBellScheduleActive(role, dialog.bell.id, dialog.type === 'reactivate')}
        onDone={(b) => done(t('{name} is now {status}.', { name: b.name, status: b.status }))}
      />
      <ConfirmModal
        open={dialog?.type === 'cancel-times'}
        onClose={() => setDialog(null)}
        title={t('Cancel this change of times?')}
        description={dialog?.version ? t('The times from {formatFullDay} are cancelled; the times before them continue. It is kept as cancelled.', { formatFullDay: formatFullDay(dialog.version.effectiveFrom) }) : ''}
        confirmLabel={t('Cancel change')}
        run={() => cancelBellTimes(role, bell.id, dialog.version.id)}
        onDone={() => done('The change of times was cancelled.')}
      />
    </PageContainer>
  );
}
