import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Input, Modal, RadioGroup, Select, Textarea } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { requestFailure } from '../../../hooks/useDialogForm.js';
import { addCharge, assignDiscount, createAdjustment, createBulkInvoices, createInvoice, loadPolicies, transferStudentBranch } from '../data/feeApi.js';
import { fromCents, money, percent, toCents, yearMonths } from '../utils/feeFormat.js';
import { StudentPicker } from './PaymentDrawer.jsx';

import { t } from '../../../i18n/index.js';
/** A dialog with a form: values, an error, saving, and a submit that maps the values to a request. */
function useForm(open, initial) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) {
      setValues(initial);
      setError('');
      setSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (k, v) => setValues((x) => ({ ...x, [k]: v }));
  const submit = async (request, onDone) => {
    setSaving(true);
    setError('');
    try {
      onDone(await request());
    } catch (e) {
      setError(e.local ? e.message : requestFailure(e));
    } finally {
      setSaving(false);
    }
  };
  return { values, set, error, setError, saving, submit };
}
const fail = (message) => Object.assign(new Error(message), { local: true });
const Footer = ({ onClose, saving, onSave, label = 'Save' }) => (
  <div className="flex justify-end gap-2">
    <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
    <Button loading={saving} onClick={onSave}>{label}</Button>
  </div>
);

/** A student's own monthly fee from a month (an individual adjustment; reason required). */
export function AdjustmentModal({ role, open, onClose, onDone, student, year, currency, standard }) {
  const months = yearMonths(year);
  const f = useForm(open, { monthlyFee: '', fromMonth: months.find((m) => m.value >= new Date().toISOString().slice(0, 7))?.value ?? months[0]?.value ?? '', toMonth: '', reason: '', applyToOpen: true });
  const save = () =>
    f.submit(async () => {
      const cents = toCents(f.values.monthlyFee);
      if (cents === null) throw fail(t('Enter the student’s monthly fee.'));
      if (!f.values.reason.trim()) throw fail(t('Give a reason.'));
      return createAdjustment(role, student.id, { monthlyFee: cents, fromMonth: f.values.fromMonth, toMonth: f.values.toMonth || null, reason: f.values.reason.trim(), applyToOpen: f.values.applyToOpen });
    }, onDone);
  return (
    <Modal open={open} onClose={onClose} title={t('Adjust monthly fee · {v1}', { v1: student?.name ?? '' })} description={standard !== undefined ? t('Class fee: {money}. The original amount is kept with every fee changed.', { money: money(standard, currency) }) : t('The original amount is kept with every fee changed.')} loading={f.saving} footer={<Footer onClose={onClose} saving={f.saving} onSave={save} />}>
      <div className="flex flex-col gap-3">
        <Input label={t('Student\'s monthly fee ({currency})', { currency })} inputMode="decimal" required value={f.values.monthlyFee} onChange={(e) => f.set('monthlyFee', e.target.value)} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label={t('From')} value={f.values.fromMonth} onChange={(e) => f.set('fromMonth', e.target.value)} options={months} />
          <Select label={t('Until')} value={f.values.toMonth} onChange={(e) => f.set('toMonth', e.target.value)} options={[{ value: '', label: t('End of the year') }, ...months]} />
        </div>
        <Checkbox label={t('Also change fees of these months already charged and not paid at all')} checked={f.values.applyToOpen} onChange={(e) => f.set('applyToOpen', e.target.checked)} />
        <Textarea label={t('Reason')} required rows={2} value={f.values.reason} onChange={(e) => f.set('reason', e.target.value)} />
        {f.error && <Alert variant="error">{f.error}</Alert>}
      </div>
    </Modal>
  );
}

/**
 * Adds a charge to a student's account: one month's monthly fee (a month the monthly run did not
 * charge; the amount defaults to the student's usual monthly fee) or another charge (uniform,
 * transport, books…). months: the account's month grid of the current year (null: monthly fees cannot
 * be charged here).
 */
