import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { History, UserPlus } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import { Alert, Badge, Button, Card, Drawer, Input, LinkButton, LoadingState } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { cn } from '../../../lib/cn.js';
import { formatDateTime, formatFullDay } from '../../../lib/format.js';
import { useSession } from '../../auth';
import { LoadFailure } from '../components/FeatureState.jsx';
import { loadAttendanceSession, loadSessionHistory, refreshClassList, saveAttendanceMarks } from '../data/studentAttendanceApi.js';
import { changedMarks, countsText, draftCounts, draftFrom, EFFECTIVE_LABELS, EFFECTIVE_VARIANTS, markProblems, markRemaining, needsReason, STATE_LABELS, STATUS_OPTIONS } from '../utils/attendanceRules.js';

import { t } from '../../../i18n/index.js';
/** The chosen mark's button takes the status colour; large enough to tap on a phone or tablet. */
const CHOSEN = {
  present: 'border-success bg-success-soft text-success-fg ring-1 ring-success',
  absent: 'border-error bg-error-soft text-error-fg ring-1 ring-error',
  late: 'border-warning bg-warning-soft text-warning-fg ring-1 ring-warning',
  excused: 'border-info bg-info-soft text-info-fg ring-1 ring-info',
};
const markButton =
  'inline-flex h-10 min-w-10 items-center justify-center rounded-md border px-3 text-body-sm font-semibold transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

