import { useEffect, useId, useState } from 'react';
import { Alert, Button, Input, Modal, Select, Textarea } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { createSingleFlight } from '../../../lib/singleFlight.js';
import { loadAcademicYears } from '../../academic-years';
import { deleteStudent, enrollStudent, registerStudent, transferOut, undoTransferOut, updateEnrollment, updateStudent } from '../data/studentsApi.js';
import { cleanProfile, EMPTY_PROFILE, fullNameProblem, joinFullName, PROFILE_FIELDS, splitFullName, validateProfile } from '../utils/studentRules.js';
import { apiRequest } from '../../../lib/api.js';

import { t } from '../../../i18n/index.js';
const KNOWN = [
  'POSSIBLE_DUPLICATE',
  'ALREADY_ENROLLED',
  'YEAR_CLOSED',
  'SECTION_INACTIVE',
  'CLASS_INACTIVE',
  'WRONG_YEAR',
  'STUDENT_GRADUATED',
  'ENROLLMENT_ENDED',
  'INVALID_STATUS',
  'BRANCH_NOT_OPERATING',
];
const failure = (error, what) => (KNOWN.includes(error.code) || error.status === 0 ? error.message : error.status === 404 ? t('This {what} no longer exists, or is not part of your scope.', { what }) : t('The {what} could not be saved. Try again.', { what }));

/** Shared dialog state with one save at a time. */
function useSave(open) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [once] = useState(createSingleFlight);
  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);
  }, [open]);
  const run = (work, what, onFail) =>
    once(async () => {
      setError('');
      setSaving(true);
      try {
        await work();
      } catch (failed) {
        if (!onFail?.(failed)) setError(failure(failed, what));
      } finally {
        setSaving(false);
      }
    });
  return { error, setError, saving, run };
}

function Footer({ onClose, saving, formId, label, variant = 'primary', onClick }) {
  return (
    <>
      <Button variant="outline" onClick={onClose} disabled={saving}>
       {t('Cancel')}
      </Button>
      <Button type={formId ? 'submit' : 'button'} form={formId} variant={variant} loading={saving} onClick={onClick}>
        {label}
      </Button>
    </>
  );
}

/**
 * Register a student (mode "create"; an Owner chooses the branch) or edit a profile. No class or section
 * is chosen here: enrollment is separate. A possible duplicate (same name and date of birth) is shown
 * and can be confirmed explicitly.
 */
