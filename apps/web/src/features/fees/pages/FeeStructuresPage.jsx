import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { History, Pencil, Plus, Receipt } from 'lucide-react';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, ErrorState, Input, Modal, Select, Table, TableActions, TableBody, TableCell, TableEmpty, TableHead, TableHeaderCell, TableLoading, TableRow, Tabs, Textarea } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { requestFailure } from '../../../hooks/useDialogForm.js';
import { FeePage, Money, useFeeRole } from '../components/FeeShell.jsx';
import { createStructure, endAdjustment, endLevelFee, loadExamFees, loadLevelFees, loadStructures, saveExamFees, updateStructure } from '../data/feeApi.js';
import { ReasonModal } from '../components/FeeDialogs.jsx';
import { AdjustmentModal, FamilyFeeModal, SectionFeeModal } from '../components/FeeForms.jsx';
import { FamilyFeesPanel, SectionFeesPanel, StudentFeesPanel } from '../components/FeeLevelPanels.jsx';
import { dayText, fromCents, money, monthName, toCents } from '../utils/feeFormat.js';

import { t as tr } from '../../../i18n/index.js';
/** Add or change a class's monthly fee (a change starts from a month not charged yet). */
function StructureModal({ role, open, onClose, onSaved, structure, data, currency }) {
  const editing = Boolean(structure);
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    const nextMonth = structure?.lastChargedMonth ? data.months.find((m) => `${m.value}-01` > structure.lastChargedMonth)?.value : data.months.find((m) => m.value >= data.today.slice(0, 7))?.value;
    setForm({ class: data.classesWithout[0]?.id ?? '', monthlyFee: fromCents(structure?.monthlyFee ?? null), effectiveMonth: editing ? (nextMonth ?? '') : (data.months[0]?.value ?? ''), excluded: structure?.excludedMonths ?? [], notes: structure?.notes ?? '', reason: '', status: structure?.status ?? 'active' });
    setError('');
  }, [open, structure, data, editing]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    const cents = toCents(form.monthlyFee);
    if (cents === null) return setError(tr('Enter the monthly fee.'));
    setSaving(true);
    setError('');
    try {
      if (editing) {
        const body = { excludedMonths: form.excluded, notes: form.notes || null, status: form.status };
        if (cents !== structure.monthlyFee || (structure.upcoming && cents !== structure.upcoming.amount)) Object.assign(body, { monthlyFee: cents, effectiveMonth: form.effectiveMonth, reason: form.reason || null });
        await updateStructure(role, structure.id, body);
      } else {
        await createStructure(role, { class: form.class, monthlyFee: cents, effectiveMonth: form.effectiveMonth, excludedMonths: form.excluded, notes: form.notes || null, academicYear: data.academicYear.id });
      }
      onSaved(editing ? tr('{name}: fee structure saved.', { name: structure.class.name }) : tr('Fee structure added. Monthly fees are generated for its students.'));
    } catch (e) {
      setError(requestFailure(e));
    } finally {
      setSaving(false);
    }
  };
  const charged = (m) => structure?.lastChargedMonth && `${m}-01` <= structure.lastChargedMonth;
  return (
    <Modal open={open} onClose={onClose} size="lg" title={editing ? tr('Edit fee structure · {name}', { name: structure.class.name }) : tr('Add Fee Structure')} description={tr('{v1}. Fees already generated keep their amounts.', { v1: data.academicYear?.name ?? '' })} loading={saving}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>{tr('Cancel')}</Button><Button loading={saving} onClick={save}>{tr('Save')}</Button></div>}>
      <div className="flex flex-col gap-4">
        {!editing && <Select label={tr('Class')} required value={form.class} onChange={(e) => set('class', e.target.value)} options={data.classesWithout.map((c) => ({ value: c.id, label: c.name }))} placeholder={tr('Choose a class')} />}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={tr('Monthly fee ({currency})', { currency })} inputMode="decimal" required value={form.monthlyFee ?? ''} onChange={(e) => set('monthlyFee', e.target.value)} />
          <Select label={editing ? tr('New amount applies from') : tr('Charged from')} value={form.effectiveMonth ?? ''} onChange={(e) => set('effectiveMonth', e.target.value)} options={data.months.filter((m) => !charged(m.value)).map((m) => ({ value: m.value, label: m.label }))} hint={editing ? tr('Months already charged keep their amount.') : tr('Students are charged from their own enrollment month.')} />
        </div>
        {editing && <Input label={tr('Reason for the change (optional)')} value={form.reason ?? ''} onChange={(e) => set('reason', e.target.value)} maxLength={300} />}
        <fieldset>
          <legend className="mb-2 text-small font-medium">{tr('Months without a monthly fee')}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {data.months.map((m) => (
              <Checkbox key={m.value} label={m.label} disabled={charged(m.value)} checked={form.excluded?.includes(m.value) ?? false} onChange={(e) => set('excluded', e.target.checked ? [...form.excluded, m.value] : form.excluded.filter((x) => x !== m.value))} />
            ))}
          </div>
        </fieldset>
        {editing && <Select label={tr('Status')} value={form.status} onChange={(e) => set('status', e.target.value)} options={[{ value: 'active', label: tr('Active: monthly fees are generated') }, { value: 'inactive', label: tr('Inactive: no new monthly fees') }]} />}
        <Textarea label={tr('Notes')} rows={2} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} maxLength={300} />
        {editing && structure.rates.length > 0 && (
          <div>
            <p className="mb-1 inline-flex items-center gap-1.5 text-small font-medium"><History className="size-4" aria-hidden="true" />{tr('Amount history')}</p>
            <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle text-small">
              {structure.rates.map((r) => (
                <li key={r.id} className="flex justify-between gap-2 px-3 py-2">
                  <span>{tr('From')} {monthName(r.effectiveMonth)}{r.reason ? ` · ${r.reason}` : ''}</span>
                  <span className="tabular-nums">{money(r.amount, currency)} <span className="text-caption text-fg-muted">· {r.createdBy}</span></span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && <Alert variant="error">{error}</Alert>}
      </div>
    </Modal>
  );
}

/** Examination fees: class × examination type for the year (empty: no fee). */
function ExamFeesCard({ role, currency, onNotice }) {
  const [version, setVersion] = useState(0);
  const data = useApiData(() => loadExamFees(role), `exam-fees|${version}`);
  const [values, setValues] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (data.data) setValues(Object.fromEntries(data.data.rates.map((r) => [`${r.classId}|${r.examTypeId}`, fromCents(r.amount)])));
  }, [data.data]);
  if (data.status === 'error' && !data.data) return <ErrorState title={tr('Examination fees could not be loaded')} onRetry={data.retry} />;
  const d = data.data;
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const rates = [];
      for (const c of d.classes) for (const t of d.examTypes) {
        const key = `${c.id}|${t.id}`;
        const v = values[key];
        const had = d.rates.find((r) => r.classId === c.id && r.examTypeId === t.id);
        if ((v ?? '') === '') {
          if (had) rates.push({ class: c.id, examType: t.id, amount: null });
          continue;
        }
        const cents = toCents(v);
        if (cents === null) throw Object.assign(new Error(tr('{name} · {type}: enter an amount.', { name: c.name, type: t.name })), { status: 400 });
        if (!had || had.amount !== cents) rates.push({ class: c.id, examType: t.id, amount: cents });
      }
      await saveExamFees(role, { rates });
      onNotice(tr('Examination fees saved. Students assigned to scheduled examinations are charged.'));
      setVersion((n) => n + 1);
    } catch (e) {
      setError(e.status === 400 && !e.code ? e.message : requestFailure(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card as="section">
      <CardHeader title={tr('Examination fees')} description={tr('Charged to each student when they are assigned to a scheduled examination of the type. Separate from monthly fees.')} action={d?.canEdit && <Button size="sm" loading={saving} onClick={save}>{tr('Save examination fees')}</Button>} />
      {!d ? (
        <div className="p-5"><TableLoading columns={3} /></div>
      ) : !d.examTypes.length ? (
        <p className="p-5 text-small text-fg-muted">{tr('Add examination types under Examinations → Types & Periods first.')}</p>
      ) : (
        <>
        {/* Phones: one block per class with a field per examination type. */}
        <div className="flex flex-col divide-y divide-border-subtle px-5 pb-5 pt-3 md:hidden">
          {d.classes.map((c) => (
            <fieldset key={c.id} className="py-3">
              <legend className="mb-2 text-small font-medium">{c.name}</legend>
              <div className="grid grid-cols-2 gap-2">
                {d.examTypes.map((t) => {
                  const key = `${c.id}|${t.id}`;
                  return d.canEdit ? (
                    <Input key={t.id} label={t.name} size="sm" inputMode="decimal" placeholder={tr('No fee')} value={values[key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
                  ) : (
                    <div key={t.id} className="text-small"><span className="block text-caption text-fg-muted">{t.name}</span><span className="tabular-nums">{values[key] ? money(toCents(values[key]), currency) : '—'}</span></div>
                  );
                })}
              </div>
            </fieldset>
          ))}
          {error && <Alert variant="error" className="mt-3">{error}</Alert>}
        </div>
        <div className="hidden overflow-x-auto px-5 pb-5 pt-3 md:block" role="region" aria-label={tr('Examination fees')} tabIndex={0}>
          <table className="w-full text-small">
            <thead>
              <tr className="text-start text-fg-muted">
                <th className="py-2 pe-3 font-medium">{tr('Class')}</th>
                {d.examTypes.map((t) => <th key={t.id} className="py-2 pe-3 font-medium">{t.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {d.classes.map((c) => (
                <tr key={c.id} className="border-t border-border-subtle">
                  <td className="py-2 pe-3 font-medium">{c.name}</td>
                  {d.examTypes.map((t) => {
                    const key = `${c.id}|${t.id}`;
                    return (
                      <td key={t.id} className="py-1.5 pe-3">
                        {d.canEdit ? <Input label={tr('{name} {name2} fee', { name: c.name, name2: t.name })} hideLabel size="sm" inputMode="decimal" placeholder={tr('No fee')} value={values[key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} className="w-28" /> : <span className="tabular-nums">{values[key] ? money(toCents(values[key]), currency) : '—'}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {error && <Alert variant="error" className="mt-3">{error}</Alert>}
        </div>
        </>
      )}
    </Card>
  );
}

/** The fee levels, most general first; a student pays the most specific one that applies. */
const TABS = ['class', 'section', 'family', 'student'];

function Structures({ status }) {
  const role = useFeeRole();
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'class';
  const [version, setVersion] = useState(0);
  const [year, setYear] = useState('');
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const data = useApiData(() => loadStructures(role, year), `structures|${year}|${version}`);
  const levels = useApiData(() => (tab === 'class' ? Promise.resolve(null) : loadLevelFees(role, year)), `level-fees|${year}|${version}|${tab === 'class'}`);
  const d = data.data;
  const currency = status.currency;
  const currentYear = status.academicYears.find((y) => y.status === 'current');
  const done = (message) => {
    setDialog(null);
    setNotice(message);
    setVersion((n) => n + 1);
  };
  const yearPicker = <Select label={tr('Academic year')} hideLabel size="sm" value={year} onChange={(e) => setYear(e.target.value)} options={[{ value: '', label: tr('Current year') }, ...status.academicYears.map((y) => ({ value: y.id, label: y.name }))]} />;
  return (
    <div className="flex flex-col gap-5">
      {notice && <Alert variant="success" onDismiss={() => setNotice('')}>{notice}</Alert>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs
          id="fee-levels"
          label={tr('Fee level')}
          value={tab}
          onChange={(value) => setParams(value === 'class' ? {} : { tab: value }, { replace: true })}
          tabs={[
            { value: 'class', label: tr('Class') },
            { value: 'section', label: tr('Section') },
            { value: 'family', label: tr('Family') },
            { value: 'student', label: tr('Student') },
          ]}
        />
        {tab !== 'class' && yearPicker}
      </div>
      {tab === 'section' && <SectionFeesPanel data={levels} currency={currency} onAdd={() => setDialog({ type: 'section' })} onEdit={(fee) => setDialog({ type: 'section', fee })} onEnd={(fee) => setDialog({ type: 'endLevel', fee, name: fee.section.name })} />}
      {tab === 'family' && <FamilyFeesPanel data={levels} currency={currency} onAdd={() => setDialog({ type: 'family' })} onEdit={(fee) => setDialog({ type: 'family', student: fee.members[0] })} onEnd={(fee) => setDialog({ type: 'endLevel', fee, name: fee.parent || fee.phone })} />}
      {tab === 'student' && <StudentFeesPanel data={levels} currency={currency} onAdd={() => setDialog({ type: 'student' })} onEnd={(fee) => setDialog({ type: 'endStudent', fee })} />}
      {tab === 'class' && (
      <>
      <Card as="section" className="overflow-hidden">
        <CardHeader
          title={tr('Monthly fees by class')}
          description={d?.academicYear ? tr('{name} · a change applies from the month you choose; months already charged keep their amounts.', { name: d.academicYear.name }) : tr('Fee structures belong to an academic year.')}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {yearPicker}
              {d?.canEdit && <Button size="sm" leftIcon={Plus} disabled={!d.classesWithout.length} onClick={() => setDialog({ type: 'form' })}>{tr('Add Fee Structure')}</Button>}
            </div>
          }
        />
        {data.status === 'error' && !d ? (
          <ErrorState title={tr('Fee structures could not be loaded')} onRetry={data.retry} />
        ) : (
          <>
          {/* Phones: one card per class instead of a seven-column table. */}
          <div className="mt-4 md:hidden">
            {!d && <div className="px-5"><TableLoading columns={2} /></div>}
            {d && !d.items.length && (
              <div className="px-5 py-8 text-center">
                <Receipt className="mx-auto size-8 text-fg-muted" aria-hidden="true" />
                <p className="mt-2 font-medium">{tr('No fee structures yet')}</p>
                <p className="text-small text-fg-muted">{d.canEdit ? tr('Add the monthly fee of each class. Monthly fees are then generated on the 1st of every month.') : tr('Your School Owner has not set the fees yet.')}</p>
              </div>
            )}
            {d?.items.length > 0 && (
              <ul className="divide-y divide-border-subtle border-y border-border-subtle" aria-label={tr('Monthly fee per class')}>
                {d.items.map((s) => (
                  <li key={s.id} className="flex flex-col gap-2 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium">{s.class.name}</p>
                        <Badge variant={s.status === 'active' ? 'success' : 'neutral'}>{s.status === 'active' ? tr('Active') : tr('Inactive')}</Badge>
                      </div>
                      <div className="text-end">
                        <Money value={s.monthlyFee} currency={currency} className="text-body font-semibold" />
                        <span className="block text-caption text-fg-muted">{tr('Monthly fee')}</span>
                        {s.upcoming && <span className="block text-caption text-fg-muted">{money(s.upcoming.amount, currency)} {tr('from')} {monthName(s.upcoming.effectiveMonth)}</span>}
                      </div>
                    </div>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-small">
                      <dt className="text-fg-muted">{tr('Examination fee')}</dt>
                      <dd className="text-end">{s.examFees.length ? s.examFees.map((e) => <span key={e.id} className="block"><Money value={e.amount} currency={currency} /> <span className="text-caption text-fg-muted">{e.examType.name}</span></span>) : '—'}</dd>
                      <dt className="text-fg-muted">{tr('Months without fee')}</dt>
                      <dd className="text-end">{s.excludedMonths.length ? s.excludedMonths.map(monthName).join(', ') : '—'}</dd>
                    </dl>
                    {d.canEdit ? <Button size="sm" variant="outline" leftIcon={Pencil} className="self-start" onClick={() => setDialog({ type: 'form', structure: s })}>{tr('Edit')}</Button> : <span className="text-caption text-fg-muted">{tr('Charged')} {s.charged}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="mt-4 hidden overflow-x-auto md:block" role="region" aria-label={tr('Fee structures')} tabIndex={0}>
            <Table caption={tr('Monthly fee per class')}>
              <TableHead>
                <TableRow interactive={false}>
                  <TableHeaderCell>#</TableHeaderCell>
                  <TableHeaderCell>{tr('Class')}</TableHeaderCell>
                  <TableHeaderCell align="right">{tr('Monthly fee')}</TableHeaderCell>
                  <TableHeaderCell align="right">{tr('Examination fee')}</TableHeaderCell>
                  <TableHeaderCell>{tr('Months without fee')}</TableHeaderCell>
                  <TableHeaderCell>{tr('Status')}</TableHeaderCell>
                  <TableHeaderCell align="right">{tr('Actions')}</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!d && <TableLoading columns={7} />}
                {d && !d.items.length && <TableEmpty columns={7} icon={Receipt} title={tr('No fee structures yet')} description={d.canEdit ? tr('Add the monthly fee of each class. Monthly fees are then generated on the 1st of every month.') : tr('Your School Owner has not set the fees yet.')} />}
                {d?.items.map((s, i) => (
                  <TableRow key={s.id}>
                    <TableCell className="tabular-nums text-fg-muted">{i + 1}</TableCell>
                    <TableCell className="font-medium">{s.class.name}</TableCell>
                    <TableCell align="right">
                      <Money value={s.monthlyFee} currency={currency} />
                      {s.upcoming && <span className="block text-caption text-fg-muted">{money(s.upcoming.amount, currency)} {tr('from')} {monthName(s.upcoming.effectiveMonth)}</span>}
                    </TableCell>
                    <TableCell align="right">{s.examFees.length ? s.examFees.map((e) => <span key={e.id} className="block text-small"><Money value={e.amount} currency={currency} /> <span className="text-caption text-fg-muted">{e.examType.name}</span></span>) : '—'}</TableCell>
                    <TableCell className="text-small">{s.excludedMonths.length ? s.excludedMonths.map(monthName).join(', ') : '—'}</TableCell>
                    <TableCell><Badge variant={s.status === 'active' ? 'success' : 'neutral'}>{s.status === 'active' ? tr('Active') : tr('Inactive')}</Badge></TableCell>
                    <TableCell align="right">
                      <TableActions>
                        {d.canEdit ? <Button size="sm" variant="outline" leftIcon={Pencil} onClick={() => setDialog({ type: 'form', structure: s })}>{tr('Edit')}</Button> : <span className="text-caption text-fg-muted">{tr('Charged')} {s.charged}</span>}
                      </TableActions>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          </>
        )}
        {d && <p className="px-5 pb-4 pt-2 text-caption text-fg-muted">{tr('Today')} {dayText(d.today)} {tr('· students are charged from their enrollment month. A section, family or student fee on the other tabs takes the place of the class fee.')}</p>}
      </Card>
      <ExamFeesCard role={role} currency={currency} onNotice={setNotice} />
      </>
      )}
      {d?.academicYear && <StructureModal role={role} open={dialog?.type === 'form'} structure={dialog?.structure} data={d} currency={currency} onClose={() => setDialog(null)} onSaved={done} />}
      <SectionFeeModal role={role} open={dialog?.type === 'section'} fee={dialog?.fee} data={levels.data} currency={currency} onClose={() => setDialog(null)} onDone={() => done(tr('Section fee saved. Months already charged keep their amounts.'))} />
      <FamilyFeeModal role={role} open={dialog?.type === 'family'} student={dialog?.student} data={levels.data} currency={currency} onClose={() => setDialog(null)} onDone={() => done(tr('Family fee saved. Months already charged keep their amounts.'))} />
      <AdjustmentModal role={role} open={dialog?.type === 'student'} year={currentYear} currency={currency} onClose={() => setDialog(null)} onDone={(r) => done(r.changed ? tr('Student fee saved; {count} unpaid months updated.', { count: r.changed }) : tr('Student fee saved.'))} />
      <ReasonModal open={dialog?.type === 'endLevel'} onClose={() => setDialog(null)} title={tr('End the fee of {name}?', { name: dialog?.name ?? '' })} description={tr('Months charged from now on use the next fee that applies. Fees already charged keep their amounts.')} confirmLabel={tr('End fee')} run={({ reason }) => endLevelFee(role, dialog.fee.id, reason)} onDone={() => done(tr('Fee ended.'))} />
      <ReasonModal open={dialog?.type === 'endStudent'} onClose={() => setDialog(null)} title={tr('End the fee of {name}?', { name: dialog?.fee?.student.name ?? '' })} description={tr('Months charged from now on use the next fee that applies. Fees already charged keep their amounts.')} confirmLabel={tr('End fee')} run={({ reason }) => endAdjustment(role, dialog.fee.id, reason)} onDone={() => done(tr('Fee ended.'))} />
    </div>
  );
}

export default function FeeStructuresPage() {
  return (
    <FeePage title={tr('Fee Structures')} description={tr('Monthly fees by class, section, family and student, and examination fees by class and examination type.')}>
      {(status) => <Structures status={status} />}
    </FeePage>
  );
}
