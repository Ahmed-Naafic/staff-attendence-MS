import { useEffect, useId, useState } from 'react';
import { Button, Modal, Textarea } from '../../../components/ui';
import { createSingleFlight } from '../../../lib/singleFlight.js';
import { reactivateOwner, suspendOwner } from '../data/ownerActions.js';
import { validateOwnerReason } from '../utils/ownerValidation.js';

import { t } from '../../../i18n/index.js';
const failure = (error, verb) =>
  error.code === 'INVALID_STATUS' || error.status === 404 || error.status === 0
    ? error.message
    : t('The school owner could not be {verb}. Try again.', { verb });

/** Confirm suspension: the reason is required. ACTIVE → SUSPENDED; the school is not changed. */
export function SuspendOwnerModal({ owner, open, onClose, onDone }) {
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
    const problem = validateOwnerReason(reason);
    setError(problem ?? '');
    if (problem) {
      document.getElementById(`${formId}-reason`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const updated = await suspendOwner(owner.id, reason.trim());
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
      title={t('Suspend Owner')}
      description={owner?.name}
      loading={saving}
      loadingLabel={t('Suspending…')}
      error={formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form={formId} variant="danger" loading={saving}>
            {t('Suspend Owner')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-small text-warning-fg">
          <strong>{owner?.name}</strong> {t('will be signed out and cannot sign in while suspended. The account is kept')}
          {owner?.school ? (
            <>
              {t(', and')} <strong>{owner.school.name}</strong> {t('is not changed')}
            </>
          ) : null}
          {t('. You can reactivate the owner later.')}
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
          hint={t('Recorded with the account and in the audit log.')}
        />
      </form>
    </Modal>
  );
}

/** Confirm reactivation. SUSPENDED → ACTIVE: the owner can sign in again. */
export function ReactivateOwnerModal({ owner, open, onClose, onDone }) {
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
      const updated = await reactivateOwner(owner.id);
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
      title={t('Reactivate Owner')}
      description={owner?.name}
      loading={saving}
      loadingLabel={t('Reactivating…')}
      error={error}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t('Cancel')}
          </Button>
          <Button variant="secondary" onClick={confirm} loading={saving}>
            {t('Reactivate Owner')}
          </Button>
        </>
      }
    >
      <p className="text-body text-fg-secondary">
        <strong className="text-fg">{owner?.name}</strong> {t('will become active and can sign in again.')}
      </p>
      {owner?.suspensionReason && <p className="mt-3 text-small text-fg-muted">{t('Suspended because:')} {owner.suspensionReason}</p>}
    </Modal>
  );
}
