import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { FileCheck, Plus } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmModal,
  Input,
  LinkButton,
  Modal,
  Pagination,
  Select,
  Table,
  TableActions,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeaderCell,
  TableLoading,
  TableRow,
  Textarea,
} from '../../../components/ui';
import { requestFailure, useDialogForm } from '../../../hooks/useDialogForm.js';
import { useApiData } from '../../../hooks/useApiData.js';
import { formatFullDay } from '../../../lib/format.js';
import { useSession } from '../../auth';
import { loadOwnerBranches } from '../../classes/data/classesApi.js';
import { loadStudents } from '../../students/data/studentsApi.js';
import { LoadFailure } from '../components/FeatureState.jsx';
import { cancelExcuse, createExcuse, loadExcuses } from '../data/studentAttendanceApi.js';
import { HALF_OPTIONS } from '../utils/attendanceRules.js';

import { t } from '../../../i18n/index.js';
const STATUS_VARIANTS = { current: 'info', upcoming: 'accent', past: 'neutral', cancelled: 'neutral' };
const STATUS_LABELS = { current: t('Current'), upcoming: t('Upcoming'), past: t('Past'), cancelled: t('Cancelled') };

/**
 * Excuses: a student excused for whole days, one half of each day, or some lessons, with a reason.
 * They are kept apart from the marks and applied when attendance is read. Managers record and
 * cancel them for their branch's students; School Owners read every branch's.
 */
