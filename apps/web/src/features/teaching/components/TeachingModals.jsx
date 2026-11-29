import { useId, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Badge, Button, Checkbox, Input, Modal, RadioGroup, Select, Textarea } from '../../../components/ui';
import { requestFailure, useDialogForm } from '../../../hooks/useDialogForm.js';
import { useApiData } from '../../../hooks/useApiData.js';
import { assignTeaching, createSubject, loadTeachers, saveCurriculum, setAssignmentEnd, updateSubject } from '../data/teachingApi.js';
import { clean, earliestLastDay, validateAssignment, validateSubject, weeklyLessons } from '../utils/teachingRules.js';

import { t as tr } from '../../../i18n/index.js';
const failure = (error) => requestFailure(error);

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

/** Add (subject null) or edit a subject (School Owner). */
export function SubjectModal({ subject, open, onClose, onSaved }) {
  const formId = useId();
  const form = useDialogForm(open, { name: subject?.name ?? '', code: subject?.code ?? '', description: subject?.description ?? '' }, failure);
  const save = () => {
    const values = { name: clean(form.values.name), code: clean(form.values.code).toUpperCase() || null, description: clean(form.values.description) || null };
    const body = subject ? Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== (subject[k] || null))) : values;
    if (subject && !Object.keys(body).length) return onSaved(subject);
    return form.submit(validateSubject(form.values), ['name', 'code', 'description'], () => (subject ? updateSubject(subject.id, body) : createSubject(body)), onSaved);
  };
  const field = (name) => ({ id: `${formId}-${name}`, value: form.values[name], error: form.errors[name], onChange: (e) => form.set(name, e.target.value) });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={subject ? tr('Edit Subject') : tr('Add Subject')}
      description={tr('Subjects are created once and used every academic year, in every branch.')}
      loading={form.saving}
      error={form.formError}
      footer={<Footer formId={formId} saving={form.saving} onClose={onClose} label={subject ? tr('Save Changes') : tr('Add Subject')} />}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Input label={tr('Subject name')} required autoComplete="off" placeholder={tr('Mathematics')} fieldClassName="sm:col-span-2" {...field('name')} />
        <Input label={tr('Code')} autoComplete="off" placeholder={tr('MATH')} hint={tr('Optional, unique.')} {...field('code')} />
        <Textarea label={tr('Description')} rows={2} hint={tr('Optional.')} fieldClassName="sm:col-span-3" {...field('description')} />
      </form>
    </Modal>
  );
}

/**
 * The subjects a class studies, with lessons per week (School Owner or Manager; one list for the
 * class in every branch). No subject chosen: the class is open to every active subject. Subjects
 * still taught in the class cannot be removed (the API says which).
 */
