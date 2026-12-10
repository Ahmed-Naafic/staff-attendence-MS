import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowLeft, Award, Eye, History, Trophy, Users } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingState,
  Modal,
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
  Textarea,
} from '../../../components/ui';
import { cn } from '../../../lib/cn.js';
import { requestFailure, useDialogForm } from '../../../hooks/useDialogForm.js';
import { useApiData } from '../../../hooks/useApiData.js';
import { loadOwnerBranches } from '../../classes/data/classesApi.js';
import { DownloadButton } from '../components/DownloadButton.jsx';
import { NoScheduledExams } from '../components/NoScheduledExams.jsx';
import { ExamPage, useExamRole } from '../components/ExamGate.jsx';
import { downloadClassResults, downloadReportCards, handOverFinalResults, loadExaminations, loadFinalResults, loadResults, loadSectionResults, publishAllResults, resultsStep } from '../data/examApi.js';
import { pctText, RESULT_STATES } from '../utils/examRules.js';

import { t } from '../../../i18n/index.js';
// The class results table's compact cells (subject names wrap instead of widening the page).
const HEAD = 'h-auto px-2 py-2 align-bottom whitespace-normal leading-tight';
const CELL = 'h-10 px-2 py-1.5';
const StateBadge = ({ status }) => <Badge variant={RESULT_STATES[status]?.variant}>{RESULT_STATES[status]?.label ?? status}</Badge>;
const PassBadge = ({ passed }) => (passed === null || passed === undefined ? <span className="text-fg-muted">—</span> : <Badge variant={passed ? 'success' : 'error'}>{passed ? t('Passed') : t('Not passed')}</Badge>);

