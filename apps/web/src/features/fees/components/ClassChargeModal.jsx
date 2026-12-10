import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { Alert, Badge, Button, Checkbox, Modal, Select, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeaderCell, TableLoading, TableRow } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { requestFailure } from '../../../hooks/useDialogForm.js';
import { chargeClassMonthly, previewClassMonthlyCharge } from '../data/feeApi.js';
import { dayText, money, monthName, yearMonths } from '../utils/feeFormat.js';
import { LevelBadge } from './FeeLevelPanels.jsx';
import { StudentPicker } from './PaymentDrawer.jsx';
import { t } from '../../../i18n/index.js';

const SKIP_REASON = {
  charged: t('Already charged'),
  cancelled: t('Cancelled (reinstate it on their account)'),
  left: t('Left before that month'),
  no_fee: t('No monthly fee set for them (class, section, family or own fee)'),
};

const CHARGE_BY = [
  { value: 'class', label: t('Class') },
  { value: 'section', label: t('Section') },
  { value: 'family', label: t('Family') },
  { value: 'student', label: t('Student') },
];

/**
 * Charge monthly fee (School Owner or Manager): one month's monthly fee charged by class, section,
 * family (the children with the same parent phone as the student chosen) or one student. The server lists
 * the students not charged for that month yet with their usual fee (student, family, section or class
 * fee) after discounts; everyone is ticked, untick to leave someone out. Students already charged are
 * listed as skipped. Nobody is charged twice.
 */