export function CurriculumModal({ role = 'OWNER', cls, curriculum, subjects, open, onClose, onSaved }) {
  const formId = useId();
  const initial = Object.fromEntries((curriculum?.items ?? []).map((i) => [i.subject.id, i.weeklyLessons == null ? '' : String(i.weeklyLessons)]));
  const form = useDialogForm(open, initial, failure);
  const chosen = Object.keys(form.values).filter((id) => form.values[id] !== undefined);
  const options = subjects.filter((s) => s.status === 'active' || chosen.includes(s.id));
  const toggle = (id) => form.set(id, form.values[id] === undefined ? '' : undefined);
  const present = Object.entries(form.values).filter(([, v]) => v !== undefined);
  const save = () => {
    const problems = {};
    const items = present.map(([subject, lessons]) => {
      const n = weeklyLessons(lessons);
      if (Number.isNaN(n)) problems[subject] = tr('Lessons per week: a whole number from 1 to 40, or empty.');
      return { subject, weeklyLessons: Number.isNaN(n) ? null : n };
    });
    return form.submit(problems, [], () => saveCurriculum(cls.id, items, role), onSaved);
  };
  const total = present.reduce((sum, [, v]) => sum + (weeklyLessons(v) || 0), 0);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr('Subjects of {v1}', { v1: cls?.name ?? 'the class' })}
      description={tr('Used every academic year{v1}. Leave everything unticked to allow every active subject.', { v1: role === 'MANAGER' ? ', in every branch of the school (not only yours)' : '' })}
      size="lg"
      loading={form.saving}
      error={form.formError}
      footer={<Footer formId={formId} saving={form.saving} onClose={onClose} label={tr('Save Subjects')} />}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-col gap-3">
        {!options.length && <p className="text-body text-fg-secondary">{tr('Your school has no active subjects yet. Add them under Subjects.')}</p>}
        <ul className="flex flex-col divide-y divide-border">
          {options.map((s) => {
            const on = form.values[s.id] !== undefined;
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <Checkbox label={`${s.name}${s.code ? ` (${s.code})` : ''}`} checked={on} onChange={() => toggle(s.id)} />
                {on && (
                  <Input
                    label={tr('Lessons per week, {name}', { name: s.name })}
                    hideLabel
                    inputMode="numeric"
                    placeholder={tr('Lessons / week')}
                    className="w-36"
                    value={form.values[s.id]}
                    error={form.errors[s.id]}
                    onChange={(e) => form.set(s.id, e.target.value)}
                  />
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-small text-fg-muted">
          {present.length ? tr('{length} subject{v2}, {total} lesson{v4} per week planned.', { length: present.length, v2: present.length === 1 ? '' : 's', total, v4: total === 1 ? '' : 's' }) : tr('Open: every active subject can be taught.')}
        </p>
      </form>
    </Modal>
  );
}

/**
 * Give a staff member teaching in a section: a subject (subject teacher) or the whole section (class
 * teacher). `context`: { role (account), section, subjects: [{ id, name }], fixedRole?, fixedSubject?,
 * earliest, yearEnd, teacher? (preselected) and teacherQuery? (its Staff ID), values? (the form as it was) }. The list shows staff
 * whose job title is a teaching one; "Include other staff" shows everyone (a job title grants
 * nothing). `onRegister(values)` (Managers) registers a new teacher as a staff member of the branch.
 */
export function AssignModal({ context, open, onClose, onSaved, onRegister }) {
  const formId = useId();
  // A teacher just registered is found by their Staff ID (the list shows at most 50).
  const [q, setQ] = useState(context.teacherQuery ?? '');
  const [everyone, setEveryone] = useState(false);
  const initial = { role: context.fixedRole ?? 'subject', subject: context.fixedSubject ?? '', teacher: '', startDate: context.earliest, endDate: '', ...context.values, ...(context.teacher && { teacher: context.teacher }) };
  const form = useDialogForm(open, initial, failure);
  const show = everyone ? 'all' : 'teachers';
  const teachers = useApiData(
    () => (open ? loadTeachers(context.role, { q, academicYear: context.section.academicYear.id, show }) : Promise.resolve(null)),
    `teachers|${open}|${q}|${show}|${context.teacher ?? ''}`,
    { delayMs: 250 },
  );
  const v = form.values;
  const save = () => {
    const body = { role: v.role, teacher: v.teacher, section: context.section.id, ...(v.role === 'subject' && { subject: v.subject }), startDate: v.startDate, ...(v.endDate && { endDate: v.endDate }) };
    return form.submit(validateAssignment(v, { earliest: context.earliest, yearEnd: context.yearEnd }), ['teacher', 'subject', 'startDate', 'endDate', 'role'], () => assignTeaching(context.role, body), onSaved);
  };
  const list = teachers.data?.items ?? [];
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr('Assign teaching in {displayName}', { displayName: context.section.displayName })}
      description={tr('{name} · {name2}. A job title grants nothing: teaching permissions come from this assignment.', { name: context.section.academicYear.name, name2: context.section.branch.name })}
      size="lg"
      loading={form.saving}
      error={form.formError}
      footer={<Footer formId={formId} saving={form.saving} onClose={onClose} label={tr('Assign')} />}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {!context.fixedRole && (
          <RadioGroup
            legend={tr('Role')}
            orientation="horizontal"
            className="sm:col-span-2"
            value={v.role}
            onChange={(value) => form.set('role', value)}
            options={[
              { value: 'subject', label: tr('Subject teacher'), description: tr('Teaches one subject; takes its lesson attendance.') },
              { value: 'class', label: tr('Class teacher'), description: tr('Responsible for the section as a whole.') },
            ]}
          />
        )}
        {v.role === 'subject' && (
          <Select
            id={`${formId}-subject`}
            label={tr('Subject')}
            required
            disabled={Boolean(context.fixedSubject)}
            fieldClassName="sm:col-span-2"
            options={[{ value: '', label: tr('Choose a subject') }, ...context.subjects.map((s) => ({ value: s.id, label: s.name }))]}
            value={v.subject}
            error={form.errors.subject}
            onChange={(e) => form.set('subject', e.target.value)}
          />
        )}
        <Input type="search" label={tr('Find a teacher')} placeholder={tr('Name, Staff ID or phone')} value={q} onChange={(e) => setQ(e.target.value)} fieldClassName="sm:col-span-2" />
        <Select
          id={`${formId}-teacher`}
          label={tr('Teacher')}
          required
          fieldClassName="sm:col-span-2"
          options={[
            { value: '', label: teachers.status === 'loading' && !list.length ? tr('Loading…') : list.length ? 'Choose a teacher' : everyone ? 'No staff found' : 'No teachers found' },
            ...list.map((t) => ({
              value: t.id,
              label: tr('{name} ({staffId}){v3}{v4} · {liveAssignments} assignment{v6}', { name: t.name, staffId: t.staffId, v3: t.jobTitle ? ` · ${t.jobTitle}` : '', v4: context.role === 'OWNER' && t.homeBranch ? ` · ${t.homeBranch.name}` : '', liveAssignments: t.liveAssignments, v6: t.liveAssignments === 1 ? '' : 's' }),
            })),
          ]}
          value={v.teacher}
          error={form.errors.teacher}
          hint={
            (everyone ? tr('Every active staff member') : tr('Staff whose job title is a teaching one (Teacher, Head Teacher…)')) +
            (context.role === 'OWNER' ? ' of the school; their home branch does not change.' : ' of your branch. Teachers from other branches are assigned by your School Owner.')
          }
          onChange={(e) => form.set('teacher', e.target.value)}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
          <Checkbox label={tr('Include staff who are not teachers')} checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
          {onRegister ? (
            <Button size="sm" variant="ghost" leftIcon={UserPlus} onClick={() => onRegister(form.values)} disabled={form.saving}>
             {tr('Register a new teacher')}
            </Button>
          ) : (
            context.role === 'OWNER' && <span className="text-small text-fg-muted">{tr('New teachers are registered by branch Managers under Staff.')}</span>
          )}
        </div>
        <Input id={`${formId}-startDate`} label={tr('First day')} type="date" required min={context.earliest} max={context.yearEnd} value={v.startDate} error={form.errors.startDate} onChange={(e) => form.set('startDate', e.target.value)} />
        <Input id={`${formId}-endDate`} label={tr('Last day')} type="date" min={v.startDate || undefined} max={context.yearEnd} value={v.endDate} error={form.errors.endDate} hint={tr('Optional: empty means until the year ends.')} onChange={(e) => form.set('endDate', e.target.value)} />
      </form>
    </Modal>
  );
}

/** Set an assignment's last day (end it early, or extend it); days before today are fixed. */
export function EndAssignmentModal({ role, assignment, firstEditable, yearEnd, open, onClose, onSaved }) {
  const formId = useId();
  const earliest = assignment ? earliestLastDay(assignment, firstEditable) : '';
  const form = useDialogForm(open, { lastDay: assignment?.endDate ?? earliest, untilYearEnd: false }, failure);
  if (!assignment) return null;
  const save = () => {
    const lastDay = form.values.untilYearEnd ? null : form.values.lastDay;
    const problems = !lastDay && !form.values.untilYearEnd ? { lastDay: tr('Choose the last day.') } : lastDay && lastDay < earliest ? { lastDay: `Choose ${earliest} or later.` } : {};
    return form.submit(problems, ['lastDay'], () => setAssignmentEnd(role, assignment.id, lastDay), onSaved);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr('Change the last day')}
      description={tr('{name}: {v2} in {displayName}. Days that have passed stay as they were.', { name: assignment.teacher.name, v2: assignment.subject ? assignment.subject.name : 'class teacher', displayName: assignment.section.displayName })}
      loading={form.saving}
      error={form.formError}
      footer={<Footer formId={formId} saving={form.saving} onClose={onClose} label={tr('Save')} />}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-col gap-4">
        <Input
          id={`${formId}-lastDay`}
          label={tr('Last day of teaching')}
          type="date"
          disabled={form.values.untilYearEnd}
          min={earliest}
          max={yearEnd}
          value={form.values.lastDay ?? ''}
          error={form.errors.lastDay}
          hint={tr('{earliest} at the earliest. Choosing yesterday ends it today.', { earliest })}
          onChange={(e) => form.set('lastDay', e.target.value)}
        />
        <Checkbox label={tr('Until the end of the year')} checked={form.values.untilYearEnd} onChange={(e) => form.set('untilYearEnd', e.target.checked)} />
      </form>
    </Modal>
  );
}

/** A compact list of live teaching (staff profiles and the transfer warning). */
export function TeachingList({ items, showBranch = true, empty = tr('No teaching assigned.') }) {
  if (!items?.length) return <p className="text-small text-fg-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-1.5 text-small">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-2">
          <Badge variant={a.role === 'class' ? 'info' : 'neutral'}>{a.role === 'class' ? tr('Class teacher') : a.subject.name}</Badge>
          <span className="text-fg">{a.section.displayName}</span>
          {showBranch && <span className="text-fg-muted">{a.branch.name}</span>}
          <span className="text-fg-muted">
            {a.academicYear.name} · {a.endDate ? `${a.startDate} → ${a.endDate}` : tr('from {startDate}', { startDate: a.startDate })}
            {a.state === 'scheduled' && tr(' (scheduled)')}
          </span>
        </li>
      ))}
    </ul>
  );
}
