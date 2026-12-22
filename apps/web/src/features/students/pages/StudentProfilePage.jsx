import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { History } from 'lucide-react';
import { PageContainer, PageHeader } from '../../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Card,
  ErrorState,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeaderCell,
  TableRow,
  Tabs,
} from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { formatDate } from '../../../lib/format.js';
import { useSession } from '../../auth';
import { DeleteStudentModal, EnrollModal, EnrollmentModal, StudentFormModal, TransferOutModal, UndoTransferOutModal } from '../components/StudentModals.jsx';
import { enrollmentYears, StudentAttendanceTab, StudentExamsTab, StudentFeesTab } from '../components/StudentRecordTabs.jsx';
import { loadStudent } from '../data/studentsApi.js';
import { DECISION, ENROLLMENT_STATUS, ENTRY, RESULT, STUDENT_STATUS } from '../utils/studentRules.js';

import { t } from '../../../i18n/index.js';
function Detail({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="text-body break-words text-fg">{children || <span className="text-fg-muted">{t('Not provided')}</span>}</dd>
    </div>
  );
}

/**
 * One student: the permanent profile, the enrollment history (one row per academic year, with how the
 * student arrived and what was decided at the end), and — for the branch's Manager — enroll, update the
 * current enrollment (section or year-end result) and transfer out. Owners view and edit profiles. Both can undo a transfer out and delete a registration made by mistake.
 * Tabs (?tab=) add the student's attendance, examination results and fees, read from those modules.
 */