export function ChargeModal({ role, open, onClose, onDone, student, currency, months = null }) {
  const chargeable = (months ?? []).filter((m) => m.state === 'not_charged' || m.state === 'upcoming');
  const first = chargeable.find((m) => m.state === 'not_charged') ?? chargeable[0];
  const f = useForm(open, { type: first ? 'monthly' : 'other', month: first?.month.slice(0, 7) ?? '', title: '', amount: first ? fromCents(first.usualFee) : '', dueDate: '', reason: '' });
  const monthly = f.values.type === 'monthly';
  const chosen = chargeable.find((m) => m.month.slice(0, 7) === f.values.month);
  const pickMonth = (value) => {
    f.set('month', value);
    const m = chargeable.find((x) => x.month.slice(0, 7) === value);
    f.set('amount', fromCents(m?.usualFee));
  };
  const save = () =>
    f.submit(async () => {
      const cents = toCents(f.values.amount);
      if (monthly) {
        if (!f.values.month) throw fail(t('Choose the month.'));
        if (!cents) throw fail(t('Enter the amount.'));
      } else {
        if (!f.values.title.trim()) throw fail(t('Name the charge.'));
        if (!cents) throw fail(t('Enter the amount.'));
      }
      const common = { amount: cents, dueDate: f.values.dueDate || null };
      if (monthly) return addCharge(role, student.id, { type: 'monthly', month: f.values.month, ...common });
      if (!f.values.reason.trim()) throw fail(t('Give a reason.'));
      return addCharge(role, student.id, { type: 'other', title: f.values.title.trim(), reason: f.values.reason.trim(), ...common });
    }, onDone);
  const types = [
    { value: 'monthly', label: t('Monthly fee'), description: chargeable.length ? t('A month not charged yet.') : t('Every month of this year is already charged.'), disabled: !chargeable.length },
    { value: 'other', label: t('Other charge'), description: t('Uniform, transport, books…') },
  ];
  const changed = monthly && chosen?.usualFee != null && toCents(f.values.amount) !== null && toCents(f.values.amount) !== chosen.usualFee;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Add a charge · {v1}', { v1: student?.name ?? '' })}
      description={monthly ? t('Charges the monthly fee of one month, like the monthly run does. Discounts apply.') : t("A separate obligation on the student's account, shown on invoices as another charge.")}
      loading={f.saving}
      footer={<Footer onClose={onClose} saving={f.saving} onSave={save} label={monthly ? t('Charge monthly fee') : t('Add charge')} />}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {months && <RadioGroup legend={t('What to charge')} value={f.values.type} onChange={(v) => f.set('type', v)} options={types} orientation="horizontal" className="sm:col-span-2" />}
        {monthly ? (
          <Select
            label={t('Month')}
            required
            value={f.values.month}
            onChange={(e) => pickMonth(e.target.value)}
            options={chargeable.map((m) => ({ value: m.month.slice(0, 7), label: m.state === 'upcoming' ? t('{month} (upcoming)', { month: m.fullLabel }) : m.fullLabel }))}
            fieldClassName="sm:col-span-2"
          />
        ) : (
          <Input label={t('Charge')} placeholder={t('e.g. Uniform')} required value={f.values.title} onChange={(e) => f.set('title', e.target.value)} fieldClassName="sm:col-span-2" maxLength={80} />
        )}
        <Input
          label={t('Amount ({currency})', { currency })}
          inputMode="decimal"
          required
          value={f.values.amount}
          onChange={(e) => f.set('amount', e.target.value)}
          hint={monthly ? (chosen?.usualFee != null ? t('Usual monthly fee: {money}.', { money: money(chosen.usualFee, currency) }) : t('This class has no monthly fee for that month.')) : undefined}
        />
        <Input label={t('Due date')} type="date" value={f.values.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} hint={monthly ? t("Empty: the month's due day (today at the earliest).") : t('Empty: today.')} />
        {changed && <Alert variant="warning" className="sm:col-span-2">{t("This differs from the usual monthly fee. Managers may only lower it, within the school's limit.")}</Alert>}
        {!monthly && <Textarea label={t('Reason')} required rows={2} value={f.values.reason} onChange={(e) => f.set('reason', e.target.value)} fieldClassName="sm:col-span-2" />}
        {f.error && <Alert variant="error" className="sm:col-span-2">{f.error}</Alert>}
      </div>
    </Modal>
  );
}

