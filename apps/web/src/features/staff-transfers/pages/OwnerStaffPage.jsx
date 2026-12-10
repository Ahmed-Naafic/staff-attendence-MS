import { useEffect, useState } from 'react';
import { ArrowLeftRight, ArrowRight, Plus, SearchX, Users } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Card,
  Drawer,
  Input,
  Modal,
  Pagination,
  Select,
  Spinner,
  Table,
  TableActions,
  TableBody,
  TableCell,
  TableEmpty,
  TableError,
  TableHead,
  TableHeaderCell,
  TableLoading,
  TableRow,
} from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { formatUtc } from '../../branches';
import { dayList, whenText } from '../../schedules/utils/scheduleRules.js';
import { StaffFormModal } from '../../staff/components/StaffFormModal.jsx';
import { StaffStatusBadge } from '../../staff/components/StaffTable.jsx';
import { TeachingList } from '../../teaching';
import { TransferModal } from '../components/TransferModal.jsx';
import { cancelTransfer, loadSchoolBranches, loadSchoolStaff, loadSchoolStaffMember, PAGE_SIZE } from '../data/transfersApi.js';
import { TRANSFER_STATES } from '../utils/transferRules.js';

import { t as tr } from '../../../i18n/index.js';
const COLUMNS = 6;
const STATUS = [
  { value: '', label: tr('All statuses') },
  { value: 'active', label: tr('Active') },
  { value: 'suspended', label: tr('Suspended') },
];