export function StudentFormModal({ role, mode, student, branches, open, onClose, onSaved }) {
  const formId = useId();
  const isCreate = mode === 'create';
  const owner = role === 'OWNER';
  const [values, setValues] = useState(EMPTY_PROFILE);
  // One Full name box; it fills first, middle and last name (splitFullName).
  const [fullName, setFullName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [errors, setErrors] = useState({});
  const [duplicate, setDuplicate] = useState(null);
  const save = useSave(open);

  useEffect(() => {
    if (!open) return;
    setValues(isCreate || !student ? EMPTY_PROFILE : Object.fromEntries(PROFILE_FIELDS.map((f) => [f, student[f] ?? ''])));
    setFullName(isCreate || !student ? '' : joinFullName(student));
    setBranchId('');
    setErrors({});
    setDuplicate(null);
  }, [open, isCreate, student]);

  const set = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    setErrors(({ [field]: _removed, ...rest }) => rest);
    setDuplicate(null);
  };

  const changeFullName = (event) => {
    const text = event.target.value;
    setFullName(text);
    setValues((current) => ({ ...current, ...splitFullName(text) }));
    setErrors(({ fullName: _removed, ...rest }) => rest);
    setDuplicate(null);
  };

  function submit(event, confirmDuplicate = false) {
    event?.preventDefault();
    const { firstName: _f, middleName: _m, lastName: _l, ...problems } = validateProfile(values);
    const nameProblem = fullNameProblem(fullName);
    if (nameProblem) problems.fullName = nameProblem;
    if (isCreate && owner && !branchId) problems.branchId = t('Choose a branch.');
    setErrors(problems);
    const first = ['fullName', ...PROFILE_FIELDS, 'branchId'].find((f) => problems[f]);
    if (first) return document.getElementById(`${formId}-${first}`)?.focus();
    const profile = cleanProfile(values);
    const body = isCreate
      ? { ...profile, ...(owner && { branchId }), ...(confirmDuplicate && { confirmDuplicate: true }) }
      : Object.fromEntries(Object.entries(profile).filter(([f, v]) => (v ?? '') !== ((f === 'gender' ? student.gender?.toUpperCase() : student[f]) ?? '')));
    if (!isCreate && !Object.keys(body).length) return onSaved(student);
    return save.run(
      async () => onSaved(isCreate ? await registerStudent(role, body) : await updateStudent(role, student.id, body)),
      'student',
      (failed) => {
        if (failed.code === 'POSSIBLE_DUPLICATE') {
          setDuplicate(failed.message);
          return true;
        }
        if (failed.details) {
          // The server checks the three name parts; they are shown on the Full name box.
          const { firstName, middleName, lastName, ...rest } = failed.details;
          const name = firstName ?? middleName ?? lastName;
          setErrors(name ? { ...rest, fullName: name } : rest);
        }
        return false;
      },
    );
  }

  const field = (name, props = {}) => ({ id: `${formId}-${name}`, value: values[name], onChange: set(name), error: errors[name], ...props });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={isCreate ? t('Register Student') : t('Edit Student')}
      description={isCreate ? t('A student is registered once. Enroll them in a section afterwards, for each academic year.') : t('Student ID {v1} cannot be changed.', { v1: student?.studentNumber ?? '' })}
      loading={save.saving}
      loadingLabel={t('Saving…')}
      error={save.error}
      footer={
        duplicate ? (
          <>
            <Button variant="outline" onClick={() => setDuplicate(null)} disabled={save.saving}>
             {t('Go back')}
            </Button>
            <Button variant="secondary" loading={save.saving} onClick={() => submit(null, true)}>
             {t('Register anyway')}
            </Button>
          </>
        ) : (
          <Footer onClose={onClose} saving={save.saving} formId={formId} label={isCreate ? t('Register Student') : t('Save Changes')} />
        )
      }
    >
      {duplicate && (
        <Alert variant="warning" title={t('This may be a duplicate')}>
          {duplicate}
        </Alert>
      )}
      <form id={formId} onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isCreate && owner && (
          <Select
            id={`${formId}-branchId`}
            label={t('Branch')}
            required
            options={[{ value: '', label: t('Choose a branch') }, ...(branches ?? []).map((b) => ({ value: b.id, label: b.name }))]}
            value={branchId}
            error={errors.branchId}
            onChange={(event) => setBranchId(event.target.value)}
            fieldClassName="sm:col-span-3"
          />
        )}
        <Input
          id={`${formId}-fullName`}
          label={t('Full name')}
          required
          autoComplete="off"
          value={fullName}
          onChange={changeFullName}
          error={errors.fullName}
          hint={t('First, middle and last name, e.g. Ayaan Mohamed Ali.')}
          fieldClassName="sm:col-span-3"
        />
        <Select
          label={t('Gender')}
          required
          options={[
            { value: '', label: t('Choose') },
            { value: 'male', label: t('Male') },
            { value: 'female', label: t('Female') },
          ]}
          {...field('gender', { value: values.gender?.toLowerCase() ?? '' })}
        />
        <Input label={t('Date of birth')} type="date" required {...field('dateOfBirth')} />
        <Input label={t('Phone')} type="tel" hint={t('Optional.')} {...field('phone')} />
        <Input label={t('Address')} autoComplete="off" hint={t('Optional.')} {...field('address')} fieldClassName="sm:col-span-3" />
        <Input label={t('Guardian name')} required autoComplete="off" {...field('guardianName')} />
        <Input label={t('Guardian phone')} type="tel" required placeholder="+252 61 2345678" {...field('guardianPhone')} />
        <Input label={t('Relationship')} autoComplete="off" placeholder={t('Mother')} hint={t('Optional.')} {...field('guardianRelationship')} />
        <Input label={t('Emergency contact')} autoComplete="off" hint={t('Optional.')} {...field('emergencyContactName')} fieldClassName="sm:col-span-2" />
        <Input label={t('Emergency phone')} type="tel" hint={t('Optional.')} {...field('emergencyContactPhone')} />
      </form>
    </Modal>
  );
}

/**
 * Enroll a student (Manager): choose the academic year, then the section directly ("Grade 7A"): the
 * class follows from the section. Only active sections of planned or current years in the branch.
 */
