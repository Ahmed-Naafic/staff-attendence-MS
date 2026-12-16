import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CalendarCheck, ChevronDown, CircleAlert, Download, FileSpreadsheet, FileText, MessageCircle, Percent, Phone, Users } from 'lucide-react';
import { BarChart } from '../../../components/charts';
import { PageContainer, PageHeader } from '../../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  Drawer,
  DropdownMenu,
  Input,
  KpiCard,
  LoadingState,
  Pagination,
  Select,
  TabPanel,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeaderCell,
  TableLoading,
  TableRow,
  Tabs,
} from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { formatDay, formatFullDay } from '../../../lib/format.js';
import { useSession } from '../../auth';
import { saveFile } from '../../attendance-reports/utils/exportRules.js';
import { loadOwnerBranches } from '../../classes/data/classesApi.js';
import { LoadFailure } from '../components/FeatureState.jsx';
import { downloadReport, loadReport, loadStudentHistory } from '../data/studentAttendanceApi.js';
import { EFFECTIVE_LABELS, EFFECTIVE_VARIANTS } from '../utils/attendanceRules.js';
import { familyMessage, whatsappLink } from '../utils/familyMessage.js';
import { DAY_PRESETS, daysBetween, narrowToDay, pickedMonth, presetRange, RANGE_PRESETS } from '../utils/reportRange.js';

import { t as tr } from '../../../i18n/index.js';
const SOURCES = [
  { value: 'manager', label: tr('Daily attendance (Managers)') },
  { value: 'lessons', label: tr('Lesson attendance (teachers)') },
];
const STATUSES = [
  { value: '', label: tr('Any marks') },
  { value: 'absent', label: tr('With absences') },
  { value: 'late', label: tr('With late arrivals') },
  { value: 'excused', label: tr('With excused marks') },
  { value: 'not_marked', label: tr('With unmarked sessions') },
  { value: 'present', label: tr('With present marks') },
];
const BELOW = [
  { value: '', label: tr('Any rate') },
  { value: '90', label: tr('Below 90%') },
  { value: '80', label: tr('Below 80%') },
  { value: '70', label: tr('Below 70%') },
];
const TABS = [
  { value: 'students', label: tr('Students') },
  { value: 'classes', label: tr('Classes') },
];
const rateText = (rate) => (rate === null || rate === undefined ? '—' : `${rate}%`);
const rateVariant = (rate, below = 80) => (rate === null ? 'neutral' : rate < below ? 'error' : rate < 90 ? 'warning' : 'success');
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** A count cell: the number, emphasised when it is the status being filtered on. */
const Count = ({ value, strong }) => <TableCell align="right" className={strong ? 'font-semibold text-fg' : 'text-fg-secondary'}>{value}</TableCell>;

/**
 * Student attendance reports: totals, the attendance rate day by day, each student (lowest rate
 * first, or the most marks of a chosen status) and each section, from the Managers' daily sessions
 * or the teachers' lessons, with excuses applied. Quick date ranges; PDF and Excel exports. A
 * student's history shows their guardian with call and WhatsApp links. School Owner: every branch
 * or one; Manager: their branch.
 */
