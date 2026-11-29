import { useId } from 'react';
import { Alert, Button, Checkbox, Input, Modal, Select, Switch, Textarea } from '../../../components/ui';
import { requestFailure, useDialogForm } from '../../../hooks/useDialogForm.js';
import { addPaper, cancelExamination, createExamination, endExamination, updateExamination, updatePaper } from '../data/examApi.js';
import { EXAM_NAME_MAX, examDefaultName, validateExamination } from '../utils/examRules.js';

import { t as tr } from '../../../i18n/index.js';
const failure = (error) => requestFailure(error);
const clean = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const whole = (v, min, max) => {
  const n = Number(String(v).trim());
  return String(v).trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

function Footer({ formId, saving, onClose, label }) {
  return (
    <>
      <Button variant="outline" onClick={onClose} disabled={saving}>
       {tr('Cancel')}
      </Button>
      <Button type="submit" form={formId} loading={saving}>
        {label}
      </Button>
    </>
  );
}

/**
 * Create (detail null) or edit an examination. `options`: from loadExaminationOptions (year, periods,
 * types, classes, branches). `detail`: { examination, classes } when editing. Fields fixed because the
 * examination has started are shown but disabled (the API refuses them too).
 */
export function ExaminationModal({ role, options, detail, open, onClose, onSaved }) {
  const formId = useId();
  const exam = detail?.examination ?? null;
  const locked = exam?.actions.locked ?? [];
  const isLocked = (f) => locked.includes(f);
  const initial = {
    name: exam?.name ?? '',
    description: exam?.description ?? '',
    examType: exam?.examType.id ?? '',
    period: exam?.period?.id ?? '',
    branch: exam ? (exam.branch?.id ?? '') : '',
    startDate: exam?.startDate ?? '',
    endDate: exam?.endDate ?? '',
    stopsLessons: exam?.stopsLessons ?? true,
    stopsTouched: Boolean(exam),
    classes: exam?.classes.map((c) => c.id) ?? [],
  };
  const form = useDialogForm(open, initial, failure);
  const v = form.values;
  const year = options?.academicYear ?? null;
  const type = options?.types.find((t) => t.id === v.examType) ?? (exam && { id: exam.examType.id, name: exam.examType.name });
  const period = options?.periods.find((p) => p.id === v.period) ?? null;
  // The type's choice applies until the person changes the switch themselves.
  const chooseType = (id) => {
    form.set('examType', id);
    const t = options?.types.find((x) => x.id === id);
    if (t && !v.stopsTouched) form.set('stopsLessons', t.stopsLessons);
  };
  const toggleClass = (id, on) => form.set('classes', on ? [...v.classes, id] : v.classes.filter((c) => c !== id));
  const typeOptions = [...(options?.types ?? [])];
  if (exam && !typeOptions.some((t) => t.id === exam.examType.id)) typeOptions.push({ id: exam.examType.id, name: `${exam.examType.name} (inactive)` });
  const periodOptions = [...(options?.periods ?? [])];
  if (exam?.period && !periodOptions.some((p) => p.id === exam.period.id)) periodOptions.push({ id: exam.period.id, name: `${exam.period.name} (inactive)` });

  const save = () => {
    const problems = validateExamination(v, { year, period, today: options?.today, locked, creating: !exam });
    const name = clean(v.name);
    const values = {
      name: name || (exam ? '' : undefined),
      description: clean(v.description) || null,
      examType: v.examType,
      period: v.period || null,
      startDate: v.startDate,
      endDate: v.endDate,
      stopsLessons: v.stopsLessons,
      classes: v.classes,
      ...(role === 'OWNER' && { branch: v.branch || null }),
    };
    const fields = ['name', 'description', 'examType', 'period', 'branch', 'startDate', 'endDate', 'stopsLessons', 'classes'];
    if (exam) {
      const before = { ...initial, description: initial.description || null, period: initial.period || null, branch: initial.branch || null };
      const body = {};
      for (const [k, val] of Object.entries(values)) {
        if (isLocked(k)) continue;
        if (k === 'classes' ? !sameSet(val, before.classes) : val !== before[k]) body[k] = val;
      }
      if (!Object.keys(body).length) return onSaved(detail, false);
      return form.submit(problems, fields, () => updateExamination(role, exam.id, body), (r) => onSaved(r, r.changed));
    }
    if (values.name === undefined) delete values.name;
    return form.submit(problems, fields, () => createExamination(role, { academicYear: year?.id, ...values }), (r) => onSaved(r, true));
  };
  const field = (name) => ({ id: `${formId}-${name}`, value: v[name], error: form.errors[name], disabled: isLocked(name), onChange: (e) => form.set(name, e.target.value) });
  const started = locked.length > 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={exam ? tr('Edit Examination') : tr('New Examination')}
      description={year ? tr('{name}: {startDate} to {endDate}.', { name: year.name, startDate: year.startDate, endDate: year.endDate }) : undefined}
      loading={form.saving}
      error={form.formError}
      footer={<Footer formId={formId} saving={form.saving} onClose={onClose} label={exam ? tr('Save Changes') : tr('Create Draft')} />}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {started && (
          <Alert variant="info" className="sm:col-span-2">
            {isLocked('endDate') ? tr('This examination is over: only its name and description can change.') : tr('This examination has started: its type, period, branches, classes, first day and lessons setting stay as they are. Its last day can be moved (yesterday at the earliest).')}
          </Alert>
        )}
        <Select
          label={tr('Examination type')}
          required
          placeholder={tr('Choose a type')}
          options={typeOptions.map((t) => ({ value: t.id, label: t.name }))}
          {...field('examType')}
          onChange={(e) => chooseType(e.target.value)}
        />
        <Select label={tr('Period')} options={[{ value: '', label: tr('The whole year') }, ...periodOptions.map((p) => ({ value: p.id, label: p.name }))]} hint={period ? tr('{startDate} to {endDate}', { startDate: period.startDate, endDate: period.endDate }) : undefined} {...field('period')} />
        <Input
          label={tr('Name')}
          autoComplete="off"
          maxLength={EXAM_NAME_MAX}
          placeholder={examDefaultName(type, period) || tr('Mid-Term – Term 1')}
          hint={exam ? undefined : tr('Leave empty to use the type and period.')}
          fieldClassName="sm:col-span-2"
          {...field('name')}
        />
        {role === 'OWNER' && (
          <Select
            label={tr('Held in')}
            options={[{ value: '', label: tr('Every branch (school-wide)') }, ...(options?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))]}
            hint={tr('A branch examination stops lessons only in that branch.')}
            fieldClassName="sm:col-span-2"
            {...field('branch')}
          />
        )}
        <Input type="date" label={tr('First day')} required min={year?.startDate} max={year?.endDate} {...field('startDate')} />
        <Input type="date" label={tr('Last day')} required min={v.startDate || year?.startDate} max={year?.endDate} {...field('endDate')} disabled={isLocked('endDate')} />
        <div className="sm:col-span-2">
          <Switch
            label={tr('Stops normal lessons')}
            description={tr('On its days, the classes sitting it have no normal lessons (and no lesson attendance) in the branches holding it. Daily attendance goes on.')}
            checked={v.stopsLessons}
            disabled={isLocked('stopsLessons')}
            onChange={(next) => {
              form.set('stopsLessons', next);
              form.set('stopsTouched', true);
            }}
          />
        </div>
        <fieldset className="sm:col-span-2" disabled={isLocked('classes')}>
          <legend className="mb-2 text-small font-medium text-fg">{tr('Classes sitting it')}</legend>
          {options && !options.classes.length ? (
            <p className="text-small text-fg-muted">{tr('Your school has no active classes yet.')}</p>
          ) : (
            <div className="flex flex-col overflow-hidden rounded-md border border-border">
            {(options?.classes.length ?? 0) > 1 && (() => {
              const ids = options.classes.map((c) => c.id);
              const picked = ids.filter((x) => v.classes.includes(x)).length;
              return (
                <div className="border-b border-border bg-muted px-3 py-2">
                  <Checkbox
                    label={tr('Select all classes ({picked} of {length})', { picked, length: ids.length })}
                    checked={picked === ids.length}
                    indeterminate={picked > 0 && picked < ids.length}
                    onChange={(e) => form.set('classes', e.target.checked ? [...new Set([...v.classes, ...ids])] : v.classes.filter((x) => !ids.includes(x)))}
                  />
                </div>
              );
            })()}
            <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto p-3 sm:grid-cols-2">
              {(options?.classes ?? []).map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.name}
                  description={c.curriculumSubjects ? tr('{curriculumSubjects} subject{v2} in its curriculum', { curriculumSubjects: c.curriculumSubjects, v2: c.curriculumSubjects === 1 ? '' : 's' }) : tr('No curriculum: add papers yourself')}
                  checked={v.classes.includes(c.id)}
                  onChange={(e) => toggleClass(c.id, e.target.checked)}
                />
              ))}
            </div>
            </div>
          )}
          <p className="mt-1.5 text-caption text-fg-muted">{tr('Each class gets a paper for every subject of its curriculum. You can change the papers afterwards.')}</p>
          {form.errors.classes && <p className="mt-1 text-small text-error-fg">{form.errors.classes}</p>}
        </fieldset>
        <Textarea label={tr('Description')} rows={2} maxLength={300} fieldClassName="sm:col-span-2" {...field('description')} />
      </form>
    </Modal>
  );
}

