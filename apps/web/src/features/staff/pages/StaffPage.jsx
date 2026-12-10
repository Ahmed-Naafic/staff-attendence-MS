import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CalendarClock, CircleOff, FlaskConical, Plus, Power, Users } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import { Alert, Button, Card, ErrorState, Input, KpiCard, Select, Skeleton } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { loadMyBranch } from '../../my-branch/data/loadMyBranch.js';
import { AssignmentEditorModal } from '../components/AssignmentEditorModal.jsx';
import { BulkAssignmentModal } from '../components/BulkAssignmentModal.jsx';
import { ReactivateStaffModal, ResetStaffPasswordModal, SampleStaffModal, SuspendStaffModal } from '../components/StaffActionModals.jsx';
import { loadSampleStaffStatus } from '../data/staffApi.js';
import { StaffDrawer } from '../components/StaffDrawer.jsx';
import { StaffFormModal } from '../components/StaffFormModal.jsx';
import { staffStatuses, StaffTable } from '../components/StaffTable.jsx';
import { useStaffDetails, useStaffFilters, useStaffList } from '../hooks/useStaff.js';
import { whenText } from '../../schedules/utils/scheduleRules.js';

import { t } from '../../../i18n/index.js';
const SUMMARY = [
  { key: 'total', label: t('Total Staff'), icon: Users, tone: 'info' },
  { key: 'active', label: t('Active Staff'), icon: Power, tone: 'success' },
  { key: 'suspended', label: t('Suspended Staff'), icon: CircleOff, tone: 'error' },
];
const STATUS_OPTIONS = [{ value: '', label: t('All statuses') }, ...Object.entries(staffStatuses).map(([value, s]) => ({ value, label: s.label }))];
const NOT_OPERATING = { branch_suspended: t('Your branch is suspended.'), school_suspended: t('Your school is suspended.') };

/**
 * Manager Staff: the staff of the Manager's own branch (decided by the server), with search, status
 * filter and pagination, a details panel (/staff/:staffId), and staff management — add (active at
 * once, Staff ID generated, temporary password), edit, shift assignments, reset password, suspend
 * and reactivate. Read only while the branch or school is suspended.
 */