const TABS = ['profile', 'attendance', 'exams', 'fees'];
export default function StudentProfilePage() {
  const { studentId } = useParams();
  const { user } = useSession();
  const role = user.role === 'OWNER' ? 'OWNER' : 'MANAGER';
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'profile';
  const setTab = (value) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value === 'profile') next.delete('tab');
        else next.set('tab', value);
        return next;
      },
      { replace: true },
    );
  const { status, data: student, error, retry } = useApiData(() => loadStudent(role, studentId), `${studentId}|${version}`);
  const done = (message) => (result) => {
    setDialog(null);
    setNotice(message(result));
    setVersion((n) => n + 1);
  };

  if (status === 'error') {
    const missing = error?.status === 404;
    return (
      <PageContainer>
        <PageHeader title={t('Student')} breadcrumbs={[{ label: t('Students'), to: '/students' }, { label: t('Student') }]} />
        <Card>
          <ErrorState
            title={missing ? t('Student not found') : t('The student could not be loaded')}
            description={missing ? t('This student does not exist or is not part of your scope.') : t('Check your connection and try again.')}
            onRetry={missing ? undefined : retry}
          />
        </Card>
      </PageContainer>
    );
  }
  if (!student) {
    return (
      <PageContainer>
        <Skeleton className="h-40" />
        <Skeleton className="h-64" />
      </PageContainer>
    );
  }

  const active = student.enrollments.find((e) => e.status === 'active');
  const canEnroll = student.status !== 'graduated';
  const canTransfer = ['enrolled', 'pending_enrollment'].includes(student.status);
  // Corrections of mistakes (School Owner or Manager): undo a transfer out; delete a registration (the server refuses once anything is recorded).
  const canUndoTransfer = student.status === 'transferred_out';
  const canDelete = student.status !== 'graduated';
  const statusInfo = STUDENT_STATUS[student.status];

  return (
    <PageContainer>
      <PageHeader
        title={student.fullName}
        breadcrumbs={[{ label: t('Students'), to: '/students' }, { label: student.fullName }]}
        description={t('Student ID {studentNumber} · {v2} · registered {formatDate}', { studentNumber: student.studentNumber, v2: student.branch?.name ?? '', formatDate: formatDate(student.registeredAt) })}
        secondaryActions={
          <>
            <Button variant="outline" onClick={() => setDialog({ type: 'edit' })}>
             {t('Edit Profile')}
            </Button>
            {canUndoTransfer && (
              <Button variant="outline" onClick={() => setDialog({ type: 'undo-transfer' })}>
                {t('Undo Transfer Out')}
              </Button>
            )}
            {canTransfer && (
              <Button variant="ghost" onClick={() => setDialog({ type: 'transfer' })}>
               {t('Transfer Out')}
              </Button>
            )}
            {canDelete && (
              <Button variant="ghost" className="text-error-fg" onClick={() => setDialog({ type: 'delete' })}>
                {t('Delete Registration')}
              </Button>
            )}
          </>
        }
        primaryAction={canEnroll && <Button onClick={() => setDialog({ type: 'enroll' })}>{t('Enroll')}</Button>}
      />

      {notice && (
        <Alert variant="success" onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}
      {student.statusReason && (
        <Alert variant="info" title={statusInfo?.label}>
          {student.statusReason}
        </Alert>
      )}

      <Tabs
        id="student-tabs"
        label={t('Student record')}
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'profile', label: t('Profile') },
          { value: 'attendance', label: t('Attendance') },
          { value: 'exams', label: t('Exams') },
          { value: 'fees', label: t('Fees') },
        ]}
      />
      {tab === 'attendance' && <StudentAttendanceTab role={role} studentId={student.id} />}
      {tab === 'exams' && <StudentExamsTab role={role} studentId={student.id} years={enrollmentYears(student)} />}
      {tab === 'fees' && <StudentFeesTab role={role} studentId={student.id} years={enrollmentYears(student)} />}

      {tab === 'profile' && (
      <>
      <Card as="section" aria-labelledby="student-profile" className="p-6">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <h2 id="student-profile" className="text-card-title text-fg">
           {t('Profile')}
          </h2>
          <Badge variant={statusInfo?.variant ?? 'neutral'}>{statusInfo?.label ?? student.status}</Badge>
          {active && <Badge variant="accent">{`${active.section.displayName} · ${active.academicYear.name}`}</Badge>}
        </div>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <Detail label={t('Gender')}>{student.gender === 'male' ? t('Male') : t('Female')}</Detail>
          <Detail label={t('Date of birth')}>{student.dateOfBirth}</Detail>
          <Detail label={t('Phone')}>{student.phone}</Detail>
          <Detail label={t('Address')}>{student.address}</Detail>
          <Detail label={t('Guardian')}>{`${student.guardianName}${student.guardianRelationship ? ` (${student.guardianRelationship})` : ''}`}</Detail>
          <Detail label={t('Guardian phone')}>{student.guardianPhone}</Detail>
          <Detail label={t('Emergency contact')}>{[student.emergencyContactName, student.emergencyContactPhone].filter(Boolean).join(' · ')}</Detail>
        </dl>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-6 pt-5">
          <h2 className="text-card-title text-fg">{t('Enrollment history')}</h2>
        </div>
        <div role="region" aria-label={t('Enrollment history')} tabIndex={0} className="relative overflow-x-auto focus-visible:outline-offset-[-2px]">
          <Table caption={t('Enrollment history, oldest academic year first')}>
            <TableHead>
              <TableRow interactive={false}>
                <TableHeaderCell>{t('Academic year')}</TableHeaderCell>
                <TableHeaderCell>{t('Class')}</TableHeaderCell>
                <TableHeaderCell>{t('Section')}</TableHeaderCell>
                <TableHeaderCell>{t('Entry')}</TableHeaderCell>
                <TableHeaderCell>{t('Result')}</TableHeaderCell>
                <TableHeaderCell>{t('Status')}</TableHeaderCell>
                <TableHeaderCell>{t('Year-end decision')}</TableHeaderCell>
                <TableHeaderCell align="right">{t('Actions')}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {student.enrollments.length === 0 && (
                <TableEmpty
                  columns={8}
                  icon={History}
                  title={t('Not enrolled yet')}
                  description={canEnroll ? t('Enroll the student in a section of a planned or current academic year.') : t('The branch’s Manager enrolls students.')}
                />
              )}
              {student.enrollments.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap">{e.academicYear.name}</TableCell>
                  <TableCell className="whitespace-nowrap">{e.class.name}</TableCell>
                  <TableCell className="font-medium whitespace-nowrap">{e.section.displayName}</TableCell>
                  <TableCell className="whitespace-nowrap text-fg-secondary">{ENTRY[e.entry]}</TableCell>
                  <TableCell className="text-fg-secondary">{RESULT[e.result] ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant={ENROLLMENT_STATUS[e.status]?.variant ?? 'neutral'}>{ENROLLMENT_STATUS[e.status]?.label ?? e.status}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-fg-secondary">
                    {e.decision ? `${DECISION[e.decision.decision.toUpperCase()]?.label ?? e.decision.decision}${e.decision.status === 'excluded' ? ' (excluded)' : ` → ${e.decision.toYear}`}` : '—'}
                  </TableCell>
                  <TableCell align="right">
                    {e.status === 'active' && (
                      <Button size="sm" variant="outline" onClick={() => setDialog({ type: 'enrollment', enrollment: e })}>
                        {t('Update')}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
      </>
      )}

      <UndoTransferOutModal
        role={role}
        student={student}
        open={dialog?.type === 'undo-transfer'}
        onClose={() => setDialog(null)}
        onDone={done((s) => t('{name} is back. The transfer out was undone.', { name: s.fullName }))}
      />
      <DeleteStudentModal
        role={role}
        student={student}
        open={dialog?.type === 'delete'}
        onClose={() => setDialog(null)}
        onDone={() => navigate('/students', { state: { notice: t('The registration of {name} was deleted.', { name: student.fullName }) } })}
      />
      <EnrollmentModal role={role} enrollment={dialog?.enrollment} open={dialog?.type === 'enrollment'} onClose={() => setDialog(null)} onDone={done(() => 'The enrollment was updated.')} />
      <StudentFormModal role={role} mode="edit" student={student} open={dialog?.type === 'edit'} onClose={() => setDialog(null)} onSaved={done((s) => `${s.fullName} was saved.`)} />
      <EnrollModal role={role} student={student} open={dialog?.type === 'enroll'} onClose={() => setDialog(null)} onDone={done((e) => `Enrolled in ${e.section.displayName} for ${e.academicYear.name}.`)} />
      <TransferOutModal role={role} student={student} open={dialog?.type === 'transfer'} onClose={() => setDialog(null)} onDone={done((s) => `${s.fullName} was transferred out.`)} />
    </PageContainer>
  );
}
