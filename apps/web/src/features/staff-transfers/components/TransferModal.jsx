import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Alert, Button, Checkbox, Input, Modal, Select, Spinner } from '../../../components/ui';
import { dayList, earliestText, effectiveTimeHint, effectiveTimeProblem, nextQuarter, WEEKDAYS } from '../../schedules/utils/scheduleRules.js';
import { TeachingList } from '../../teaching';
import { loadBranchShifts, scheduleTransfer } from '../data/transfersApi.js';
import { destinationOptions, emptyTransfer, overlapProblems, shiftSummary, toggleDay, toggleShift, toTransferBody, validateTransfer } from '../utils/transferRules.js';

import { t } from '../../../i18n/index.js';
/** The destination's shifts on the transfer date, each with its working days to keep or drop. */
function ShiftPicker({ shifts, chosen, problems, onChange, disabled }) {
  if (!shifts.length) return <p className="text-small text-fg-muted">{t('The destination branch has no shifts on this date.')}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {shifts.map((s) => (
        <li key={s.key} className="flex flex-col gap-2 rounded-md border border-border px-4 py-3">
          <Checkbox
            label={`${s.name} · ${s.start}–${s.end}`}
            description={dayList(s.days)}
            checked={Boolean(chosen[s.key])}
            disabled={disabled}
            onChange={(e) => onChange(toggleShift(chosen, s, e.target.checked))}
          />
          {chosen[s.key] && (
            <div className="flex flex-wrap gap-x-4 gap-y-2 ps-7" role="group" aria-label={t('Days of {name}', { name: s.name })}>
              {WEEKDAYS.filter((d) => s.days.includes(d.value)).map((d) => (
                <Checkbox key={d.value} label={d.label} checked={chosen[s.key].includes(d.value)} disabled={disabled} onChange={(e) => onChange(toggleDay(chosen, s.key, d.value, e.target.checked))} />
              ))}
            </div>
          )}
          {problems[s.key] && <p className="ps-7 text-small text-error-fg">{problems[s.key]}</p>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Transfer to another branch (School Owner): the current branch, the destination (active branches
 * of the school), the date it takes effect (today + the platform's effective delay at the earliest; 1 day by default;
 * with timed changes any date from today and a time after now) and the destination shifts,
 * then a review step and confirmation. The server checks everything again.
 */
export function TransferModal({ staff, branches, onClose, onDone }) {
  const [form, setForm] = useState(() => {
    if (!staff.timedChanges || !staff.now) return emptyTransfer(staff.earliestTransferDate);
    const start = nextQuarter(staff.now);
    return { ...emptyTransfer(start.date), effectiveTime: start.time };
  });
  const [step, setStep] = useState('edit');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [shifts, setShifts] = useState({ status: 'idle', list: [], schedule: null });
  const options = destinationOptions(branches, staff.branch.id);
  const destination = branches.find((b) => b.id === form.branchId);

  // The destination's shifts in the schedule in effect on the chosen date.
  useEffect(() => {
    if (!form.branchId || !/^\d{4}-\d{2}-\d{2}$/.test(form.effectiveFrom)) return undefined;
    const controller = new AbortController();
    setShifts((s) => ({ ...s, status: 'loading' }));
    loadBranchShifts(form.branchId, form.effectiveFrom, controller.signal)
      .then((data) => {
        setShifts({ status: 'ready', list: data.schedule?.shifts ?? [], schedule: data.schedule });
        setForm((f) => ({ ...f, shifts: Object.fromEntries(Object.entries(f.shifts).filter(([k]) => data.schedule?.shifts.some((s) => s.key === k))) }));
      })
      .catch((error) => error.name !== 'AbortError' && setShifts({ status: 'error', list: [], schedule: null }));
    return () => controller.abort();
  }, [form.branchId, form.effectiveFrom]);

  const problems = overlapProblems(form, shifts.list);
  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  function review(event) {
    event.preventDefault();
    const found = validateTransfer(form, { earliest: staff.earliestTransferDate, latest: staff.latestTransferDate, delayDays: staff.effectiveDelayDays });
    const timeProblem = effectiveTimeProblem({ timed: staff.timedChanges, date: form.effectiveFrom, time: form.effectiveTime, now: staff.now });
    if (timeProblem) found.effectiveTime = timeProblem;
    setErrors(found);
    if (Object.keys(found).length || Object.keys(problems).length || shifts.status !== 'ready') return;
    setStep('review');
  }

  async function confirm() {
    setSaving(true);
    setFormError('');
    try {
      const transfer = await scheduleTransfer(staff.id, toTransferBody(form, shifts.list));
      onDone(transfer);
    } catch (error) {
      if (error.details) {
        setErrors(error.details);
        setStep('edit');
      }
      if (error.status !== 401) setFormError(error.code === 'TRANSFER_SCHEDULED' ? error.message : error.details ? t('Check the highlighted fields.') : error.message);
    } finally {
      setSaving(false);
    }
  }

  const summary = shiftSummary(form, shifts.list, dayList);
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      loading={saving}
      loadingLabel={t('Scheduling the transfer…')}
      title={t('Transfer {name}', { name: staff.name })}
      description={step === 'edit' ? t('Choose the branch, the date and the shifts at the new branch.') : t('Check the transfer, then confirm it.')}
      error={formError}
      footer={
        step === 'edit' ? (
          <>
            <Button variant="outline" onClick={onClose}>
             {t('Cancel')}
            </Button>
            <Button type="submit" form="transfer-form" disabled={!options.length}>
             {t('Review Transfer')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={() => setStep('edit')} disabled={saving}>
             {t('Back')}
            </Button>
            <Button onClick={confirm} loading={saving}>
             {t('Confirm Transfer')}
            </Button>
          </>
        )
      }
    >
      {step === 'edit' ? (
        <form id="transfer-form" noValidate onSubmit={review} className="flex flex-col gap-5">
          <div className="rounded-md border border-border-subtle bg-muted px-4 py-3 text-small">
            <span className="text-fg-muted">{t('Current branch:')} </span>
            <span className="font-medium text-fg">
              {staff.branch.name} ({staff.branch.code})
            </span>
          </div>
          {staff.teaching?.length > 0 && (
            <Alert variant="warning" title={t('{name} teaches {length} class{v3}', { name: staff.name, length: staff.teaching.length, v3: staff.teaching.length === 1 ? '' : 'es' })}>
              <p className="mb-2">{t('A transfer does not change their teaching: they keep these assignments in every branch. Review them under Teaching if they should end.')}</p>
              <TeachingList items={staff.teaching} />
            </Alert>
          )}
          {!options.length && <Alert variant="warning">{t('Your school has no other active branch to transfer to.')}</Alert>}
          <Select
            label={t('Destination branch')}
            required
            placeholder={t('Choose a branch')}
            options={options}
            value={form.branchId}
            onChange={(e) => set('branchId', e.target.value)}
            error={errors.branchId}
          />
          <Input
            label={t('Takes effect on')}
            type="date"
            required
            min={staff.earliestTransferDate}
            max={staff.latestTransferDate}
            value={form.effectiveFrom}
            onChange={(e) => set('effectiveFrom', e.target.value)}
            error={errors.effectiveFrom}
            hint={
              staff.timedChanges
                ? t('Today or later. Until then the staff member works at the current branch; an open check-in can still be checked out there.')
                : t('{earliestText} at the earliest. From 00:00 ({timeZone}). Until then the staff member works at the current branch; an open check-in can still be checked out there that day.', { earliestText: earliestText(staff.earliestTransferDate, staff.effectiveDelayDays), timeZone: staff.timeZone })
            }
          />
          {staff.timedChanges && (
            <Input
              label={t('Effective time')}
              type="time"
              required
              value={form.effectiveTime ?? ''}
              onChange={(e) => set('effectiveTime', e.target.value)}
              error={errors.effectiveTime}
              hint={effectiveTimeHint('transfer', staff.timeZone)}
            />
          )}
          {form.branchId && (
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-1 text-label text-fg">{t('Shifts at the new branch')}</legend>
              {shifts.status === 'loading' && <Spinner size="sm" label={t('Loading the branch\'s shifts')} />}
              {shifts.status === 'error' && <p className="text-small text-error-fg">{t('The branch\'s shifts could not be loaded. Try again.')}</p>}
              {shifts.status === 'ready' && !shifts.schedule && (
                <p className="text-small text-fg-muted">{t('This branch has no schedule in effect on this date. The staff member starts with no shifts; its Manager can assign them later.')}</p>
              )}
              {shifts.status === 'ready' && shifts.schedule && (
                <>
                  <p className="text-small text-fg-muted">{t('Choose none to let the branch\'s Manager assign shifts later (until then the staff member cannot check in there).')}</p>
                  <ShiftPicker shifts={shifts.list} chosen={form.shifts} problems={{ ...problems, ...Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('shifts.'))) }} onChange={(v) => set('shifts', v)} />
                </>
              )}
            </fieldset>
          )}
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3 text-body">
            <span className="font-medium text-fg">
              {staff.branch.name} ({staff.branch.code})
            </span>
            <ArrowRight aria-label={t('to')} className="size-4 text-fg-muted rtl:-scale-x-100" />
            <span className="font-medium text-fg">
              {destination?.name} ({destination?.code})
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-3 text-small sm:grid-cols-[10rem_1fr]">
            <dt className="text-fg-muted">{t('Staff member')}</dt>
            <dd className="text-fg">
             {t('{name} · {staffId} (the Staff ID does not change)', { name: staff.name, staffId: staff.staffId })}
            </dd>
            <dt className="text-fg-muted">{t('Takes effect')}</dt>
            <dd className="text-fg">
             {t('{effectiveFrom} at', { effectiveFrom: form.effectiveFrom })} {staff.timedChanges ? form.effectiveTime : '00:00'} ({staff.timeZone})
            </dd>
            <dt className="text-fg-muted">{t('Shifts at the new branch')}</dt>
            <dd className="text-fg">{summary.length ? summary.map((line) => <div key={line}>{line}</div>) : t('None yet (the branch’s Manager assigns them)')}</dd>
          </dl>
          <Alert variant="info">
           {t('Past attendance stays with the branch where it was recorded. Assignment changes scheduled from this date are cancelled. The staff member and the new branch’s Managers are notified.')}
          </Alert>
        </div>
      )}
    </Modal>
  );
}
