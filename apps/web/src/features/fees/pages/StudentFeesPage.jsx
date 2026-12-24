import { useState } from 'react';
import { BellRing, CalendarPlus, CheckCircle2, Clock, MessageCircle, Send, Users, XCircle } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Alert, Badge, Button, Card, ErrorState, Input, Pagination, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeaderCell, TableLoading, TableRow, Tabs } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { requestFailure } from '../../../hooks/useDialogForm.js';
import { ClassChargeModal } from '../components/ClassChargeModal.jsx';
import { FeeFilters, FeePage, Money, Stat, StatRow, StatusBadge, useFeeRole } from '../components/FeeShell.jsx';
import { loadAccounts, loadReminders, logReminder } from '../data/feeApi.js';
import { ACCOUNT_STATUS, dateTimeText, dayText, money, monthName } from '../utils/feeFormat.js';

import { t as tr } from '../../../i18n/index.js';
const STATUS_TABS = [
  { value: 'all', label: tr('All') },
  { value: 'outstanding', label: tr('Outstanding') },
  { value: 'partial', label: tr('Partially paid') },
  { value: 'overdue', label: tr('Overdue') },
  { value: 'cleared', label: tr('Cleared') },
  { value: 'missing', label: tr('Missing months') },
  { value: 'not_charged', label: tr('Not charged') },
  { value: 'free', label: tr('No fees') },
  { value: 'cancelled', label: tr('Fees cancelled') },
];

