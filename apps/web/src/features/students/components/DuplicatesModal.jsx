import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Input, LinkButton, Modal } from '../../../components/ui';
import { formatDay, formatDate } from '../../../lib/format.js';
import { keepDuplicate } from '../data/studentsApi.js';

import { t } from '../../../i18n/index.js';

/** What removing a copy takes with it, in words ("12 attendance records · 3 unpaid fees"). */
export function recordsText(r) {
  if (!r) return '';
  const parts = [
    r.attendance ? t('{count} attendance records', { count: r.attendance }) : null,
    r.examinations ? t('{count} examination records', { count: r.examinations }) : null,
    r.unpaidFees ? t('{count} unpaid fees', { count: r.unpaidFees }) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : t('Nothing recorded');
}
/** Money and promotions are never removed: such a copy cannot be the one removed. */
export const isProtected = (r) => Boolean(r?.payments || r?.promotion);
/** A parent phone compared as the server does: its last nine digits (7–8 digits in full; fewer: none). */
export function parentKey(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  return digits.length > 9 ? digits.slice(-9) : digits;
}
/** The same child: every copy has the kept registration's parent phone (name and class already match). */
export const sameChild = (keep, others) => Boolean(parentKey(keep?.guardianPhone)) && others.every((s) => parentKey(s.guardianPhone) === parentKey(keep.guardianPhone));

/**
 * Possible duplicates (docs/business-rules.md → Students → Possible duplicates): students with the same
 * full name actively enrolled in the same class of the year. Each group shows what tells them apart and
 * what is recorded for each copy. **Keep this one** removes the group's other copies after a warning and
 * a reason, with their attendance, examination records and unpaid fees; a copy with payments, invoices or
 * a promotion is never removed (keep that one instead). View opens a profile.
 * duplicates: the useApiData state of loadPossibleDuplicates; onChanged: after copies were removed.
 */
export function DuplicatesModal({ role, owner, duplicates, open, onClose, onChanged }) {
  const groups = duplicates.data?.groups ?? [];
  // { group, keep }: the confirmation step for keeping one copy of a group.
  const [choice, setChoice] = useState(null);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState('');
  useEffect(() => {
    if (open) return;
    setChoice(null);
    setDone('');
  }, [open]);

  const others = choice ? choice.group.students.filter((s) => s.id !== choice.keep.id) : [];
  // The same child (same parent phone too): the copies are merged into the kept registration, their
  // payments and fees included. Otherwise copies with money cannot be removed. A promotion never.
  const merge = choice ? sameChild(choice.keep, others) : false;
  const blocked = others.filter((s) => s.records?.promotion || (!merge && isProtected(s.records)));

  function choose(group, keep) {
    setChoice({ group, keep });
    setReason('');
    setProblem('');
    setDone('');
  }

  async function confirm() {
    if (reason.trim().length < 3) return setProblem(t('Give a reason (at least 3 characters).'));
    setSaving(true);
    setProblem('');
    try {
      const result = await keepDuplicate(role, choice.keep.id, others.map((s) => s.id), reason.trim(), merge);
      setDone(
        result.merged
          ? t('Merged {removed} into {kept}.', { kept: result.kept.studentNumber, removed: result.removed.join(', ') })
          : t('Kept {kept}; removed {removed}.', { kept: result.kept.studentNumber, removed: result.removed.join(', ') }),
      );
      setChoice(null);
      onChanged?.();
    } catch (failure) {
      setProblem(failure.message);
    } finally {
      setSaving(false);
    }
  }

  if (choice) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title={t('Keep {studentNumber}', { studentNumber: choice.keep.studentNumber })}
        description={`${choice.group.name} · ${choice.group.class.name}`}
        loading={saving}
        loadingLabel={merge ? t('Merging…') : t('Removing…')}
        footer={
          <>
            <Button variant="outline" onClick={() => setChoice(null)} disabled={saving}>
              {t('Go back')}
            </Button>
            <Button variant="danger" loading={saving} disabled={blocked.length > 0} onClick={confirm}>
              {merge
                ? t('Merge {count} into {studentNumber}', { count: others.length, studentNumber: choice.keep.studentNumber })
                : t('Remove {count} and keep {studentNumber}', { count: others.length, studentNumber: choice.keep.studentNumber })}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {blocked.length > 0 ? (
            <Alert variant="error" title={t('This cannot be removed')}>
              {merge
                ? t('{ids} was promoted, and a promotion is never merged. Keep that registration instead.', { ids: blocked.map((s) => s.studentNumber).join(', ') })
                : t('{ids} has payments, invoices or a promotion, which are never deleted. Keep that registration instead, or reverse its payments first. Only the same child (the same parent phone) can be merged with its payments.', { ids: blocked.map((s) => s.studentNumber).join(', ') })}
            </Alert>
          ) : merge ? (
            <Alert variant="warning" title={t('Merge: this cannot be undone')}>
              {t('Same name, class and parent phone: the same child. Their payments, invoices, fees, attendance and examination records move to {studentNumber}; a month charged to both is kept once (the paid one). Then the copies are deleted.', { studentNumber: choice.keep.studentNumber })}
            </Alert>
          ) : (
            <Alert variant="warning" title={t('This cannot be undone')}>
              {t('Only if they are the same child registered twice. The registrations below are deleted with their attendance, examination records and unpaid fees. Two real students can share a name: check the date of birth and guardian first.')}
            </Alert>
          )}
          <div className="rounded-lg border border-success/40 px-4 py-3 text-sm">
            <p className="font-medium text-fg">
              {t('Kept')}: {choice.keep.studentNumber} · {choice.keep.section}
            </p>
            <p className="text-fg-secondary">{recordsText(choice.keep.records)}</p>
          </div>
          <ul className="flex flex-col gap-2">
            {others.map((s) => (
              <li key={s.id} className="rounded-lg border border-error/40 px-4 py-3 text-sm">
                <p className="font-medium text-fg">
                  {merge ? t('Merged') : t('Removed')}: {s.studentNumber} · {s.section}
                  {!merge && isProtected(s.records) && (
                    <Badge variant="error" className="ms-2">
                      {t('Has payments or a promotion')}
                    </Badge>
                  )}
                </p>
                <p className="text-fg-secondary">
                  {t('Born {date}', { date: formatDay(s.dateOfBirth) })} · {recordsText(s.records)}
                </p>
              </li>
            ))}
          </ul>
          {!blocked.length && (
            <Input
              label={t('Reason')}
              required
              value={reason}
              placeholder={t('Registered twice by mistake')}
              error={problem}
              onChange={(event) => {
                setReason(event.target.value);
                setProblem('');
              }}
            />
          )}
          {blocked.length > 0 && problem && <Alert variant="error">{problem}</Alert>}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('Possible duplicates')}
      description={duplicates.data?.academicYear ? t('Students with the same name in the same class, {year}.', { year: duplicates.data.academicYear.name }) : null}
      footer={
        <Button variant="outline" onClick={onClose}>
          {t('Close')}
        </Button>
      }
    >
      {done && <Alert variant="success">{done}</Alert>}
      {duplicates.status === 'loading' && !duplicates.data && <p className="text-sm text-fg-secondary">{t('Loading…')}</p>}
      {duplicates.status === 'error' && (
        <Alert variant="error" title={t('Could not load the list.')}>
          <Button variant="outline" size="sm" onClick={duplicates.retry}>
            {t('Try again')}
          </Button>
        </Alert>
      )}
      {duplicates.status === 'success' && !groups.length && <Alert variant="success">{t('No two students with the same name are in the same class.')}</Alert>}
      {groups.length > 0 && (
        <div className="flex flex-col gap-4">
          <Alert variant="info">
            {t('If a child was registered twice, choose Keep this one on the registration to keep (usually the one with attendance, marks or payments); the others are removed. Two real students can share a name.')}
          </Alert>
          {groups.map((group) => (
            <section key={`${group.class.id}|${group.name}`} className="rounded-lg border border-border-subtle">
              <header className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-4 py-2">
                <span className="font-semibold text-fg">{group.name}</span>
                <Badge variant="warning">{t('{count} in {className}', { count: group.students.length, className: group.class.name })}</Badge>
              </header>
              <ul className="divide-y divide-border-subtle">
                {group.students.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 text-sm">
                      <p className="font-medium text-fg">
                        {s.studentNumber} · {s.section}
                        {owner && s.branch ? ` · ${s.branch.name}` : ''}
                      </p>
                      <p className="text-fg-secondary">
                        {t('Born {date}', { date: formatDay(s.dateOfBirth) })} · {t('Guardian {phone}', { phone: s.guardianPhone ?? '—' })} · {t('Registered {date}', { date: formatDate(s.registeredAt) })}
                      </p>
                      <p className="text-fg-secondary">
                        {recordsText(s.records)}
                        {s.records?.payments ? ` · ${t('{count} payments', { count: s.records.payments })}` : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <LinkButton to={`/students/${s.id}`} size="sm" variant="outline" aria-label={t('View {fullName}', { fullName: `${s.name} (${s.studentNumber})` })}>
                        {t('View')}
                      </LinkButton>
                      <Button size="sm" variant="secondary" onClick={() => choose(group, s)}>
                        {t('Keep this one')}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
