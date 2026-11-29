import { useEffect, useId, useState } from 'react';
import { Button, Modal, Textarea } from '../../../components/ui';
import { createSingleFlight } from '../../../lib/singleFlight.js';
import { reactivateSchool, suspendSchool, updateSchoolFeatures } from '../data/schoolActions.js';
import { validateReason } from '../utils/schoolValidation.js';

import { t } from '../../../i18n/index.js';
const failure = (error, verb) =>
  error.code === 'INVALID_STATUS' || error.status === 404
    ? error.message
    : error.status === 0
      ? error.message
      : t('The school could not be {verb}. Try again.', { verb });

/** Confirm suspension: the reason is required. ACTIVE → SUSPENDED. */
export function SuspendSchoolModal({ school, open, onClose, onDone }) {
  const formId = useId();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  // One save at a time: Enter or a click during a save sends nothing more.
  const [saveOnce] = useState(createSingleFlight);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setError('');
    setFormError('');
    setSaving(false);
  }, [open]);

  function submit(event) {
    event.preventDefault();
    return saveOnce(save);
  }

  async function save() {
    setFormError('');
    const problem = validateReason(reason);
    setError(problem ?? '');
    if (problem) {
      document.getElementById(`${formId}-reason`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const updated = await suspendSchool(school.id, reason.trim());
      setSaving(false);
      onDone(updated);
    } catch (failed) {
      setSaving(false);
      if (failed.details?.reason) setError(failed.details.reason);
      else setFormError(failure(failed, 'suspended'));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Suspend School')}
      description={school?.name}
      loading={saving}
      loadingLabel={t('Suspending…')}
      error={formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
           {t('Cancel')}
          </Button>
          <Button type="submit" form={formId} variant="danger" loading={saving}>
           {t('Suspend School')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-small text-warning-fg">
          <strong>{school?.name}</strong> {t('will become suspended. Its data is kept, and you can reactivate it later.')}
        </p>
        <Textarea
          id={`${formId}-reason`}
          label={t('Reason for suspension')}
          required
          rows={3}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            if (error) setError('');
          }}
          error={error}
          hint={t('Recorded with the school and in the audit log.')}
        />
      </form>
    </Modal>
  );
}

/** Confirm reactivation. SUSPENDED → ACTIVE. */
export function ReactivateSchoolModal({ school, open, onClose, onDone }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // One save at a time: Enter or a click during a save sends nothing more.
  const [saveOnce] = useState(createSingleFlight);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);
  }, [open]);

  function confirm() {
    return saveOnce(runConfirm);
  }

  async function runConfirm() {
    setError('');
    setSaving(true);
    try {
      const updated = await reactivateSchool(school.id);
      setSaving(false);
      onDone(updated);
    } catch (failed) {
      setSaving(false);
      setError(failure(failed, 'reactivated'));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={t('Reactivate School')}
      description={school?.name}
      loading={saving}
      loadingLabel={t('Reactivating…')}
      error={error}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
           {t('Cancel')}
          </Button>
          <Button variant="secondary" onClick={confirm} loading={saving}>
           {t('Reactivate School')}
          </Button>
        </>
      }
    >
      <p className="text-body text-fg-secondary">
        <strong className="text-fg">{school?.name}</strong> {t('will become active again.')}
      </p>
      {school?.suspensionReason && <p className="mt-3 text-small text-fg-muted">{t('Suspended because:')} {school.suspensionReason}</p>}
    </Modal>
  );
}

/** Confirm turning Student Attendance on or off for a school (`enable`). */
/** The features the Super Admin switches per school, by their API name. */
export const FEATURE_NAMES = { studentAttendance: t('Student Attendance'), examinations: t('Examinations'), fees: t('Fee Management') };

export function SchoolFeatureModal({ school, enable, feature = 'studentAttendance', open, onClose, onDone }) {
  const formId = useId();
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveOnce] = useState(createSingleFlight);

  useEffect(() => {
    if (!open) return;
    setFormError('');
    setSaving(false);
  }, [open]);

  async function save() {
    setFormError('');
    setSaving(true);
    try {
      const updated = await updateSchoolFeatures(school.id, { [feature]: enable });
      setSaving(false);
      onDone(updated);
    } catch (failed) {
      setSaving(false);
      setFormError(failed.status === 404 || failed.status === 0 ? failed.message : t('The feature could not be changed. Try again.'));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${enable ? t('Turn on') : t('Turn off')} ${FEATURE_NAMES[feature]}`}
      description={school?.name}
      loading={saving}
      error={formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
           {t('Cancel')}
          </Button>
          <Button type="submit" form={formId} variant={enable ? 'secondary' : 'danger'} loading={saving}>
            {enable ? t('Turn on') : t('Turn off')}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(event) => { event.preventDefault(); saveOnce(save); }}>
        <p className="text-body text-fg-secondary">
          {enable
            ? t('The school’s Owner and Managers can then use {v1}.', { v1: FEATURE_NAMES[feature] })
            : t('The school can no longer use {v1}. Nothing already recorded is deleted, and turning it on again brings it back.', { v1: FEATURE_NAMES[feature] })}
        </p>
      </form>
    </Modal>
  );
}