function Accounts({ status, version = 0 }) {
  const role = useFeeRole();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [filters, setFilters] = useState({ academicYear: '', branch: '', class: '', section: '', q: '', status: params.get('status') ?? 'all', page: 1, pageSize: 20 });
  const data = useApiData(() => loadAccounts(role, filters), `accounts|${JSON.stringify(filters)}|${version}`, { delayMs: filters.q ? 250 : 0 });
  const d = data.data;
  const currency = status.currency;
  const set = (k, v) => setFilters((f) => ({ ...f, [k]: v, page: k === 'page' ? v : 1 }));
  return (
    <div className="flex flex-col gap-4">
      {d && (
        <StatRow>
          <Stat icon={Users} tone="info" label={tr('Students')} value={d.counts.all} note={d.academicYear?.name} />
          <Stat icon={CheckCircle2} tone="success" label={tr('Cleared')} value={d.counts.cleared} />
          <Stat icon={Clock} tone="warning" label={tr('Partially paid')} value={d.counts.partial} />
          <Stat icon={XCircle} tone="error" label={tr('Overdue')} value={d.counts.overdue} note={money(d.totals.overdue, currency)} />
        </StatRow>
      )}
      <Card className="p-4">
        <FeeFilters status={status} value={filters} onChange={setFilters}>
          <Input label={tr('Search')} type="search" size="sm" placeholder={tr('Name, Student ID or parent phone…')} value={filters.q} onChange={(e) => set('q', e.target.value)} fieldClassName="sm:col-span-2" />
        </FeeFilters>
      </Card>
      <Card className="overflow-hidden">
        <div className="px-4 pt-3">
          <Tabs id="account-status" label={tr('Fee status')} value={filters.status} onChange={(v) => set('status', v)} tabs={STATUS_TABS.map((t) => ({ ...t, label: d ? `${t.label} (${d.counts[t.value] ?? 0})` : t.label }))} />
        </div>
        {data.status === 'error' && !d ? (
          <ErrorState title={tr('Student fees could not be loaded')} onRetry={data.retry} />
        ) : (
          <div className="overflow-x-auto" role="region" aria-label={tr('Student fee accounts')} tabIndex={0}>
            <Table caption={tr('Students and their fees for the year')}>
              <TableHead>
                <TableRow interactive={false}>
                  <TableHeaderCell>{tr('Student')}</TableHeaderCell>
                  <TableHeaderCell>{tr('Class')}</TableHeaderCell>
                  {status.role === 'OWNER' && <TableHeaderCell>{tr('Branch')}</TableHeaderCell>}
                  <TableHeaderCell align="right">{tr('Monthly fees')}</TableHeaderCell>
                  <TableHeaderCell align="right">{tr('Exam fees')}</TableHeaderCell>
                  <TableHeaderCell align="right">{tr('Total due')}</TableHeaderCell>
                  <TableHeaderCell align="right">{tr('Paid')}</TableHeaderCell>
                  <TableHeaderCell align="right">{tr('Balance')}</TableHeaderCell>
                  <TableHeaderCell>{tr('Status')}</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!d && <TableLoading columns={9} />}
                {d && !d.items.length && <TableEmpty columns={9} icon={Users} title={tr('No students match')} description={tr('Change the filters, or enroll students in the academic year.')} />}
                {d?.items.map((r) => (
                  <TableRow key={r.student.id} className="cursor-pointer" onClick={() => navigate(`/fees/students/${r.student.id}`)}>
                    <TableCell>
                      <Link to={`/fees/students/${r.student.id}`} className="font-medium text-fg hover:underline" onClick={(e) => e.stopPropagation()}>{r.student.name}</Link>
                      <span className="block text-caption text-fg-muted">{r.student.studentNumber}</span>
                    </TableCell>
                    <TableCell>{r.section.displayName}</TableCell>
                    {status.role === 'OWNER' && <TableCell>{r.branch.name}</TableCell>}
                    <TableCell align="right"><Money value={r.totals.monthly.due} currency={currency} /></TableCell>
                    <TableCell align="right"><Money value={r.totals.exam.due} currency={currency} /></TableCell>
                    <TableCell align="right"><Money value={r.totals.due} currency={currency} /></TableCell>
                    <TableCell align="right">
                      <Money value={r.totals.paid} currency={currency} className="text-success-fg" />
                      {r.totals.cancelled?.paid > 0 && <span className="block text-caption text-fg-muted">{tr('{money} on cancelled fees', { money: money(r.totals.cancelled.paid, currency) })}</span>}
                    </TableCell>
                    <TableCell align="right">
                      <Money value={r.totals.balance} currency={currency} className={r.totals.balance ? 'font-semibold' : ''} />
                      {r.totals.overdue > 0 && <span className="block text-caption text-error-fg">{money(r.totals.overdue, currency)} {tr('overdue')}</span>}
                    </TableCell>
                    <TableCell>
                      <StatusBadge map={ACCOUNT_STATUS} value={r.status} />
                      {r.missingMonths?.length > 0 && (
                        <span className="block text-caption text-warning-fg" title={r.missingMonths.map(monthName).join(', ')}>
                          {r.missingMonths.length === 1 ? tr('1 month not charged') : tr('{count} months not charged', { count: r.missingMonths.length })}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {d && d.total > 0 && <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPageChange={(p) => set('page', p)} itemLabel={tr('students')} className="px-4 py-3" />}
      </Card>
    </div>
  );
}

/** Guardians due a reminder under the school's policy; staff send it from their phone and log it. */
function Reminders({ status }) {
  const role = useFeeRole();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const data = useApiData(() => loadReminders(role), `reminders|${version}`);
  const d = data.data;
  const log = async (student, channel) => {
    setError('');
    try {
      await logReminder(role, { student, channel });
      setVersion((n) => n + 1);
    } catch (e) {
      setError(requestFailure(e));
    }
  };
  if (data.status === 'error' && !d) return <ErrorState title={tr('Reminders could not be loaded')} onRetry={data.retry} />;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2 p-4">
        {d && !d.enabled && <Alert variant="info" title={tr('Parent reminders are off')}>{tr('Your School Owner can turn them on under Fees → Settings. The list below still shows guardians of students with overdue fees.')}</Alert>}
        <p className="text-small text-fg-muted">
          {d ? tr('First reminder after {firstAfterDays} days overdue, then every {repeatDays} days. Kormeer platform has no direct WhatsApp or SMS service: send from your phone, then mark it sent.', { firstAfterDays: d.firstAfterDays, repeatDays: d.repeatDays }) : tr('Loading…')}
        </p>
        {error && <Alert variant="error">{error}</Alert>}
      </div>
      <div className="overflow-x-auto">
        <Table caption={tr('Guardians to remind')}>
          <TableHead>
            <TableRow interactive={false}>
              <TableHeaderCell>{tr('Student')}</TableHeaderCell>
              <TableHeaderCell>{tr('Guardian')}</TableHeaderCell>
              <TableHeaderCell align="right">{tr('Overdue')}</TableHeaderCell>
              <TableHeaderCell>{tr('Since')}</TableHeaderCell>
              <TableHeaderCell>{tr('Last reminder')}</TableHeaderCell>
              <TableHeaderCell align="right">{tr('Send')}</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {!d && <TableLoading columns={6} />}
            {d && !d.items.length && <TableEmpty columns={6} icon={BellRing} title={tr('Nobody to remind')} description={tr('No student is overdue long enough for a reminder.')} />}
            {d?.items.map((r) => (
              <TableRow key={r.student.id}>
                <TableCell><Link className="font-medium hover:underline" to={`/fees/students/${r.student.id}`}>{r.student.name}</Link><span className="block text-caption text-fg-muted">{r.student.studentNumber}</span></TableCell>
                <TableCell>{r.guardian.name}<span className="block text-caption text-fg-muted">{r.guardian.phone}</span></TableCell>
                <TableCell align="right"><Money value={r.amount} currency={status.currency} className="font-semibold text-error-fg" /></TableCell>
                <TableCell>{dayText(r.oldestDue)}<span className="block text-caption text-fg-muted">{r.daysOverdue} {tr('days')}</span></TableCell>
                <TableCell>{r.lastReminder ? <>{dateTimeText(r.lastReminder.at)}<span className="block text-caption text-fg-muted">{r.lastReminder.channel} · {r.lastReminder.by}</span></> : <Badge variant="neutral">{tr('Never')}</Badge>}{r.due ? <Badge variant="warning" className="ms-1">{tr('Due')}</Badge> : <span className="block text-caption text-fg-muted">{tr('Next')} {dayText(r.nextDue)}</span>}</TableCell>
                <TableCell align="right">
                  <div className="flex justify-end gap-1">
                    <a className="inline-flex h-8 items-center gap-1 rounded-md border border-border-strong px-2 text-small hover:bg-muted" href={r.links.whatsapp} target="_blank" rel="noopener noreferrer" onClick={() => log(r.student.id, 'whatsapp')}><MessageCircle className="size-4" aria-hidden="true" />{tr('WhatsApp')}</a>
                    <a className="inline-flex h-8 items-center gap-1 rounded-md border border-border-strong px-2 text-small hover:bg-muted" href={r.links.sms} onClick={() => log(r.student.id, 'sms')}><Send className="size-4" aria-hidden="true" />{tr('SMS')}</a>
                    <Button size="sm" variant="ghost" onClick={() => log(r.student.id, 'call')}>{tr('Called')}</Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}

export default function StudentFeesPage() {
  const role = useFeeRole();
  const [tab, setTab] = useState('accounts');
  const [charging, setCharging] = useState(false);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState('');
  return (
    <FeePage
      title={tr('Student Fees')}
      description={tr('Every student\'s financial account: what they owe, what they paid, and what is overdue.')}
      primaryAction={(s) => s.permissions.charge && <Button leftIcon={CalendarPlus} onClick={() => setCharging(true)}>{tr('Charge monthly fee')}</Button>}
    >
      {(status) => (
        <div className="flex flex-col gap-4">
          {notice && <Alert variant="success" onDismiss={() => setNotice('')}>{notice}</Alert>}
          <Tabs id="student-fees" label={tr('Student fees')} value={tab} onChange={setTab} tabs={[{ value: 'accounts', label: tr('Accounts') }, { value: 'reminders', label: tr('Parent reminders') }]} />
          {tab === 'accounts' ? <Accounts status={status} version={version} /> : <Reminders status={status} />}
          {status.permissions.charge && (
            <ClassChargeModal
              role={role}
              status={status}
              open={charging}
              onClose={() => setCharging(false)}
              onDone={(r) => {
                setCharging(false);
                setVersion((n) => n + 1);
                setNotice(tr('Monthly fee charged to {count} students ({money}).', { count: r.charged, money: money(r.total, status.currency) }));
              }}
            />
          )}
        </div>
      )}
    </FeePage>
  );
}