function CorrectModal({ open, onClose, onSave }) {
  const formId = useId();
  const form = useDialogForm(open, { reason: '' }, (e) => requestFailure(e));
  const save = () => {
    const reason = form.values.reason.trim();
    return form.submit(reason.length < 3 || reason.length > 300 ? { reason: t('Say why (3–300 characters).') } : {}, ['reason'], () => onSave(reason), onClose);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Correct Published Results')}
      description={t('The results go back to pending: reopen the marks that need correcting, approve them, then approve and publish the results again. The published version stays in the history.')}
      loading={form.saving}
      error={form.formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={form.saving}>{t('Cancel')}</Button>
          <Button type="submit" form={formId} loading={form.saving} variant="danger">{t('Reopen for Correction')}</Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Textarea label={t('Reason')} required rows={3} maxLength={300} value={form.values.reason} error={form.errors.reason} onChange={(e) => form.set('reason', e.target.value)} />
      </form>
    </Modal>
  );
}

/** One student's report (as on the report card), with that student's report card as a PDF. */
function StudentReportModal({ role, examId, sectionId, result, row, onClose }) {
  const [error, setError] = useState(null);
  const open = Boolean(row);
  const paperText = (x) => (x?.status === 'absent' && x.marks === null ? t('Absent') : x?.status === 'excused' ? t('Excused') : x?.status === 'missing' || !x ? '—' : x.marks);
  return (
    <Modal
      open={open}
      onClose={() => {
        setError(null);
        onClose();
      }}
      size="lg"
      title={row ? row.student.name : ''}
      description={row ? `${row.student.number} · ${result.section.name} · ${result.examination.name}` : ''}
      error={error}
      footer={
        row && (
          <>
            <Button variant="outline" onClick={onClose}>{t('Close')}</Button>
            <DownloadButton size="md" variant="primary" load={() => downloadReportCards(role, examId, sectionId, row.student.id)} onError={setError}>{t('Download PDF')}</DownloadButton>
          </>
        )
      }
    >
      {row && (
        <div className="flex flex-col gap-4">
          <div className="overflow-x-auto">
            <Table caption={t('Report of {name}', { name: row.student.name })}>
              <TableHead>
                <TableRow interactive={false}>
                  <TableHeaderCell>{t('Subject')}</TableHeaderCell>
                  <TableHeaderCell align="right">{t('Marks')}</TableHeaderCell>
                  <TableHeaderCell align="right">{t('Out of')}</TableHeaderCell>
                  <TableHeaderCell align="right">%</TableHeaderCell>
                  <TableHeaderCell>{t('Grade')}</TableHeaderCell>
                  <TableHeaderCell>{t('Result')}</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {result.papers.map((p) => {
                  const x = row.papers.find((y) => y.paperId === p.id);
                  return (
                    <TableRow key={p.id} interactive={false}>
                      <TableCell className="font-medium">{p.subject}</TableCell>
                      <TableCell align="right" className="tabular-nums">{paperText(x)}</TableCell>
                      <TableCell align="right" className="tabular-nums">{x?.maxMarks ?? p.maxMarks}</TableCell>
                      <TableCell align="right" className={x?.passed === false ? 'tabular-nums text-error-fg' : 'tabular-nums'}>{x?.percent === null || x?.percent === undefined ? '—' : pctText(x.percent)}</TableCell>
                      <TableCell>{x?.grade ?? '—'}</TableCell>
                      <TableCell><PassBadge passed={x?.passed} /></TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
            {[
              [t('Total'), `${row.totalMarks ?? '—'} / ${row.totalMax ?? '—'}`],
              [t('Percentage'), row.percent === null || row.percent === undefined ? '—' : `${pctText(row.percent)} %`],
              [t('Grade'), row.grade ?? '—'],
              [t('Rank'), row.rank ?? '—'],
              [t('Result'), <PassBadge key="r" passed={row.passed} />],
              ...(row.remark ? [[t('Remark'), row.remark]] : []),
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-caption text-fg-muted">{label}</dt>
                <dd className="text-body font-semibold text-fg">{value}</dd>
              </div>
            ))}
          </dl>
          {result.live && <Alert variant="info">{t('Calculated from the marks: not final until the results are approved.')}</Alert>}
          <p className="text-caption text-fg-muted">{t('The PDF is the printed report card: it adds attendance and the signatures.')}</p>
        </div>
      )}
    </Modal>
  );
}

/** One class's results: students with each paper, total, grade, result, rank; the steps; the history. */
function SectionResults({ role, examId, sectionId, onBack, onChanged }) {
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [correcting, setCorrecting] = useState(false);
  const [viewing, setViewing] = useState(null);
  const data = useApiData(() => loadSectionResults(role, examId, sectionId), `results|${examId}|${sectionId}|${version}`);
  const r = data.data;
  if (data.status === 'error' && !r) return <ErrorState title={t('Results could not be loaded')} description={t('Check your connection and try again.')} onRetry={data.retry} />;
  if (!r) return <LoadingState label={t('Loading results…')} />;
  const run = async (step, text) => {
    setBusy(step);
    setMessage(null);
    try {
      await resultsStep(role, examId, sectionId, step);
      setMessage({ variant: 'success', text });
      setVersion((n) => n + 1);
      onChanged();
    } catch (e) {
      setMessage({ variant: 'error', text: requestFailure(e) });
    } finally {
      setBusy('');
    }
  };
  const a = r.actions;
  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className="inline-flex w-fit items-center gap-1.5 text-small font-medium text-interactive underline-offset-2 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" /> {t('All classes')}
      </button>
      <Card as="section" aria-labelledby="results-title" className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="results-title" className="flex flex-wrap items-center gap-2 text-card-title text-fg">
              {r.section.name} · {r.examination.name} <StateBadge status={r.status} />
            </h2>
            <p className="text-small text-fg-secondary">
              {r.live ? t('Calculated from the marks: {approved} of {total} papers approved.', { approved: r.sheets.approved, total: r.sheets.total }) : r.status === 'published' ? t('Published{v1} by {publishedBy}; corrections until {correctUntil}.', { v1: r.revision > 1 ? ` (correction ${r.revision - 1})` : '', publishedBy: r.publishedBy, correctUntil: r.correctUntil }) : t('Approved by {approvedBy}; waiting for publication.', { approvedBy: r.approvedBy })}
              {r.scale ? t(' Grades: {scale}.', { scale: r.scale }) : t(' No grading scale: grades are not shown.')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <DownloadButton load={() => downloadClassResults(role, examId, sectionId)} onError={(text) => setMessage({ variant: 'error', text })}>{t('Class Results PDF')}</DownloadButton>
            <DownloadButton load={() => downloadReportCards(role, examId, sectionId)} onError={(text) => setMessage({ variant: 'error', text })}>{t('All Report Cards')}</DownloadButton>
            {a.reopen && <Button size="sm" variant="outline" loading={busy === 'reopen'} onClick={() => run('reopen', 'Results reopened.')}>{t('Reopen')}</Button>}
            {a.correct && <Button size="sm" variant="danger" onClick={() => setCorrecting(true)}>{t('Correct')}</Button>}
            {a.approve && <Button size="sm" variant="secondary" loading={busy === 'approve'} onClick={() => run('approve', 'Results approved.')}>{t('Approve Results')}</Button>}
            {a.publish && <Button size="sm" loading={busy === 'publish'} onClick={() => run('publish', 'Results published.')}>{t('Publish Results')}</Button>}
          </div>
        </div>
        {r.live && !a.approve && <Alert variant="info">{t('Results are approved once every paper’s marks of this class are approved (Marks Entry).')}</Alert>}
        {r.correctionReason && r.status !== 'published' && <Alert variant="warning" title={t('Being corrected')}>{r.correctionReason}</Alert>}
        {message && <Alert variant={message.variant} onDismiss={() => setMessage(null)}>{message.text}</Alert>}
        <ul className="grid grid-cols-2 gap-4 xl:grid-cols-4" aria-label={t('Class figures')}>
          <li><KpiCard label={t('Students')} value={r.summary.students} icon={Users} /></li>
          <li><KpiCard label={t('Pass rate')} value={r.summary.passRate === null ? '—' : `${pctText(r.summary.passRate)}%`} icon={Award} tone="success" note={t('{passed} passed', { passed: r.summary.passed })} /></li>
          <li><KpiCard label={t('Average')} value={r.summary.average === null ? '—' : `${pctText(r.summary.average)}%`} icon={Trophy} tone="info" /></li>
          <li><KpiCard label={t('Highest · lowest')} value={`${pctText(r.summary.highest)} · ${pctText(r.summary.lowest)}`} icon={Trophy} tone="warning" /></li>
        </ul>
        <div className="overflow-x-auto">
          {/* Compact so a class with many subjects fits the screen: subject names wrap, cells are narrow. */}
          <Table caption={t('Results of {name}', { name: r.section.name })}>
            <TableHead>
              <TableRow interactive={false}>
                <TableHeaderCell className={HEAD}>{t('Rank')}</TableHeaderCell>
                <TableHeaderCell className={HEAD}>{t('Student')}</TableHeaderCell>
                {r.papers.map((p) => (
                  <TableHeaderCell key={p.id} align="right" className={HEAD} title={`${p.subject} %`}>{p.subject}</TableHeaderCell>
                ))}
                <TableHeaderCell align="right" className={HEAD}>{t('Total')}</TableHeaderCell>
                <TableHeaderCell align="right" className={HEAD}>%</TableHeaderCell>
                <TableHeaderCell className={HEAD}>{t('Grade')}</TableHeaderCell>
                <TableHeaderCell className={HEAD}>{t('Result')}</TableHeaderCell>
                <TableHeaderCell align="right" className={HEAD}><span className="sr-only">{t('Report')}</span></TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!r.students.length && <TableEmpty columns={7 + r.papers.length} icon={Award} title={t('No students')} />}
              {[...r.students]
                .sort((x, y) => (x.rank ?? 1e9) - (y.rank ?? 1e9) || x.student.name.localeCompare(y.student.name))
                .map((s) => (
                  <TableRow key={s.student.id} interactive={false}>
                    <TableCell className={`${CELL} tabular-nums`}>{s.rank ?? '—'}</TableCell>
                    <TableCell className={`${CELL} min-w-[9rem]`}>
                      {s.student.name}
                      <span className="block text-caption text-fg-muted">{s.student.number}</span>
                    </TableCell>
                    {r.papers.map((p) => {
                      const x = s.papers.find((y) => y.paperId === p.id);
                      return (
                        <TableCell key={p.id} align="right" className={cn(CELL, x?.passed === false && 'text-error-fg')}>
                          {x?.status === 'absent' ? t('AB') : x?.status === 'excused' ? t('EX') : x?.status === 'missing' ? '—' : pctText(x?.percent)}
                        </TableCell>
                      );
                    })}
                    <TableCell align="right" className={`${CELL} whitespace-nowrap`}>{s.totalMarks}/{s.totalMax}</TableCell>
                    <TableCell align="right" className={`${CELL} font-medium`}>{pctText(s.percent)}</TableCell>
                    <TableCell className={CELL}>{s.grade ?? '—'}</TableCell>
                    <TableCell className={CELL}><PassBadge passed={s.passed} /></TableCell>
                    <TableCell align="right" className={CELL}>
                      <Button size="sm" variant="ghost" iconOnly leftIcon={Eye} aria-label={t('View the report of {name}', { name: s.student.name })} title={t('View report')} onClick={() => setViewing(s)} />
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      </Card>
      <Card as="section" aria-labelledby="revisions-title" className="overflow-hidden">
        <h3 id="revisions-title" className="flex items-center gap-2 border-b border-border px-4 py-3 text-card-title text-fg">
          <History aria-hidden="true" className="size-4" /> {t('Revision history')}
        </h3>
        {!r.revisions.length ? (
          <p className="px-4 py-3 text-small text-fg-muted">{t('Not published yet.')}</p>
        ) : (
          <Table caption={t('Publications of these results')}>
            <TableHead>
              <TableRow interactive={false}>
                <TableHeaderCell>{t('Revision')}</TableHeaderCell>
                <TableHeaderCell>{t('Published')}</TableHeaderCell>
                <TableHeaderCell>{t('By')}</TableHeaderCell>
                <TableHeaderCell>{t('Reason')}</TableHeaderCell>
                <TableHeaderCell align="right">{t('Pass rate')}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {r.revisions.map((v) => (
                <TableRow key={v.revision} interactive={false}>
                  <TableCell>{v.revision === 1 ? t('First') : t('Correction {v1}', { v1: v.revision - 1 })}</TableCell>
                  <TableCell className="tabular-nums">{new Date(v.publishedAt).toLocaleString()}</TableCell>
                  <TableCell>{v.publishedBy}</TableCell>
                  <TableCell>{v.reason ?? '—'}</TableCell>
                  <TableCell align="right">{pctText(v.summary.passRate)}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <StudentReportModal role={role} examId={examId} sectionId={sectionId} result={r} row={viewing} onClose={() => setViewing(null)} />
      <CorrectModal
        open={correcting}
        onClose={() => setCorrecting(false)}
        onSave={async (reason) => {
          await resultsStep(role, examId, sectionId, 'correct', { reason });
          setMessage({ variant: 'success', text: t('Results reopened for a correction.') });
          setVersion((n) => n + 1);
          onChanged();
        }}
      />
    </div>
  );
}

/** The year's final results of a class and handing them to Promotion. */
function FinalResults({ role, sections }) {
  const [sectionId, setSectionId] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const section = sectionId || sections[0]?.id || '';
  const data = useApiData(() => (section ? loadFinalResults(role, { section }) : Promise.resolve(null)), `final|${section}|${version}`);
  const f = data.data;
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <Select label={t('Class')} options={sections.map((s) => ({ value: s.id, label: s.name }))} value={section} onChange={(e) => setSectionId(e.target.value)} fieldClassName="sm:w-64" />
        <Checkbox label={t('Replace results already recorded')} checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          disabled={!f}
          onClick={async () => {
            setBusy(true);
            setMessage(null);
            try {
              const r = await handOverFinalResults(role, { section, overwrite });
              setMessage({ variant: 'success', text: t('Handed to Promotion: {set} set, {kept} kept (already recorded), {none} without a result.', { set: r.set, kept: r.kept, none: r.none }) });
              setVersion((n) => n + 1);
            } catch (e) {
              setMessage({ variant: 'error', text: requestFailure(e) });
            } finally {
              setBusy(false);
            }
          }}
        >
         {t('Hand to Promotion')}
        </Button>
      </div>
      {message && <Alert variant={message.variant} onDismiss={() => setMessage(null)}>{message.text}</Alert>}
      {f && (
        <p className="text-small text-fg-secondary">
          {f.academicYear.name}: {f.formula ? t('calculated {v1}', { v1: f.formula.method === 'weighted' ? 'by examination type weights' : f.formula.method === 'last' ? 'from the last examination' : 'as the average' }) : t('no result calculation set (the average is used)')} {t('of {length} published examination', { length: f.examinations.length })}{f.examinations.length === 1 ? '' : 's'}{t('; passed from {passPercent}%. Promotion uses the year-end result.', { passPercent: f.passPercent })}
        </p>
      )}
      {!f && data.status !== 'error' ? (
        section ? <LoadingState label={t('Loading final results…')} /> : <EmptyState icon={Award} title={t('No classes')} />
      ) : f ? (
        <div className="overflow-x-auto">
          <Table caption={t('Final results of the year')}>
            <TableHead>
              <TableRow interactive={false}>
                <TableHeaderCell>{t('Student')}</TableHeaderCell>
                {f.examinations.map((x) => (
                  <TableHeaderCell key={x.id} align="right">{x.name} %</TableHeaderCell>
                ))}
                <TableHeaderCell align="right">{t('Final %')}</TableHeaderCell>
                <TableHeaderCell>{t('Grade')}</TableHeaderCell>
                <TableHeaderCell>{t('Final result')}</TableHeaderCell>
                <TableHeaderCell>{t('Year-end result (Promotion)')}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {f.students.map((s) => (
                <TableRow key={s.student.id} interactive={false}>
                  <TableCell>{s.student.name}</TableCell>
                  {f.examinations.map((x) => (
                    <TableCell key={x.id} align="right">{pctText(s.exams.find((e) => e.examId === x.id)?.percent)}</TableCell>
                  ))}
                  <TableCell align="right" className="font-medium">{pctText(s.percent)}</TableCell>
                  <TableCell>{s.grade ?? '—'}</TableCell>
                  <TableCell><PassBadge passed={s.passed} /></TableCell>
                  <TableCell>{s.enrollmentResult ? <Badge variant={s.enrollmentResult === 'passed' ? 'success' : 'error'}>{s.enrollmentResult === 'passed' ? t('Passed') : t('Failed')}</Badge> : <span className="text-fg-muted">{t('Not set')}</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <ErrorState title={t('Final results could not be loaded')} description={t('Check your connection and try again.')} onRetry={data.retry} />
      )}
    </div>
  );
}

const TABS = [
  { value: 'results', label: t('Results') },
  { value: 'final', label: t('Final Results of the Year') },
];

/** Examinations → Results & Report Cards. */
export default function ExamResultsPage() {
  const role = useExamRole();
  const owner = role === 'OWNER';
  const tabsId = useId();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('results');
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState(null);
  const exams = useApiData(() => loadExaminations(role, {}), `results-exams|${role}`);
  const choices = (exams.data?.items ?? []).filter((e) => e.status === 'scheduled');
  const examId = params.get('exam') || choices.find((e) => e.state === 'completed')?.id || choices[0]?.id || '';
  const branches = useApiData(() => (owner ? loadOwnerBranches() : Promise.resolve([])), `branches|${role}`);
  const branch = params.get('branch') || '';
  const sectionId = params.get('section');
  const set = (changes) => setParams((p) => {
    const next = new URLSearchParams(p);
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    return next;
  });
  const list = useApiData(() => (examId ? loadResults(role, examId, branch) : Promise.resolve(null)), `results-list|${examId}|${branch}|${version}`);
  const items = list.data?.items ?? [];

  return (
    <ExamPage title={t('Results & Report Cards')} description={t('Approve and publish results, print report cards and hand the year’s final results to Promotion.')}>
      {() =>
        sectionId && examId ? (
          <SectionResults role={role} examId={examId} sectionId={sectionId} onBack={() => set({ section: '' })} onChanged={() => setVersion((n) => n + 1)} />
        ) : (
          <>
            <Card as="section" aria-label={t('Choose the examination')} className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
              <Select label={t('Examination')} placeholder={choices.length ? undefined : t('No scheduled examinations')} options={choices.map((e) => ({ value: e.id, label: e.name }))} value={examId} onChange={(e) => set({ exam: e.target.value })} disabled={!choices.length} />
              {owner && <Select label={t('Branch')} options={[{ value: '', label: t('All branches') }, ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))]} value={branch} onChange={(e) => set({ branch: e.target.value })} />}
            </Card>
            {notice && <Alert variant={notice.variant} onDismiss={() => setNotice(null)}>{notice.text}</Alert>}
            {!examId && exams.data ? (
              <NoScheduledExams items={exams.data.items} icon={Award} description={t('Results come from the approved marks of scheduled examinations.')} />
            ) : (
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 pt-3">
                  <Tabs id={tabsId} label={t('Results sections')} tabs={TABS} value={tab} onChange={setTab} />
                  {tab === 'results' && items.some((i) => i.actions.publish) && (
                    <Button
                      size="sm"
                      onClick={async () => {
                        try {
                          const r = await publishAllResults(role, examId, branch);
                          setNotice({ variant: 'success', text: t('{published} class{v2} published.', { published: r.published, v2: r.published === 1 ? '' : 'es' }) });
                          setVersion((n) => n + 1);
                        } catch (e) {
                          setNotice({ variant: 'error', text: requestFailure(e) });
                        }
                      }}
                    >
                     {t('Publish All Approved')}
                    </Button>
                  )}
                </div>
                <TabPanel tabsId={tabsId} value={tab}>
                  {tab === 'results' ? (
                    list.status === 'error' && !list.data ? (
                      <ErrorState title={t('Results could not be loaded')} description={t('Check your connection and try again.')} onRetry={list.retry} />
                    ) : (
                      <div className="overflow-x-auto">
                        <Table caption={t('Results by class')}>
                          <TableHead>
                            <TableRow interactive={false}>
                              <TableHeaderCell>{t('Class')}</TableHeaderCell>
                              <TableHeaderCell align="right">{t('Students')}</TableHeaderCell>
                              <TableHeaderCell align="right">{t('Average %')}</TableHeaderCell>
                              <TableHeaderCell align="right">{t('Pass rate')}</TableHeaderCell>
                              <TableHeaderCell>{t('Marks approved')}</TableHeaderCell>
                              <TableHeaderCell>{t('Status')}</TableHeaderCell>
                              <TableHeaderCell align="right">{t('Actions')}</TableHeaderCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {!list.data && examId && <TableLoading columns={7} />}
                            {list.data && !items.length && <TableEmpty columns={7} icon={Award} title={t('No classes')} />}
                            {items.map((i) => (
                              <TableRow key={i.section.id}>
                                <TableCell className="font-medium">
                                  {i.section.name}
                                  {owner && <span className="block text-caption text-fg-muted">{i.section.branch.name}</span>}
                                </TableCell>
                                <TableCell align="right">{i.summary.students}</TableCell>
                                <TableCell align="right">{pctText(i.summary.average)}</TableCell>
                                <TableCell align="right">{i.summary.passRate === null ? '—' : `${pctText(i.summary.passRate)}%`}</TableCell>
                                <TableCell>{i.sheets ? `${i.sheets.approved}/${i.sheets.total}` : t('All')}</TableCell>
                                <TableCell><StateBadge status={i.status} /></TableCell>
                                <TableCell align="right">
                                  <Button size="sm" variant="outline" onClick={() => set({ section: i.section.id })}>{t('Open')}</Button>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )
                  ) : (
                    <FinalResults role={role} sections={items.map((i) => i.section)} />
                  )}
                </TabPanel>
              </Card>
            )}
          </>
        )
      }
    </ExamPage>
  );
}