/** Add (paper null) or change a paper. `classes`: the classes sitting the examination; `options`: subjects and limits. */
export function PaperModal({ role, examId, classes, options, paper, classId, open, onClose, onSaved }) {
  const formId = useId();
  const limits = options?.limits ?? { maxMarks: 1000, paperMinutes: 120 };
  const form = useDialogForm(open, { class: classId ?? classes[0]?.id ?? '', subject: '', maxMarks: String(paper?.maxMarks ?? ''), durationMinutes: String(paper?.durationMinutes ?? limits.paperMinutes) }, failure);
  const v = form.values;
  const taken = classes.find((c) => c.id === v.class)?.papers.map((p) => p.subject.id) ?? [];
  const save = () => {
    const problems = {};
    if (!paper && !v.class) problems.class = tr('Choose the class.');
    if (!paper && !v.subject) problems.subject = tr('Choose the subject.');
    const marks = String(v.maxMarks).trim() === '' && !paper ? undefined : whole(v.maxMarks, 1, limits.maxMarks);
    if (marks === null) problems.maxMarks = tr('A whole number from 1 to {maxMarks}.', { maxMarks: limits.maxMarks });
    const minutes = whole(v.durationMinutes, 15, 480);
    if (minutes === null) problems.durationMinutes = tr('A whole number of minutes from 15 to 480.');
    const fields = ['class', 'subject', 'maxMarks', 'durationMinutes'];
    if (paper) {
      const body = {};
      if (marks !== paper.maxMarks) body.maxMarks = marks;
      if (minutes !== paper.durationMinutes) body.durationMinutes = minutes;
      if (!Object.keys(problems).length && !Object.keys(body).length) return onClose();
      return form.submit(problems, fields, () => updatePaper(role, examId, paper.id, body), onSaved);
    }
    return form.submit(problems, fields, () => addPaper(role, examId, { class: v.class, subject: v.subject, ...(marks !== undefined && { maxMarks: marks }), durationMinutes: minutes }), onSaved);
  };
  const field = (name) => ({ id: `${formId}-${name}`, value: v[name], error: form.errors[name], onChange: (e) => form.set(name, e.target.value) });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={paper ? tr('Change Paper: {name}', { name: paper.subject.name }) : tr('Add Paper')}
      description={paper ? undefined : tr('A subject the class sits in this examination.')}
      loading={form.saving}
      error={form.formError}
      footer={<Footer formId={formId} saving={form.saving} onClose={onClose} label={paper ? tr('Save Changes') : tr('Add Paper')} />}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {!paper && (
          <>
            <Select label={tr('Class')} required options={classes.map((c) => ({ value: c.id, label: c.name }))} {...field('class')} />
            <Select
              label={tr('Subject')}
              required
              placeholder={tr('Choose a subject')}
              options={(options?.subjects ?? []).filter((s) => !taken.includes(s.id)).map((s) => ({ value: s.id, label: s.code ? `${s.name} (${s.code})` : s.name }))}
              {...field('subject')}
            />
          </>
        )}
        <Input type="number" inputMode="numeric" label={tr('Marks out of')} min={1} max={limits.maxMarks} placeholder={paper ? undefined : tr('From the examination type')} hint={tr('At most {maxMarks}.', { maxMarks: limits.maxMarks })} {...field('maxMarks')} />
        <Input type="number" inputMode="numeric" label={tr('Length (minutes)')} required min={15} max={480} {...field('durationMinutes')} />
      </form>
    </Modal>
  );
}

