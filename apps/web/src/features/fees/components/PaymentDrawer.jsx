import { useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, CheckCircle2, Download, Plus, Printer, Search, UserRound, UsersRound, X } from 'lucide-react';
import { Alert, Badge, Button, Checkbox, Drawer, Input, Modal, Spinner, Textarea } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { requestFailure } from '../../../hooks/useDialogForm.js';
import { saveFile } from '../../attendance-reports/utils/exportRules.js';
import { downloadReceipt, downloadReceipts, loadPayable, markReceiptPrinted, recordFamilyPayment, recordPayment, searchPayers } from '../data/feeApi.js';
import { checkPayment, dayText, fromCents, money, toCents } from '../utils/feeFormat.js';
import { printBlob } from './FeeShell.jsx';


import { t } from '../../../i18n/index.js';
/** Search students by name, Student ID or the parent's phone (the role's scope), showing class and balance. */
export function StudentPicker({ role, currency, onPick, autoFocus = true }) {
  const [text, setText] = useState('');
  const results = useApiData(() => (text.trim().length >= 2 ? searchPayers(role, text) : Promise.resolve({ items: [] })), `payers|${role}|${text}`, { delayMs: 250 });
  return (
    <div className="flex flex-col gap-2">
      <Input label={t('Student')} type="search" placeholder={t('Name, Student ID or parent phone…')} value={text} onChange={(e) => setText(e.target.value)} autoFocus={autoFocus} />
      {text.trim().length >= 2 && (
        <ul className="max-h-64 overflow-y-auto rounded-md border border-border-subtle" aria-label={t('Matching students')}>
          {results.status === 'loading' && !results.data && (
            <li className="flex items-center gap-2 p-3 text-small text-fg-muted">
              <Spinner size="sm" /> {t('Searching…')}
            </li>
          )}
          {results.data?.items.length === 0 && <li className="p-3 text-small text-fg-muted">{t('No student matches.')}</li>}
          {results.data?.items.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => onPick(s)} className="flex w-full items-center gap-3 border-b border-border-subtle px-3 py-2 text-start last:border-0 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                <span className="grid size-8 place-items-center rounded-full bg-accent-soft text-accent-fg">
                  <UserRound className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-fg">{s.name}</span>
                  <span className="block truncate text-caption text-fg-muted">
                    {s.studentNumber} · {s.class ?? t('Not enrolled')}
                    {s.branch ? ` · ${s.branch.name}` : ''}
                  </span>
                </span>
                <span className={`text-small tabular-nums ${s.balance ? 'text-error-fg' : 'text-success-fg'}`}>{money(s.balance, currency)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Record Payment (cash only in this version): choose the student, tick the exact fees the money pays
 * (any unpaid month, older ones may stay unpaid), the amount for each (part payments when the school
 * allows), check the total equals the cash received, then record. A parent paying for several children
 * adds their brothers and sisters (same parent phone) to the same payment: one amount received, one
 * click, and a receipt for each child (printed together). The receipts follow.
 * `include`: other children to add at once ("Pay for all children"); their fees and the student's are
 * then all ticked.
 */
export function PaymentDrawer({ role, currency, open, onClose, student: preset, include, onRecorded }) {
  const [student, setStudent] = useState(preset ?? null);
  const [received, setReceived] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  // The other children added to this payment: [{ student, policy, lines, status, error }].
  const [others, setOthers] = useState([]);
  const [selectAll, setSelectAll] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // One request key per child, kept until the payment is recorded (a retry never records twice).
  const keys = useRef({});
  const [paid, setPaid] = useState(null);
  const payable = useApiData(() => (student ? loadPayable(role, student.id) : Promise.resolve(null)), `payable|${role}|${student?.id ?? ''}|${open}`);
  const includeKey = (include ?? []).map((s) => s.id).join(',');

  useEffect(() => {
    if (!open) return;
    setStudent(preset ?? null);
    setReceived('');
    setNote('');
    setError('');
    setOthers([]);
    setSelectAll(Boolean(includeKey));
    keys.current = {};
    // The preset is rebuilt on every render of the page: compare the student, not the object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preset?.id, includeKey]);

  const lineOf = (o, selected) => ({ ...o, selected, amount: fromCents(o.balance), currency });

  /** Adds a brother or sister to this payment and loads their unpaid fees. */
  const addChild = (s, { all = false } = {}) => {
    const kid = { id: s.id, name: s.name, studentNumber: s.studentNumber, class: s.class };
    setOthers((list) => (list.some((x) => x.student.id === s.id) ? list : [...list, { student: kid, lines: [], status: 'loading' }]));
    loadPayable(role, s.id)
      .then((d) => setOthers((list) => list.map((x) => (x.student.id === s.id ? { ...x, status: 'ready', policy: d.policy, lines: d.items.map((o) => lineOf(o, all)) } : x))))
      .catch((e) => setOthers((list) => list.map((x) => (x.student.id === s.id ? { ...x, status: 'error', error: requestFailure(e) } : x))));
  };
  const removeChild = (id) => setOthers((list) => list.filter((x) => x.student.id !== id));

  useEffect(() => {
    if (!open || !includeKey) return;
    for (const s of include) if (s.id !== preset?.id) addChild(s, { all: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, includeKey, preset?.id]);

  useEffect(() => {
    setLines((payable.data?.items ?? []).map((o) => lineOf(o, selectAll)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payable.data, currency, selectAll]);

  const changeStudent = () => {
    setStudent(null);
    setOthers([]);
  };

  // Every child of this payment, the chosen student first; each appears once.
  const groups = useMemo(() => {
    if (!student) return [];
    const policy = payable.data?.policy ?? { allowPartial: true };
    return [
      { student, lines, policy, status: payable.data ? 'ready' : 'loading', setLines },
      ...others
        .filter((x) => x.student.id !== student.id)
        .map((x) => ({ ...x, policy: x.policy ?? policy, setLines: (fn) => setOthers((list) => list.map((y) => (y.student.id === x.student.id ? { ...y, lines: fn(y.lines) } : y))) })),
    ];
  }, [student, lines, others, payable.data]);
  const family = !student ? [] : (payable.data?.family?.students ?? []).filter((s) => s.id !== student.id && s.balance > 0 && !others.some((x) => x.student.id === s.id));

  const amount = toCents(received);
  const check = useMemo(() => {
    const chosen = groups.filter((g) => g.lines.some((l) => l.selected));
    const problems = [];
    let total = 0;
    for (const g of chosen) {
      const c = checkPayment(null, g.lines, g.policy);
      total += c.total;
      for (const p of c.problems) problems.push(groups.length > 1 ? `${g.student.name}: ${p}` : p);
      g.total = c.total;
    }
    if (!chosen.length) problems.push(t('Choose what this payment pays.'));
    else if (amount !== null && total !== amount) problems.push(t('The fees chosen add up to {money}, not the amount received.', { money: money(total, currency) }));
    return { total, problems, chosen };
  }, [groups, amount, currency]);

  const keyFor = (id) => (keys.current[id] ??= crypto.randomUUID());
  const allocationsOf = (g) => g.lines.filter((l) => l.selected).map((l) => ({ obligation: l.id, amount: toCents(l.amount) }));

  const submit = async () => {
    setError('');
    if (amount === null || amount <= 0) return setError(t('Enter the amount received.'));
    if (check.problems.length) return setError(check.problems[0]);
    setSaving(true);
    try {
      const chosen = check.chosen;
      const base = { method: 'cash', note: note.trim() || null };
      let payments;
      if (chosen.length === 1) {
        const g = chosen[0];
        const result = await recordPayment(role, { ...base, student: g.student.id, amount, requestKey: keyFor(g.student.id), allocations: allocationsOf(g) });
        payments = [result.payment];
      } else {
        const result = await recordFamilyPayment(role, { ...base, payments: chosen.map((g) => ({ student: g.student.id, amount: g.total, requestKey: keyFor(g.student.id), allocations: allocationsOf(g) })) });
        payments = result.payments;
      }
      keys.current = {};
      setPaid(payments.map((p, i) => ({ payment: p, name: chosen[i].student.name })));
      onRecorded?.(payments[0]);
    } catch (e) {
      const who = groups.find((g) => g.student.id === e.details?.student);
      const message = requestFailure(e, { codes: ['VALIDATION_ERROR'] });
      setError(who ? `${who.student.name}: ${message}` : message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Drawer
        open={open && !paid}
        onClose={onClose}
        size="lg"
        title={t('Record Payment')}
        description={t('Cash only. Choose exactly which fees this payment covers.')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
            <Button leftIcon={Banknote} loading={saving} disabled={!student || !check.chosen.length} onClick={submit}>
              {check.chosen.length > 1 ? t('Record payment for {count} children', { count: check.chosen.length }) : t('Record Payment')}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          {!student && <StudentPicker role={role} currency={currency} onPick={setStudent} />}

          {groups.map((g, gi) => (
            <ChildFees
              key={g.student.id}
              group={g}
              currency={currency}
              onChange={!preset && gi === 0 ? changeStudent : undefined}
              onRemove={gi > 0 ? () => removeChild(g.student.id) : undefined}
            />
          ))}

          {student && family.length > 0 && (
            <div className="flex flex-col gap-2 rounded-md border border-dashed border-border p-3">
              <p className="flex items-center gap-2 text-small font-medium text-fg">
                <UsersRound className="size-4 text-fg-muted" aria-hidden="true" />
                {t('Same parent — add to this payment:')}
              </p>
              <div className="flex flex-wrap gap-2">
                {family.map((s) => (
                  <Button key={s.id} size="sm" variant="outline" leftIcon={Plus} onClick={() => addChild(s)}>
                    {s.name}
                    <span className="text-caption text-fg-muted">
                      {s.class ? ` · ${s.class}` : ''} · {money(s.balance, currency)}
                    </span>
                  </Button>
                ))}
              </div>
            </div>
          )}

          {student && payable.data && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Input label={t('Amount received (cash)')} inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} required />
                  {check.total > 0 && toCents(received) !== check.total && (
                    <button type="button" className="self-start text-caption font-medium text-accent-fg underline" onClick={() => setReceived(fromCents(check.total))}>
                      {t('Use the total chosen (')}{money(check.total, currency)})
                    </button>
                  )}
                </div>
                <div className="rounded-md bg-muted p-3 text-small">
                  {check.chosen.length > 1 &&
                    check.chosen.map((g) => (
                      <p key={g.student.id} className="flex justify-between gap-2">
                        <span className="truncate text-fg-muted">{g.student.name}</span>
                        <span className="tabular-nums">{money(g.total, currency)}</span>
                      </p>
                    ))}
                  <p className="flex justify-between font-medium"><span className="text-fg-muted">{t('Chosen')}</span><span className="tabular-nums">{money(check.total, currency)}</span></p>
                  <p className="flex justify-between"><span className="text-fg-muted">{t('Payment method')}</span><span>{t('Cash')}</span></p>
                  <p className="mt-1 text-caption text-fg-muted">{payable.data.policy.allowPartial ? t('Part payments are accepted.') : t('Each chosen fee is paid in full.')}</p>
                  {check.chosen.length > 1 && <p className="mt-1 text-caption text-fg-muted">{t('Each child gets their own receipt.')}</p>}
                </div>
              </div>
              <Textarea label={t('Note (optional)')} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
              {(error || (amount && check.problems.length > 0)) && <Alert variant="error">{error || check.problems[0]}</Alert>}
            </>
          )}
        </div>
      </Drawer>
      <ReceiptDialog role={role} currency={currency} paid={paid} onClose={() => { setPaid(null); onClose(); }} />
    </>
  );
}

/** One child's unpaid fees in Record Payment: tick what is paid and how much. */
function ChildFees({ group, currency, onChange, onRemove }) {
  const { student, lines, setLines, status } = group;
  const toggle = (i, selected) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, selected, amount: selected ? l.amount || fromCents(l.balance) : l.amount } : l)));
  const setAmount = (i, value) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, amount: value } : l)));
  const allChosen = lines.length > 0 && lines.every((l) => l.selected);
  const chooseAll = () => setLines((ls) => ls.map((l) => ({ ...l, selected: !allChosen, amount: l.amount || fromCents(l.balance) })));
  const owed = lines.reduce((n, l) => n + l.balance, 0);
  const overdue = lines.filter((l) => l.overdue).reduce((n, l) => n + l.balance, 0);
  return (
    <section className="flex flex-col gap-2" aria-label={student.name}>
      <div className="flex items-center gap-3 rounded-md border border-border-subtle p-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-fg">
          <UserRound className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-fg">{student.name}</p>
          <p className="truncate text-caption text-fg-muted">
            {student.class ?? student.studentNumber}
            {status === 'ready' && ` · ${t('Outstanding')} ${money(owed, currency)}`}
            {status === 'ready' && overdue > 0 && <span className="text-error-fg"> · {t('Overdue')} {money(overdue, currency)}</span>}
          </p>
        </div>
        {onChange && (
          <Button size="sm" variant="ghost" leftIcon={X} onClick={onChange} aria-label={t('Choose another student')}>
            {t('Change')}
          </Button>
        )}
        {onRemove && (
          <Button size="sm" variant="ghost" leftIcon={X} onClick={onRemove} aria-label={t('Remove {name} from this payment', { name: student.name })}>
            {t('Remove')}
          </Button>
        )}
      </div>
      {status === 'loading' && <Spinner label={t('Loading fees…')} />}
      {status === 'error' && <Alert variant="error">{group.error}</Alert>}
      {status === 'ready' && !lines.length && <Alert variant="success" title={t('Nothing to pay')}>{student.name} {t('has no unpaid fees.')}</Alert>}
      {status === 'ready' && lines.length > 0 && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-2 flex w-full items-center justify-between gap-2 text-small font-semibold text-fg">
            {t('Select items to pay')}
            {lines.length > 1 && (
              <button type="button" className="text-caption font-medium text-accent-fg underline" onClick={chooseAll}>
                {allChosen ? t('Clear all') : t('Select all')}
              </button>
            )}
          </legend>
          {lines.map((l, i) => (
            <div key={l.id} className={`grid grid-cols-[auto_1fr_7rem] items-center gap-3 rounded-md border px-3 py-2 ${l.selected ? 'border-accent bg-accent-soft/40' : 'border-border-subtle'}`}>
              <Checkbox label={<span className="sr-only">{t('Pay')} {l.period}</span>} checked={l.selected} onChange={(e) => toggle(i, e.target.checked)} />
              <div className="min-w-0">
                <p className="truncate text-small font-medium text-fg">
                  {l.kind === 'monthly' ? t('Monthly fee · {period}', { period: l.period }) : l.title}
                  {l.overdue && <Badge variant="error" className="ms-2">{t('Overdue')}</Badge>}
                  {l.paidAmount > 0 && <Badge variant="warning" className="ms-2">{t('Partly paid')}</Badge>}
                </p>
                <p className="text-caption text-fg-muted">{t('Due')} {dayText(l.dueDate)} {t('· Fee')} {money(l.netAmount, currency)} {t('· Balance')} {money(l.balance, currency)}</p>
              </div>
              <Input label={t('Amount for {period}', { period: l.period })} hideLabel size="sm" inputMode="decimal" value={l.amount} disabled={!l.selected} onChange={(e) => setAmount(i, e.target.value)} />
            </div>
          ))}
        </fieldset>
      )}
    </section>
  );
}

/** After a payment: its receipts are issued (one per child); printing is optional (print, download, or skip). */
export function ReceiptDialog({ role, currency, paid, onClose }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const receipts = (paid ?? []).map((p) => p.payment.receipt).filter(Boolean);
  const run = async (kind) => {
    setBusy(kind);
    setError('');
    try {
      const file = receipts.length === 1 ? await downloadReceipt(role, receipts[0].id) : await downloadReceipts(role, receipts.map((r) => r.id));
      if (kind === 'print') printBlob(file.blob);
      else saveFile(file.blob, file.filename);
      await Promise.all(receipts.map((r) => markReceiptPrinted(role, r.id).catch(() => {})));
    } catch (e) {
      setError(requestFailure(e));
    } finally {
      setBusy('');
    }
  };
  const total = (paid ?? []).reduce((n, p) => n + p.payment.amount, 0);
  const covers = (payment) => payment.allocations.map((a) => (a.obligation.month ? a.obligation.title.replace('Monthly fee · ', '') : a.obligation.title)).join(', ');
  return (
    <Modal
      open={Boolean(paid)}
      onClose={onClose}
      title={t('Payment recorded')}
      description={receipts.length === 1 ? t('Receipt {number} was issued.', { number: receipts[0].number }) : receipts.length ? t('{count} receipts were issued, one for each child.', { count: receipts.length }) : undefined}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('Skip printing')}</Button>
          <Button variant="outline" leftIcon={Download} loading={busy === 'download'} onClick={() => run('download')}>{t('Download')}</Button>
          <Button leftIcon={Printer} loading={busy === 'print'} onClick={() => run('print')}>{receipts.length > 1 ? t('Print all receipts') : t('Print receipt')}</Button>
        </div>
      }
    >
      {paid && (
        <div className="flex flex-col items-center gap-2 py-2 text-center">
          <CheckCircle2 className="size-10 text-success" aria-hidden="true" />
          <p className="text-section-title tabular-nums">{money(total, currency)}</p>
          {paid.length === 1 ? (
            <p className="text-small text-fg-muted">{covers(paid[0].payment)}</p>
          ) : (
            <ul className="w-full divide-y divide-border-subtle rounded-md border border-border-subtle text-start text-small">
              {paid.map(({ payment, name }) => (
                <li key={payment.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2">
                  <span className="min-w-0">
                    <span className="block font-medium text-fg">{name}</span>
                    <span className="block text-caption text-fg-muted">{payment.receipt?.number} · {covers(payment)}</span>
                  </span>
                  <span className="tabular-nums">{money(payment.amount, currency)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-caption text-fg-muted">{t('The receipt can be printed or downloaded again later from the payment.')}</p>
          {error && <Alert variant="error">{error}</Alert>}
        </div>
      )}
    </Modal>
  );
}

export { Search };
