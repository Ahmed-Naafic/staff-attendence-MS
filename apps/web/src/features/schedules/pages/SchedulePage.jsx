import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CalendarClock, Pencil } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Modal, Select, Skeleton, Spinner } from '../../../components/ui';
import { useSession } from '../../auth';
import { loadOwnerBranches } from '../../classes/data/classesApi.js';
import { useApiData } from '../../../hooks/useApiData.js';
import { createSingleFlight } from '../../../lib/singleFlight.js';
import { ScheduleEditorModal } from '../components/ScheduleEditorModal.jsx';
import { ShiftList } from '../components/ShiftList.jsx';
import { cancelScheduledSchedule, loadSchedule, loadVersions } from '../data/scheduleApi.js';
import { whenText } from '../utils/scheduleRules.js';

import { t } from '../../../i18n/index.js';
const NOT_OPERATING = {
  branch_suspended: t('The branch is suspended.'),
  school_suspended: t('Your school is suspended.'),
};
const STATES = {
  current: { label: t('In effect'), variant: 'success' },
  scheduled: { label: t('Scheduled'), variant: 'warning' },
  previous: { label: t('Previous'), variant: 'neutral' },
  cancelled: { label: t('Cancelled'), variant: 'neutral' },
};

function VersionCard({ title, version, action }) {
  return (
    <Card as="section" aria-label={title} className="flex flex-col gap-4 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-card-title text-fg">{title}</h2>
          <p className="text-small text-fg-secondary">
            {t('From')} {whenText(version)} {t('· Check-out')} {version.checkOutEnabled ? t('ON') : t('OFF')} · {version.timeZone}
          </p>
        </div>
        {action}
      </div>
      <ShiftList shifts={version.shifts} />
    </Card>
  );
}

/** Every version, newest effective date first, with the period it applies (or that it was cancelled). */
function History({ version, branchId }) {
  const { status, data, retry } = useApiData(() => loadVersions(branchId), `versions|${branchId ?? ''}|${version}`);
  if (!data) {
    if (status === 'loading') return <Spinner size="sm" label={t('Loading schedule history')} />;
    return (
      <p className="text-small text-fg-muted">
        {t('Could not load the history.')}{' '}
        <button type="button" onClick={retry} className="font-medium text-interactive underline">
          {t('Try again')}
        </button>
      </p>
    );
  }
  return (
    <ol className="flex flex-col gap-3">
      {data.items.map((v) => (
        <li key={v.id} className="flex flex-col gap-1 rounded-md border border-border px-4 py-3 text-small">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-fg">
              {v.state === 'cancelled' ? t('Was scheduled from {whenText}', { whenText: whenText(v) }) : t('From {whenText}{v2}', { whenText: whenText(v), v2: v.effectiveUntil ? ` until ${v.effectiveUntil}` : '' })}
            </span>
            <Badge variant={STATES[v.state].variant}>{STATES[v.state].label}</Badge>
          </div>
          <p className="text-fg-secondary">
            {v.shifts.length} {v.shifts.length === 1 ? t('shift') : t('shifts')} ({v.shifts.map((s) => s.name).join(', ')}{t(') · Check-out')}{' '}
            {v.checkOutEnabled ? t('ON') : t('OFF')} · {v.timeZone}
            {v.state === 'cancelled' ? t(' · never applied') : ''}
          </p>
        </li>
      ))}
    </ol>
  );
}

function CancelScheduledModal({ scheduled, branchId, open, onClose, onDone }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveOnce] = useState(createSingleFlight);
  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);
  }, [open]);

  async function run() {
    setError('');
    setSaving(true);
    try {
      const page = await cancelScheduledSchedule(branchId);
      setSaving(false);
      onDone(page);
    } catch (failed) {
      setSaving(false);
      setError(failed.code === 'BRANCH_NOT_OPERATING' || failed.status === 404 || failed.status === 0 ? failed.message : t('The change could not be cancelled. Try again.'));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={t('Cancel Scheduled Change')}
      loading={saving}
      loadingLabel={t('Cancelling…')}
      error={error}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t('Keep It')}
          </Button>
          <Button variant="danger" onClick={() => saveOnce(run)} loading={saving}>
            {t('Cancel Change')}
          </Button>
        </>
      }
    >
      <p className="text-body text-fg-secondary">
        {t('The schedule change from')} <strong className="text-fg">{whenText(scheduled)}</strong> {t('will not take effect. It stays in the history as cancelled.')}
      </p>
    </Modal>
  );
}

/**
 * Staff schedule: the schedule in effect, a scheduled change, and the history of versions of a
 * branch, with Set/Change Schedule and Cancel Scheduled Change. Manager: their own branch. School
 * Owner: any branch of the school, chosen above (`?branch=`, the first branch by default), same rules.
 * Read only while the branch or school is suspended. Times are in the platform time zone.
 */
