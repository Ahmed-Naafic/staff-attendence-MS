import { useEffect, useId, useState } from 'react';
import { Button, Input, Modal, Select } from '../../../components/ui';
import { createSingleFlight } from '../../../lib/singleFlight.js';
import { PASSWORD_MIN, passwordProblem } from '../../auth/passwordRules.js';
import { createStaff, createStaffInBranch, updateStaff } from '../data/staffApi.js';
import { cleanStaffValues, JOB_TITLES, jobTitleFields, jobTitleFrom, OTHER_JOB_TITLE, validateStaff } from '../utils/staffRules.js';

import { t as tr } from '../../../i18n/index.js';
const DETAILS = ['name', 'phone', 'jobTitle', 'email'];
const EMPTY = { branchId: '', name: '', phone: '', jobTitleChoice: '', jobTitleOther: '', email: '', password: '' };
const fromStaff = (s) => ({ name: s.name, phone: s.phone, ...jobTitleFields(s.jobTitle), email: s.email, password: '' });
const JOB_TITLE_OPTIONS = [...JOB_TITLES.map((t) => ({ value: t, label: t })), { value: OTHER_JOB_TITLE, label: tr('Other') }];

/**
 * Add a staff member (mode "create": details and a temporary password; the account is active at
 * once and its Staff ID is generated) or edit one (mode "edit": details only). `onSaved(staff)` runs
 * after success. `jobTitle` presets a new member's job title (the Teaching page registers teachers
 * here: "Teacher"); `title`, `description` and `submitLabel` change the wording. `branches` (School
 * Owner, adding): the school's branches; the new member's branch is chosen first.
 */
export function StaffFormModal({ mode, staff, open, onClose, onSaved, jobTitle, title, description, submitLabel, branches }) {
  const formId = useId();
  const isCreate = mode === 'create';
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveOnce] = useState(createSingleFlight);

  useEffect(() => {
    if (!open) return;
    setValues(isCreate || !staff ? { ...EMPTY, ...(branches?.length === 1 && { branchId: branches[0].id }), ...(jobTitle && jobTitleFields(jobTitle)) } : fromStaff(staff));
    setErrors({});
    setFormError('');
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isCreate, staff, jobTitle]);

  const isOther = values.jobTitleChoice === OTHER_JOB_TITLE;
  // The job title fields share the jobTitle error (the API reports it under that name).
  const errorKey = (field) => (field === 'jobTitleChoice' || field === 'jobTitleOther' ? 'jobTitle' : field);
  const set = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    const key = errorKey(field);
    if (errors[key]) setErrors(({ [key]: _removed, ...rest }) => rest);
  };
  const focusFirst = (problems) => {
    const first = ['branchId', ...DETAILS, 'password'].find((field) => problems[field]);
    const target = first === 'jobTitle' ? (isOther ? 'jobTitleOther' : 'jobTitleChoice') : first;
    if (target) document.getElementById(`${formId}-${target}`)?.focus();
  };

  async function save() {
    setFormError('');
    const cleaned = cleanStaffValues({ ...values, jobTitle: jobTitleFrom(values) }, DETAILS);
    const problems = validateStaff(cleaned, DETAILS);
    if (problems.jobTitle && !cleaned.jobTitle) problems.jobTitle = isOther ? tr('Enter the job title.') : tr('Choose a job title.');
    if (isCreate && branches && !values.branchId) problems.branchId = tr('Choose a branch.');
    if (isCreate) {
      const problem = passwordProblem(values.password, { label: 'a temporary password' });
      if (problem) problems.password = problem;
    }
    setErrors(problems);
    if (Object.keys(problems).length) {
      focusFirst(problems);
      return;
    }
    setSaving(true);
    try {
      const body = { ...cleaned, email: cleaned.email || (isCreate ? undefined : '') };
      const saved = !isCreate ? await updateStaff(staff.id, body) : branches ? await createStaffInBranch(values.branchId, { ...body, password: values.password }) : await createStaff({ ...body, password: values.password });
      setSaving(false);
      setValues(EMPTY);
      onSaved(saved);
    } catch (error) {
      setSaving(false);
      if (error.details) {
        setErrors(error.details);
        focusFirst(error.details);
      } else if (error.status === 404) setFormError(tr('This staff member no longer exists in your branch.'));
      else if (error.code === 'BRANCH_NOT_OPERATING' || error.status === 0) setFormError(error.message);
      else setFormError(tr('The staff member could not be saved. Try again.'));
    }
  }

  const field = (name, props = {}) => ({ id: `${formId}-${name}`, value: values[name], onChange: set(name), error: errors[errorKey(name)], ...props });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={title ?? (isCreate ? tr('Add Staff') : tr('Edit Staff'))}
      description={description ?? (isCreate ? tr('The account is active at once. Its Staff ID is generated automatically.') : tr('Staff ID {v1} cannot be changed.', { v1: staff?.staffId ?? '' }))}
      loading={saving}
      loadingLabel={isCreate ? tr('Adding…') : tr('Saving…')}
      error={formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
           {tr('Cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {submitLabel ?? (isCreate ? tr('Add Staff') : tr('Save Changes'))}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          return saveOnce(save);
        }}
      >
        {isCreate && branches && (
          <Select label={tr('Branch')} required placeholder={tr('Choose a branch')} options={branches.map((b) => ({ value: b.id, label: b.name }))} {...field('branchId')} fieldClassName="sm:col-span-2" hint={tr('The Staff ID is that branch’s next number.')} />
        )}
        <Input label={tr('Full name')} required autoComplete="off" {...field('name')} fieldClassName="sm:col-span-2" />
        <Input label={tr('Phone')} type="tel" required autoComplete="off" placeholder="+252 61 2345678" hint={tr('Staff sign in with this number; it must be unique.')} {...field('phone')} />
        <Select label={tr('Job title')} required placeholder={tr('Choose a job title')} options={JOB_TITLE_OPTIONS} {...field('jobTitleChoice', { error: isOther ? undefined : errors.jobTitle })} />
        {isOther && <Input label={tr('Other job title')} required autoComplete="off" placeholder={tr('e.g. Guard')} {...field('jobTitleOther')} fieldClassName="sm:col-span-2" />}
        <Input label={tr('Email')} type="email" autoComplete="off" hint={tr('Optional.')} {...field('email')} fieldClassName="sm:col-span-2" />
        {isCreate && (
          <Input
            label={tr('Temporary password')}
            type="password"
            required
            autoComplete="new-password"
            hint={tr('At least {PASSWORD_MIN} characters. Give it to the staff member yourself; it is not shown again. They must change it at first sign-in.', { PASSWORD_MIN })}
            {...field('password')}
            fieldClassName="sm:col-span-2"
          />
        )}
      </form>
    </Modal>
  );
}