/** Present / Absent / Late / Excused for one student: a row of buttons (one letter on phones). */
function MarkButtons({ name, value, onChange }) {
  return (
    <div role="radiogroup" aria-label={t('Attendance of {name}', { name })} className="flex gap-1.5">
      {STATUS_OPTIONS.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.label}
            title={o.label}
            onClick={() => onChange(o.value)}
            className={cn(markButton, on ? CHOSEN[o.value] : 'border-border-input bg-surface text-fg-secondary hover:bg-muted')}
          >
            <span className="sm:hidden" aria-hidden="true">{o.short}</span>
            <span className="hidden sm:inline" aria-hidden="true">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Who saved the marks shown, once for the whole list: the names and the latest time. */
function markersOf(students) {
  const marked = students.filter((s) => s.markedBy);
  if (!marked.length) return null;
  const names = [...new Set(marked.map((s) => s.markedBy))];
  const last = marked.map((s) => s.markedAt).filter(Boolean).sort().at(-1);
  return { names, last };
}

/** Managers start from everyone present: only the exceptions need a click. */
const startDraft = (data) => (data.canMark ? markRemaining(data.students, draftFrom(data.students), 'present') : draftFrom(data.students));

/** One session: the class list fixed when it opened, each student's mark, and (Managers) marking. */
export default function AttendanceSessionPage() {
  const { sessionId } = useParams();
  const { user } = useSession();
  const owner = user.role === 'OWNER';
  const role = owner ? 'OWNER' : 'MANAGER';
  const loaded = useApiData(() => loadAttendanceSession(role, sessionId), `session|${role}|${sessionId}`);
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState({});
  const [problems, setProblems] = useState({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!loaded.data) return;
    setData(loaded.data);
    setDraft(startDraft(loaded.data));
    setProblems({});
  }, [loaded.data]);

  const pending = useMemo(() => (data ? changedMarks(data.students, draft) : []), [data, draft]);
  const markers = useMemo(() => (data ? markersOf(data.students) : null), [data]);
  // The summary follows the marks on screen, unsaved changes included.
  const live = useMemo(() => (data ? draftCounts(data.students, draft) : null), [data, draft]);

  if (!data) {
    return (
      <PageContainer>
        <PageHeader title={t('Student Attendance')} breadcrumbs={[{ label: t('Student Attendance'), to: '/student-attendance' }, { label: t('Session') }]} />
        {loaded.status === 'error' ? <LoadFailure error={loaded.error} onRetry={loaded.retry} owner={owner} what={t('Attendance session')} /> : <LoadingState />}
      </PageContainer>
    );
  }

  const { session, section, students, counts, canMark } = data;
  const edit = (studentId, patch) => {
    setDraft((d) => ({ ...d, [studentId]: { ...d[studentId], ...patch } }));
    setProblems(({ [studentId]: _gone, ...rest }) => rest);
  };
  const apply = (next, text) => {
    setData(next);
    setDraft(startDraft(next));
    setProblems({});
    setMessage(text ? { variant: 'success', text } : null);
  };

  async function save() {
    const found = markProblems(students, draft, data);
    setProblems(found);
    if (Object.keys(found).length) return setMessage({ variant: 'error', text: t('Some marks need a reason.') });
    if (!pending.length) return;
    setSaving(true);
    setMessage(null);
    try {
      apply(await saveAttendanceMarks(session.id, pending), pending.length === 1 ? t('1 mark saved.') : t('{count} marks saved.', { count: pending.length }));
    } catch (error) {
      if (error.code === 'STALE_MARKS') {
        setMessage({ variant: 'warning', text: error.message });
      } else if (error.details) {
        const byStudent = {};
        for (const [key, text] of Object.entries(error.details)) {
          const index = Number(key.split('.')[1]);
          if (pending[index]) byStudent[pending[index].student] = text;
        }
        setProblems(byStudent);
        setMessage({ variant: 'error', text: error.message });
      } else setMessage({ variant: 'error', text: error.message || t('The marks could not be saved. Try again.') });
    } finally {
      setSaving(false);
    }
  }

  async function reload() {
    loaded.retry();
  }

  async function addNewStudents() {
    setSaving(true);
    try {
      const result = await refreshClassList(session.id);
      apply(result, result.added ? result.added === 1 ? t('1 newly enrolled student added.') : t('{count} newly enrolled students added.', { count: result.added }) : t('No newly enrolled students.'));
    } catch (error) {
      setMessage({ variant: 'error', text: error.message || t('The class list could not be updated.') });
    } finally {
      setSaving(false);
    }
  }

  const timeText = session.start ? `${session.start}–${session.end}` : t('No bell times');
  return (
    <PageContainer>
      <PageHeader
        title={`${section.displayName}: ${session.kind === 'lesson' ? session.label : session.label.toLowerCase()}`}
        description={`${formatFullDay(session.date)} · ${timeText}${owner ? ` · ${section.branch.name}` : ''}`}
        breadcrumbs={[{ label: t('Student Attendance'), to: `/student-attendance?date=${session.date}` }, { label: section.displayName }]}
        secondaryActions={
          <Button variant="outline" leftIcon={History} onClick={() => setHistoryOpen(true)}>
           {t('History')}
          </Button>
        }
        primaryAction={<LinkButton to={`/student-attendance?date=${session.date}`} variant="outline">{t('Back to the day')}</LinkButton>}
      />

      <Card className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4">
        <Badge variant={session.state === 'open' ? 'info' : session.state === 'overdue' ? 'warning' : 'neutral'}>{STATE_LABELS[session.state]}</Badge>
        <span className="text-body-sm text-fg-secondary">{t('Due')} {formatDateTime(session.deadlineAt)}</span>
        {session.state === 'overdue' && <span className="text-body-sm text-fg-secondary">{t('Late entries and corrections until')} {formatDateTime(session.editableUntil)}</span>}
        <span className="text-body-sm font-medium" aria-live="polite">{countsText(canMark ? live : counts)}</span>
      </Card>

      {!canMark && (
        <Alert variant="info">
          {owner ? t('Managers take attendance for their branch; you can view it here.') : session.state === 'locked' ? t('The correction period for this day is over: the attendance is kept as it is.') : t('This attendance cannot be changed now.')}
        </Alert>
      )}
      {data.reasonRequiredForChanges && canMark && <Alert variant="info">{t('This attendance is past due: changing a mark needs a reason.')}</Alert>}
      {message && (
        <Alert
          variant={message.variant}
          onDismiss={() => setMessage(null)}
          action={
            message.variant === 'warning' ? (
              <Button size="sm" variant="outline" onClick={reload}>
               {t('Reload')}
              </Button>
            ) : undefined
          }
        >
          {message.text}
        </Alert>
      )}

      <Card className="overflow-hidden">
        {canMark && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <span className="me-auto text-body-sm text-fg-secondary">{t('Everyone starts as present: change only the students who are absent, late or excused.')}</span>
            {students.length > 10 && <Input label={t('Find a student')} hideLabel type="search" placeholder={t('Find a student…')} value={query} onChange={(e) => setQuery(e.target.value)} fieldClassName="w-full sm:w-56" />}
            <Button size="sm" variant="ghost" leftIcon={UserPlus} disabled={saving} onClick={addNewStudents}>
             {t('Add newly enrolled students')}
            </Button>
          </div>
        )}
        {!students.length && <p className="p-6 text-center text-fg-muted">{t('No students were enrolled in this section when the attendance was opened.')}</p>}
        <ul aria-label={t('Students')} className="divide-y divide-border">
          {students.map((s, i) => {
            if (query.trim() && !s.student.name.toLowerCase().includes(query.trim().toLowerCase())) return null;
            const d = draft[s.student.id] ?? {};
            const changed = pending.some((m) => m.student === s.student.id);
            const showReason = canMark && needsReason(s, d, data);
            return (
              <li key={s.student.id} className={cn('flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between', changed && 'bg-interactive-soft/40')}>
                <div className="min-w-0">
                  <p>
                    <span className="me-2 text-caption tabular-nums text-fg-muted">{i + 1}</span>
                    <span className="font-medium">{s.student.name}</span>
                  </p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {!canMark || !changed ? <Badge variant={EFFECTIVE_VARIANTS[s.effective]}>{EFFECTIVE_LABELS[s.effective]}</Badge> : <Badge variant="accent">{t('Not saved')}</Badge>}
                    {s.excuse && <Badge variant="info">{t('Excused:')} {s.excuse.reason}</Badge>}
                    {s.addedLate && <Badge variant="neutral">{t('Added later')}</Badge>}
                    {s.leftSection && <Badge variant="neutral">{t('Left the section')}</Badge>}
                    {s.afterDeadline && <Badge variant="neutral">{t('Late entry')}</Badge>}
                  </div>
                  {s.reason && !showReason && <p className="mt-1 text-caption text-fg-secondary">{t('Reason:')} {s.reason}</p>}
                  {s.note && <p className="text-caption text-fg-secondary">{t('Note:')} {s.note}</p>}
                </div>
                {canMark && (
                  <div className="flex flex-col gap-2 sm:items-end">
                    <MarkButtons name={s.student.name} value={d.status} onChange={(status) => edit(s.student.id, { status })} />
                    {showReason && (
                      <Input
                        label={d.status === 'excused' ? t('Reason for the excuse') : t('Reason for the change')}
                        value={d.reason ?? ''}
                        maxLength={200}
                        error={problems[s.student.id]}
                        onChange={(e) => edit(s.student.id, { reason: e.target.value })}
                        fieldClassName="w-full sm:w-80"
                      />
                    )}
                    {!showReason && problems[s.student.id] && <p className="text-caption text-error-fg">{problems[s.student.id]}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {markers && (
          <p className="border-t border-border px-3 py-2 text-caption text-fg-muted">
            {t('Marked by {names} · last saved {time}', { names: markers.names.join(', '), time: markers.last ? formatDateTime(markers.last) : '—' })}
          </p>
        )}
        {canMark && (
          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-elevated p-3">
            <span className="me-auto text-body-sm text-fg-secondary">{live && countsText(live)}</span>
            <span className="text-body-sm text-fg-secondary">{!pending.length ? t('All changes saved') : pending.length === 1 ? t('1 unsaved change') : t('{n} unsaved changes', { n: pending.length })}</span>
            <Button variant="outline" disabled={!pending.length || saving} onClick={() => setDraft(startDraft(data))}>
             {t('Undo changes')}
            </Button>
            <Button loading={saving} disabled={!pending.length} onClick={save}>
             {t('Save attendance')}
            </Button>
          </div>
        )}
      </Card>
      <HistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} role={role} sessionId={session.id} version={data} />
    </PageContainer>
  );
}

function HistoryDrawer({ open, onClose, role, sessionId, version }) {
  const history = useApiData(() => (open ? loadSessionHistory(role, sessionId) : Promise.resolve(null)), `history|${sessionId}|${open}|${version?.counts?.total}|${JSON.stringify(version?.counts)}`);
  const items = history.data?.items ?? [];
  return (
    <Drawer open={open} onClose={onClose} title={t('History')} description={t('Every mark and change, newest first.')}>
      {!history.data && history.status !== 'error' && <LoadingState />}
      {history.status === 'error' && <Alert variant="error">{t('The history could not be loaded.')}</Alert>}
      {history.data && !items.length && <p className="text-fg-muted">{t('Nothing marked yet.')}</p>}
      <ol className="flex flex-col gap-3">
        {items.map((h) => (
          <li key={h.id} className="rounded-md border border-border p-3">
            <p className="font-medium">{h.student.name}</p>
            <p className="text-body-sm">
              {h.from ? `${EFFECTIVE_LABELS[h.from]} → ` : ''}
              {EFFECTIVE_LABELS[h.to]}
              {h.afterDeadline && <span className="ms-2 text-caption text-fg-muted">{t('(after the deadline)')}</span>}
            </p>
            {h.reason && <p className="text-caption text-fg-secondary">{t('Reason:')} {h.reason}</p>}
            <p className="text-caption text-fg-muted">
              {h.by}, {formatDateTime(h.recordedAt)}
            </p>
          </li>
        ))}
      </ol>
    </Drawer>
  );
}
