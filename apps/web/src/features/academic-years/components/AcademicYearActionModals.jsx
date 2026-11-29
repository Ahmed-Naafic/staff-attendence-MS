import { useEffect, useState } from 'react';
import { Button, Modal } from '../../../components/ui';
import { formatFullDay } from '../../../lib/format.js';
import { createSingleFlight } from '../../../lib/singleFlight.js';
import { closeAcademicYear, deleteAcademicYear, startAcademicYear } from '../data/academicYears.js';

import { t } from '../../../i18n/index.js';
const KNOWN = ['INVALID_STATUS', 'OUT_OF_ORDER', 'CURRENT_EXISTS', 'SCHOOL_SUSPENDED', 'YEAR_CLOSED'];
const failure = (error, verb) =>
  KNOWN.includes(error.code) || error.status === 404 || error.status === 0 ? error.message : t('The academic year could not be {verb}. Try again.', { verb });
const range = (year) => year && `${formatFullDay(year.startDate)} – ${formatFullDay(year.endDate)}`;

/** A confirmation dialog that runs `action()` once and reports `onDone(result)`. */
function Confirm({ open, onClose, onDone, title, description, confirmLabel, busyLabel, variant = 'primary', action, verb, children }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [runOnce] = useState(createSingleFlight);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);
  }, [open]);

  const run = () =>
    runOnce(async () => {
      setError('');
      setSaving(true);
      try {
        const result = await action();
        setSaving(false);
        onDone(result);
      } catch (failed) {
        setSaving(false);
        setError(failure(failed, verb));
      }
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      loading={saving}
      loadingLabel={busyLabel}
      error={error}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
           {t('Cancel')}
          </Button>
          <Button variant={variant} onClick={run} loading={saving}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-body text-fg-secondary">{children}</div>
    </Modal>
  );
}

/** Planned → Current. When the school has a current year, it is closed in the same step. */
export function StartAcademicYearModal({ year, current, open, onClose, onDone }) {
  const replacing = current && current.id !== year?.id ? current : null;
  return (
    <Confirm
      open={open}
      onClose={onClose}
      onDone={onDone}
      title={t('Start Academic Year')}
      description={range(year)}
      confirmLabel={replacing ? t('Close {name} and Start', { name: replacing.name }) : t('Start Year')}
      busyLabel={t('Starting…')}
      verb="started"
      action={() => startAcademicYear(year.id, Boolean(replacing))}
    >
      <p>
        <strong className="text-fg">{year?.name}</strong> {t('becomes your school’s current academic year for every branch. Branch Managers see it at once.')}
      </p>
      {replacing && (
        <p className="rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-small text-warning-fg">
          <strong>{replacing.name}</strong> {t('is the current year now. Starting')} {year?.name} {t('closes it. A closed year is kept as it is and cannot be changed, restarted or deleted.')}
        </p>
      )}
    </Confirm>
  );
}

/** Current → Closed. Final. */
export function CloseAcademicYearModal({ year, open, onClose, onDone }) {
  return (
    <Confirm
      open={open}
      onClose={onClose}
      onDone={onDone}
      title={t('Close Academic Year')}
      description={range(year)}
      confirmLabel={t('Close Year')}
      busyLabel={t('Closing…')}
      variant="danger"
      verb="closed"
      action={() => closeAcademicYear(year.id)}
    >
      <p className="rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-small text-warning-fg">
        <strong>{year?.name}</strong> {t('will be closed, and your school will have no current year until you start another. Closing cannot be undone.')}
      </p>
    </Confirm>
  );
}

/** Deletes a planned year (one that was never started). */
export function DeleteAcademicYearModal({ year, open, onClose, onDone }) {
  return (
    <Confirm
      open={open}
      onClose={onClose}
      onDone={onDone}
      title={t('Delete Planned Year')}
      description={range(year)}
      confirmLabel={t('Delete Year')}
      busyLabel={t('Deleting…')}
      variant="danger"
      verb="deleted"
      action={() => deleteAcademicYear(year.id)}
    >
      <p>
        <strong className="text-fg">{year?.name}</strong> {t('was never started, so it can be deleted. The audit log keeps a record of it.')}
      </p>
    </Confirm>
  );
}