export default function StaffPage() {
  const { staffId } = useParams();
  const navigate = useNavigate();
  const { filters, page, isFiltered, setFilter, setPage, reset, search } = useStaffFilters();
  const [version, setVersion] = useState(0);
  const branch = useApiData(loadMyBranch, `branch|${version}`);
  const { status, data, retry } = useStaffList(filters, page, version);
  const details = useStaffDetails(staffId, version);
  // Sample staff: offered only where the server allows sample data (test systems).
  const sample = useApiData(loadSampleStaffStatus, `sample|${version}`);
  const readOnly = branch.data ? !branch.data.branch.operating : false;
  const blocked = readOnly ? t('Your branch or school is suspended: staff cannot be added until it is reactivated.') : undefined;
  const closeDetails = () => navigate({ pathname: '/staff', search });

  // { type: 'create' | 'edit' | 'assign' | 'password' | 'suspend' | 'reactivate', staff? }
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const open = (type) => (staff) => {
    setNotice('');
    setDialog({ type, staff });
  };
  const closeDialog = () => setDialog(null);
  const done = (message) => (staff) => {
    setDialog(null);
    setNotice(message(staff));
    setVersion((n) => n + 1);
  };
  const created = (staff) => {
    done((s) => t('{name} was added with Staff ID {staffId} and is active. Give them the temporary password; they sign in with their phone number.', { name: s.name, staffId: s.staffId }))(staff);
    navigate({ pathname: `/staff/${staff.id}`, search });
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('Staff')}
        description={branch.data ? t('Staff of {name} ({code}).', { name: branch.data.branch.name, code: branch.data.branch.code }) : t('Staff of your branch.')}
        secondaryActions={
          <>
            {sample.data?.enabled && (
              <Button variant="outline" leftIcon={FlaskConical} onClick={() => open('sample')()} unavailableReason={blocked}>
               {t('Add Sample Staff')}
              </Button>
            )}
            <Button variant="outline" leftIcon={CalendarClock} onClick={() => open('bulk')()} unavailableReason={blocked}>
             {t('Assign Shifts')}
            </Button>
          </>
        }
        primaryAction={
          <Button leftIcon={Plus} onClick={() => open('create')()} unavailableReason={blocked}>
           {t('Add Staff')}
          </Button>
        }
      />

      {readOnly && (
        <Alert variant="warning" title={t('Read only')}>
          {branch.data.branch.notOperatingReasons.map((r) => NOT_OPERATING[r] ?? r).join(' ')} {t('You can view staff and their assignments, but not change them until it is reactivated.')}
        </Alert>
      )}
      {notice && (
        <Alert variant="success" onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}

      {status === 'error' && (
        <Card>
          <ErrorState title={t('Staff could not be loaded')} description={t('The staff list is unavailable right now. Check your connection and try again.')} onRetry={retry} />
        </Card>
      )}
      {status === 'loading' && !data && (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label={t('Loading staff')}>
          <Skeleton className="h-24" />
          <Skeleton className="h-64" />
        </div>
      )}

      {data && status !== 'error' && (
        <>
          {details.notFound && (
            <Alert variant="warning" title={t('Staff member not found')}>
             {t('That staff member does not exist in your branch.')}{' '}
              <Link to={{ pathname: '/staff', search }} className="font-medium underline">
               {t('Back to all staff')}
              </Link>
            </Alert>
          )}
          {details.error && (
            <Alert variant="error" title={t('Staff member could not be loaded')} action={<Button size="sm" variant="outline" onClick={details.retry}>{t('Try again')}</Button>}>
             {t('The details are unavailable right now.')}
            </Alert>
          )}

          <section aria-labelledby="staff-summary">
            <h2 id="staff-summary" className="sr-only">
             {t('Summary')}
            </h2>
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {SUMMARY.map((card) => (
                <KpiCard key={card.key} label={card.label} icon={card.icon} tone={card.tone} value={data.summary[card.key]} />
              ))}
            </ul>
          </section>

          <Card as="section" aria-label={t('Search and filter staff')} className="p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
              <Input
                type="search"
                label={t('Search staff')}
                hideLabel
                placeholder={t('Search by name, Staff ID, phone or job title…')}
                value={filters.query}
                onChange={(event) => setFilter('query', event.target.value)}
              />
              <Select label={t('Status')} hideLabel options={STATUS_OPTIONS} value={filters.status} onChange={(event) => setFilter('status', event.target.value)} />
              <Button variant="outline" onClick={reset} disabled={!isFiltered}>
               {t('Reset')}
              </Button>
            </div>
          </Card>

          <p aria-live="polite" className="sr-only">
            {isFiltered && status === 'success' ? t('{total} staff found', { total: data.total }) : ''}
          </p>

          <StaffTable
            rows={data.items}
            total={data.total}
            page={data.page}
            onPageChange={setPage}
            selectedId={details.staff?.id}
            search={search}
            isFiltered={isFiltered}
            onReset={reset}
            onAdd={() => open('create')()}
            addUnavailable={blocked}
          />

          <StaffDrawer
            staff={details.staff}
            open={Boolean(details.staff)}
            onClose={closeDetails}
            readOnly={readOnly}
            version={version}
            onEdit={open('edit')}
            onAssign={open('assign')}
            onResetPassword={open('password')}
            onSuspend={open('suspend')}
            onReactivate={open('reactivate')}
            onCancelled={done((s) => t('The scheduled assignment change for {name} was cancelled.', { name: s.name }))}
          />
        </>
      )}

      {/* Dialogs sit outside the panel so Escape closes only the top one. */}
      <StaffFormModal
        mode={dialog?.type === 'edit' ? 'edit' : 'create'}
        staff={dialog?.type === 'edit' ? dialog.staff : null}
        open={dialog?.type === 'create' || dialog?.type === 'edit'}
        onClose={closeDialog}
        onSaved={dialog?.type === 'edit' ? done((s) => t('{name} was updated.', { name: s.name })) : created}
      />
      <AssignmentEditorModal
        staff={dialog?.type === 'assign' ? dialog.staff : null}
        open={dialog?.type === 'assign'}
        onClose={closeDialog}
        onSaved={done((s) =>
          s.assignments.scheduled ? t('The shift assignments of {name} change from {when}.', { name: s.name, when: whenText(s.assignments.scheduled) }) : t('The shift assignments of {name} were saved.', { name: s.name }),
        )}
      />
      <ResetStaffPasswordModal
        staff={dialog?.staff}
        open={dialog?.type === 'password'}
        onClose={closeDialog}
        onDone={done((s) => t('A new temporary password was set for {name}. They were signed out and must change it at the next sign-in.', { name: s.name }))}
      />
      <BulkAssignmentModal
        open={dialog?.type === 'bulk'}
        onClose={closeDialog}
        onDone={done(({ saved, skipped, failed }) => failed ? t('Shifts assigned: {saved} staff saved, {skipped} skipped, {failed} not saved (see the reasons when assigning again).', { saved, skipped, failed }) : t('Shifts assigned: {saved} staff saved, {skipped} skipped.', { saved, skipped }))}
      />
      <SampleStaffModal
        sample={sample.data}
        open={dialog?.type === 'sample'}
        onClose={closeDialog}
        onDone={done(({ created, skipped }) =>
          created.length
            ? `${created.length} sample staff were added (Staff IDs ${created[0].staffId} to ${created.at(-1).staffId})${skipped ? `; ${skipped} were already here` : ''}. They sign in with their phone number and the temporary password you chose.`
            : 'All sample staff were already here; nothing was added.',
        )}
      />
      <SuspendStaffModal staff={dialog?.staff} open={dialog?.type === 'suspend'} onClose={closeDialog} onDone={done((s) => `${s.name} was suspended and signed out.`)} />
      <ReactivateStaffModal staff={dialog?.staff} open={dialog?.type === 'reactivate'} onClose={closeDialog} onDone={done((s) => `${s.name} was reactivated and can sign in again.`)} />
    </PageContainer>
  );
}
