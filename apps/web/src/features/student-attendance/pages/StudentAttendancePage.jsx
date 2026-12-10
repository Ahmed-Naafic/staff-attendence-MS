import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CalendarCheck, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, ClipboardList, Settings, UserCheck } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import { Alert, Badge, Button, Card, EmptyState, Input, KpiCard, LinkButton, Select } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { cn } from '../../../lib/cn.js';
import { formatFullDay } from '../../../lib/format.js';
import { useSession } from '../../auth';
import { loadOwnerBranches } from '../../classes/data/classesApi.js';
import { LoadFailure } from '../components/FeatureState.jsx';
import { loadAttendanceDay, openAttendanceSession } from '../data/studentAttendanceApi.js';
import { countsText, needsAttendance, sessionBadge } from '../utils/attendanceRules.js';

import { t } from '../../../i18n/index.js';
const shiftDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const SHOW = [
  { value: '', label: t('All classes') },
  { value: 'todo', label: t('Needs attendance') },
  { value: 'done', label: t('Done') },
];

/** One session of a section on the day, as a compact chip: name and times, its state, and the action. */
function SessionChip({ item, half, opening, onTake }) {
  const badge = sessionBadge(half);
  const busy = opening === `${item.section.id}|${half.half}`;
  const action = half.session ? (half.canTake ? (half.session.complete ? t('Review') : t('Continue')) : t('View')) : half.canTake ? t('Take attendance') : null;
  const primary = half.canTake && !half.session?.complete;
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border px-3 py-2', primary ? 'border-interactive/40 bg-interactive-soft/30' : 'border-border')}>
      <span className="text-body-sm font-medium">
        {half.label}
        {half.start && <span className="ms-1 font-normal tabular-nums text-fg-muted">{half.start}–{half.end}</span>}
      </span>
      <Badge variant={badge.variant}>{badge.label}</Badge>
      {half.session && <span className="text-caption text-fg-secondary">{countsText(half.session.counts)}</span>}
      {action && (
        <Button size="sm" className="ms-auto" variant={primary ? 'primary' : 'outline'} loading={busy} onClick={() => onTake(item, half)}>
          {action}
        </Button>
      )}
    </li>
  );
}

/**
 * Student attendance of a day: every section of the branch (School Owner: every branch, or one)
 * with its sessions — before and after the main break, or once a day — and how far each is taken.
 * Sections that still need attendance come first; a search and a filter narrow the list.
 * Managers open a session to take it; Owners read.
 */
