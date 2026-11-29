import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CalendarClock, DoorOpen, Grid3x3, Sparkles, UserCheck, Users } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingState,
  Select,
  TabPanel,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Tabs,
} from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { loadOwnerBranches } from '../../classes/data/classesApi.js';
import { ExamPage, ExamStateBadge, useExamRole } from '../components/ExamGate.jsx';
import { DownloadButton } from '../components/DownloadButton.jsx';
import { ExamAttendancePanel } from '../components/ExamAttendancePanel.jsx';
import { InvigilatorMatrixPanel } from '../components/InvigilatorMatrixPanel.jsx';
import { RoomAllocationPanel } from '../components/RoomAllocationPanel.jsx';
import { TimetableSessionsPanel, TimetableSkeleton } from '../components/TimetableSessionsPanel.jsx';
import { GenerateModal, InvigilatorModal, MoveModal } from '../components/TimetableModals.jsx';
import { clearTimetable, downloadExamDocument, loadExaminations, loadTimetable, loadTimetableOptions, publishTimetable } from '../data/examApi.js';
import { UNPLACED_REASONS } from '../utils/examRules.js';

import { t as tr } from '../../../i18n/index.js';
const TABS = [
  { value: 'timetable', label: tr('Timetable') },
  { value: 'rooms', label: tr('Room Allocation') },
  { value: 'invigilators', label: tr('Invigilators') },
  { value: 'students', label: tr('Students & Attendance') },
];
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

