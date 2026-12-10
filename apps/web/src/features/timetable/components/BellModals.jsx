import { useId, useState } from 'react';
import { Plus, Trash2, Wand2 } from 'lucide-react';
import { Alert, Button, Checkbox, Input, Modal, Select, Textarea } from '../../../components/ui';
import { requestFailure, useDialogForm } from '../../../hooks/useDialogForm.js';
import { formatFullDay } from '../../../lib/format.js';
import { clean, WEEK, WEEKDAY_SHORT } from '../../academic-calendar/utils/calendarRules.js';
import { useApiData } from '../../../hooks/useApiData.js';
import { createBellSchedule, loadSchoolWeek, saveBellTimes, updateBellSchedule } from '../data/timetableApi.js';
import {
  BELL_NAME_MAX,
  bellWeekWarnings,
  defaultBellDays,
  generatePeriods,
  MAX_PERIOD_NUMBER,
  periodsBody,
  QUICK_FILL_DEFAULTS,
  shiftLabel,
  shiftSeed,
  validatePeriodRows,
} from '../utils/timetableRules.js';

import { t } from '../../../i18n/index.js';
const failure = (error) => requestFailure(error);

function Footer({ formId, saving, onClose, label }) {
  return (
    <>
      <Button variant="outline" onClick={onClose} disabled={saving}>
       {t('Cancel')}
      </Button>
      <Button type="submit" form={formId} loading={saving}>
        {label}
      </Button>
    </>
  );
}

/**
 * Create (bell null) or rename a bell schedule. The Owner chooses, when creating, the whole school or
 * one branch; a Manager's is their branch's. When creating, it can start from a staff shift (Staff
 * Schedule): a one-time copy of its name, school days and times; nothing stays linked.
 * onSaved(bell, seed): seed (from shiftSeed) when started from a shift.
 */
export function BellScheduleModal({ role, bell, branches, open, onClose, onSaved }) {
  const formId = useId();
  const owner = role === 'OWNER';
  const form = useDialogForm(open, { name: bell?.name ?? '', description: bell?.description ?? '', branch: '', shift: '' }, failure);
  const v = form.values;
  const week = useApiData(() => (open && !bell ? loadSchoolWeek(role, { branch: v.branch }) : Promise.resolve(null)), `week|${role}|${open && !bell}|${v.branch}`);
  const shifts = week.data?.shifts ?? [];
  const shiftKey = (s) => `${s.branch?.id ?? ''}|${s.key}`;
  const chosen = shifts.find((s) => shiftKey(s) === v.shift) ?? null;
  const chooseShift = (value) => {
    form.set('shift', value);
    const s = shifts.find((x) => shiftKey(x) === value);
    if (s && !clean(v.name)) form.set('name', s.name);
  };
  const saved = (b) => onSaved(b, chosen ? shiftSeed(chosen, week.data?.schoolDays ?? []) : null);
  const save = () => {
    const name = clean(v.name);
    const problems = {};
    if (!name) problems.name = t('Name is required, e.g. Primary – full day.');
    else if (name.length > BELL_NAME_MAX) problems.name = t('At most {BELL_NAME_MAX} characters.', { BELL_NAME_MAX });
    const description = clean(v.description) || null;
    if (bell) {
      const body = Object.fromEntries(Object.entries({ name, description }).filter(([k, value]) => value !== (bell[k] || null)));
      if (!Object.keys(body).length) return onSaved(bell);
      return form.submit(problems, ['name', 'description'], () => updateBellSchedule(role, bell.id, body), onSaved);
    }
    return form.submit(problems, ['name', 'description', 'branch'], () => createBellSchedule(role, { name, description, ...(owner && v.branch && { branch: v.branch }) }), saved);
  };
  const field = (name) => ({ id: `${formId}-${name}`, value: v[name], error: form.errors[name], onChange: (e) => form.set(name, e.target.value) });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={bell ? t('Edit Bell Schedule') : t('Add Bell Schedule')}
      description={t('The lesson and break times of a school day. Classes follow it through their timetable. Staff working hours are set separately, in Staff Schedule.')}
      loading={form.saving}
      error={form.formError}
      footer={<Footer formId={formId} saving={form.saving} onClose={onClose} label={bell ? t('Save Changes') : t('Add Bell Schedule')} />}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-col gap-4">
        <Input label={t('Name')} required autoComplete="off" placeholder={t('Primary – full day')} hint={t('The lesson times of a school day, e.g. by level or by half day.')} {...field('name')} />
        {!bell && owner && (
          <Select
            label={t('For')}
            options={[{ value: '', label: t('The whole school (every branch can use it)') }, ...(branches ?? []).map((b) => ({ value: b.id, label: t('{name} only', { name: b.name }) }))]}
            hint={t('A branch’s own schedule can also be managed by its Manager.')}
            {...field('branch')}
            onChange={(e) => {
              form.set('branch', e.target.value);
              form.set('shift', '');
            }}
          />
        )}
        {!bell && (
          <Select
            id={`${formId}-shift`}
            label={t('Start from a staff shift')}
            options={[
              { value: '', label: shifts.length ? t('No, I will set the times myself') : week.data ? 'No staff shifts yet' : 'Loading staff shifts…' },
              ...shifts.map((s) => ({ value: shiftKey(s), label: shiftLabel(s, owner && !v.branch) })),
            ]}
            value={v.shift}
            disabled={!shifts.length}
            hint={t('Optional. Fills in lessons that fit in the shift on its school days; you can change them before saving. Later shift changes do not change the bell schedule.')}
            onChange={(e) => chooseShift(e.target.value)}
          />
        )}
        <Textarea label={t('Description')} rows={2} hint={t('Optional.')} {...field('description')} />
      </form>
    </Modal>
  );
}