export function ClassChargeModal({ role, open, onClose, onDone, status }) {
  const year = status.academicYears.find((y) => y.status === 'current');
  const months = yearMonths(year);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [form, setForm] = useState({ by: 'class', class: '', section: '', month: '' });
  // Family or student: the student chosen (for a family, any of the children).
  const [picked, setPicked] = useState(null);
  const [chosen, setChosen] = useState(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) {
      setForm({ by: 'class', class: '', section: '', month: months.find((m) => m.value === thisMonth)?.value ?? months[0]?.value ?? '' });
      setPicked(null);
      setError('');
      setSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const byGroup = form.by === 'class' || form.by === 'section';
  const ready = open && form.month && (byGroup ? form.class && (form.by === 'class' || form.section) : picked);
  const body = byGroup ? { by: form.by, class: form.class, section: form.by === 'section' ? form.section : null, month: form.month } : { by: form.by, student: picked?.id, month: form.month };
  const preview = useApiData(() => (ready ? previewClassMonthlyCharge(role, body) : Promise.resolve(null)), `class-charge|${ready}|${form.by}|${form.class}|${form.section}|${picked?.id}|${form.month}`);
  const p = ready ? preview.data : null;
  useEffect(() => {
    setChosen(new Set((preview.data?.students ?? []).map((s) => s.id)));
  }, [preview.data]);
  const sections = status.sections.filter((s) => s.classId === form.class);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v, ...(k === 'class' || k === 'by' ? { section: '' } : {}) }));
  const toggle = (id) => setChosen((c) => {
    const next = new Set(c);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const students = p?.students ?? [];
  const all = students.length > 0 && chosen.size === students.length;
  const total = students.filter((s) => chosen.has(s.id)).reduce((n, s) => n + s.net, 0);
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const r = await chargeClassMonthly(role, { ...body, students: [...chosen] });
      onDone(r);
    } catch (e) {
      setError(requestFailure(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('Charge monthly fee')}
      description={t('Charges one month by class, section, family or student, to everyone not charged for it yet: their usual monthly fee, with their discounts. Nobody is charged twice.')}
      loading={saving}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
          <Button loading={saving} disabled={!chosen.size} onClick={save}>
            {chosen.size ? t('Charge {count} students · {money}', { count: chosen.size, money: money(total, status.currency) }) : t('Charge')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Charge by')}>
          {CHARGE_BY.map((o) => (
            <Button key={o.value} size="sm" role="radio" aria-checked={form.by === o.value} variant={form.by === o.value ? 'primary' : 'outline'} onClick={() => set('by', o.value)}>
              {t('By {what}', { what: o.label.toLowerCase() })}
            </Button>
          ))}
        </div>
        {!byGroup && (
          picked ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
              <span className="text-small">
                <span className="font-medium text-fg">{picked.name}</span>
                <span className="text-fg-muted"> · {picked.studentNumber}{picked.class ? ` · ${picked.class}` : ''}</span>
                {form.by === 'family' && p?.family && <span className="block text-caption text-fg-muted">{t('Family of {name} ({phone})', { name: p.family.guardianName, phone: p.family.guardianPhone })}</span>}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>{t('Change')}</Button>
            </div>
          ) : (
            <div>
              <StudentPicker role={role} currency={status.currency} onPick={setPicked} />
              {form.by === 'family' && <p className="mt-1 text-caption text-fg-muted">{t('Choose any child of the family: all children with the same parent phone are charged.')}</p>}
            </div>
          )
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {byGroup && <Select label={t('Class')} required value={form.class} onChange={(e) => set('class', e.target.value)} options={[{ value: '', label: t('Choose a class') }, ...status.classes.filter((c) => c.status === 'active').map((c) => ({ value: c.id, label: c.name }))]} />}
          {form.by === 'section' && <Select label={t('Section')} required value={form.section} onChange={(e) => set('section', e.target.value)} disabled={!form.class} options={[{ value: '', label: t('Choose a section') }, ...sections.map((s) => ({ value: s.id, label: `${status.classes.find((c) => c.id === s.classId)?.name ?? ''}${s.name}${status.role === 'OWNER' && status.branches.length > 1 ? ` · ${status.branches.find((b) => b.id === s.branchId)?.name ?? ''}` : ''}` }))]} />}
          <Select label={t('Month')} required value={form.month} onChange={(e) => set('month', e.target.value)} options={months} />
        </div>
        {!year && <Alert variant="warning">{t('There is no current academic year.')}</Alert>}
        {ready && preview.status === 'error' && <Alert variant="error">{requestFailure(preview.error)}</Alert>}
        {p?.excludedMonth && <Alert variant="warning">{t('{month} is a month without a fee for {classes} in the fee structure. Charge it only if it is really owed.', { month: monthName(form.month), classes: (p.excludedClasses ?? []).join(', ') })}</Alert>}
        {p && <p className="text-small text-fg-muted">{t('Due {date}. {skipped} skipped.', { date: dayText(p.dueDate), skipped: p.skipped.length })}</p>}
        {ready && (
          <div className="max-h-80 overflow-auto rounded-md border border-border" role="region" aria-label={t('Students to charge')} tabIndex={0}>
            <Table caption={t('Students to charge')}>
              <TableHead>
                <TableRow interactive={false}>
                  <TableHeaderCell className="w-10">
                    <Checkbox label={t('All')} className="[&_label]:sr-only" checked={all} indeterminate={chosen.size > 0 && !all} disabled={!students.length} onChange={() => setChosen(all ? new Set() : new Set(students.map((s) => s.id)))} />
                  </TableHeaderCell>
                  <TableHeaderCell>{t('Student')}</TableHeaderCell>
                  <TableHeaderCell>{t('Class')}</TableHeaderCell>
                  <TableHeaderCell align="right">{t('Monthly fee')}</TableHeaderCell>
                  <TableHeaderCell align="right">{t('Payable')}</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!p && preview.status !== 'error' && <TableLoading columns={5} />}
                {p && !students.length && !p.skipped.length && <TableEmpty columns={5} icon={Users} title={t('No students')} description={byGroup ? t('Nobody is enrolled in this class this year.') : t('Not enrolled this year.')} />}
                {students.map((s) => (
                  <TableRow key={s.id} interactive={false}>
                    <TableCell><Checkbox label={s.name} className="[&_label]:sr-only" checked={chosen.has(s.id)} onChange={() => toggle(s.id)} /></TableCell>
                    <TableCell>
                      <span className="font-medium">{s.name}</span>
                      <span className="block text-caption text-fg-muted">{s.studentNumber}{s.enrolledAfter ? ` · ${t('enrolled later')}` : ''}</span>
                    </TableCell>
                    <TableCell>{s.section}</TableCell>
                    <TableCell align="right" className="tabular-nums">{money(s.amount, status.currency)}{s.level !== 'class' && <LevelBadge level={s.level} className="ms-2" />}</TableCell>
                    <TableCell align="right" className="tabular-nums">{money(s.net, status.currency)}{s.discount > 0 && <span className="block text-caption text-success-fg">−{money(s.discount, status.currency)}</span>}</TableCell>
                  </TableRow>
                ))}
                {p?.skipped.map((s) => (
                  <TableRow key={s.id} interactive={false} className="text-fg-muted">
                    <TableCell />
                    <TableCell><span>{s.name}</span><span className="block text-caption">{s.studentNumber}</span></TableCell>
                    <TableCell>{s.section}</TableCell>
                    <TableCell colSpan={2} align="right"><Badge variant="neutral">{SKIP_REASON[s.reason] ?? s.reason}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {error && <Alert variant="error">{error}</Alert>}
      </div>
    </Modal>
  );
}