/** One staff member for the Owner: current branch, scheduled transfer (with cancel), transfer history. */
function StaffDetails({ id, onClose, onTransfer, onChanged, version }) {
  const { status, data: staff, retry } = useApiData(() => loadSchoolStaffMember(id), `${id}|${version}`);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scheduled = staff?.transfers.find((t) => t.status === 'scheduled');

  async function cancel() {
    setBusy(true);
    setError('');
    try {
      await cancelTransfer(id);
      setCancelling(false);
      onChanged(tr('The scheduled transfer was cancelled.'));
    } catch (failure) {
      if (failure.status !== 401) setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      size="lg"
      title={staff?.name ?? tr('Staff member')}
      description={staff ? tr('Staff ID {staffId}', { staffId: staff.staffId }) : undefined}
      footer={
        staff && (
          <div className="flex justify-end">
            <Button leftIcon={ArrowLeftRight} onClick={() => onTransfer(staff)} unavailableReason={scheduled ? 'A transfer is already scheduled. Cancel it first.' : undefined}>
             {tr('Transfer to Another Branch')}
            </Button>
          </div>
        )
      }
    >
      {!staff && status === 'loading' && <Spinner label={tr('Loading the staff member')} />}
      {!staff && status === 'error' && (
        <Alert variant="error" action={<Button size="sm" variant="outline" onClick={retry}>{tr('Try again')}</Button>}>
         {tr('The staff member could not be loaded.')}
        </Alert>
      )}
      {staff && (
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-caption text-fg-muted">{tr('Current branch')}</dt>
              <dd className="text-body text-fg">
                {staff.branch.name}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{tr('Job title')}</dt>
              <dd className="text-body text-fg">{staff.jobTitle}</dd>
            </div>
            <div>
              <dt className="text-caption text-fg-muted">{tr('Status')}</dt>
              <dd>
                <StaffStatusBadge status={staff.status} />
              </dd>
            </div>
          </dl>
          {error && <Alert variant="error">{error}</Alert>}
          {scheduled && (
            <div className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-warning-fg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-small font-medium">
                 {tr('Moves to {name} ({code}) on', { name: scheduled.toBranch.name, code: scheduled.toBranch.code })} {whenText(scheduled)}
                </p>
                <Button size="sm" variant="outline" onClick={() => setCancelling(true)}>
                 {tr('Cancel Transfer')}
                </Button>
              </div>
              <p className="text-small">
                {scheduled.shifts.length ? scheduled.shifts.map((s) => `${s.name} ${s.start}–${s.end} (${dayList(s.days)})`).join('; ') : tr('No shifts chosen at the new branch.')}
              </p>
            </div>
          )}
          <section aria-labelledby="staff-teaching" className="flex flex-col gap-3">
            <h3 id="staff-teaching" className="text-card-title text-fg">
             {tr('Teaching')}
            </h3>
            <TeachingList items={staff.teaching} empty={tr('No teaching assigned. Teaching is given under Teaching, in any branch of the school.')} />
            {staff.teaching?.length > 0 && <p className="text-small text-fg-muted">{tr('Teaching stays with the teacher if they move to another branch; end it under Teaching if it should not.')}</p>}
          </section>
          <section aria-labelledby="transfer-history" className="flex flex-col gap-3">
            <h3 id="transfer-history" className="text-card-title text-fg">
             {tr('Transfer history')}
            </h3>
            {!staff.transfers.length && <p className="text-small text-fg-muted">{tr('This staff member has never been transferred.')}</p>}
            <ol className="flex flex-col gap-2">
              {staff.transfers.map((t) => (
                <li key={t.id} className="flex flex-col gap-1 rounded-md border border-border px-4 py-3 text-small">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-fg">{t.fromBranch.name}</span>
                    <ArrowRight aria-label={tr('to')} className="size-3.5 text-fg-muted rtl:-scale-x-100" />
                    <span className="font-medium text-fg">{t.toBranch.name}</span>
                    <Badge variant={TRANSFER_STATES[t.status].variant}>{TRANSFER_STATES[t.status].label}</Badge>
                  </div>
                  <span className="text-fg-secondary">
                   {tr('From')} {whenText(t)} {tr('({timeZone}) · scheduled', { timeZone: t.timeZone })} {formatUtc(t.createdAt)}
                    {t.cancelledAt && tr(' · cancelled {formatUtc}', { formatUtc: formatUtc(t.cancelledAt) })}
                  </span>
                </li>
              ))}
            </ol>
            <p className="text-small text-fg-muted">{tr('Attendance stays with the branch where it was recorded; the Staff ID never changes.')}</p>
          </section>
        </div>
      )}
      {cancelling && scheduled && (
        <Modal
          open
          size="sm"
          onClose={() => setCancelling(false)}
          loading={busy}
          loadingLabel={tr('Cancelling…')}
          title={tr('Cancel the scheduled transfer?')}
          description={tr('{name} stays at {name2}. The shifts chosen at {name3} are cancelled too.', { name: staff.name, name2: staff.branch.name, name3: scheduled.toBranch.name })}
          footer={
            <>
              <Button variant="outline" onClick={() => setCancelling(false)} disabled={busy}>
               {tr('Keep Transfer')}
              </Button>
              <Button variant="danger" onClick={cancel} loading={busy}>
               {tr('Cancel Transfer')}
              </Button>
            </>
          }
        />
      )}
    </Drawer>
  );
}

/**
 * School Owner: the school's staff and their transfers between branches (docs/business-rules.md →
 * Staff transfers). Staff accounts are managed by each branch's Manager; here the Owner sees who
 * works where, adds staff to a branch and moves staff between the school's branches.
 */
export default function OwnerStaffPage() {
  const [filters, setFilters] = useState({ query: '', branch: '', status: '' });
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState(null);
  const [transferring, setTransferring] = useState(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');
  const { status, data, retry } = useApiData(() => loadSchoolStaff(filters, page), `${JSON.stringify(filters)}|${page}|${version}`, { delayMs: filters.query ? 250 : 0 });
  const branches = useApiData(() => loadSchoolBranches(), 'branches');
  const branchOptions = [{ value: '', label: tr('All branches') }, ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))];
  const filtered = Boolean(filters.query || filters.branch || filters.status);
  const update = (change) => {
    setFilters((f) => ({ ...f, ...change }));
    setPage(1);
  };
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(''), 8000);
    return () => clearTimeout(t);
  }, [notice]);

  return (
    <PageContainer>
      <PageHeader
        title={tr('Staff')}
        description={tr('Who works at each branch of your school. Add staff to a branch and move staff between branches here; each branch’s Manager manages their accounts and shifts.')}
        primaryAction={<Button leftIcon={Plus} onClick={() => setAdding(true)} disabled={!branches.data?.length}>{tr('Add Staff')}</Button>}
      />
      {notice && (
        <Alert variant="success" onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}
      <Card className="overflow-hidden p-0">
        <div className="flex flex-col gap-3 border-b border-border-subtle p-4 sm:flex-row sm:items-end">
          <Input label={tr('Search')} type="search" placeholder={tr('Name, Staff ID or job title')} value={filters.query} onChange={(e) => update({ query: e.target.value })} fieldClassName="sm:w-72" />
          <Select label={tr('Branch')} options={branchOptions} value={filters.branch} onChange={(e) => update({ branch: e.target.value })} fieldClassName="sm:w-64" />
          <Select label={tr('Status')} options={STATUS} value={filters.status} onChange={(e) => update({ status: e.target.value })} fieldClassName="sm:w-44" />
        </div>
        <div role="region" aria-label={tr('Staff')} tabIndex={0} className="overflow-x-auto">
          <Table caption={tr('Staff of your school')}>
            <TableHead>
              <TableRow interactive={false}>
                <TableHeaderCell>{tr('Staff ID')}</TableHeaderCell>
                <TableHeaderCell>{tr('Name')}</TableHeaderCell>
                <TableHeaderCell>{tr('Job title')}</TableHeaderCell>
                <TableHeaderCell>{tr('Branch')}</TableHeaderCell>
                <TableHeaderCell>{tr('Status')}</TableHeaderCell>
                <TableHeaderCell align="right">{tr('Actions')}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!data && status === 'loading' && <TableLoading columns={COLUMNS} />}
              {status === 'error' && <TableError columns={COLUMNS} title={tr('Staff could not be loaded')} onRetry={retry} />}
              {data && status !== 'error' && data.items.length === 0 && (
                <TableEmpty
                  columns={COLUMNS}
                  icon={filtered ? SearchX : Users}
                  title={filtered ? tr('No staff found') : tr('No staff yet')}
                  description={filtered ? tr('No staff match your search and filters.') : tr('Add staff to a branch with Add Staff, or let the branch’s Manager add them.')}
                />
              )}
              {data &&
                status !== 'error' &&
                data.items.map((s) => (
                  <TableRow key={s.id} interactive={false}>
                    <TableCell className="tabular-nums">{s.staffId}</TableCell>
                    <TableCell>
                      <button type="button" onClick={() => setSelected(s.id)} className="text-start font-medium text-fg underline-offset-2 hover:underline">
                        {s.name}
                      </button>
                    </TableCell>
                    <TableCell>{s.jobTitle}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>
                          {s.branch.name}
                        </span>
                        {s.scheduledTransfer && (
                          <span className="text-caption text-warning-fg">
                           {tr('Moves to {name} on', { name: s.scheduledTransfer.toBranch.name })} {whenText(s.scheduledTransfer)}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <StaffStatusBadge status={s.status} />
                    </TableCell>
                    <TableCell align="right">
                      <TableActions>
                        <Button size="sm" variant="outline" onClick={() => setSelected(s.id)}>
                         {tr('View')}
                        </Button>
                      </TableActions>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
        {data && data.total > 0 && <Pagination page={data.page} pageSize={PAGE_SIZE} total={data.total} onPageChange={setPage} itemLabel={tr('staff')} />}
      </Card>

      {selected && (
        <StaffDetails
          id={selected}
          version={version}
          onClose={() => setSelected(null)}
          onTransfer={(staff) => setTransferring(staff)}
          onChanged={(text) => {
            setNotice(text);
            setVersion((v) => v + 1);
          }}
        />
      )}
      <StaffFormModal
        mode="create"
        open={adding}
        branches={(branches.data ?? []).filter((b) => b.status !== 'suspended')}
        onClose={() => setAdding(false)}
        onSaved={(staff) => {
          setAdding(false);
          setNotice(tr('{name} was added with Staff ID {staffId}. Give them their temporary password; the branch’s Manager can set their shifts.', { name: staff.name, staffId: staff.staffId }));
          setVersion((v) => v + 1);
        }}
      />
      {transferring && (
        <TransferModal
          staff={transferring}
          branches={branches.data ?? []}
          onClose={() => setTransferring(null)}
          onDone={(transfer) => {
            setTransferring(null);
            setNotice(tr('Transfer scheduled: {name} moves to {branch} on {when}. The staff member and the branch’s Managers were notified.', { name: transferring.name, branch: transfer.toBranch.name, when: whenText(transfer) }));
            setVersion((v) => v + 1);
          }}
        />
      )}
    </PageContainer>
  );
}