/** Cancel (not started) or end early (running) an examination, with an optional reason. */
export function ExamStopModal({ role, exam, mode, open, onClose, onDone }) {
  const formId = useId();
  const form = useDialogForm(open, { reason: '' }, failure);
  const ending = mode === 'end';
  const save = () => {
    const reason = clean(form.values.reason);
    const problems = reason.length > 300 ? { reason: tr('At most 300 characters.') } : {};
    return form.submit(problems, ['reason'], () => (ending ? endExamination(role, exam.id, reason) : cancelExamination(role, exam.id, reason)), onDone);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={ending ? tr('End {v1} Early', { v1: exam?.name ?? '' }) : tr('Cancel {v1}', { v1: exam?.name ?? '' })}
      description={
        ending
          ? tr('Its last day becomes yesterday: from today its classes have their normal lessons again. Past examination days stay as they were.')
          : tr('It comes off the calendar and its classes keep their normal lessons. It is kept, marked cancelled; this cannot be undone.')
      }
      loading={form.saving}
      error={form.formError}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={form.saving}>
           {tr('Keep It')}
          </Button>
          <Button type="submit" form={formId} loading={form.saving} variant="danger">
            {ending ? tr('End Early') : tr('Cancel Examination')}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Textarea label={tr('Reason (optional)')} rows={2} maxLength={300} id={`${formId}-reason`} value={form.values.reason} error={form.errors.reason} onChange={(e) => form.set('reason', e.target.value)} />
      </form>
    </Modal>
  );
}
