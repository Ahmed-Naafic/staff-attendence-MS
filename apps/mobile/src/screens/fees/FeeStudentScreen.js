/*
 * One student's fee account: open fees (oldest due first, from GET /fees/students/:id/payable) and
 * recent payments, with Record payment. Online only; nothing is kept on the phone.
 */
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Badge, Button, Card, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { loadPayable, loadPayments } from '../../fees/feeApi';
import { formatMoney } from '../../fees/feeFormat';
import { formatDayTime } from '../../lib/format';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';
import { LevelBadge, useFeeWorkspace } from './feeCommon';

import { t } from '../../i18n/index.js';
export default function FeeStudentScreen({ navigation, route }) {
  const { studentId, name } = route.params;
  const { api } = useSession();
  const ws = useFeeWorkspace();
  const { colors } = useTheme();
  const [state, setState] = useState({ payable: null, payments: null, error: null, loading: true });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const [payable, payments] = await Promise.all([loadPayable(api, ws, studentId), loadPayments(api, ws, { student: studentId, pageSize: 10 })]);
      setState({ payable, payments, error: null, loading: false });
    } catch (error) {
      setState((s) => ({ ...s, error, loading: false }));
    }
  }, [api, ws, studentId]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const p = state.payable;
  const cur = p?.currency ?? 'USD';
  return (
    <Screen>
      <ScreenHeader title={p?.student?.name ?? name ?? t('Student')} subtitle={p?.student?.studentNumber} onBack={() => navigation.goBack()} />
      {!p && state.loading ? <LoadingView /> : null}
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3) }} refreshControl={<RefreshControl refreshing={state.loading && Boolean(p)} onRefresh={load} />}>
        {state.error ? <Notice title={t('Could not load from the server')} message={t('{userMessage} Fee information is not kept on this phone.', { userMessage: userMessage(state.error) })} onRetry={load} /> : null}
        {p ? (
          <>
            <Card style={{ gap: space(1) }}>
              <AppText variant="label" color={colors.fgSecondary}>
               {t('Outstanding')}
              </AppText>
              <AppText variant="section">{formatMoney(p.totals.outstanding, cur)}</AppText>
              {p.totals.overdue ? <AppText variant="small" color={colors.errorFg}>{t('Overdue {formatMoney}', { formatMoney: formatMoney(p.totals.overdue, cur) })}</AppText> : null}
              {p.monthlyFee ? (
                <View testID="monthly-fee" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space(2), marginTop: space(1) }}>
                  <AppText variant="small" color={colors.fgSecondary}>{t('Monthly fee {money}', { money: formatMoney(p.monthlyFee.amount, cur) })}</AppText>
                  <LevelBadge level={p.monthlyFee.level} />
                  {p.monthlyFee.name ? <AppText variant="caption" color={colors.fgMuted}>{p.monthlyFee.name}</AppText> : null}
                </View>
              ) : null}
            </Card>
            {p.items.length ? <Button testID="record-payment" title={t('Record payment')} icon="add-circle-outline" onPress={() => navigation.navigate('RecordPayment', { studentId })} /> : <Notice tone="success" message={t('Nothing is owed.')} />}
            <FamilyCard family={p.family} selfId={studentId} selfOwes={p.totals.outstanding} currency={cur} colors={colors} onPay={(s) => navigation.navigate('RecordPayment', { studentId: s.id })} onPayAll={(others) => navigation.navigate('RecordPayment', { studentId, include: others })} onOpen={(s) => navigation.push('FeeStudent', { studentId: s.id, name: s.name })} />
            <AppText variant="label" color={colors.fgSecondary}>
             {t('Open fees')}
            </AppText>
            {p.items.map((o) => (
              <Card key={o.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space(2) }}>
                  <AppText variant="cardTitle" style={{ flex: 1 }}>
                    {o.period}
                  </AppText>
                  {o.level && o.level !== 'class' ? <LevelBadge level={o.level} /> : null}
                  {o.overdue ? <Badge label={t('Overdue')} tone="error" /> : null}
                </View>
                <AppText variant="small" color={colors.fgSecondary}>
                  {t('Due {dueDate} · {formatMoney} · paid {formatMoney3}', { dueDate: o.dueDate, formatMoney: formatMoney(o.netAmount, cur), formatMoney3: formatMoney(o.paidAmount, cur) })}
                </AppText>
                <AppText variant="small" style={{ fontWeight: '600' }}>{t('Balance {formatMoney}', { formatMoney: formatMoney(o.balance, cur) })}</AppText>
              </Card>
            ))}
            {state.payments?.items?.length ? (
              <>
                <AppText variant="label" color={colors.fgSecondary}>
                 {t('Recent payments')}
                </AppText>
                {state.payments.items.map((pay) => (
                  <Card key={pay.id}>
                    <AppText variant="cardTitle">{formatMoney(pay.amount, cur)}</AppText>
                    <AppText variant="small" color={colors.fgSecondary}>
                      {`${formatDayTime(pay.receivedAt, 'UTC')} · ${pay.receipt?.number ?? 'no receipt'}${pay.status === 'reversed' ? ' · reversed' : ''}`}
                    </AppText>
                  </Card>
                ))}
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

/**
 * The other children of the same parent (same parent phone): name, class, what they owe and a payment
 * for them, plus one payment for all of them. The student whose account is open is not listed again.
 */
function FamilyCard({ family, selfId, selfOwes, currency, colors, onPay, onPayAll, onOpen }) {
  const others = (family?.students ?? []).filter((s) => s.id !== selfId);
  if (!others.length) return null;
  const owing = others.filter((s) => s.balance > 0);
  return (
    <Card style={{ gap: space(2) }}>
      <AppText variant="cardTitle">{t('Same parent ({count} more)', { count: family.total ?? others.length })}</AppText>
      {owing.length + (selfOwes > 0 ? 1 : 0) >= 2 ? (
        <Button testID="pay-all-children" title={t('Pay for all children')} icon="people-outline" onPress={() => onPayAll(owing.map((s) => ({ id: s.id, name: s.name, class: s.class })))} />
      ) : null}
      {others.map((s) => (
        <View key={s.id} style={{ gap: space(1), paddingTop: space(2), borderTopWidth: 1, borderTopColor: colors.borderSubtle ?? colors.border }}>
          <Pressable accessibilityRole="button" testID={`sibling-${s.id}`} onPress={() => onOpen(s)}>
            <AppText variant="body" style={{ fontWeight: '600' }}>{s.name}</AppText>
            <AppText variant="small" color={colors.fgSecondary}>{s.class ?? t('Not enrolled')}</AppText>
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(2) }}>
            <AppText variant="small" color={s.balance ? colors.errorFg : colors.successFg} style={{ fontWeight: '600' }}>
              {s.balance ? t('{money} owed', { money: formatMoney(s.balance, currency) }) : t('Nothing owed')}
            </AppText>
            {s.balance > 0 ? <Button testID={`pay-sibling-${s.id}`} title={t('Record payment')} variant="secondary" onPress={() => onPay(s)} /> : null}
          </View>
        </View>
      ))}
    </Card>
  );
}