export default function SchedulePage() {
  const { user } = useSession();
  const owner = user.role === 'OWNER';
  const [params, setParams] = useSearchParams();
  const branches = useApiData(() => (owner ? loadOwnerBranches() : Promise.resolve([])), `schedule-branches|${owner}`);
  const branchList = branches.data ?? [];
  const chosen = params.get('branch');
  const branchId = owner ? (branchList.some((b) => b.id === chosen) ? chosen : (branchList[0]?.id ?? null)) : null;
  const branch = branchList.find((b) => b.id === branchId);
  const [version, setVersion] = useState(0);
  const { status, data, retry } = useApiData(
    () => (owner && !branchId ? Promise.resolve(null) : loadSchedule(branchId)),
    `schedule|${branchId ?? ''}|${version}`,
  );
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const blocked = data && !data.canChange ? t('The schedule cannot be changed while the branch or school is suspended.') : undefined;
  const done = (message) => () => {
    setDialog(null);
    setNotice(message);
    setVersion((n) => n + 1);
  };
  const chooseBranch = (id) => {
    setNotice('');
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('branch', id);
      return next;
    });
  };
  const noBranches = owner && branches.status === 'success' && !branchList.length;

  return (
    <PageContainer>
      <PageHeader
        title={owner ? t('Staff Schedule') : t('Schedule')}
        description={
          owner
            ? data
              ? t('Staff shifts and check-out for each branch. Times are in {timeZone}; today is {today}.', { timeZone: data.timeZone, today: data.today })
              : t('Staff shifts and check-out for each branch.')
            : data
              ? t('Shifts and check-out for your branch. Times are in {timeZone}; today is {today}.', { timeZone: data.timeZone, today: data.today })
              : t('Shifts and check-out for your branch.')
        }
        primaryAction={
          <Button leftIcon={Pencil} onClick={() => setDialog('edit')} unavailableReason={blocked} disabled={!data}>
            {data?.current || data?.scheduled ? t('Change Schedule') : t('Set Schedule')}
          </Button>
        }
      />

      {owner && branchList.length > 0 && (
        <Select
          label={t('Branch')}
          fieldClassName="w-full sm:w-72"
          options={branchList.map((b) => ({ value: b.id, label: b.name }))}
          value={branchId ?? ''}
          onChange={(e) => chooseBranch(e.target.value)}
        />
      )}
      {owner && branches.status === 'error' && (
        <Card>
          <ErrorState title={t('The branches could not be loaded')} description={t('Check your connection and try again.')} onRetry={branches.retry} />
        </Card>
      )}
      {noBranches && (
        <Card>
          <EmptyState icon={CalendarClock} title={t('No branches yet')} description={t('Add a branch first; each branch has its own staff schedule.')} />
        </Card>
      )}

      {data && !data.canChange && (
        <Alert variant="warning" title={t('Read only')}>
          {data.notOperatingReasons.map((r) => NOT_OPERATING[r] ?? r).join(' ')} {t('You can view the schedule and its history, but not change it until it is reactivated.')}
        </Alert>
      )}
      {notice && (
        <Alert variant="success" onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}

      {status === 'error' && (
        <Card>
          <ErrorState title={t('The schedule could not be loaded')} description={t('Check your connection and try again.')} onRetry={retry} />
        </Card>
      )}
      {!data && status !== 'error' && !noBranches && branches.status !== 'error' && (
        <div aria-busy="true" aria-label={t('Loading the schedule')} className="flex flex-col gap-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-24" />
        </div>
      )}

      {data && (
        <>
          {data.current ? (
            <VersionCard title={t('In effect')} version={data.current} />
          ) : (
            <Card>
              <EmptyState
                icon={CalendarClock}
                title={t('No schedule in effect')}
                description={
                  owner
                    ? data.scheduled
                      ? t('{branch}’s first schedule starts on {whenText}. Until then it has no working days.', { branch: branch?.name ?? '', whenText: whenText(data.scheduled) })
                      : t('Set {branch}’s staff shifts and check-out setting. Until a schedule starts, the branch has no working days.', { branch: branch?.name ?? '' })
                    : data.scheduled
                      ? t('Your branch\'s first schedule starts on {whenText}. Until then it has no working days.', { whenText: whenText(data.scheduled) })
                      : t('Set your branch’s shifts and check-out setting. Until a schedule starts, your branch has no working days.')
                }
              />
            </Card>
          )}
          {data.scheduled && (
            <VersionCard
              title={t('Scheduled change')}
              version={data.scheduled}
              action={
                <Button size="sm" variant="outline" onClick={() => setDialog('cancel')} unavailableReason={blocked}>
                  {t('Cancel Scheduled Change')}
                </Button>
              }
            />
          )}
          <section aria-labelledby="schedule-history" className="flex flex-col gap-3">
            <h2 id="schedule-history" className="text-card-title text-fg">
              {t('History')}
            </h2>
            <History version={version} branchId={branchId} />
          </section>
        </>
      )}

      <ScheduleEditorModal
        page={data}
        branchId={branchId}
        open={dialog === 'edit'}
        onClose={() => setDialog(null)}
        onSaved={(page) =>
          done(
            page.scheduled
              ? t('The schedule change from {when} is scheduled.', { when: whenText(page.scheduled) })
              : page.current
                ? t('The schedule is in effect from {when}.', { when: whenText(page.current) })
                : 'The schedule was saved.',
          )()
        }
      />
      <CancelScheduledModal scheduled={data?.scheduled} branchId={branchId} open={dialog === 'cancel'} onClose={() => setDialog(null)} onDone={done('The scheduled change was cancelled.')} />
    </PageContainer>
  );
}