/** Gives a student an existing discount policy (within the Owner's limits). */
export function GiveDiscountModal({ role, open, onClose, onDone, student: preset, year, currency }) {
  const policies = useApiData(() => (open ? loadPolicies(role, 'active') : Promise.resolve(null)), `policies-active|${open}`);
  const months = yearMonths(year);
  const [student, setStudent] = useState(preset ?? null);
  useEffect(() => {
    if (open) setStudent(preset ?? null);
  }, [open, preset]);
  const f = useForm(open, { policy: '', startMonth: months.find((m) => m.value >= new Date().toISOString().slice(0, 7))?.value ?? months[0]?.value ?? '', endMonth: '', reason: '', applyToOpen: true });
  const items = (policies.data?.items ?? []).filter((p) => role === 'OWNER' || p.managersAssign);
  const chosen = items.find((p) => p.id === f.values.policy);
  const save = () =>
    f.submit(async () => {
      if (!student) throw fail(t('Choose the student.'));
      if (!f.values.policy) throw fail(t('Choose a discount policy.'));
      if (!f.values.reason.trim()) throw fail(t('Give a reason.'));
      return assignDiscount(role, { student: student.id, policy: f.values.policy, startMonth: f.values.startMonth, endMonth: f.values.endMonth || null, reason: f.values.reason.trim(), applyToOpen: f.values.applyToOpen });
    }, onDone);
  return (
    <Modal open={open} onClose={onClose} title={t('Give a discount')} description={t('Choose one of your school\'s discount or scholarship policies.')} loading={f.saving} footer={<Footer onClose={onClose} saving={f.saving} onSave={save} label={t('Give discount')} />}>
      <div className="flex flex-col gap-3">
        {!preset && (student ? <p className="rounded-md bg-muted p-2 text-small">{student.name} · {student.studentNumber} <button type="button" className="ms-2 text-accent-fg underline" onClick={() => setStudent(null)}>{t('Change')}</button></p> : <StudentPicker role={role} currency={currency} onPick={setStudent} autoFocus={false} />)}
        <Select label={t('Policy')} required value={f.values.policy} onChange={(e) => f.set('policy', e.target.value)} placeholder={items.length ? t('Choose a policy') : t('No policy you may give')} options={items.map((p) => ({ value: p.id, label: `${p.name} · ${p.type === 'percentage' ? percent(p.value) : money(p.value, currency)}` }))} />
        {chosen?.eligibility && <Alert variant="info" title={t('Eligibility')}>{chosen.eligibility}</Alert>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label={t('From')} value={f.values.startMonth} onChange={(e) => f.set('startMonth', e.target.value)} options={months} />
          <Select label={t('Until')} value={f.values.endMonth} onChange={(e) => f.set('endMonth', e.target.value)} options={[{ value: '', label: t('Until revoked') }, ...months]} />
        </div>
        <Checkbox label={t('Also reduce fees of those months already charged and not paid at all')} checked={f.values.applyToOpen} onChange={(e) => f.set('applyToOpen', e.target.checked)} />
        <Textarea label={t('Reason')} required rows={2} value={f.values.reason} onChange={(e) => f.set('reason', e.target.value)} />
        {f.error && <Alert variant="error">{f.error}</Alert>}
      </div>
    </Modal>
  );
}

/** One invoice for a student, or invoices in bulk (a class, a section). Invoices have no deadline. */
export function InvoiceCreateModal({ role, open, onClose, onDone, status, student: preset, mode = 'student' }) {
  const year = status.academicYears.find((y) => y.status === 'current');
  const months = yearMonths(year);
  const [student, setStudent] = useState(preset ?? null);
  useEffect(() => {
    if (open) setStudent(preset ?? null);
  }, [open, preset]);
  const f = useForm(open, { mode: preset ? 'student' : mode, class: '', section: '', from: '', to: '', includeEarlier: true, includeExam: true, includeOther: true, onlyWithBalance: true, issue: true, note: '' });
  const sections = status.sections.filter((s) => !f.values.class || s.classId === f.values.class);
  const save = () =>
    f.submit(async () => {
      const common = { from: f.values.from || null, to: f.values.to || null, includeEarlier: f.values.includeEarlier, includeExam: f.values.includeExam, includeOther: f.values.includeOther, issue: f.values.issue, note: f.values.note.trim() || null };
      if (f.values.mode === 'student') {
        if (!student) throw fail(t('Choose the student.'));
        return { single: await createInvoice(role, { ...common, student: student.id }) };
      }
      if (!f.values.class && !f.values.section) throw fail(t('Choose a class or a section.'));
      return { bulk: await createBulkInvoices(role, { ...common, class: f.values.class || null, section: f.values.section || null, onlyWithBalance: f.values.onlyWithBalance }) };
    }, onDone);
  return (
    <Modal open={open} onClose={onClose} size="lg" title={f.values.mode === 'bulk' ? t('Bulk Invoices') : t('New Invoice')} description={t('Each student gets their own invoice and number. Making an invoice records no payment.')} loading={f.saving} footer={<Footer onClose={onClose} saving={f.saving} onSave={save} label={f.values.issue ? t('Create and issue') : t('Create draft')} />}>
      <div className="flex flex-col gap-3">
        {!preset && (
          <Select label={t('For')} value={f.values.mode} onChange={(e) => f.set('mode', e.target.value)} options={[{ value: 'student', label: t('One student') }, { value: 'bulk', label: t('A class or section (bulk)') }]} />
        )}
        {f.values.mode === 'student' ? (
          !preset && (student ? <p className="rounded-md bg-muted p-2 text-small">{student.name} · {student.studentNumber} <button type="button" className="ms-2 text-accent-fg underline" onClick={() => setStudent(null)}>{t('Change')}</button></p> : <StudentPicker role={role} currency={status.currency} onPick={setStudent} autoFocus={false} />)
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select label={t('Class')} value={f.values.class} onChange={(e) => (f.set('class', e.target.value), f.set('section', ''))} options={[{ value: '', label: t('Choose a class') }, ...status.classes.map((c) => ({ value: c.id, label: c.name }))]} />
            <Select label={t('Section')} value={f.values.section} onChange={(e) => f.set('section', e.target.value)} options={[{ value: '', label: t('Every section') }, ...sections.map((s) => ({ value: s.id, label: `${status.classes.find((c) => c.id === s.classId)?.name ?? ''}${s.name}` }))]} />
            <Checkbox label={t('Only students who still owe something')} checked={f.values.onlyWithBalance} onChange={(e) => f.set('onlyWithBalance', e.target.checked)} />
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select label={t('From month')} value={f.values.from} onChange={(e) => f.set('from', e.target.value)} options={[{ value: '', label: t('Start of the year') }, ...months]} />
          <Select label={t('To month')} value={f.values.to} onChange={(e) => f.set('to', e.target.value)} options={[{ value: '', label: t('Up to now') }, ...months]} />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Checkbox label={t('Include earlier unpaid fees')} checked={f.values.includeEarlier} onChange={(e) => f.set('includeEarlier', e.target.checked)} />
          <Checkbox label={t('Include examination fees')} checked={f.values.includeExam} onChange={(e) => f.set('includeExam', e.target.checked)} />
          <Checkbox label={t('Include other charges')} checked={f.values.includeOther} onChange={(e) => f.set('includeOther', e.target.checked)} />
          <Checkbox label={t('Issue now (gives the number)')} checked={f.values.issue} onChange={(e) => f.set('issue', e.target.checked)} />
        </div>
        <Input label={t('Note on the invoice (optional)')} value={f.values.note} onChange={(e) => f.set('note', e.target.value)} maxLength={300} />
        {f.error && <Alert variant="error">{f.error}</Alert>}
      </div>
    </Modal>
  );
}

/** School Owner: move an enrolled student to a section of another branch (their account goes with them). */
export function MoveBranchModal({ open, onClose, onDone, student, status, currentBranchId }) {
  const f = useForm(open, { section: '', reason: '' });
  const options = status.sections.filter((s) => s.branchId !== currentBranchId).map((s) => ({ value: s.id, label: `${status.branches.find((b) => b.id === s.branchId)?.name ?? ''} · ${status.classes.find((c) => c.id === s.classId)?.name ?? ''}${s.name}` }));
  const save = () =>
    f.submit(async () => {
      if (!f.values.section) throw fail(t('Choose the section in the other branch.'));
      if (f.values.reason.trim().length < 3) throw fail(t('Give a reason.'));
      return transferStudentBranch(student.id, { sectionId: f.values.section, reason: f.values.reason.trim() });
    }, onDone);
  return (
    <Modal open={open} onClose={onClose} title={t('Move {v1} to another branch', { v1: student?.name ?? '' })} description={t('Their whole financial account goes with them: balances carry over, payments and receipts keep the branch that received them, and future fees go to the new branch.')} loading={f.saving} footer={<Footer onClose={onClose} saving={f.saving} onSave={save} label={t('Move student')} />}>
      <div className="flex flex-col gap-3">
        <Select label={t('New section')} required value={f.values.section} onChange={(e) => f.set('section', e.target.value)} placeholder={t('Choose a section')} options={options} />
        <Textarea label={t('Reason')} required rows={2} value={f.values.reason} onChange={(e) => f.set('reason', e.target.value)} />
        {f.error && <Alert variant="error">{f.error}</Alert>}
      </div>
    </Modal>
  );
}
