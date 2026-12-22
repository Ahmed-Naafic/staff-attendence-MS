import { useState } from 'react';
import { Link } from 'react-router';
import { Award, CalendarCheck, Check, ExternalLink, ReceiptText, ShieldCheck, Wallet, X } from 'lucide-react';
import { Alert, Badge, Button, Card, CardHeader, LoadingState, Select, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { formatDay, formatFullDay } from '../../../lib/format.js';
import { DownloadButton } from '../../examinations/components/DownloadButton.jsx';
import { downloadReportCards, loadStudentResults } from '../../examinations/data/examApi.js';
import { pctText, RESULT_STATES } from '../../examinations/utils/examRules.js';
import { Money, Stat, StatRow } from '../../fees/components/FeeShell.jsx';
import { loadAccount } from '../../fees/data/feeApi.js';
import { CLEARANCE, dayText, money, PAYMENT_STATE } from '../../fees/utils/feeFormat.js';
import { loadStudentHistory } from '../../student-attendance/data/studentAttendanceApi.js';
import { EFFECTIVE_LABELS, EFFECTIVE_VARIANTS } from '../../student-attendance/utils/attendanceRules.js';
import { presetRange } from '../../student-attendance/utils/reportRange.js';

import { t } from '../../../i18n/index.js';

/*
 * The Attendance, Exams and Fees tabs of a student's profile. Each reads the same API as its own
 * module (same rules and permissions) and links to the full page there. A module that is not switched
 * on for the school (403 FEATURE_DISABLED) shows the server's explanation instead.
 */

/** A load failure: the module's own explanation when it is off or not allowed, else a retry. */
function Failure({ data, message }) {
  const error = data.error;
  if (error?.status === 403) return <Alert variant="info">{error.message}</Alert>;
  if (error?.status === 404) return <Alert variant="info">{t('Nothing to show for this student.')}</Alert>;
  return (
    <Alert
      variant="error"
      action={
        <Button size="sm" variant="outline" onClick={data.retry}>
          {t('Try again')}
        </Button>
      }
    >
      {message}
    </Alert>
  );
}

/** The years the student was enrolled in (newest first), for the Exams and Fees tabs. */
export function enrollmentYears(student) {
  const seen = new Map();
  for (const e of student.enrollments) if (!seen.has(e.academicYear.id)) seen.set(e.academicYear.id, e.academicYear);
  return [...seen.values()].sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''));
}

/** The year shown first: the current one, else the newest. */
export const defaultYear = (years) => (years.find((y) => y.status === 'current') ?? years[0])?.id ?? '';

function YearSelect({ years, value, onChange }) {
  if (years.length < 2) return null;
  return <Select label={t('Academic year')} options={years.map((y) => ({ value: y.id, label: y.name }))} value={value} onChange={(e) => onChange(e.target.value)} fieldClassName="sm:w-56" />;
}

const rateText = (rate) => (rate === null || rate === undefined ? '—' : `${rate}%`);

// ---- Attendance ------------------------------------------------------------------------------