export default function StudentExcusesPage() {
  const { user } = useSession();
  const owner = user.role === 'OWNER';
  const role = owner ? 'OWNER' : 'MANAGER';
  const [params, setParams] = useSearchParams();
  const set = (name, value) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(name, value);
      else next.delete(name);
      if (name !== 'page') next.delete('page');
      return next;
    }, { replace: true });
  const filters = { status: params.get('status') ?? 'active', branch: owner ? (params.get('branch') ?? '') : '', page: Number(params.get('page') ?? 1), pageSize: 20 };
  const list = useApiData(() => loadExcuses(role, filters), `excuses|${role}|${JSON.stringify(filters)}`);
  const branches = useApiData(() => (owner ? loadOwnerBranches() : Promise.resolve([])), `branches|${role}`);
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const [notice, setNotice] = useState('');
  const items = list.data?.items ?? [];

  return (
    <PageContainer>
      <PageHeader
        title={t('Student Excuses')}
        description={t('Excused students count as excused when absent or not marked; a student marked present or late came anyway.')}
        breadcrumbs={[{ label: t('Student Attendance'), to: '/student-attendance' }, { label: t('Excuses') }]}
        secondaryActions={<LinkButton to="/student-attendance" variant="outline">{t('Attendance')}</LinkButton>}
        primaryAction={
          !owner && list.data ? (
            <Button leftIcon={Plus} onClick={() => setCreating(true)}>
             {t('Excuse a student')}
            </Button>
          ) : undefined
        }
      />
      {notice && (
        <Alert variant="success" onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}
      <Card as="section" aria-label={t('Filters')} className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label={t('Show')}
            options={[
              { value: 'active', label: t('Active excuses') },
              { value: 'cancelled', label: t('Cancelled') },
              { value: 'all', label: t('All') },
            ]}
            value={filters.status}
            onChange={(e) => set('status', e.target.value === 'active' ? '' : e.target.value)}
          />
          {owner && (
            <Select
              label={t('Branch')}
              options={[{ value: '', label: t('All branches') }, ...(branches.data ?? []).map((b) => ({ value: b.id, label: `${b.name} (${b.code})` }))]}
              value={filters.branch}
              onChange={(e) => set('branch', e.target.value)}
            />
          )}
        </div>
      </Card>
      {list.status === 'error' && !list.data ? (
        <LoadFailure error={list.error} onRetry={list.retry} owner={owner} what={t('Excuses')} />
      ) : (
        <Card className="overflow-hidden">
          <div role="region" aria-label={t('Excuses')} tabIndex={0} className="relative overflow-x-auto focus-visible:outline-offset-[-2px]">
            <Table caption={t('Student excuses')}>
              <TableHead>
                <TableRow interactive={false}>
                  <TableHeaderCell>{t('Student')}</TableHeaderCell>
                  <TableHeaderCell>{t('Days')}</TableHeaderCell>
                  <TableHeaderCell>{t('Covers')}</TableHeaderCell>
                  <TableHeaderCell>{t('Reason')}</TableHeaderCell>
                  <TableHeaderCell>{t('Status')}</TableHeaderCell>
                  {!owner && <TableHeaderCell><span className="sr-only">{t('Actions')}</span></TableHeaderCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {!list.data && <TableLoading columns={owner ? 5 : 6} />}
                {list.data && !items.length && <TableEmpty columns={owner ? 5 : 6} icon={FileCheck} title={t('No excuses')} description={owner ? t('Excuses recorded by the Managers appear here.') : t('Excuse a student for days, half days or lessons.')} />}
                {items.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-medium">{e.student.name}</span>
                      <span className="block text-caption text-fg-muted">
                        {e.student.number}
                        {owner && ` · ${e.branch.name}`}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-fg-secondary">{e.startDate === e.endDate ? formatFullDay(e.startDate) : `${formatFullDay(e.startDate)} – ${formatFullDay(e.endDate)}`}</TableCell>
                    <TableCell className="text-fg-secondary">{e.covers}</TableCell>
                    <TableCell>
                      {e.reason}
                      {e.note && <span className="block text-caption text-fg-muted">{e.note}</span>}
                      <span className="block text-caption text-fg-muted">{t('By')} {e.createdBy}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_VARIANTS[e.status]}>{STATUS_LABELS[e.status]}</Badge>
                    </TableCell>
                    {!owner && (
                      <TableCell>
                        {e.status !== 'cancelled' && (
                          <TableActions>
                            <Button size="sm" variant="ghost" onClick={() => setCancelling(e)}>
                             {t('Cancel')}
                            </Button>
                          </TableActions>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {list.data && list.data.total > list.data.pageSize && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPageChange={(p) => set('page', String(p))} itemLabel={t('excuses')} />}
        </Card>
      )}
      <ExcuseModal
        open={creating}
        onClose={() => setCreating(false)}
        onDone={(excuse) => {
          setCreating(false);
          setNotice(t('{name} is excused ({covers}).', { name: excuse.student.name, covers: excuse.covers }));
          list.retry();
        }}
      />
      <ConfirmModal
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        title={t('Cancel this excuse?')}
        description={cancelling ? t('{name}, {covers}: “{reason}”. Attendance on these days will count as marked again.', { name: cancelling.student.name, covers: cancelling.covers, reason: cancelling.reason }) : ''}
        confirmLabel={t('Cancel excuse')}
        run={() => cancelExcuse(cancelling.id)}
        onDone={() => {
          setCancelling(null);
          setNotice('The excuse is cancelled.');
          list.retry();
        }}
      />
    </PageContainer>
  );
}

const EMPTY = { student: '', studentLabel: '', startDate: '', endDate: '', half: '', periods: '', reason: '', note: '' };

function ExcuseModal({ open, onClose, onDone }) {
  const formId = useId();
  const form = useDialogForm(open, EMPTY, (error) => requestFailure(error, { notFound: t('This student is not registered in your branch.') }));
  const [query, setQuery] = useState('');
  const found = useApiData(() => (open && query.trim().length >= 2 ? loadStudents('MANAGER', { q: query.trim(), pageSize: 8 }) : Promise.resolve(null)), `excuse-students|${open}|${query}`, { delayMs: 250 });
  const v = form.values;
  const field = (name) => ({ value: v[name], error: form.errors[name], onChange: (e) => form.set(name, e.target.value) });

  function submit(event) {
    event.preventDefault();
    const problems = {};
    if (!v.student) problems.student = t('Choose a student.');
    if (!v.startDate) problems.startDate = t('Choose the first day.');
    if (v.endDate && v.startDate && v.endDate < v.startDate) problems.endDate = t('The last day cannot be before the first.');
    if (v.reason.trim().length < 2) problems.reason = t('Give the reason for the excuse.');
    const periods = v.periods.trim() ? v.periods.split(/[\s,]+/).filter(Boolean).map(Number) : [];
    if (periods.some((p) => !Number.isInteger(p) || p < 1 || p > 20)) problems.periods = t('Lesson periods are numbers from 1 to 20, e.g. 3, 4.');
    if (periods.length && v.half) problems.periods = t('Choose a half of the day or some lessons, not both.');
    form.submit(
      problems,
      ['student', 'startDate', 'endDate', 'half', 'periods', 'reason', 'note'],
      () => createExcuse({ student: v.student, startDate: v.startDate, endDate: v.endDate || v.startDate, half: v.half || null, periods, reason: v.reason.trim(), note: v.note.trim() || null }),
      onDone,
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Excuse a student')}
      description={t('For days already passed (within the correction period) or planned ahead, e.g. a medical leave.')}
      loading={form.saving}
      error={form.formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
           {t('Close')}
          </Button>
          <Button type="submit" form={formId}>
           {t('Save excuse')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {v.student ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-border p-3">
            <span className="font-medium">{v.studentLabel}</span>
            <Button size="sm" variant="ghost" onClick={() => form.set('student', '')}>
             {t('Change')}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Input label={t('Student')} placeholder={t('Name or Student ID')} value={query} error={form.errors.student} onChange={(e) => setQuery(e.target.value)} />
            {(found.data?.items ?? []).length > 0 && (
              <ul className="max-h-48 overflow-y-auto rounded-md border border-border">
                {found.data.items.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-start hover:bg-muted"
                      onClick={() => {
                        form.set('student', s.id);
                        form.set('studentLabel', `${s.fullName} (${s.studentNumber})`);
                      }}
                    >
                      {s.fullName} <span className="text-caption text-fg-muted">{s.studentNumber}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {query.trim().length >= 2 && found.data && !found.data.items.length && <p className="text-caption text-fg-muted">{t('No students found in your branch.')}</p>}
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('First day')} type="date" required {...field('startDate')} />
          <Input label={t('Last day')} type="date" hint={t('Empty: the first day only.')} {...field('endDate')} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label={t('Part of each day')} options={HALF_OPTIONS} {...field('half')} />
          <Input label={t('Only these lessons (optional)')} placeholder="e.g. 3, 4" hint={t('Lesson periods, for teachers’ lesson attendance.')} {...field('periods')} />
        </div>
        <Input label={t('Reason')} required maxLength={200} {...field('reason')} />
        <Textarea label={t('Note (optional)')} rows={2} maxLength={300} {...field('note')} />
      </form>
    </Modal>
  );
}
