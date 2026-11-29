import { useState } from 'react';
import { DatabaseBackup } from 'lucide-react';
import { Button, Modal } from '../../../components/ui';
import { createBackup } from '../data/backupApi.js';

import { t } from '../../../i18n/index.js';
/**
 * "Create Backup Now": confirmation, then a Neon snapshot of the database now. The page shows its
 * progress (Running → Completed) from the overview, which reloads while it runs.
 */
export function CreateBackupButton({ disabledReason, manualRetentionDays, onStarted, onMessage }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      const result = await createBackup();
      setOpen(false);
      onMessage?.({ variant: 'success', text: result.status === 'COMPLETED' ? t('Backup created.') : t('Backup started. Neon is creating the snapshot; its status updates here.') });
      onStarted?.();
    } catch (failure) {
      if (failure.status === 401) return;
      setError(failure.code === 'BACKUP_IN_PROGRESS' ? t('A backup operation is already running. Wait until it finishes.') : failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button leftIcon={DatabaseBackup} unavailableReason={disabledReason} onClick={() => setOpen(true)}>
        {t('Create Backup Now')}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('Create a backup now?')}
        description={t('A Neon snapshot of the whole platform database is taken now.')}
        loading={busy}
        loadingLabel={t('Starting backup…')}
        error={error}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              {t('Cancel')}
            </Button>
            <Button onClick={confirm} loading={busy}>
              {t('Create backup')}
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1 ps-5 text-small text-fg-secondary">
          <li>{t('Users can keep working: the snapshot does not stop or slow the platform noticeably.')}</li>
          <li>{t('It is kept {manualRetentionDays} days, then Neon deletes it, unless you protect it in Backup History.', { manualRetentionDays })}</li>
          <li>{t('It stays inside the Neon project (not an off-site copy) and cannot be downloaded.')}</li>
        </ul>
      </Modal>
    </>
  );
}