const RANGES = [
  { value: 'last_30', label: t('Last 30 days') },
  { value: 'this_month', label: t('This month') },
  { value: 'last_month', label: t('Last month') },
  { value: 'last_90', label: t('Last 90 days') },
];
const SHOW = [
  { value: '', label: t('All sessions') },
  { value: 'absent', label: t('Absent') },
  { value: 'late', label: t('Late') },
  { value: 'excused', label: t('Excused') },
];
const daysBefore = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** The student's attendance session by session in a range (at most 93 days, the server's limit). */
export function StudentAttendanceTab({ role, studentId }) {
  const [range, setRange] = useState('last_30');
  const [today, setToday] = useState(null);
  const [show, setShow] = useState('');
  // The first load uses the server's default (the last 30 days, ending on the school's today).
  const dates = !today || range === 'last_30' ? {} : range === 'last_90' ? { from: daysBefore(today, 89), to: today } : presetRange(range, today);
  const data = useApiData(
    () =>
      loadStudentHistory(role, studentId, dates).then((h) => {
        if (!today) setToday(h.to);
        return h;
      }),
    `student-attendance|${studentId}|${dates.from}|${dates.to}`,
  );
  const h = data.data;
  const items = (h?.items ?? []).filter((i) => !show || i.effective === show);
  const count = (kind) => (h?.items ?? []).filter((i) => i.effective === kind).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Select label={t('Dates')} options={RANGES} value={range} onChange={(e) => setRange(e.target.value)} fieldClassName="sm:w-48" disabled={!today} />
        {h && h.items.length > 0 && <Select label={t('Show')} options={SHOW} value={show} onChange={(e) => setShow(e.target.value)} fieldClassName="sm:w-48" />}
        <Link to="/student-attendance/reports" className="ms-auto inline-flex items-center gap-1 text-body-sm font-medium text-accent-fg hover:underline">
          {t('Student Attendance Reports')} <ExternalLink aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
      {data.status === 'error' && <Failure data={data} message={t('The attendance could not be loaded.')} />}
      {!h && data.status !== 'error' && <LoadingState />}
      {h && (
        <>
          <p className="text-body-sm text-fg-secondary">
            {formatDay(h.from)} – {formatDay(h.to)}
          </p>
          <StatRow>
            <Stat icon={CalendarCheck} tone="info" label={t('Daily attendance')} value={rateText(h.summary.manager.rate)} />
            <Stat icon={CalendarCheck} tone="accent" label={t('Lessons')} value={rateText(h.summary.lessons.rate)} />
            <Stat icon={X} tone={count('absent') ? 'error' : 'success'} label={t('Absent')} value={count('absent')} />
            <Stat icon={CalendarCheck} tone={count('late') ? 'warning' : 'success'} label={t('Late')} value={count('late')} />
          </StatRow>
          <Card>
            {!h.items.length && <p className="p-5 text-fg-muted">{t('No attendance in these dates.')}</p>}
            {h.items.length > 0 && !items.length && <p className="p-5 text-fg-muted">{t('None in these dates.')}</p>}
            {items.length > 0 && (
              <ul className="flex flex-col divide-y divide-border">
                {items.map((i) => (
                  <li key={i.sessionId} className="flex items-start justify-between gap-3 px-5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-body-sm font-medium text-fg">
                        {formatFullDay(i.date)} · {i.label}
                      </p>
                      <p className="text-caption text-fg-muted">
                        {i.section}
                        {i.markedBy ? ` · ${i.markedBy}` : ''}
                      </p>
                      {i.excuse && <p className="text-caption text-info-fg">{t('Excused:')} {i.excuse}</p>}
                      {i.reason && <p className="text-caption text-fg-secondary">{t('Reason:')} {i.reason}</p>}
                    </div>
                    <Badge variant={EFFECTIVE_VARIANTS[i.effective]}>{EFFECTIVE_LABELS[i.effective]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

// ---- Exams -----------------------------------------------------------------------------------

const PassBadge = ({ passed }) => (passed === null || passed === undefined ? <span className="text-fg-muted">—</span> : <Badge variant={passed ? 'success' : 'error'}>{passed ? t('Passed') : t('Not passed')}</Badge>);
const PAPER_STATUS = { absent: t('Absent'), excused: t('Excused'), missing: t('No marks yet') };

/** The student's results in each examination of a year, subject by subject. */
export function StudentExamsTab({ role, studentId, years }) {
  const [year, setYear] = useState(() => defaultYear(years));
  const [error, setError] = useState('');
  const data = useApiData(() => loadStudentResults(role, studentId, year || 'current'), `student-exams|${studentId}|${year}`);
  const r = data.data;
  return (
    <div className="flex flex-col gap-4">
      <YearSelect years={years} value={year} onChange={setYear} />
      {error && (
        <Alert variant="error" onDismiss={() => setError('')}>
          {error}
        </Alert>
      )}
      {data.status === 'error' && <Failure data={data} message={t('The examination results could not be loaded.')} />}
      {!r && data.status !== 'error' && <LoadingState />}
      {r && !r.section && <Alert variant="info">{t('Not enrolled in {year}.', { year: r.academicYear.name })}</Alert>}
      {r?.section && !r.examinations.length && <Alert variant="info">{t('{section} has no scheduled examinations in {year} yet.', { section: r.section.name, year: r.academicYear.name })}</Alert>}
      {r?.examinations.map((e) => {
        const res = e.result;
        const sat = res?.papers.some((p) => p.status !== 'missing');
        return (
          <Card key={e.id}>
            <CardHeader
              title={e.name}
              description={[e.type, e.period, `${dayText(e.startDate)} – ${dayText(e.endDate)}`].filter(Boolean).join(' · ')}
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={RESULT_STATES[e.status]?.variant}>{RESULT_STATES[e.status]?.label ?? e.status}</Badge>
                  {e.status === 'published' && res && (
                    <DownloadButton load={() => downloadReportCards(role, e.id, r.section.id, studentId)} onError={setError}>
                      {t('Report card')}
                    </DownloadButton>
                  )}
                  <Link to={`/examinations/list/${e.id}`} className="inline-flex items-center gap-1 text-body-sm font-medium text-accent-fg hover:underline">
                    {t('Open examination')} <ExternalLink aria-hidden="true" className="size-3.5" />
                  </Link>
                </div>
              }
            />
            {!sat && <p className="px-5 pb-5 text-fg-muted">{e.state === 'planned' ? t('This examination has not started yet.') : t('No marks entered yet.')}</p>}
            {sat && (
              <div className="flex flex-col gap-4 px-5 pb-5">
                {e.provisional && <p className="text-caption text-warning-fg">{t('Provisional: these results are not published yet and may change.')}</p>}
                <StatRow>
                  <Stat icon={Award} tone="accent" label={t('Total')} value={`${pctText(res.percent)}%`} note={`${res.totalMarks} / ${res.totalMax}`} />
                  <Stat icon={Award} tone="info" label={t('Grade')} value={res.grade ?? '—'} note={res.remark ?? undefined} />
                  <Stat icon={Award} tone="info" label={t('Class position')} value={res.rank ? t('{rank} of {students}', { rank: res.rank, students: e.students }) : '—'} />
                  <Stat icon={res.passed ? Check : X} tone={res.passed === null ? 'info' : res.passed ? 'success' : 'error'} label={t('Result')} value={res.passed === null ? '—' : res.passed ? t('Passed') : t('Not passed')} />
                </StatRow>
                <div className="overflow-x-auto">
                  <Table caption={t('Results of {name} by subject', { name: e.name })}>
                    <TableHead>
                      <TableRow interactive={false}>
                        <TableHeaderCell>{t('Subject')}</TableHeaderCell>
                        <TableHeaderCell align="right">{t('Marks')}</TableHeaderCell>
                        <TableHeaderCell align="right">%</TableHeaderCell>
                        <TableHeaderCell>{t('Grade')}</TableHeaderCell>
                        <TableHeaderCell>{t('Result')}</TableHeaderCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {res.papers.map((p) => (
                        <TableRow key={p.subject}>
                          <TableCell className="font-medium">{p.subject}</TableCell>
                          <TableCell align="right" className="tabular-nums">
                            {p.marks === null ? <span className="text-fg-muted">{PAPER_STATUS[p.status] ?? '—'}</span> : `${p.marks} / ${p.maxMarks}`}
                          </TableCell>
                          <TableCell align="right" className="tabular-nums">{pctText(p.percent)}</TableCell>
                          <TableCell>{p.grade ?? '—'}</TableCell>
                          <TableCell>
                            <PassBadge passed={p.passed} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

// ---- Fees ------------------------------------------------------------------------------------

const MONTH_TONE = { paid: 'border-success/40 bg-success-soft text-success-fg', partial: 'border-warning/40 bg-warning-soft text-warning-fg', overdue: 'border-error/40 bg-error-soft text-error-fg', unpaid: 'border-border bg-surface text-fg', cancelled: 'border-border-subtle bg-muted text-fg-muted line-through', not_charged: 'border-dashed border-border-subtle text-fg-muted', upcoming: 'border-dashed border-border-subtle text-fg-muted' };

/** The student's fee account for a year at a glance, with a link to the full account (payments, charges, receipts). */
export function StudentFeesTab({ role, studentId, years }) {
  const [year, setYear] = useState(() => defaultYear(years));
  const data = useApiData(() => loadAccount(role, studentId, year || undefined), `student-fees|${studentId}|${year}`);
  const a = data.data;
  const c = a?.currency;
  const tot = a?.totals;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <YearSelect years={years} value={year} onChange={setYear} />
        <Link to={`/fees/students/${studentId}`} className="ms-auto inline-flex items-center gap-1 text-body-sm font-medium text-accent-fg hover:underline">
          {t('Open fee account')} <ExternalLink aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
      {data.status === 'error' && <Failure data={data} message={t('The fee account could not be loaded.')} />}
      {!a && data.status !== 'error' && <LoadingState />}
      {a && (
        <>
          <StatRow>
            <Stat icon={ReceiptText} tone="info" label={t('Total obligations ({count})', { count: tot.count })} value={money(tot.due, c)} />
            <Stat icon={Check} tone="success" label={t('Paid')} value={money(tot.paid, c)} />
            <Stat icon={Wallet} tone={tot.balance ? 'error' : 'success'} label={t('Outstanding')} value={money(tot.balance, c)} note={tot.overdue ? t('{money} overdue', { money: money(tot.overdue, c) }) : t('Nothing overdue')} />
            <Stat icon={ShieldCheck} tone={a.clearance.status === 'CLEARED' ? 'success' : 'warning'} label={t('Clearance')} value={CLEARANCE[a.clearance.status.toLowerCase()]?.label} note={a.clearance.reasons[0]} />
          </StatRow>
          {a.allTotals.balance !== tot.balance && <p className="text-caption text-fg-muted">{t('All years:')} {money(a.allTotals.balance, c)} {t('still owed.')}</p>}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title={t('Monthly status')} description={a.academicYear?.name} />
              {a.months.length ? (
                <ul className="grid grid-cols-3 gap-2 p-5 sm:grid-cols-4">
                  {a.months.map((m) => (
                    <li key={m.month} className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-small ${MONTH_TONE[m.state]}`} title={`${m.fullLabel}: ${PAYMENT_STATE[m.state]?.label}${m.netAmount !== null ? ` · ${money(m.paidAmount, c)} / ${money(m.netAmount, c)}` : ''}`}>
                      <span>{m.label}</span>
                      {m.state === 'paid' ? <Check className="size-4" aria-label={t('Paid')} /> : m.state === 'overdue' ? <X className="size-4" aria-label={t('Overdue')} /> : <span className="text-caption">{m.state === 'partial' ? '½' : m.state === 'unpaid' ? '•' : ''}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="p-5 text-fg-muted">{t('Not enrolled this year')}</p>
              )}
              <p className="px-5 pb-4 text-caption text-fg-muted">{t('Green: paid · amber: part paid · red: overdue · dashed: not charged.')}</p>
            </Card>
            <Card>
              <CardHeader title={t('Recent payments')} />
              {!a.payments.length && <p className="p-5 text-fg-muted">{t('No payments yet.')}</p>}
              {a.payments.length > 0 && (
                <ul className="flex flex-col divide-y divide-border">
                  {a.payments.slice(0, 6).map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                      <div className="min-w-0">
                        <p className="text-body-sm font-medium text-fg">
                          {dayText(p.receivedAt)} · {p.receipt?.number ?? ''}
                        </p>
                        <p className="truncate text-caption text-fg-muted">{p.recordedBy?.name}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {p.status === 'reversed' && <Badge variant="error">{t('Reversed')}</Badge>}
                        <Money value={p.amount} currency={c} className={p.status === 'reversed' ? 'text-fg-muted line-through' : 'font-semibold'} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
