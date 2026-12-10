import { useEffect, useId, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Checkbox, FieldError, Input, Modal, Select, Switch } from '../../../components/ui';
import { createSingleFlight } from '../../../lib/singleFlight.js';
import { saveSchedule } from '../data/scheduleApi.js';
import {
  applyShiftTemplate,
  DAY_PRESETS,
  effectiveDateHint,
  effectiveTimeHint,
  effectiveTimeProblem,
  MAX_SHIFTS,
  nextQuarter,
  nextShift,
  SHIFT_TEMPLATES,
  shiftNameOptions,
  presetState,
  rowClockTimes,
  togglePreset,
  toRequestShifts,
  toRow,
  validateSchedule,
  whenText,
  WEEKDAYS,
} from '../utils/scheduleRules.js';

import { t as tr } from '../../../i18n/index.js';
/**
 * Change the branch schedule: a complete new version (effective date, check-out ON/OFF and every
 * shift), starting from the version in effect (or the scheduled one, when there is one). When
 * Platform Settings allow changes at their scheduled time (`page.timedChanges`), a time is chosen
 * too (any time after now, today or later); otherwise the change starts at 00:00 of its date.
 * `page` is the schedule page data from the API. `onSaved(page)` runs after success.
 */
export function ScheduleEditorModal({ page, branchId = null, open, onClose, onSaved }) {
  const formId = useId();
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [effectiveTime, setEffectiveTime] = useState('');
  const [checkOutEnabled, setCheckOutEnabled] = useState(false);
  const [rows, setRows] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  // One save at a time: Enter or a click during a save sends nothing more.
  const [saveOnce] = useState(createSingleFlight);

  // Fresh form each time it opens, from the scheduled version, else the current one, else empty.
  useEffect(() => {
    if (!open || !page) return;
    const base = page.scheduled ?? page.current;
    const start = page.timedChanges && page.now ? nextQuarter(page.now) : null;
    setEffectiveFrom(start?.date ?? page.earliestEffectiveDate);
    setEffectiveTime(start?.time ?? '');
    setCheckOutEnabled(base?.checkOutEnabled ?? false);
    setRows(base ? base.shifts.map(toRow) : [nextShift([])]);
    setErrors({});
    setFormError('');
    setSaving(false);
  }, [open, page]);

  const clear = (key) => errors[key] && setErrors(({ [key]: _removed, ...rest }) => rest);
  const setRow = (index, field, value) => {
    setRows((current) => current.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
    clear(`shifts.${index}.${field}`);
  };
  const toggleDay = (index, day) => {
    const row = rows[index];
    setRow(index, 'days', row.days.includes(day) ? row.days.filter((d) => d !== day) : [...row.days, day]);
  };
  const ALL_DAYS = WEEKDAYS.map((d) => d.value);
  const pickPreset = (index, days) => setRow(index, 'days', togglePreset(rows[index].days, days, ALL_DAYS));
  // Removing a row shifts the indexes of later errors: clear the shift errors and validate again on save.
  const removeRow = (index) => {
    setRows((current) => current.filter((_, i) => i !== index));
    setErrors(({ ...rest }) => Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith('shifts'))));
  };

  function focusFirst(problems) {
    const first = Object.keys(problems)[0];
    if (!first) return;
    const id = first === 'effectiveFrom' ? `${formId}-date` : first === 'effectiveTime' ? `${formId}-time` : first.startsWith('shifts.') ? `${formId}-${first.replaceAll('.', '-')}` : null;
    document.getElementById(id ?? `${formId}-shifts`)?.focus();
  }

  async function save() {
    setFormError('');
    const problems = validateSchedule({ effectiveFrom, rows }, { earliest: page.earliestEffectiveDate, latest: page.latestEffectiveDate });
    const timeProblem = effectiveTimeProblem({ timed: page.timedChanges, date: effectiveFrom, time: effectiveTime, now: page.now });
    if (timeProblem) Object.assign(problems, { effectiveTime: timeProblem });
    setErrors(problems);
    if (Object.keys(problems).length) {
      focusFirst(problems);
      return;
    }
    setSaving(true);
    try {
      const updated = await saveSchedule({ effectiveFrom, ...(page.timedChanges && { effectiveTime }), checkOutEnabled, shifts: toRequestShifts(rows) }, branchId);
      setSaving(false);
      onSaved(updated);
    } catch (error) {
      setSaving(false);
      if (error.details && error.code === 'VALIDATION_ERROR') {
        setErrors(error.details);
        focusFirst(error.details);
      } else setFormError(error.code === 'BRANCH_NOT_OPERATING' || error.status === 0 ? error.message : tr('The schedule could not be saved. Try again.'));
    }
  }

  const shiftField = (index, field, props = {}) => ({
    id: `${formId}-shifts-${index}-${field}`,
    value: rows[index][field],
    onChange: (event) => setRow(index, field, event.target.value),
    error: errors[`shifts.${index}.${field}`],
    ...props,
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr('Change Schedule')}
      description={page && tr('Times are in {timeZone}. A change saves a complete new schedule from the date you choose.', { timeZone: page.timeZone })}
      loading={saving}
      loadingLabel={tr('Saving…')}
      error={formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
           {tr('Cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
           {tr('Save Schedule')}
          </Button>
        </>
      }
    >
      {page && (
        <form
          id={formId}
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            return saveOnce(save);
          }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              id={`${formId}-date`}
              label={tr('Effective from')}
              type="date"
              required
              min={page.earliestEffectiveDate}
              max={page.latestEffectiveDate}
              value={effectiveFrom}
              onChange={(event) => {
                setEffectiveFrom(event.target.value);
                clear('effectiveFrom');
              }}
              error={errors.effectiveFrom}
              hint={effectiveDateHint({
                first: !page.current,
                today: page.today,
                earliest: page.earliestEffectiveDate,
                delayDays: page.effectiveDelayDays,
                what: 'schedule',
                timedChanges: page.timedChanges,
              })}
            />
            {page.timedChanges && (
              <Input
                id={`${formId}-time`}
                label={tr('Effective time')}
                type="time"
                required
                value={effectiveTime}
                onChange={(event) => {
                  setEffectiveTime(event.target.value);
                  clear('effectiveTime');
                }}
                error={errors.effectiveTime}
                hint={effectiveTimeHint('schedule', page.timeZone)}
              />
            )}
            <div className="flex items-end pb-1">
              <Switch
                label={tr('Check-out')}
                description={checkOutEnabled ? tr('ON: staff check out; working hours are calculated.') : tr('OFF: only check-in is recorded.')}
                checked={checkOutEnabled}
                onChange={setCheckOutEnabled}
              />
            </div>
          </div>
          {page.scheduled && (
            <p className="rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-small text-warning-fg">
             {tr('A change is already scheduled from')} {whenText(page.scheduled)}{tr('. Saving replaces it (it is kept in the history as cancelled).')}
            </p>
          )}

          <fieldset className="flex flex-col gap-4" id={`${formId}-shifts`} tabIndex={-1}>
            <legend className="mb-2 text-label text-fg">
             {tr('Shifts')} <span className="text-fg-muted">{tr('(shifts on the same day cannot overlap; no overnight shifts)')}</span>
            </legend>
            {rows.map((row, index) => (
              // Rows have no stable id before saving; the index is the shift's identity in the form.
              <div key={index} className="flex flex-col gap-3 rounded-md border border-border p-4">
                <div className="flex items-start gap-3">
                  <Select
                    label={tr('Shift')}
                    required
                    fieldClassName="flex-1"
                    options={[...(row.name ? [] : [{ value: '', label: tr('Choose a shift') }]), ...shiftNameOptions(row).map((n) => ({ value: n, label: n }))]}
                    {...shiftField(index, 'name')}
                    hint={row.savedName && row.name === row.savedName && !SHIFT_TEMPLATES.some((t) => t.name === row.name) ? tr('Saved earlier under this name; choose one of the shifts to rename it.') : tr('Choosing a shift fills in its usual times; you can change them.')}
                    onChange={(e) => {
                      const value = e.target.value;
                      setRows((current) => current.map((r, i) => (i === index ? applyShiftTemplate(r, value) : r)));
                      ['name', 'start', 'end'].forEach((f) => clear(`shifts.${index}.${f}`));
                    }}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={Trash2}
                    className="mt-7"
                    onClick={() => removeRow(index)}
                    disabled={rows.length === 1}
                    aria-label={tr('Remove shift {v1}', { v1: row.name || index + 1 })}
                  >
                   {tr('Remove')}
                  </Button>
                </div>
                <div role="group" aria-labelledby={`${formId}-days-${index}`} id={`${formId}-shifts-${index}-days`} tabIndex={-1} className="flex flex-col gap-2">
                  <span id={`${formId}-days-${index}`} className="text-label text-fg">
                   {tr('Working days')}
                  </span>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {DAY_PRESETS.map((p) => (
                      <Checkbox key={p.id} label={p.label} {...presetState(row.days, p.days)} onChange={() => pickPreset(index, p.days)} />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {WEEKDAYS.map((day) => (
                      <Checkbox key={day.value} label={day.label} checked={row.days.includes(day.value)} onChange={() => toggleDay(index, day.value)} />
                    ))}
                  </div>
                  {errors[`shifts.${index}.days`] && <FieldError id={`${formId}-days-error-${index}`}>{errors[`shifts.${index}.days`]}</FieldError>}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Input label={tr('Start')} type="time" required {...shiftField(index, 'start')} />
                  <Input label={tr('End')} type="time" required {...shiftField(index, 'end')} />
                  <Input
                    label={tr('Grace (min)')}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    required
                    hint={rowClockTimes(row).late ? tr('Late after {late}', { late: rowClockTimes(row).late }) : tr('Minutes after the start')}
                    {...shiftField(index, 'graceMinutes')}
                  />
                  <Input
                    label={tr('Absent after (min)')}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    required
                    hint={rowClockTimes(row).absent ? tr('Absent if no check-in by {absent}', { absent: rowClockTimes(row).absent }) : tr('Minutes after the start')}
                    {...shiftField(index, 'absenceCutoffMinutes')}
                  />
                </div>
                {errors[`shifts.${index}`] && <FieldError>{errors[`shifts.${index}`]}</FieldError>}
              </div>
            ))}
            {errors.shifts && <FieldError>{errors.shifts}</FieldError>}
            <div>
              <Button
                variant="outline"
                size="sm"
                leftIcon={Plus}
                onClick={() => setRows((current) => [...current, nextShift(current)])}
                disabled={rows.length >= MAX_SHIFTS}
                unavailableReason={!nextShift(rows) ? 'Every shift is already in this schedule.' : undefined}
              >
               {tr('Add Shift')}
              </Button>
            </div>
          </fieldset>
        </form>
      )}
    </Modal>
  );
}
