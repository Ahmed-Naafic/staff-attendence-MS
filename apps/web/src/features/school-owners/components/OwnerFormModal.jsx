import { useEffect, useId, useState } from 'react';
import { Button, Input, Modal, Select } from '../../../components/ui';
import { createSingleFlight } from '../../../lib/singleFlight.js';
import { useApiData } from '../../../hooks/useApiData.js';
import { addOwner, loadSchoolsWithoutOwner, updateOwner } from '../data/ownerActions.js';
import { cleanOwnerValues, MIN_PASSWORD_LENGTH, validateOwner } from '../utils/ownerValidation.js';

import { t } from '../../../i18n/index.js';
const CREATE_FIELDS = ['name', 'email', 'phone', 'schoolId', 'password'];
const EDIT_FIELDS = ['name', 'email', 'phone'];
const EMPTY = { name: '', email: '', phone: '', schoolId: '', password: '' };

const fromOwner = (owner) => ({ ...EMPTY, name: owner.name, email: owner.email, phone: owner.phone });

function SchoolChoice({ id, value, onChange, error, choices }) {
  if (choices.status === 'error') {
    return (
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Select id={id} label={t('School')} required disabled options={[]} placeholder={t('Schools could not be loaded')} error={error} />
        <Button variant="outline" size="sm" className="self-start" onClick={choices.retry}>
          {t('Load schools again')}
        </Button>
      </div>
    );
  }
  const schools = choices.data?.schools ?? [];
  const loading = choices.status === 'loading' && !choices.data;
  const none = !loading && schools.length === 0;
  const more = (choices.data?.total ?? 0) - schools.length;
  return (
    <Select
      id={id}
      label={t('School')}
      required
      disabled={loading || none}
      placeholder={loading ? t('Loading schools…') : none ? t('Every school already has an owner') : t('Choose a school')}
      options={schools.map((s) => ({ value: s.id, label: `${s.name} (${s.code}) · ${s.location}` }))}
      value={value}
      onChange={onChange}
      error={error}
      hint={
        none
          ? t('Register a school first: each school can have one owner.')
          : t('Only schools without an owner are listed. The school cannot be changed later.{v1}', { v1: more > 0 ? ` Showing ${schools.length} of ${schools.length + more}.` : '' })
      }
      fieldClassName="sm:col-span-2"
    />
  );
}

/**
 * Add a school owner (mode "create") or edit one (mode "edit"). Adding needs the full name,
 * email, phone, a school without an owner and an initial password (sent once; never shown
 * again). Editing changes the name, email and phone only: the school and role stay as they are.
 * Problems are shown next to each field, from the form's own checks and from the API (an email
 * in use, a school that has just got an owner). `onSaved(owner)` runs after success.
 */
export function OwnerFormModal({ mode, owner, open, onClose, onSaved }) {
  const formId = useId();
  const isCreate = mode === 'create';
  const fields = isCreate ? CREATE_FIELDS : EDIT_FIELDS;
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  // One save at a time: Enter or a click during a save sends nothing more.
  const [saveOnce] = useState(createSingleFlight);
  const [attempt, setAttempt] = useState(0);
  const choices = useApiData(
    () => (open && isCreate ? loadSchoolsWithoutOwner() : Promise.resolve(null)),
    `${open}|${isCreate}|${attempt}`,
  );

  // Fresh form each time it opens or closes (the password never outlives the dialog).
  useEffect(() => {
    setValues(open && !isCreate && owner ? fromOwner(owner) : EMPTY);
    setErrors({});
    setFormError('');
    setSaving(false);
  }, [open, isCreate, owner]);

  const set = (field) => (event) => {
    const { value } = event.target;
    setValues((current) => ({ ...current, [field]: value }));
    if (errors[field]) setErrors(({ [field]: _removed, ...rest }) => rest);
  };

  function focusFirst(problems) {
    const first = fields.find((field) => problems[field]);
    if (first) document.getElementById(`${formId}-${first}`)?.focus();
  }

  function submit(event) {
    event.preventDefault();
    return saveOnce(save);
  }

  async function save() {
    setFormError('');
    const cleaned = cleanOwnerValues(values, fields);
    const problems = validateOwner(cleaned, fields);
    setErrors(problems);
    if (Object.keys(problems).length) {
      focusFirst(problems);
      return;
    }
    setSaving(true);
    try {
      const saved = isCreate ? await addOwner(cleaned) : await updateOwner(owner.id, cleaned);
      setSaving(false);
      setValues(EMPTY);
      onSaved(saved);
    } catch (error) {
      setSaving(false);
      if (error.details) {
        setErrors(error.details);
        focusFirst(error.details);
        // The school list is out of date when the chosen school has just got an owner.
        if (error.code === 'SCHOOL_HAS_OWNER' || error.details.schoolId) {
          setValues((current) => ({ ...current, schoolId: '' }));
          setAttempt((n) => n + 1);
        }
      } else if (error.status === 404) {
        setFormError(t('This school owner no longer exists.'));
      } else {
        setFormError(error.status === 0 ? error.message : t('The school owner could not be saved. Try again.'));
      }
    }
  }

  const field = (name, props = {}) => ({
    id: `${formId}-${name}`,
    value: values[name],
    onChange: set(name),
    error: errors[name],
    ...props,
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={isCreate ? t('Add School Owner') : t('Edit Owner')}
      description={
        isCreate
          ? t('The owner account is active once it is added, and the owner signs in with the initial password.')
          : t('Owner of {v1}. The school cannot be changed.', { v1: owner?.school ? `${owner.school.name} (${owner.school.code})` : 'no school' })
      }
      loading={saving}
      loadingLabel={isCreate ? t('Adding owner…') : t('Saving…')}
      error={formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {isCreate ? t('Add Owner') : t('Save Changes')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input label={t('Full name')} required autoComplete="off" {...field('name')} fieldClassName="sm:col-span-2" />
        <Input label={t('Email')} type="email" required autoComplete="off" hint={t('The owner signs in with this email.')} {...field('email')} />
        <Input label={t('Phone')} type="tel" required autoComplete="off" placeholder="+252 61 2345678" {...field('phone')} />
        {isCreate && (
          <>
            <SchoolChoice
              id={`${formId}-schoolId`}
              value={values.schoolId}
              onChange={set('schoolId')}
              error={errors.schoolId}
              choices={{ ...choices, retry: () => setAttempt((n) => n + 1) }}
            />
            <Input
              label={t('Initial password')}
              type="password"
              required
              autoComplete="new-password"
              hint={t('At least {MIN_PASSWORD_LENGTH} characters. Give it to the owner securely; it is not shown again.', { MIN_PASSWORD_LENGTH })}
              {...field('password')}
              fieldClassName="sm:col-span-2"
            />
          </>
        )}
      </form>
    </Modal>
  );
}