export default function StudentAttendancePage() {
  const { user } = useSession();
  const owner = user.role === 'OWNER';
  const role = owner ? 'OWNER' : 'MANAGER';
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const set = (name, value) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true },
    );
  const date = params.get('date') ?? '';
  const branch = owner ? (params.get('branch') ?? '') : '';
  const show = params.get('show') ?? '';
  const [query, setQuery] = useState('');
  const day = useApiData(() => loadAttendanceDay(role, { date: date || undefined, branch }), `day|${role}|${date}|${branch}`);
  const branches = useApiData(() => (owner ? loadOwnerBranches() : Promise.resolve([])), `branches|${role}`);
  const [opening, setOpening] = useState('');
  const [error, setError] = useState('');
  const shown = day.data?.date ?? date;

  async function take(item, half) {
    if (half.session) return navigate(`/student-attendance/sessions/${half.session.id}`);
    const key = `${item.section.id}|${half.half ?? `p${half.period}`}`;
    setOpening(key);
    setError('');
    try {
      const result = await openAttendanceSession({ section: item.section.id, date: shown, ...(half.period ? { period: half.period } : { half: half.half }) });
      navigate(`/student-attendance/sessions/${result.session.id}`);
    } catch (e) {
      setError(e.message || t('The attendance could not be opened. Try again.'));
      day.retry();
    } finally {
      setOpening('');
    }
  }

  const all = day.data?.items ?? [];
  const totals = day.data?.totals;
  const todo = all.filter(needsAttendance).length;
  const needle = query.trim().toLowerCase();
  // Sections still needing attendance first; otherwise the server's order (class, then section).
  const items = all
    .filter((item) => !needle || item.section.displayName.toLowerCase().includes(needle) || (owner && item.section.branch?.name.toLowerCase().includes(needle)))
    .filter((item) => (show === 'todo' ? needsAttendance(item) : show === 'done' ? !needsAttendance(item) : true))
    .map((item, index) => ({ item, index, todo: needsAttendance(item) }))
    .sort((a, b) => Number(b.todo) - Number(a.todo) || a.index - b.index)
    .map((x) => x.item);

  return (
    <PageContainer>
      <PageHeader
        title={t('Student Attendance')}
        description={
          owner
            ? t('Each section’s attendance by day, taken by the branch Managers before and after the main break (or once a day).')
            : t('Take each section’s attendance before and after the main break (or once a day). Unmarked students are never counted absent.')
        }
        secondaryActions={
          <>
            <LinkButton to="/student-attendance/completion" variant="outline">{t('Completion')}</LinkButton>
            <LinkButton to="/student-excuses" variant="outline">{t('Excuses')}</LinkButton>
            <LinkButton to="/student-attendance/settings" variant="ghost" leftIcon={Settings}>{t('Settings')}</LinkButton>
          </>
        }
      />
      <Card as="section" aria-label={t('Day and filters')} className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-end gap-2">
            <Button variant="outline" iconOnly aria-label={t('Previous day')} onClick={() => shown && set('date', shiftDay(shown, -1))}>
              <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            </Button>
            <Input label={t('Day')} type="date" value={shown} onChange={(e) => set('date', e.target.value)} fieldClassName="w-44" />
            <Button variant="outline" iconOnly aria-label={t('Next day')} onClick={() => shown && set('date', shiftDay(shown, 1))}>
              <ChevronRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            </Button>
            {day.data && shown !== day.data.today && (
              <Button variant="ghost" onClick={() => set('date', '')}>
                {t('Today')}
              </Button>
            )}
          </div>
          {owner && (
            <Select
              label={t('Branch')}
              fieldClassName="w-full sm:w-56"
              options={[{ value: '', label: t('All branches') }, ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))]}
              value={branch}
              onChange={(e) => set('branch', e.target.value)}
            />
          )}
          <Input label={t('Find a class')} type="search" placeholder={t('e.g. Grade 5')} value={query} onChange={(e) => setQuery(e.target.value)} fieldClassName="w-full sm:w-52" />
          <Select label={t('Show')} options={SHOW.map((o) => (o.value === 'todo' && day.data ? { ...o, label: `${o.label} (${todo})` } : o))} value={show} onChange={(e) => set('show', e.target.value)} fieldClassName="w-full sm:w-52" />
        </div>
      </Card>
      {error && (
        <Alert variant="error" onDismiss={() => setError('')}>
          {error}
        </Alert>
      )}

      {day.status === 'error' && !day.data ? (
        <LoadFailure error={day.error} onRetry={day.retry} owner={owner} what={t('Attendance')} />
      ) : (
        <>
          {totals && totals.sessions > 0 && (
            <ul aria-label={t('The day in numbers')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard label={t('Sessions')} value={totals.sessions} icon={CalendarCheck} />
              <KpiCard label={t('Taken')} value={totals.taken} icon={ClipboardList} />
              <KpiCard label={t('Complete')} value={totals.complete} icon={CircleCheck} tone="success" />
              <KpiCard label={t('Missing (past due)')} value={totals.missing} icon={CircleAlert} tone={totals.missing ? 'warning' : 'info'} />
            </ul>
          )}
          <Card as="section" aria-label={shown ? t('Student attendance on {formatFullDay}', { formatFullDay: formatFullDay(shown) }) : t('Student attendance')} className="overflow-hidden">
            {!day.data && <p className="p-6 text-center text-fg-muted">{t('Loading…')}</p>}
            {day.data && !all.length && <EmptyState icon={UserCheck} title={t('No sections on this day')} description={t('Sections of the academic year covering this day appear here.')} compact />}
            {day.data && all.length > 0 && !items.length && <EmptyState icon={UserCheck} title={t('No classes match')} description={t('Change the search or the filter.')} compact />}
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li key={item.section.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-start">
                  <div className="min-w-0 md:w-48 md:shrink-0">
                    <p className="font-medium text-fg">{item.section.displayName}</p>
                    <p className="text-caption text-fg-muted">
                      {t('{n} students', { n: item.students })}
                      {owner && item.section.branch ? ` · ${item.section.branch.name}` : ''}
                    </p>
                    {item.extraDay && <p className="text-caption text-fg-muted">{t('Extra school day:')} {item.extraDay.name}</p>}
                  </div>
                  <div className="min-w-0 flex-1">
                    {!item.schoolDay && !item.halves.length ? (
                      <p className="text-body-sm text-fg-muted">{t('No school:')} {item.reasonText}</p>
                    ) : (
                      <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                        {item.halves.map((half) => (
                          <SessionChip key={half.half} item={item} half={half} opening={opening} onTake={take} />
                        ))}
                      </ul>
                    )}
                    {item.lessons?.length > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-body-sm text-fg-secondary">
                          {t('Lessons: {length} of {length3} taken', { length: item.lessons.filter((l) => l.session).length, length3: item.lessons.length })}
                        </summary>
                        <ul className="mt-2 flex flex-col gap-1">
                          {item.lessons.map((lesson) => {
                            const badge = sessionBadge(lesson);
                            return (
                              <li key={lesson.period} className="flex flex-wrap items-center gap-2 text-body-sm">
                                <span className="w-28 text-fg-muted tabular-nums">
                                  P{lesson.period} {lesson.start}–{lesson.end}
                                </span>
                                <span className="font-medium">{lesson.subject.name}</span>
                                <span className="text-fg-muted">{lesson.teacher?.name ?? t('Subject teacher')}</span>
                                <Badge variant={badge.variant}>{badge.label}</Badge>
                                {(lesson.session || lesson.canTake) && (
                                  <Button size="sm" variant="ghost" loading={opening === `${item.section.id}|p${lesson.period}`} onClick={() => take(item, lesson)}>
                                    {lesson.session ? (lesson.canTake ? t('Review') : t('View')) : t('Take')}
                                  </Button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </PageContainer>
  );
}