/** Examinations → Timetable & Allocation: a branch's sessions, rooms, invigilators and seats for one examination. */
export default function ExamTimetablePage() {
  const role = useExamRole();
  const owner = role === 'OWNER';
  const tabsId = useId();
  const [params, setParams] = useSearchParams();
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(null);
  const [seatSession, setSeatSession] = useState('');

  const exams = useApiData(() => loadExaminations(role, {}), `tt-exams|${role}`);
  const choices = (exams.data?.items ?? []).filter((e) => e.state !== 'cancelled');
  const examId = params.get('exam') || choices.find((e) => e.state === 'active')?.id || choices.find((e) => e.state === 'planned')?.id || choices[0]?.id || '';
  const chosenExam = choices.find((e) => e.id === examId);
  const branchParam = params.get('branch') || '';
  // The open tab is in the address (?tab=rooms | invigilators | students), so each view can be linked to.
  const tab = TABS.some((x) => x.value === params.get('tab')) ? params.get('tab') : 'timetable';
  const set = (key, value) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'exam') next.delete('branch');
    if (key === 'tab' && value === 'timetable') next.delete('tab');
    return next;
  }, { replace: true });

  // The Owner picks the branch of a school-wide examination (the first active branch until chosen).
  const needsBranch = owner && chosenExam?.level === 'school';
  const ownerBranches = useApiData(() => (owner ? loadOwnerBranches() : Promise.resolve([])), `branches|${role}`);
  const activeBranches = (ownerBranches.data ?? []).filter((x) => x.status === 'active');
  const branch = needsBranch ? branchParam || activeBranches[0]?.id || '' : '';
  const ready = Boolean(examId) && (!needsBranch || Boolean(branch));
  const data = useApiData(() => (ready ? loadTimetable(role, examId, branch || undefined) : Promise.resolve(null)), `tt|${role}|${examId}|${branch}|${ready}|${version}`);
  const t = data.data;
  const branchId = t?.branch.id;
  const options = useApiData(() => (t && (t.actions.generate || t.actions.edit) ? loadTimetableOptions(role, examId, needsBranch ? branchId : undefined) : Promise.resolve(null)), `tt-options|${examId}|${branchId}|${version}`);
  const done = (message) => (r) => {
    setDialog(null);
    setNotice(message ? { message, report: r?.report } : null);
    setVersion((n) => n + 1);
  };
  const b = needsBranch ? branchId : undefined;

  const primary = t?.actions.generate && (
    <Button leftIcon={Sparkles} onClick={() => setDialog({ type: 'generate' })} unavailableReason={!options.data ? 'Loading…' : undefined}>
      {t.timetable ? tr('Generate Again') : tr('Generate Timetable')}
    </Button>
  );

  return (
    <ExamPage title={tr('Timetable & Allocation')} description={tr('Sessions, rooms, invigilators and seats of an examination, branch by branch.')} primaryAction={primary}>
      {() => (
        <>
          <Card as="section" aria-label={tr('Choose the examination')} className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <Select
              label={tr('Examination')}
              placeholder={choices.length ? undefined : tr('No examinations yet')}
              options={choices.map((e) => ({ value: e.id, label: tr('{name} ({startDate} to {endDate})', { name: e.name, startDate: e.startDate, endDate: e.endDate }) }))}
              value={examId}
              onChange={(e) => set('exam', e.target.value)}
              disabled={!choices.length}
            />
            {needsBranch && (
              <Select label={tr('Branch')} options={activeBranches.map((x) => ({ value: x.id, label: x.name }))} value={branch} onChange={(e) => set('branch', e.target.value)} disabled={!activeBranches.length} />
            )}
            {t && (
              <div className="flex flex-col justify-end gap-1 text-small text-fg-secondary">
                <span className="flex items-center gap-2">
                  <ExamStateBadge state={t.examination.state} />
                  {t.timetable ? (t.timetable.publishedAt ? <Badge variant="success">{tr('Published')}</Badge> : <Badge variant="warning">{tr('Not published')}</Badge>) : <Badge variant="neutral">{tr('No timetable')}</Badge>}
                </span>
                {t.timetable && <span>{tr('Generated')} {when(t.timetable.generatedAt)}{t.timetable.generatedBy ? tr(' by {generatedBy}', { generatedBy: t.timetable.generatedBy }) : ''}</span>}
              </div>
            )}
          </Card>

          {notice && (
            <Alert variant={notice.report && (notice.report.unplaced.length || notice.report.unseated || notice.report.shortfall) ? 'warning' : 'success'} onDismiss={() => setNotice(null)} title={notice.message}>
              {notice.report && (
                <ul className="list-disc ps-5">
                  {notice.report.unplaced.length > 0 && <li>{notice.report.unplaced.length} {tr('paper')}{notice.report.unplaced.length === 1 ? '' : 's'} {tr('could not be timetabled (see below).')}</li>}
                  {notice.report.unseated > 0 && <li>{notice.report.unseated} {tr('seat')}{notice.report.unseated === 1 ? '' : 's'} {tr('missing: rooms were taken by another examination at the same time.')}</li>}
                  {notice.report.shortfall > 0 && <li>{notice.report.shortfall} {tr('invigilator')}{notice.report.shortfall === 1 ? '' : 's'} {tr('missing: not enough staff free. Add them by hand or include more staff.')}</li>}
                  {!notice.report.unplaced.length && !notice.report.unseated && !notice.report.shortfall && <li>{tr('Every paper is timetabled, every student seated and every room staffed.')}</li>}
                </ul>
              )}
            </Alert>
          )}

          {!examId && exams.data ? (
            <Card className="p-2">
              <EmptyState icon={Grid3x3} title={tr('No examinations yet')} description={tr('Create an examination first; its timetable is prepared here, branch by branch.')} />
            </Card>
          ) : data.status === 'error' && !data.data ? (
            <ErrorState title={tr('The timetable could not be loaded')} description={tr('Check your connection and try again.')} onRetry={data.retry} />
          ) : needsBranch && ownerBranches.data && !activeBranches.length ? (
            <Card className="p-2">
              <EmptyState icon={Grid3x3} title={tr('No active branches')} description={tr('A timetable is prepared for a branch.')} />
            </Card>
          ) : !t ? (
            tab === 'timetable' ? <TimetableSkeleton /> : <LoadingState label={tr('Loading the timetable…')} />
          ) : (
            <>
              {t.timetable?.changedSincePublish && <Alert variant="warning" title={tr('Changed since it was published')}>{tr('Publish it again so the invigilators see their current duties.')}</Alert>}
              {t.unscheduled.length > 0 && (
                <Alert variant={t.timetable ? 'warning' : 'info'} title={t.timetable ? tr('Papers not in the timetable') : tr('Papers to timetable')}>
                  {t.unscheduled.map((u) => `${u.class.name} ${u.subject.name}${u.students ? '' : ' (no students here)'}`).join(', ')}
                  {notice?.report?.unplaced?.length > 0 && (
                    <span className="mt-1 block">
                      {notice.report.unplaced.map((u) => UNPLACED_REASONS[u.reason]).filter((x, i, a) => a.indexOf(x) === i).join('; ')}.
                    </span>
                  )}
                </Alert>
              )}
              <ul className="grid grid-cols-2 gap-4 xl:grid-cols-4" aria-label={tr('Timetable in numbers')}>
                <li><KpiCard label={tr('Sessions')} value={t.summary.sessions} icon={CalendarClock} note={tr('{days} day{v2}', { days: t.summary.days, v2: t.summary.days === 1 ? '' : 's' })} /></li>
                <li><KpiCard label={tr('Papers timetabled')} value={`${t.summary.timetabled}/${t.summary.papers}`} icon={Grid3x3} tone={t.summary.timetabled < t.summary.papers ? 'warning' : 'success'} /></li>
                <li><KpiCard label={tr('Students')} value={t.summary.students} icon={Users} note={t.branch.name} /></li>
                <li><KpiCard label={tr('Invigilations')} value={t.summary.invigilations} icon={UserCheck} tone={t.summary.roomsWithoutEnoughInvigilators ? 'error' : 'success'} note={t.summary.roomsWithoutEnoughInvigilators ? tr('{roomsWithoutEnoughInvigilators} rooms short', { roomsWithoutEnoughInvigilators: t.summary.roomsWithoutEnoughInvigilators }) : tr('Every room staffed')} /></li>
              </ul>
              {t.timetable && (
                <div className="flex flex-wrap justify-end gap-2">
                  <DownloadButton load={() => downloadExamDocument(role, examId, 'timetable', { branch: b })} onError={(message) => setNotice({ message })}>{tr('Timetable PDF')}</DownloadButton>
                  <DownloadButton load={() => downloadExamDocument(role, examId, 'duties', { branch: b })} onError={(message) => setNotice({ message })}>{tr('Duties PDF')}</DownloadButton>
                  {t.actions.clear && <Button size="sm" variant="ghost" onClick={() => setDialog({ type: 'clear' })}>{tr('Clear Timetable')}</Button>}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!t.actions.edit}
                    onClick={() => setDialog({ type: 'publish' })}
                    unavailableReason={!t.actions.publish ? (t.examination.state === 'draft' ? 'Schedule the examination first.' : 'Every paper must be timetabled and every room staffed.') : undefined}
                  >
                    {t.timetable.publishedAt ? tr('Publish Again') : tr('Publish to Invigilators')}
                  </Button>
                </div>
              )}

              {!t.timetable ? (
                <Card className="p-2">
                  <EmptyState
                    icon={Sparkles}
                    title={tr('No timetable for {name} yet', { name: t.branch.name })}
                    description={t.actions.generate ? tr('Generate it: papers are placed in sessions, students seated in rooms in proportion and invigilators given to every room. You can adjust it afterwards.') : tr('This examination has started or is closed: its timetable can no longer be generated.')}
                  />
                </Card>
              ) : (
                <Card className="overflow-hidden">
                  <div className="border-b border-border px-4 pt-3">
                    <Tabs id={tabsId} label={tr('Timetable sections')} tabs={TABS} value={tab} onChange={(v) => set('tab', v)} />
                  </div>
                  <TabPanel tabsId={tabsId} value={tab}>
                    {tab === 'timetable' && (
                      <TimetableSessionsPanel
                        role={role}
                        examId={examId}
                        branch={b}
                        timetable={t}
                        onAdd={() => setDialog({ type: 'add' })}
                        onEdit={(s) => setDialog({ type: 'move', session: s })}
                        onOpenTab={(next, sessionId) => {
                          if (sessionId) setSeatSession(sessionId);
                          set('tab', next);
                        }}
                        onNotice={(message) => setNotice({ message })}
                      />
                    )}

                    {tab === 'rooms' && (
                      <RoomAllocationPanel role={role} examId={examId} branch={b} sessions={t.sessions} today={t.today} version={version} onNotice={(message) => setNotice({ message })} />
                    )}

                    {tab === 'invigilators' && (
                      <InvigilatorMatrixPanel
                        role={role}
                        examId={examId}
                        branch={b}
                        version={version}
                        onNotice={(message) => setNotice({ message })}
                        editor={
                        <div role="region" aria-label={tr('Invigilation duties')} tabIndex={0} className="overflow-x-auto">
                          <Table caption={tr('Invigilators of each room and session')}>
                            <TableHead>
                              <TableRow interactive={false}>
                                <TableHeaderCell>{tr('Session')}</TableHeaderCell>
                                <TableHeaderCell>{tr('Room')}</TableHeaderCell>
                                <TableHeaderCell>{tr('Invigilators')}</TableHeaderCell>
                                <TableHeaderCell align="right">{tr('Needed')}</TableHeaderCell>
                                <TableHeaderCell align="right">{t.actions.edit ? tr('Actions') : ''}</TableHeaderCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {t.sessions.flatMap((s) =>
                                s.rooms.map((r) => (
                                  <TableRow key={`${s.id}-${r.room.id}`}>
                                    <TableCell className="tabular-nums whitespace-nowrap">{s.date} {s.start}–{s.end}</TableCell>
                                    <TableCell className="font-medium">{r.room.name}</TableCell>
                                    <TableCell>{r.invigilators.map((x) => x.name).join(', ') || <span className="text-error-fg">{tr('None')}</span>}</TableCell>
                                    <TableCell align="right" className={r.invigilators.length < r.need ? 'text-error-fg' : undefined}>{r.invigilators.length}/{r.need}</TableCell>
                                    <TableCell align="right">
                                      {t.actions.edit && !s.past && (
                                        <Button size="sm" variant="outline" onClick={() => setDialog({ type: 'invigilators', session: s, room: r })} unavailableReason={!options.data ? 'Loading…' : undefined}>
                                         {tr('Change')}
                                        </Button>
                                      )}
                                    </TableCell>
                                  </TableRow>
                                )),
                              )}
                            </TableBody>
                          </Table>
                        </div>
                        }
                      />
                    )}

                    {tab === 'students' && (
                      <div className="flex flex-col gap-4 p-4">
                        {seatSession && (
                          <div className="flex flex-wrap gap-2">
                            <DownloadButton load={() => downloadExamDocument(role, examId, 'seating', { session: seatSession })} onError={(message) => setNotice({ message })}>{tr('Seating Lists PDF')}</DownloadButton>
                            <DownloadButton load={() => downloadExamDocument(role, examId, 'register', { session: seatSession })} onError={(message) => setNotice({ message })}>{tr('Attendance Registers PDF')}</DownloadButton>
                          </div>
                        )}
                        <Select
                          label={tr('Session')}
                          placeholder={tr('Choose a session')}
                          options={t.sessions.map((s) => ({ value: s.id, label: `${s.date} ${s.start}–${s.end} · ${s.papers.map((p) => p.subject.name).filter((x, j, a) => a.indexOf(x) === j).join(', ')}` }))}
                          value={seatSession}
                          onChange={(e) => setSeatSession(e.target.value)}
                          fieldClassName="sm:w-1/2"
                        />
                        {!seatSession ? (
                          <EmptyState icon={DoorOpen} title={tr('Choose a session')} description={tr('Every student’s room and seat in that session, and their attendance from its day on.')} />
                        ) : (
                          <ExamAttendancePanel role={role} examId={examId} sessionId={seatSession} onNotice={(message) => setNotice({ message })} />
                        )}
                      </div>
                    )}
                  </TabPanel>
                </Card>
              )}

              <GenerateModal
                role={role}
                examId={examId}
                branchId={b}
                options={options.data}
                regenerate={Boolean(t.timetable)}
                open={dialog?.type === 'generate'}
                onClose={() => setDialog(null)}
                onDone={done('Timetable generated.')}
              />
              <MoveModal role={role} examId={examId} branchId={b} timetable={t} session={dialog?.session} open={dialog?.type === 'move'} onClose={() => setDialog(null)} onDone={done('Paper moved.')} />
              <MoveModal role={role} examId={examId} branchId={b} timetable={t} adding open={dialog?.type === 'add'} onClose={() => setDialog(null)} onDone={done('Session added.')} />
              <InvigilatorModal
                role={role}
                examId={examId}
                branchId={b}
                session={dialog?.session}
                room={dialog?.room}
                staff={options.data?.staff}
                busyIds={dialog?.session ? new Set(dialog.session.rooms.filter((r) => r.room.id !== dialog.room?.room.id).flatMap((r) => r.invigilators.map((i) => i.id))) : null}
                open={dialog?.type === 'invigilators'}
                onClose={() => setDialog(null)}
                onDone={done('Invigilators saved.')}
              />
              <ConfirmModal
                open={dialog?.type === 'publish'}
                onClose={() => setDialog(null)}
                title={tr('Publish the {name} Timetable', { name: t.branch.name })}
                description={tr('Invigilators are told their duties (when your settings say so). Later changes are shown as not published until you publish again.')}
                confirmLabel={tr('Publish')}
                variant="primary"
                run={() => publishTimetable(role, examId, b)}
                onDone={done('Timetable published.')}
              />
              <ConfirmModal
                open={dialog?.type === 'clear'}
                onClose={() => setDialog(null)}
                title={tr('Clear the {name} Timetable', { name: t.branch.name })}
                description={tr('Its sessions, seats and invigilators are removed. The examination and its papers stay.')}
                confirmLabel={tr('Clear Timetable')}
                run={() => clearTimetable(role, examId, b)}
                onDone={done('Timetable cleared.')}
              />
            </>
          )}
        </>
      )}
    </ExamPage>
  );
}