export function EnrollModal({ role, student, open, onClose, onDone }) {
  const formId = useId();
  const save = useSave(open);
  const years = useApiData(() => (open ? loadAcademicYears('MANAGER') : Promise.resolve(null)), `years|${open}`);
  const writable = (years.data?.items ?? []).filter((y) => y.status !== 'closed');
  const [yearId, setYearId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [problem, setProblem] = useState('');
  // The same name already in the class: usually the same child registered twice.
  const [duplicate, setDuplicate] = useState(null);
  const chosenYear = yearId || writable.find((y) => y.status === 'current')?.id || writable[0]?.id || '';
  const sections = useApiData(
    () =>
      open && chosenYear
        ? apiRequest(role === 'OWNER' ? '/owner/sections' : '/manager/sections', { query: { academicYear: chosenYear, status: 'active', branch: role === 'OWNER' ? student.branch.id : undefined } })
        : Promise.resolve(null),
    `sections|${open}|${chosenYear}`,
  );
  useEffect(() => {
    if (!open) return;
    setYearId('');
    setSectionId('');
    setProblem('');
    setDuplicate(null);
  }, [open]);
  const taken = new Set((student?.enrollments ?? []).map((e) => e.academicYear.id));

  const submit = (event, confirmDuplicate = false) => {
    event?.preventDefault();
    if (!sectionId) return setProblem(t('Choose a section.'));
    return save.run(async () => onDone(await enrollStudent(role, student.id, sectionId, confirmDuplicate)), 'enrollment', (failed) => {
      if (failed.code !== 'POSSIBLE_DUPLICATE') return false;
      setDuplicate(failed.message);
      return true;
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Enroll Student')}
      description={student && `${student.fullName} · ${student.studentNumber}`}
      loading={save.saving}
      loadingLabel={t('Enrolling…')}
      error={save.error}
      footer={
        duplicate ? (
          <>
            <Button variant="outline" onClick={() => setDuplicate(null)} disabled={save.saving}>
              {t('Go back')}
            </Button>
            <Button variant="secondary" loading={save.saving} onClick={() => submit(null, true)}>
              {t('Enroll anyway')}
            </Button>
          </>
        ) : (
          <Footer onClose={onClose} saving={save.saving} formId={formId} label={t('Enroll')} />
        )
      }
    >
      {duplicate && (
        <Alert variant="warning" title={t('This may be a duplicate')}>
          {duplicate}
        </Alert>
      )}
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Select
          label={t('Academic year')}
          options={writable.length ? writable.map((y) => ({ value: y.id, label: `${y.name}${y.status === 'current' ? ' (current)' : ' (planned)'}${taken.has(y.id) ? ' — already enrolled' : ''}` })) : [{ value: '', label: t('No planned or current year') }]}
          value={chosenYear}
          onChange={(event) => {
            setYearId(event.target.value);
            setSectionId('');
          }}
        />
        <Select
          label={t('Section')}
          required
          options={[{ value: '', label: sections.data?.items?.length ? t('Choose a section') : t('No active sections in this year') }, ...(sections.data?.items ?? []).map((s) => ({ value: s.id, label: `${s.displayName}${s.capacity ? ` (${s.students}/${s.capacity})` : ''}` }))]}
          value={sectionId}
          error={problem}
          hint={t('The class follows from the section.')}
          onChange={(event) => {
            setSectionId(event.target.value);
            setProblem('');
            setDuplicate(null);
          }}
        />
      </form>
    </Modal>
  );
}

/** Change an active enrollment: its section (same academic year and branch) and its year-end result. */
export function EnrollmentModal({ role, enrollment, open, onClose, onDone }) {
  const formId = useId();
  const save = useSave(open);
  const [sectionId, setSectionId] = useState('');
  const [result, setResult] = useState('');
  const sections = useApiData(
    () =>
      open && enrollment
        ? apiRequest(role === 'OWNER' ? '/owner/sections' : '/manager/sections', { query: { academicYear: enrollment.academicYear.id, status: 'active', branch: role === 'OWNER' ? enrollment.branch.id : undefined } })
        : Promise.resolve(null),
    `enrollment-sections|${open}|${enrollment?.id}`,
  );
  useEffect(() => {
    if (!open || !enrollment) return;
    setSectionId(enrollment.section.id);
    setResult(enrollment.result ?? '');
  }, [open, enrollment]);
  const closed = enrollment?.academicYear.status === 'closed';

  const submit = (event) => {
    event.preventDefault();
    const body = {};
    if (sectionId !== enrollment.section.id) body.sectionId = sectionId;
    if ((result || null) !== (enrollment.result ?? null)) body.result = result ? result.toUpperCase() : null;
    if (!Object.keys(body).length) return onDone(enrollment);
    return save.run(async () => onDone(await updateEnrollment(role, enrollment.id, body)), 'enrollment');
  };
  const options = (sections.data?.items ?? []).map((s) => ({ value: s.id, label: s.displayName }));
  if (enrollment && !options.some((o) => o.value === enrollment.section.id)) options.unshift({ value: enrollment.section.id, label: enrollment.section.displayName });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Update Enrollment')}
      description={enrollment && `${enrollment.academicYear.name} · ${enrollment.section.displayName}`}
      loading={save.saving}
      loadingLabel={t('Saving…')}
      error={save.error}
      footer={<Footer onClose={onClose} saving={save.saving} formId={formId} label={t('Save Changes')} />}
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Select
          label={t('Section')}
          options={options}
          value={sectionId}
          disabled={closed}
          hint={closed ? t('The year is closed: the section stays as it is.') : t('A correction within the same academic year.')}
          onChange={(event) => setSectionId(event.target.value)}
        />
        <Select
          label={t('Year-end result')}
          options={[
            { value: '', label: t('Not recorded') },
            { value: 'passed', label: t('Passed') },
            { value: 'failed', label: t('Failed') },
          ]}
          value={result}
          hint={t('Promotion recommends: passed → next class, failed → repeat, not recorded → review.')}
          onChange={(event) => setResult(event.target.value)}
        />
      </form>
    </Modal>
  );
}

/** Transfer a student out (Manager): the active enrollment ends; everything is kept. */
export function TransferOutModal({ role, student, open, onClose, onDone }) {
  const formId = useId();
  const save = useSave(open);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!open) return;
    setReason('');
    setProblem('');
  }, [open]);
  const submit = (event) => {
    event.preventDefault();
    if (reason.trim().length < 3) return setProblem(t('Give a reason (at least 3 characters).'));
    return save.run(async () => onDone(await transferOut(role, student.id, reason.trim())), 'student');
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Transfer Student Out')}
      description={student && `${student.fullName} · ${student.studentNumber}`}
      loading={save.saving}
      loadingLabel={t('Transferring…')}
      error={save.error}
      footer={<Footer onClose={onClose} saving={save.saving} formId={formId} label={t('Transfer Out')} variant="danger" />}
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-small text-warning-fg">
         {t('The student leaves the school: their current enrollment ends as transferred out and they leave promotion lists. Their profile and history are kept.')}
        </p>
        <Textarea label={t('Reason')} required rows={3} value={reason} error={problem} onChange={(event) => setReason(event.target.value)} />
      </form>
    </Modal>
  );
}