const toRows = (periods) => (periods ?? []).map((p) => ({ kind: p.kind, number: p.number, name: p.name ?? '', days: [...p.days], start: p.start, end: p.end, mainBreak: Boolean(p.mainBreak) }));

/** Quick fill: lessons of equal length with a main break, on `days`. Replaces the rows. */
function QuickFill({ onFill, days, seed }) {
  const id = useId();
  const [s, setS] = useState(() => ({
    start: seed?.start ?? '07:30',
    lessonMinutes: String(QUICK_FILL_DEFAULTS.lessonMinutes),
    lessons: String(seed?.lessons || 7),
    breakAfter: String(seed ? seed.breakAfter : QUICK_FILL_DEFAULTS.breakAfter),
    breakMinutes: String(QUICK_FILL_DEFAULTS.breakMinutes),
  }));
  const set = (k) => (e) => setS((c) => ({ ...c, [k]: e.target.value }));
  return (
    <fieldset className="grid grid-cols-2 gap-3 rounded-md border border-border p-3 sm:grid-cols-6">
      <legend className="px-1 text-small font-medium text-fg">{t('Quick fill')}</legend>
      <Input id={`${id}-s`} label={t('First lesson')} type="time" value={s.start} onChange={set('start')} />
      <Input id={`${id}-l`} label={t('Lesson (min)')} type="number" min={5} max={240} value={s.lessonMinutes} onChange={set('lessonMinutes')} />
      <Input id={`${id}-n`} label={t('Lessons')} type="number" min={1} max={MAX_PERIOD_NUMBER} value={s.lessons} onChange={set('lessons')} />
      <Input id={`${id}-a`} label={t('Break after')} type="number" min={0} max={MAX_PERIOD_NUMBER} value={s.breakAfter} onChange={set('breakAfter')} hint={t('0: none')} />
      <Input id={`${id}-b`} label={t('Break (min)')} type="number" min={0} max={240} value={s.breakMinutes} onChange={set('breakMinutes')} />
      <div className="flex items-end">
        <Button
          variant="outline"
          leftIcon={Wand2}
          onClick={() =>
            onFill(
              generatePeriods({
                start: s.start,
                lessonMinutes: Number(s.lessonMinutes),
                lessons: Number(s.lessons),
                breakAfter: Number(s.breakAfter),
                breakMinutes: Number(s.breakMinutes),
                days,
              }),
            )
          }
        >
         {t('Fill')}
        </Button>
      </div>
    </fieldset>
  );
}

/**
 * New times for a bell schedule from a date: lessons (numbered periods) and breaks, each on chosen
 * weekdays (different days may differ, e.g. a short Thursday). The main break splits the day into
 * the two halves Managers take attendance for. `start`: the version to start from (current times);
 * `seed`: settings from a staff shift (shiftSeed) for a new schedule. New rows get the school days of
 * the Academic Calendar; the rows are compared with the school days and staff shifts (warnings only).
 */