export default function StudentAttendanceReportsPage() {
  const { user } = useSession();
  const owner = user.role === 'OWNER';
  const role = owner ? 'OWNER' : 'MANAGER';
  const tabsId = useId();
  const [params, setParams] = useSearchParams();
  const set = (changes) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [name, value] of Object.entries(changes)) {
          if (value) next.set(name, value);
          else next.delete(name);
        }
        if (!('page' in changes)) next.delete('page');
        if ('source' in changes) next.delete('subject');
        return next;
      },
      { replace: true },
    );
  // An unknown range (an old link, e.g. the removed "Last 30 days") shows this month.
  const range = RANGE_PRESETS.some((p) => p.value === params.get('range')) ? params.get('range') : 'this_month';
  const tab = params.get('tab') || 'students';
  const [today, setToday] = useState(localToday);
  // This month and Monthly can be narrowed to one of their days (the Day list).
  const monthRange = DAY_PRESETS.includes(range) ? presetRange(range, today, params.get('month')) : null;
  const pickedDay = monthRange && narrowToDay(monthRange, params.get('day')) !== monthRange ? params.get('day') : '';
  const dates = range === 'custom' ? { from: params.get('from') || undefined, to: params.get('to') || undefined } : monthRange ? narrowToDay(monthRange, pickedDay) : presetRange(range, today);
  const filters = {
    from: dates.from,
    to: dates.to,
    source: params.get('source') || 'manager',
    branch: owner ? params.get('branch') || undefined : undefined,
    class: params.get('class') || undefined,
    section: params.get('section') || undefined,
    subject: params.get('subject') || undefined,
    below: params.get('below') || undefined,
    status: params.get('status') || undefined,
    page: Number(params.get('page') || 1),
    pageSize: 25,
  };
  const report = useApiData(async () => {
    const r = await loadReport(role, filters);
    // Date presets follow the server's today (the school's calendar), once it is known.
    if (r?.today && r.today !== today) setToday(r.today);
    return r;
  }, `report|${role}|${JSON.stringify(filters)}`);
  const branches = useApiData(() => (owner ? loadOwnerBranches() : Promise.resolve([])), `branches|${role}`);
  const [exporting, setExporting] = useState('');
  const [exportError, setExportError] = useState('');
  const [student, setStudent] = useState(null);
  const data = report.data;
  const t = data?.totals;

  async function exportAs(format) {
    setExporting(format);
    setExportError('');
    try {
      const file = await downloadReport(role, filters, format);
      saveFile(file.blob, file.filename);
    } catch (error) {
      setExportError(error.message || tr('The export failed. Try again.'));
    } finally {
      setExporting('');
    }
  }

  const sectionOptions = (data?.options.sections ?? []).filter((s) => (!filters.class || s.classId === filters.class) && (!filters.branch || s.branchId === filters.branch));
  const days = data?.byDay ?? [];
  const statusKey = { present: 'present', late: 'late', absent: 'absent', excused: 'excused', not_marked: 'notMarked' }[filters.status];
  return (
    <PageContainer>
      <PageHeader
        title={tr('Student Attendance Reports')}
        description={tr('Who attends, who is often absent or late, and how each class is doing.')}
        breadcrumbs={[{ label: tr('Student Attendance'), to: '/student-attendance' }, { label: tr('Reports') }]}
        primaryAction={
          <DropdownMenu
            label={tr('Export')}
            items={[
              { label: tr('PDF report'), icon: FileText, onSelect: () => exportAs('pdf'), disabled: !data || Boolean(exporting) },
              { label: tr('Excel workbook'), icon: FileSpreadsheet, onSelect: () => exportAs('xlsx'), disabled: !data || Boolean(exporting) },
            ]}
            renderTrigger={(props) => (
              <Button {...props} leftIcon={Download} rightIcon={ChevronDown} loading={Boolean(exporting)} disabled={!data}>
                {tr('Export')}
              </Button>
            )}
          />
        }
      />
      {exportError && (
        <Alert variant="error" onDismiss={() => setExportError('')}>
          {exportError}
        </Alert>
      )}
      <Card as="section" aria-label={tr('Filters')} className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label={tr('Dates')}
            options={RANGE_PRESETS}
            value={range}
            onChange={(e) => {
              const value = e.target.value;
              if (value === 'custom') set({ range: 'custom', from: data?.filters.from ?? dates.from, to: data?.filters.to ?? dates.to, month: '', day: '' });
              else if (value === 'month') set({ range: 'month', month: pickedMonth(params.get('month'), today), from: '', to: '', day: '' });
              else set({ range: value === 'this_month' ? '' : value, from: '', to: '', month: '', day: '' });
            }}
            hint={data ? `${formatDay(data.filters.from)} – ${formatDay(data.filters.to)}` : undefined}
          />
          {range === 'month' && <Input label={tr('Month')} type="month" max={today.slice(0, 7)} value={pickedMonth(params.get('month'), today)} onChange={(e) => e.target.value && set({ month: e.target.value, day: '' })} />}
          {monthRange && (
            <Select
              label={tr('Day')}
              options={[{ value: '', label: tr('All days') }, ...daysBetween(monthRange.from, monthRange.to).map((d) => ({ value: d, label: formatFullDay(d) }))]}
              value={pickedDay}
              onChange={(e) => set({ day: e.target.value })}
            />
          )}
          {range === 'custom' && (
            <>
              <Input label={tr('From')} type="date" value={params.get('from') ?? ''} onChange={(e) => set({ from: e.target.value })} />
              <Input label={tr('To')} type="date" value={params.get('to') ?? ''} onChange={(e) => set({ to: e.target.value })} hint={tr('At most 93 days.')} />
            </>
          )}
          <Select label={tr('Attendance')} options={SOURCES} value={filters.source} onChange={(e) => set({ source: e.target.value === 'manager' ? '' : e.target.value })} />
          {owner && (
            <Select
              label={tr('Branch')}
              options={[{ value: '', label: tr('All branches') }, ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))]}
              value={filters.branch ?? ''}
              onChange={(e) => set({ branch: e.target.value, section: '' })}
            />
          )}
          <Select label={tr('Class')} options={[{ value: '', label: tr('All classes') }, ...(data?.options.classes ?? []).map((c) => ({ value: c.id, label: c.name }))]} value={filters.class ?? ''} onChange={(e) => set({ class: e.target.value, section: '' })} />
          <Select label={tr('Section')} options={[{ value: '', label: tr('All sections') }, ...sectionOptions.map((s) => ({ value: s.id, label: s.displayName }))]} value={filters.section ?? ''} onChange={(e) => set({ section: e.target.value })} />
          {filters.source === 'lessons' && (
            <Select label={tr('Subject')} options={[{ value: '', label: tr('All subjects') }, ...(data?.options.subjects ?? []).map((s) => ({ value: s.id, label: s.name }))]} value={filters.subject ?? ''} onChange={(e) => set({ subject: e.target.value })} />
          )}
          <Select label={tr('Students')} options={STATUSES} value={filters.status ?? ''} onChange={(e) => set({ status: e.target.value })} hint={filters.status ? tr('Most first.') : undefined} />
          <Select label={tr('Attendance rate')} options={BELOW} value={filters.below ?? ''} onChange={(e) => set({ below: e.target.value })} />
        </div>
      </Card>

      {report.status === 'error' && !data ? (
        <LoadFailure error={report.error} onRetry={report.retry} owner={owner} what={tr('The report')} />
      ) : (
        <>
          {t && (
            <ul aria-label={tr('Totals')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard
                label={tr('Attendance rate')}
                value={rateText(t.rate)}
                icon={Percent}
                tone={t.rate === null ? 'info' : t.rate < 80 ? 'error' : t.rate < 90 ? 'warning' : 'success'}
                note={t.rate === null ? tr('No attendance counted yet') : tr('{v1} of {v2} marks', { v1: t.present + t.late, v2: t.present + t.late + t.absent })}
              />
              <KpiCard label={tr('Students')} value={t.students} icon={Users} />
              <KpiCard label={tr('Absent marks')} value={t.absent} icon={CircleAlert} tone={t.absent ? 'warning' : 'info'} note={tr('{late} late · {excused} excused · {notMarked} not marked', { late: t.late, excused: t.excused, notMarked: t.notMarked })} />
              <KpiCard label={filters.source === 'manager' ? tr('Sessions taken') : tr('Lessons taken')} value={t.completion.taken} icon={CalendarCheck} note={tr('of {expected} expected', { expected: t.completion.expected })} />
            </ul>
          )}

          {days.length > 1 && (
            <Card>
              <CardHeader title={tr('Attendance rate by day')} description={tr('Present and late out of everyone counted that day.')} />
              <CardContent className="pt-4">
                <BarChart
                  data={days.map((d) => ({ label: formatDay(d.date), fullLabel: formatFullDay(d.date), value: d.rate ?? 0 }))}
                  label={tr('Attendance rate by day (%)')}
                  color="var(--color-success)"
                  labelEvery={Math.max(1, Math.ceil(days.length / 10))}
                  formatValue={(v) => `${Math.round(v)}%`}
                />
              </CardContent>
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 pt-3">
              <Tabs id={tabsId} label={tr('Report sections')} tabs={TABS} value={tab} onChange={(next) => set({ tab: next === 'students' ? '' : next })} />
            </div>
            <TabPanel tabsId={tabsId} value={tab}>
              {tab === 'students' ? (
                <>
                  <div role="region" aria-label={tr('Students')} tabIndex={0} className="relative overflow-x-auto focus-visible:outline-offset-[-2px]">
                    <Table caption={filters.status ? tr('Students, most such marks first') : tr('Students, lowest attendance first')}>
                      <TableHead>
                        <TableRow interactive={false}>
                          <TableHeaderCell>{tr('Student')}</TableHeaderCell>
                          <TableHeaderCell>{tr('Section')}</TableHeaderCell>
                          <TableHeaderCell align="right">{tr('Present')}</TableHeaderCell>
                          <TableHeaderCell align="right">{tr('Late')}</TableHeaderCell>
                          <TableHeaderCell align="right">{tr('Absent')}</TableHeaderCell>
                          <TableHeaderCell align="right">{tr('Excused')}</TableHeaderCell>
                          <TableHeaderCell align="right">{tr('Not marked')}</TableHeaderCell>
                          <TableHeaderCell>{tr('Rate')}</TableHeaderCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {!data && <TableLoading columns={8} />}
                        {data && !data.students.items.length && (
                          <TableEmpty columns={8} icon={Users} title={tr('No students')} description={filters.below || filters.status ? tr('No student matches these filters.') : tr('Students with attendance in these dates appear here.')} />
                        )}
                        {data?.students.items.map((r) => (
                          <TableRow key={r.student.id}>
                            <TableCell className="whitespace-nowrap">
                              <button type="button" className="font-medium text-interactive underline-offset-2 hover:underline" onClick={() => setStudent(r.student)}>
                                {r.student.name}
                              </button>
                              <span className="block text-caption text-fg-muted">{r.student.number}</span>
                            </TableCell>
                            <TableCell className="text-fg-secondary">
                              {r.sections.join(', ')}
                              {owner && r.branch && <span className="block text-caption text-fg-muted">{r.branch}</span>}
                            </TableCell>
                            <Count value={r.counts.present} strong={statusKey === 'present'} />
                            <Count value={r.counts.late} strong={statusKey === 'late'} />
                            <Count value={r.counts.absent} strong={statusKey === 'absent'} />
                            <Count value={r.counts.excused} strong={statusKey === 'excused'} />
                            <Count value={r.counts.notMarked} strong={statusKey === 'notMarked'} />
                            <TableCell>
                              <Badge variant={rateVariant(r.rate, Number(filters.below) || 80)}>{rateText(r.rate)}</Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {data && data.students.total > data.students.pageSize && (
                    <Pagination page={data.students.page} pageSize={data.students.pageSize} total={data.students.total} onPageChange={(p) => set({ page: String(p) })} itemLabel={tr('students')} />
                  )}
                </>
              ) : (
                <div role="region" aria-label={tr('Classes')} tabIndex={0} className="relative overflow-x-auto focus-visible:outline-offset-[-2px]">
                  <Table caption={tr('Classes')}>
                    <TableHead>
                      <TableRow interactive={false}>
                        <TableHeaderCell>{tr('Section')}</TableHeaderCell>
                        <TableHeaderCell>{tr('Taken')}</TableHeaderCell>
                        <TableHeaderCell align="right">{tr('Present')}</TableHeaderCell>
                        <TableHeaderCell align="right">{tr('Late')}</TableHeaderCell>
                        <TableHeaderCell align="right">{tr('Absent')}</TableHeaderCell>
                        <TableHeaderCell align="right">{tr('Excused')}</TableHeaderCell>
                        <TableHeaderCell align="right">{tr('Not marked')}</TableHeaderCell>
                        <TableHeaderCell>{tr('Rate')}</TableHeaderCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {!data && <TableLoading columns={8} />}
                      {data && !data.sections.length && <TableEmpty columns={8} icon={CalendarCheck} title={tr('No attendance in these dates')} description={tr('Change the dates or filters.')} />}
                      {data?.sections.map((s) => (
                        <TableRow key={s.section.id}>
                          <TableCell className="whitespace-nowrap">
                            <span className="font-medium">{s.section.displayName}</span>
                            {owner && <span className="block text-caption text-fg-muted">{s.section.branch.name}</span>}
                          </TableCell>
                          <TableCell className="whitespace-nowrap tabular-nums">
                            {s.completion.taken}/{s.completion.expected}
                            {s.completion.missing > 0 && <span className="ms-1 text-caption text-error-fg">{tr('({missing} missing)', { missing: s.completion.missing })}</span>}
                          </TableCell>
                          <Count value={s.counts.present} />
                          <Count value={s.counts.late} />
                          <Count value={s.counts.absent} />
                          <Count value={s.counts.excused} />
                          <Count value={s.counts.notMarked} />
                          <TableCell>
                            <Badge variant={rateVariant(s.rate)}>{rateText(s.rate)}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabPanel>
          </Card>
          <details className="text-small text-fg-secondary">
            <summary className="cursor-pointer">{tr('How is the attendance rate counted?')}</summary>
            <p className="mt-1">{tr('Attendance rate = (present + late) ÷ (present + late + absent). Excused and unmarked students are never counted as absent.')}</p>
          </details>
        </>
      )}
      <StudentDrawer role={role} student={student} range={data?.filters} onClose={() => setStudent(null)} />
    </PageContainer>
  );
}

const SHOW = [
  { value: '', label: tr('All sessions') },
  { value: 'absent', label: tr('Absent') },
  { value: 'late', label: tr('Late') },
  { value: 'excused', label: tr('Excused') },
];

/** One student's attendance in the report's dates, with their guardian (call or WhatsApp). */
function StudentDrawer({ role, student, range, onClose }) {
  const history = useApiData(() => (student ? loadStudentHistory(role, student.id, { from: range?.from, to: range?.to }) : Promise.resolve(null)), `history|${student?.id}|${range?.from}|${range?.to}`);
  const [show, setShow] = useState('');
  const h = history.data;
  const items = (h?.items ?? []).filter((i) => !show || i.effective === show);
  const phone = (h?.student.guardianPhone ?? '').replace(/[^\d+]/g, '');
  // The message follows "Show": absences, late arrivals, or both (all sessions or excused shown).
  const message = h ? familyMessage({ student: h.student, items: h.items, show }) : null;
  const whatsapp = whatsappLink(phone, message);
  const counts = h ? { absent: h.items.filter((i) => i.effective === 'absent').length, late: h.items.filter((i) => i.effective === 'late').length } : null;
  return (
    <Drawer
      open={Boolean(student)}
      onClose={() => {
        setShow('');
        onClose();
      }}
      title={student?.name ?? tr('Student')}
      description={student ? `${student.number}${range ? ` · ${formatDay(range.from)} – ${formatDay(range.to)}` : ''}` : ''}
    >
      {!h && history.status !== 'error' && <LoadingState />}
      {history.status === 'error' && <Alert variant="error">{tr('The attendance could not be loaded.')}</Alert>}
      {h && (
        <div className="flex flex-col gap-4">
          {(h.student.guardianName || phone) && (
            <Card className="flex flex-wrap items-center gap-3 p-3">
              <div className="me-auto min-w-0">
                <p className="text-caption text-fg-muted">{tr('Guardian')}</p>
                <p className="font-medium text-fg">{h.student.guardianName ?? '—'}</p>
                {h.student.guardianPhone && <p className="text-body-sm tabular-nums text-fg-secondary">{h.student.guardianPhone}</p>}
              </div>
              {phone && (
                <div className="flex gap-2">
                  <a href={`tel:${phone}`} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-body-sm font-medium text-fg hover:bg-muted">
                    <Phone aria-hidden="true" className="size-4" /> {tr('Call')}
                  </a>
                  <a href={whatsapp} target="_blank" rel="noopener noreferrer" title={message ? tr('Opens WhatsApp with the message below') : undefined} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-body-sm font-medium text-fg hover:bg-muted">
                    <MessageCircle aria-hidden="true" className="size-4" /> {tr('WhatsApp')}
                  </a>
                </div>
              )}
            </Card>
          )}
          {phone && message && (
            <div className="rounded-md border border-border-subtle bg-muted/50 p-3">
              <p className="text-caption text-fg-muted">{tr('WhatsApp message ({what})', { what: show === 'absent' ? tr('absences') : show === 'late' ? tr('late arrivals') : tr('absences and late arrivals') })}</p>
              <p className="mt-1 text-body-sm text-fg" lang="so">{message}</p>
              <p className="mt-1 text-caption text-fg-muted">{tr('Change "Show" below to send only the absences or only the late arrivals. You can edit the text in WhatsApp before sending.')}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Card className="p-3">
              <p className="text-caption text-fg-muted">{tr('Daily attendance')}</p>
              <p className="text-heading-sm font-semibold">{rateText(h.summary.manager.rate)}</p>
            </Card>
            <Card className="p-3">
              <p className="text-caption text-fg-muted">{tr('Lessons')}</p>
              <p className="text-heading-sm font-semibold">{rateText(h.summary.lessons.rate)}</p>
            </Card>
          </div>
          {counts && (counts.absent > 0 || counts.late > 0) && (
            <p className="text-body-sm text-fg-secondary">{tr('{absent} absent and {late} late in these dates.', counts)}</p>
          )}
          {h.items.length > 0 && <Select label={tr('Show')} options={SHOW} value={show} onChange={(e) => setShow(e.target.value)} fieldClassName="sm:w-48" />}
          {!h.items.length && <p className="text-fg-muted">{tr('No attendance in these dates.')}</p>}
          {h.items.length > 0 && !items.length && <p className="text-fg-muted">{tr('None in these dates.')}</p>}
          <ul className="flex flex-col divide-y divide-border">
            {items.map((i) => (
              <li key={`${i.sessionId}`} className="flex items-start justify-between gap-3 py-2">
                <div>
                  <p className="text-body-sm font-medium">
                    {formatFullDay(i.date)} · {i.label}
                  </p>
                  <p className="text-caption text-fg-muted">
                    {i.section}
                    {i.markedBy ? ` · ${i.markedBy}` : ''}
                  </p>
                  {i.excuse && <p className="text-caption text-info-fg">{tr('Excused:')} {i.excuse}</p>}
                  {i.reason && <p className="text-caption text-fg-secondary">{tr('Reason:')} {i.reason}</p>}
                </div>
                <Badge variant={EFFECTIVE_VARIANTS[i.effective]}>{EFFECTIVE_LABELS[i.effective]}</Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Drawer>
  );
}
