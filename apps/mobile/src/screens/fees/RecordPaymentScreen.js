/*
 * Record a cash payment (online only, never queued; docs/mobile/workspaces.md → Accountant). The
 * amount is spread over the open fees, oldest due first; the server checks the allocations and the
 * partial-payment policy and decides. The request key is made once for this payment and sent with
 * every try: if the answer is lost, trying again returns the first payment (never a second one).
 * Only the server's answer with a receipt number is shown as a recorded payment.
 *
 * A parent paying for several children adds their brothers and sisters (same parent phone) to the
 * same payment: an amount for each child, one tap, and a payment with its own receipt for each
 * child, recorded all together or not at all (POST /fees/family-payments).
 * Params: studentId, and `include` (other children, from "Pay for all children": their outstanding
 * fees are filled in).
 */
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ApiError } from '../../api/client';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Button, Card, LoadingView, Notice, Screen, ScreenHeader, TextField } from '../../components/ui';
import { loadPayable, recordFamilyPayment, recordPayment } from '../../fees/feeApi';
import { allocate, amountText, formatMoney, parseAmount } from '../../fees/feeFormat';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';
import { useFeeWorkspace, useOnlineOnly } from './feeCommon';

import { t } from '../../i18n/index.js';

export default function RecordPaymentScreen({ navigation, route }) {
  const { studentId, include } = route.params;
  const { api } = useSession();
  const ws = useFeeWorkspace();
  const guard = useOnlineOnly();
  const { colors } = useTheme();
  // The children of this payment, the chosen student first: [{ id, name, class, payable, error, amountText, fill }].
  const [kids, setKids] = useState(() => [{ id: studentId, fill: Boolean(include?.length) }, ...(include ?? []).filter((s) => s.id !== studentId).map((s) => ({ id: s.id, name: s.name, class: s.class, fill: true }))]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState(null);
  // One key per child, kept while the payment stays the same (a retry never records twice).
  const keys = useRef({});
  const keysFor = useRef('');

  const loadKid = useCallback(
    async (id) => {
      try {
        const payable = await loadPayable(api, ws, id);
        setKids((list) => list.map((k) => (k.id === id ? { ...k, payable, error: null, name: payable.student.name, amountText: k.fill && k.amountText === undefined ? amountText(payable.totals.outstanding, payable.currency) : k.amountText } : k)));
      } catch (error) {
        setKids((list) => list.map((k) => (k.id === id ? { ...k, error } : k)));
      }
    },
    [api, ws],
  );
  const ids = kids.map((k) => k.id).join(',');
  useFocusEffect(
    useCallback(() => {
      for (const id of ids.split(',')) loadKid(id);
    }, [ids, loadKid]),
  );

  const primary = kids[0];
  if (!primary.payable && !primary.error) return <LoadingView />;
  const cur = primary.payable?.currency ?? 'USD';

  // Each child's amount spread over their open fees, oldest first.
  const plans = kids.map((k) => {
    const amount = k.amountText ? parseAmount(k.amountText, cur) : null;
    const plan = k.payable && amount ? allocate(amount, k.payable.items) : null;
    return { kid: k, amount, plan, bad: Boolean(k.amountText) && !amount, tooMuch: Boolean(plan && plan.rest > 0) };
  });
  const chosen = plans.filter((p) => p.plan && p.plan.allocations.length);
  const total = chosen.reduce((n, p) => n + p.amount, 0);
  const blocked = !chosen.length || plans.some((p) => p.bad || p.tooMuch);
  const classes = Object.fromEntries((primary.payable?.family?.students ?? []).map((s) => [s.id, s.class]));
  const family = (primary.payable?.family?.students ?? []).filter((s) => s.balance > 0 && !kids.some((k) => k.id === s.id));

  const setAmount = (id, amountText) => setKids((list) => list.map((k) => (k.id === id ? { ...k, amountText } : k)));
  const addKid = (s) => setKids((list) => (list.some((k) => k.id === s.id) ? list : [...list, { id: s.id, name: s.name, class: s.class }]));
  const removeKid = (id) => setKids((list) => list.filter((k) => k.id !== id));

  async function submit() {
    setProblem(null);
    const offline = await guard();
    if (offline) return setProblem(offline);
    const signature = JSON.stringify(chosen.map((p) => [p.kid.id, p.amount, p.plan.allocations]));
    if (keysFor.current !== signature) {
      keys.current = Object.fromEntries(chosen.map((p) => [p.kid.id, Crypto.randomUUID()]));
      keysFor.current = signature;
    }
    setBusy(true);
    try {
      let payments;
      if (chosen.length === 1) {
        const p = chosen[0];
        const result = await recordPayment(api, ws, { studentId: p.kid.id, amount: p.amount, allocations: p.plan.allocations, note: note.trim() || null, requestKey: keys.current[p.kid.id] });
        payments = [result.payment];
      } else {
        const result = await recordFamilyPayment(api, ws, { note: note.trim() || null, payments: chosen.map((p) => ({ studentId: p.kid.id, amount: p.amount, allocations: p.plan.allocations, requestKey: keys.current[p.kid.id] })) });
        payments = result.payments;
      }
      setDone(payments.map((payment, i) => ({ payment, name: chosen[i].kid.name })));
    } catch (e) {
      const unanswered = e instanceof ApiError && e.retryable;
      const who = kids.find((k) => k.id === e?.details?.student);
      const message = unanswered ? `${userMessage(e)} The payment may or may not have been recorded. Tap Record payment again: it is sent with the same request, so it can never be recorded twice.` : userMessage(e);
      setProblem(who ? `${who.name}: ${message}` : message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const sum = done.reduce((n, d) => n + d.payment.amount, 0);
    return (
      <Screen>
        <ScreenHeader title={t('Payment recorded')} onBack={() => navigation.goBack()} />
        <ScrollView contentContainerStyle={{ padding: space(5), gap: space(3) }}>
          {done.length === 1 ? (
            <Notice tone="success" title={t('Receipt {v1}', { v1: done[0].payment.receipt?.number ?? '' })} message={t('{formatMoney} recorded by the server for {name}.', { formatMoney: formatMoney(done[0].payment.amount, cur), name: done[0].name })} />
          ) : (
            <>
              <Notice tone="success" title={t('{count} receipts were issued, one for each child.', { count: done.length })} message={t('{formatMoney} recorded by the server.', { formatMoney: formatMoney(sum, cur) })} />
              {done.map(({ payment, name }) => (
                <Card key={payment.id} style={{ gap: space(1) }}>
                  <AppText variant="cardTitle">{name}</AppText>
                  <AppText variant="small" color={colors.fgSecondary}>{`${t('Receipt {v1}', { v1: payment.receipt?.number ?? '' })} · ${formatMoney(payment.amount, cur)}`}</AppText>
                </Card>
              ))}
            </>
          )}
          <Button title={t('Done')} onPress={() => navigation.goBack()} />
        </ScrollView>
      </Screen>
    );
  }

  const several = kids.length > 1;
  return (
    <Screen>
      <ScreenHeader title={t('Record payment')} subtitle={several ? t('{count} children', { count: kids.length }) : primary.payable?.student?.name} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3) }} keyboardShouldPersistTaps="handled">
        {plans.map(({ kid, plan, bad, tooMuch }, i) => {
          const p = kid.payable;
          return (
            <Card key={kid.id} style={{ gap: space(2) }}>
              {several ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                  <View style={{ flex: 1 }}>
                    <AppText variant="cardTitle">{kid.name ?? p?.student?.name ?? ''}</AppText>
                    {kid.class ?? classes[kid.id] ? <AppText variant="small" color={colors.fgSecondary}>{kid.class ?? classes[kid.id]}</AppText> : null}
                  </View>
                  {i > 0 ? <Button testID={`remove-child-${kid.id}`} title={t('Remove')} variant="ghost" onPress={() => removeKid(kid.id)} /> : null}
                </View>
              ) : null}
              {kid.error ? <Notice title={t('Could not load the open fees')} message={userMessage(kid.error)} onRetry={() => loadKid(kid.id)} /> : null}
              {!p && !kid.error ? <AppText variant="small" color={colors.fgMuted}>{t('Loading…')}</AppText> : null}
              {p ? (
                <>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space(2) }}>
                    <View>
                      <AppText variant="small" color={colors.fgSecondary}>
                        {t('Outstanding')}
                      </AppText>
                      <AppText variant="section">{formatMoney(p.totals.outstanding, cur)}</AppText>
                    </View>
                    {several && p.totals.outstanding > 0 ? <Button testID={`pay-all-${kid.id}`} title={t('Pay all')} variant="secondary" onPress={() => setAmount(kid.id, amountText(p.totals.outstanding, cur))} /> : null}
                  </View>
                  {p.items.length ? (
                    <TextField
                      testID={i === 0 ? 'payment-amount' : `payment-amount-${kid.id}`}
                      label={t('Cash received')}
                      icon="cash-outline"
                      value={kid.amountText ?? ''}
                      onChangeText={(text) => setAmount(kid.id, text)}
                      keyboardType="decimal-pad"
                      error={bad ? t('Enter an amount, e.g. 25.00') : tooMuch ? t('More than the outstanding fees.') : null}
                    />
                  ) : (
                    <Notice tone="success" message={t('Nothing is owed.')} />
                  )}
                  {plan && !tooMuch ? (
                    <View style={{ gap: space(1) }}>
                      <AppText variant="label" color={colors.fgSecondary}>
                        {t('Pays')}
                      </AppText>
                      {plan.allocations.map((a) => {
                        const o = p.items.find((x) => x.id === a.obligationId);
                        return <AppText key={a.obligationId} variant="small">{`${o.period}: ${formatMoney(a.amount, cur)}${a.amount < o.balance ? ' (part)' : ''}`}</AppText>;
                      })}
                    </View>
                  ) : null}
                </>
              ) : null}
            </Card>
          );
        })}

        {family.length ? (
          <Card style={{ gap: space(2) }}>
            <AppText variant="label" color={colors.fgSecondary}>
              {t('Same parent — add to this payment:')}
            </AppText>
            {family.map((s) => (
              <Button key={s.id} testID={`add-child-${s.id}`} title={`${s.name}${s.class ? ` · ${s.class}` : ''} · ${formatMoney(s.balance, cur)}`} icon="add" variant="secondary" onPress={() => addKid(s)} />
            ))}
          </Card>
        ) : null}

        {primary.payable ? (
          <>
            <TextField testID="payment-note" label={t('Note (optional)')} icon="create-outline" value={note} onChangeText={setNote} />
            {chosen.length > 1 ? (
              <Card style={{ gap: space(1) }}>
                <AppText variant="label" color={colors.fgSecondary}>
                  {t('Total cash received')}
                </AppText>
                <AppText variant="section">{formatMoney(total, cur)}</AppText>
                <AppText variant="caption" color={colors.fgMuted}>
                  {t('Each child gets their own receipt.')}
                </AppText>
              </Card>
            ) : null}
            {problem ? <Notice title={t('Not recorded')} message={problem} /> : null}
            <Button
              testID="confirm-payment"
              title={chosen.length > 1 ? t('Record payment for {count} children', { count: chosen.length }) : t('Record payment')}
              icon="checkmark"
              loading={busy}
              disabled={blocked || busy}
              onPress={submit}
            />
            <AppText variant="caption" color={colors.fgMuted}>
              {t('Payments are recorded only with a connection and are never saved on this phone to send later.')}
            </AppText>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