export function BellTimesModal({ role, bell, start, seed, earliest, open, onClose, onSaved }) {
  const formId = useId();
  const seeded = () =>
    seed && !start?.periods?.length && seed.lessons
      ? generatePeriods({ start: seed.start, lessonMinutes: QUICK_FILL_DEFAULTS.lessonMinutes, lessons: seed.lessons, breakAfter: seed.breakAfter, breakMinutes: QUICK_FILL_DEFAULTS.breakMinutes, days: seed.days })
      : toRows(start?.periods);
  const form = useDialogForm(open, { effectiveFrom: earliest, rows: seeded() }, failure);
  const rows = form.values.rows;
  const week = useApiData(
    () => (open ? loadSchoolWeek(role, { branch: bell?.branch?.id, date: form.values.effectiveFrom || earliest }) : Promise.resolve(null)),
    `week|${role}|${open}|${bell?.branch?.id ?? ''}|${form.values.effectiveFrom || earliest}`,
  );
  const newDays = defaultBellDays(week.data);
  const warnings = bellWeekWarnings(rows, week.data);
  const setRows = (next) => form.set('rows', next);
  const update = (i, patch) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const nextNumber = () => Math.min(MAX_PERIOD_NUMBER, Math.max(0, ...rows.filter((r) => r.kind === 'lesson').map((r) => r.number || 0)) + 1);
  const lastEnd = rows.length ? rows[rows.length - 1].end : '07:30';
  const add = (kind) => setRows([...rows, { kind, number: kind === 'lesson' ? nextNumber() : null, name: kind === 'break' ? 'Break' : '', days: rows.length ? [...rows[rows.length - 1].days] : [...newDays], start: lastEnd, end: '', mainBreak: false }]);
  const rowError = (i) => form.errors[`periods.${i}`];

  const save = () => {
    const problems = validatePeriodRows(rows);
    if (!form.values.effectiveFrom) problems.effectiveFrom = t('Choose the date the times apply from.');
    else if (form.values.effectiveFrom < earliest) problems.effectiveFrom = t('Choose {earliest} or a later date.', { earliest });
    const fields = ['effectiveFrom', 'periods', ...rows.map((_, i) => `periods.${i}`)];
    return form.submit(problems, fields, () => saveBellTimes(role, bell.id, { effectiveFrom: form.values.effectiveFrom, periods: periodsBody(rows) }), onSaved);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={t('Times of {v1}', { v1: bell?.name ?? 'the bell schedule' })}
      description={t('Applies from the date you choose until the next change. Days before {formatFullDay} keep their times.', { formatFullDay: formatFullDay(earliest) })}
      loading={form.saving}
      error={form.formError}
      footer={<Footer formId={formId} saving={form.saving} onClose={onClose} label={t('Save Times')} />}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-col gap-4">
        <Input
          id={`${formId}-from`}
          label={t('Applies from')}
          type="date"
          required
          min={earliest}
          value={form.values.effectiveFrom}
          error={form.errors.effectiveFrom}
          onChange={(e) => form.set('effectiveFrom', e.target.value)}
          fieldClassName="max-w-xs"
        />
        {seed && (
          <Alert variant="info" title={t('Started from the {name} shift ({start}–{end})', { name: seed.name, start: seed.start, end: seed.end })}>
            {seed.lessons ? t('{lessons} lessons of {lessonMinutes} minutes fit in it. Change anything before saving; the shift itself is not changed.', { lessons: seed.lessons, lessonMinutes: QUICK_FILL_DEFAULTS.lessonMinutes }) : t('No lesson fits in it; set the times yourself.')}
          </Alert>
        )}
        <QuickFill onFill={setRows} days={newDays} seed={seed} />
        <p className="text-small text-fg-muted">{t('New rows use the school days of the Academic Calendar:')} {newDays.map((d) => WEEKDAY_SHORT[d]).join(', ')}.</p>
        {form.errors.periods && <Alert variant="error">{form.errors.periods}</Alert>}
        <div role="region" aria-label={t('Lessons and breaks')} tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-small">
            <thead>
              <tr className="text-start text-fg-muted">
                <th className="py-2 pe-2 font-medium">{t('Type')}</th>
                <th className="py-2 pe-2 font-medium">{t('Period')}</th>
                <th className="py-2 pe-2 font-medium">{t('Name')}</th>
                <th className="py-2 pe-2 font-medium">{t('Days')}</th>
                <th className="py-2 pe-2 font-medium">{t('Start')}</th>
                <th className="py-2 pe-2 font-medium">{t('End')}</th>
                <th className="py-2 pe-2 font-medium">{t('Main break')}</th>
                <th className="py-2 font-medium">
                  <span className="sr-only">{t('Remove')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={`border-t border-border align-top ${rowError(i) ? 'bg-error-soft' : ''}`} title={rowError(i) || undefined}>
                  <td className="py-2 pe-2">
                    <select
                      aria-label={t('Row {v1} type', { v1: i + 1 })}
                      className="rounded-md border border-border bg-surface px-2 py-1.5"
                      value={r.kind}
                      onChange={(e) => update(i, e.target.value === 'lesson' ? { kind: 'lesson', number: nextNumber(), mainBreak: false, name: '' } : { kind: 'break', number: null, name: 'Break' })}
                    >
                      <option value="lesson">{t('Lesson')}</option>
                      <option value="break">{t('Break')}</option>
                    </select>
                  </td>
                  <td className="py-2 pe-2">
                    {r.kind === 'lesson' ? (
                      <input
                        aria-label={t('Row {v1} period number', { v1: i + 1 })}
                        type="number"
                        min={1}
                        max={MAX_PERIOD_NUMBER}
                        className="w-16 rounded-md border border-border bg-surface px-2 py-1.5"
                        value={r.number ?? ''}
                        onChange={(e) => update(i, { number: e.target.value === '' ? null : Number(e.target.value) })}
                      />
                    ) : (
                      <span className="text-fg-muted">—</span>
                    )}
                  </td>
                  <td className="py-2 pe-2">
                    <input
                      aria-label={t('Row {v1} name', { v1: i + 1 })}
                      className="w-28 rounded-md border border-border bg-surface px-2 py-1.5"
                      placeholder={r.kind === 'break' ? t('Break') : t('Optional')}
                      value={r.name}
                      maxLength={40}
                      onChange={(e) => update(i, { name: e.target.value })}
                    />
                  </td>
                  <td className="py-2 pe-2">
                    <div className="flex flex-wrap gap-1" role="group" aria-label={t('Row {v1} days', { v1: i + 1 })}>
                      {WEEK.map((d) => (
                        <label key={d} className="flex items-center gap-1 rounded border border-border px-1.5 py-1">
                          <input type="checkbox" checked={r.days.includes(d)} onChange={() => update(i, { days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d] })} />
                          <span>{WEEKDAY_SHORT[d]}</span>
                        </label>
                      ))}
                    </div>
                  </td>
                  <td className="py-2 pe-2">
                    <input aria-label={t('Row {v1} start', { v1: i + 1 })} type="time" className="rounded-md border border-border bg-surface px-2 py-1.5" value={r.start} onChange={(e) => update(i, { start: e.target.value })} />
                  </td>
                  <td className="py-2 pe-2">
                    <input aria-label={t('Row {v1} end', { v1: i + 1 })} type="time" className="rounded-md border border-border bg-surface px-2 py-1.5" value={r.end} onChange={(e) => update(i, { end: e.target.value })} />
                  </td>
                  <td className="py-2 pe-2">
                    {r.kind === 'break' && <Checkbox label={t('Main')} checked={r.mainBreak} onChange={(e) => update(i, { mainBreak: e.target.checked })} />}
                  </td>
                  <td className="py-2">
                    <Button size="sm" variant="ghost" aria-label={t('Remove row {v1}', { v1: i + 1 })} onClick={() => setRows(rows.filter((_, k) => k !== i))}>
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {warnings.length > 0 && (
          <Alert variant="warning" title={t('Check against the school week')}>
            <ul className="list-disc ps-5">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
           {t('You can still save.')}
          </Alert>
        )}
        {rows.some((_, i) => rowError(i)) && (
          <Alert variant="error" title={t('Some rows need attention')}>
            <ul className="list-disc ps-5">
              {rows.map((_, i) => rowError(i) && <li key={i}>{t('Row {v1}: {rowError}', { v1: i + 1, rowError: rowError(i) })}</li>)}
            </ul>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" leftIcon={Plus} onClick={() => add('lesson')}>
           {t('Add Lesson')}
          </Button>
          <Button variant="outline" size="sm" leftIcon={Plus} onClick={() => add('break')}>
           {t('Add Break')}
          </Button>
        </div>
        <p className="text-small text-fg-muted">
         {t('Mark one break per day as the main break to split the day into two halves (Managers then take attendance before and after it). Lessons on different days can have different times: add a row for those days.')}
        </p>
      </form>
    </Modal>
  );
}