/** A short form with a reason (at least 3 characters), shared by Undo Transfer Out and Delete Registration. */
function ReasonModal({ student, open, onClose, title, intro, label, loadingLabel, variant, run }) {
  const formId = useId();
  const save = useSave(open);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!open) return;
    setReason('');
    setProblem('');
  }, [open]);
  const submit = (event) => {
    event.preventDefault();
    if (reason.trim().length < 3) return setProblem(t('Give a reason (at least 3 characters).'));
    return save.run(() => run(reason.trim()), 'student');
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={student && `${student.fullName} · ${student.studentNumber}`}
      loading={save.saving}
      loadingLabel={loadingLabel}
      error={save.error}
      footer={<Footer onClose={onClose} saving={save.saving} formId={formId} label={label} variant={variant} />}
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {intro}
        <Textarea label={t('Reason')} required rows={3} value={reason} error={problem} onChange={(event) => setReason(event.target.value)} />
      </form>
    </Modal>
  );
}

/** Undo a transfer out made by mistake (School Owner or Manager). */
export function UndoTransferOutModal({ role, student, open, onClose, onDone }) {
  return (
    <ReasonModal
      student={student}
      open={open}
      onClose={onClose}
      title={t('Undo Transfer Out')}
      label={t('Undo Transfer Out')}
      loadingLabel={t('Saving…')}
      run={async (reason) => onDone(await undoTransferOut(role, student.id, reason))}
      intro={
        <p className="rounded-md border border-info/30 bg-info-soft px-4 py-3 text-small text-info-fg">
          {t('The student comes back to the same class and section, and the fees the transfer out cancelled are charged again. This is not possible once that academic year is closed.')}
        </p>
      }
    />
  );
}

/** Delete a registration made by mistake (School Owner or Manager); refused once anything is recorded for the student. */
export function DeleteStudentModal({ role, student, open, onClose, onDone }) {
  return (
    <ReasonModal
      student={student}
      open={open}
      onClose={onClose}
      title={t('Delete Registration')}
      label={t('Delete Registration')}
      loadingLabel={t('Deleting…')}
      variant="danger"
      run={async (reason) => {
        await deleteStudent(role, student.id, reason);
        onDone();
      }}
      intro={
        <p className="rounded-md border border-error/30 bg-error-soft px-4 py-3 text-small text-error-fg">
          {t('Only for a student registered by mistake. The student, their enrollment and fees nobody has paid or changed are removed for good; the audit log keeps who deleted them and why. A student with attendance, examination, promotion or fee records cannot be deleted: transfer them out instead.')}
        </p>
      }
    />
  );
}
