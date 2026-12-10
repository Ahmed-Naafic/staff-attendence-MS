/*
 * Read-only details and lists of the Fee Management module on the phone: a payment and its receipt,
 * an invoice, fee structures, discounts and scholarships, and the reports. Changes to structures,
 * policies and invoices stay in the web app (where the School Owner or authorised users make them);
 * the server decides what each account may see. Online only.
 */
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Badge, Card, Divider, ListRow, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { loadInvoice, loadInvoices, loadLevelFees, loadPayment, loadPolicies, loadReport, loadStructures, loadStudentDiscounts, REPORTS } from '../../fees/feeApi';
import { cellText, formatMoney, formatRate } from '../../fees/feeFormat';
import { formatDayTime, formatMonth } from '../../lib/format';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';
import { LevelBadge, ServerList, useFeeWorkspace } from './feeCommon';

import { t } from '../../i18n/index.js';
/** Loads one server answer for a detail screen (online only). */
function useServer(loader, deps) {
  const { api } = useSession();
  const ws = useFeeWorkspace();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await loader(api, ws), error: null, loading: false });
    } catch (error) {
      setState((s) => ({ ...s, error, loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, ws, ...deps]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { ...state, load };
}

function DetailFrame({ title, subtitle, navigation, state, children }) {
  return (
    <Screen>
      <ScreenHeader title={title} subtitle={subtitle} onBack={() => navigation.goBack()} />
      {!state.data && state.loading ? <LoadingView /> : null}
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3) }} refreshControl={<RefreshControl refreshing={state.loading && Boolean(state.data)} onRefresh={state.load} />}>
        {state.error ? <Notice title={t('Could not load from the server')} message={t('{userMessage} Fee information is not kept on this phone.', { userMessage: userMessage(state.error) })} onRetry={state.load} /> : null}
        {state.data ? children(state.data) : null}
      </ScrollView>
    </Screen>
  );
}

export function PaymentDetailScreen({ navigation, route }) {
  const { colors } = useTheme();
  const state = useServer((api, ws) => loadPayment(api, ws, route.params.paymentId), [route.params.paymentId]);
  const p = state.data?.payment ?? state.data;
  return (
    <DetailFrame title={t('Payment')} subtitle={p?.receipt?.number} navigation={navigation} state={state}>
      {() => (
        <Card style={{ gap: space(1) }}>
          <AppText variant="section">{formatMoney(p.amount, state.data.currency)}</AppText>
          {p.status === 'reversed' ? <Badge label={t('Reversed')} tone="error" /> : null}
          <AppText variant="small" color={colors.fgSecondary}>{`${p.student?.name ?? ''} ${p.student?.studentNumber ? `(${p.student.studentNumber})` : ''}`}</AppText>
          <AppText variant="small" color={colors.fgSecondary}>{t('Received {formatDayTime} by {v2}', { formatDayTime: formatDayTime(p.receivedAt, 'UTC'), v2: p.recordedBy?.name ?? '—' })}</AppText>
          <AppText variant="small" color={colors.fgSecondary}>{t('Receipt {v1}{v2}', { v1: p.receipt?.number ?? '—', v2: p.receipt?.void ? ' (void)' : '' })}</AppText>
          {p.reversalReason ? <AppText variant="small" color={colors.errorFg}>{t('Reversal: {reversalReason}', { reversalReason: p.reversalReason })}</AppText> : null}
          {(p.allocations ?? []).map((a) => (
            <AppText key={a.id ?? a.obligationId} variant="small">{`${a.period ?? a.title ?? 'Fee'}: ${formatMoney(a.amount, state.data.currency)}`}</AppText>
          ))}
        </Card>
      )}
    </DetailFrame>
  );
}

export function InvoicesScreen({ navigation }) {
  const { colors } = useTheme();
  return (
    <Screen>
      <ScreenHeader title={t('Invoices')} onBack={() => navigation.goBack()} />
      <ServerList
        testID="fee-invoices"
        load={(api, ws, p) => loadInvoices(api, ws, p)}
        keyOf={(i) => i.id}
        search="Search by invoice number or student"
        emptyTitle={t('No invoices')}
        emptyMessage="Invoices made in the web app appear here."
        renderItem={({ item, meta }) => (
          <Pressable accessibilityRole="button" onPress={() => navigation.navigate('InvoiceDetail', { invoiceId: item.id })}>
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <AppText variant="cardTitle">{item.number ?? t('Draft')}</AppText>
                <Badge label={item.status.replace('_', ' ')} tone={item.status === 'paid' ? 'success' : item.status === 'cancelled' ? 'error' : 'info'} />
              </View>
              <AppText variant="small" color={colors.fgSecondary}>{`${item.student?.name ?? ''} · ${item.student?.class ?? ''}`}</AppText>
              <AppText variant="small">{t('Total {formatMoney} · balance {formatMoney2}', { formatMoney: formatMoney(item.totals?.total, meta?.currency), formatMoney2: formatMoney(item.totals?.balance, meta?.currency) })}</AppText>
            </Card>
          </Pressable>
        )}
      />
    </Screen>
  );
}

export function InvoiceDetailScreen({ navigation, route }) {
  const { colors } = useTheme();
  const state = useServer((api, ws) => loadInvoice(api, ws, route.params.invoiceId), [route.params.invoiceId]);
  const inv = state.data?.invoice ?? state.data;
  return (
    <DetailFrame title={inv?.number ?? t('Invoice')} subtitle={inv?.student?.name} navigation={navigation} state={state}>
      {() => (
        <>
          <Card style={{ gap: space(1) }}>
            <Badge label={inv.status.replace('_', ' ')} tone="info" />
            <AppText variant="small" color={colors.fgSecondary}>{t('Total {formatMoney} · paid {formatMoney2}', { formatMoney: formatMoney(inv.totals.total, inv.currency), formatMoney2: formatMoney(inv.totals.paid, inv.currency) })}</AppText>
            <AppText variant="cardTitle">{t('Balance {formatMoney}', { formatMoney: formatMoney(inv.totals.balance, inv.currency) })}</AppText>
          </Card>
          {(inv.lines ?? []).map((l, i) => (
            <Card key={l.id ?? i}>
              <AppText variant="cardTitle">{l.title ?? l.period ?? t('Fee')}</AppText>
              <AppText variant="small" color={colors.fgSecondary}>{formatMoney(l.currentAmount ?? l.amount, inv.currency)}</AppText>
            </Card>
          ))}
        </>
      )}
    </DetailFrame>
  );
}

/** A month range of a dated fee: "Sep 2026 – end of year". */
const period = (x) => `${formatMonth(x.fromMonth)} – ${x.toMonth ? formatMonth(x.toMonth) : t('end of year')}`;

/** One fee level's list on the Fee Structures screen (a title, then its cards, or why there are none). */
function LevelSection({ level, title, items, empty, children }) {
  const { colors } = useTheme();
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(2) }}>
        <AppText variant="label" color={colors.fgSecondary}>
          {title}
        </AppText>
        <LevelBadge level={level} />
      </View>
      {items.length ? items.map(children) : <AppText variant="small" color={colors.fgMuted}>{empty}</AppText>}
    </>
  );
}

/**
 * Monthly fees by class, section, family and student (read only; set in the web app). Each month a
 * student pays the most specific one: student, then family, then section, then class.
 */
export function FeeStructuresScreen({ navigation }) {
  const { colors } = useTheme();
  const state = useServer(async (api, ws) => {
    const [structures, levels] = await Promise.all([loadStructures(api, ws), loadLevelFees(api, ws)]);
    return { ...structures, levels };
  }, []);
  return (
    <DetailFrame title={t('Fee Structures')} subtitle={state.data?.academicYear?.name} navigation={navigation} state={state}>
      {(d) => {
        const cur = d.currency;
        const l = d.levels;
        return (
          <>
            <Notice tone="info" message={t('Each month a student pays the most specific fee: their own, then their family\'s, then their section\'s, then their class fee. Fees are set in the web app.')} />
            <LevelSection level="class" title={t('By class')} items={d.items} empty={t('No fee structures for this year yet. The School Owner sets them in the web app.')}>
              {(s) => (
                <Card key={s.id ?? s.class.id}>
                  <AppText variant="cardTitle">{s.class.name}</AppText>
                  <AppText variant="small" color={colors.fgSecondary}>{t('Monthly {formatMoney}{v2}', { formatMoney: formatMoney(s.monthlyFee, cur), v2: s.examFee ? ` · exam fee up to ${formatMoney(s.examFee, cur)}` : '' })}</AppText>
                </Card>
              )}
            </LevelSection>
            <LevelSection level="section" title={t('By section')} items={l.sections} empty={t('No section fees: every section pays its class fee.')}>
              {(x) => (
                <Card key={x.id}>
                  <AppText variant="cardTitle">{`${x.section.name} · ${x.section.branch.name}`}</AppText>
                  <AppText variant="small" color={colors.fgSecondary}>{`${formatMoney(x.amount, cur)} · ${t('Class fee: {money}', { money: formatMoney(x.classFee, cur) })}`}</AppText>
                  <AppText variant="caption" color={colors.fgMuted}>{`${period(x)} · ${t('{count} students', { count: x.students })}`}</AppText>
                </Card>
              )}
            </LevelSection>
            <LevelSection level="family" title={t('By family')} items={l.families} empty={t('No family fees.')}>
              {(x) => (
                <Card key={x.id} style={{ gap: space(1) }}>
                  <AppText variant="cardTitle">{x.parent || x.phone}</AppText>
                  <AppText variant="small" color={colors.fgSecondary}>
                    {x.mode === 'total' ? `${t('One total for the family')} · ${formatMoney(x.amount, cur)}` : t('{money} for each child', { money: formatMoney(x.amount, cur) })}
                  </AppText>
                  {x.members.map((m) => (
                    <AppText key={m.id} variant="caption" color={colors.fgSecondary}>
                      {`${m.name}${m.class ? ` · ${m.class}` : ''} · ${m.free ? t('Free') : m.ownFee ? t('own fee') : m.pays !== null ? formatMoney(m.pays, cur) : '—'}`}
                    </AppText>
                  ))}
                  <AppText variant="caption" color={colors.fgMuted}>{`${x.phone} · ${period(x)}`}</AppText>
                </Card>
              )}
            </LevelSection>
            <LevelSection level="student" title={t('By student')} items={l.students} empty={t('No student fees.')}>
              {(x) => (
                <Card key={x.id}>
                  <AppText variant="cardTitle">{x.student.name}</AppText>
                  <AppText variant="small" color={colors.fgSecondary}>{t('{money} instead of {usual}', { money: formatMoney(x.amount, cur), usual: formatMoney(x.wouldPay, cur) })}</AppText>
                  <AppText variant="caption" color={colors.fgMuted}>{`${period(x)} · ${x.reason}`}</AppText>
                </Card>
              )}
            </LevelSection>
          </>
        );
      }}
    </DetailFrame>
  );
}

export function DiscountsScreen({ navigation }) {
  const { colors } = useTheme();
  const state = useServer(async (api, ws) => ({ policies: await loadPolicies(api, ws), students: await loadStudentDiscounts(api, ws, { pageSize: 50 }) }), []);
  return (
    <DetailFrame title={t('Discounts & Scholarships')} navigation={navigation} state={state}>
      {(d) => (
        <>
          <AppText variant="label" color={colors.fgSecondary}>
           {t('Policies')}
          </AppText>
          {d.policies.items.map((p) => (
            <Card key={p.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <AppText variant="cardTitle" style={{ flex: 1 }}>
                  {p.name}
                </AppText>
                <Badge label={p.category} tone="neutral" />
              </View>
              <AppText variant="small" color={colors.fgSecondary}>{p.type === 'percentage' ? formatRate(p.value) : formatMoney(p.value, d.policies.currency)}</AppText>
            </Card>
          ))}
          <AppText variant="label" color={colors.fgSecondary}>
           {t('Students')}
          </AppText>
          {d.students.items.map((s) => (
            <Card key={s.id}>
              <AppText variant="cardTitle">{s.student.name}</AppText>
              <AppText variant="small" color={colors.fgSecondary}>{`${s.policy.name} · ${s.startMonth}${s.endMonth ? ` to ${s.endMonth}` : ''}${s.active ? '' : ' · revoked'}`}</AppText>
            </Card>
          ))}
        </>
      )}
    </DetailFrame>
  );
}

export function FeeReportsScreen({ navigation }) {
  return (
    <Screen>
      <ScreenHeader title={t('Reports')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0 }}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {REPORTS.map(([name, label], i) => (
            <View key={name}>
              {i ? <Divider /> : null}
              <ListRow testID={`report-${name}`} icon="bar-chart-outline" label={label} onPress={() => navigation.navigate('FeeReport', { name, label })} />
            </View>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}

export function FeeReportScreen({ navigation, route }) {
  const { colors } = useTheme();
  const state = useServer((api, ws) => loadReport(api, ws, route.params.name, {}), [route.params.name]);
  return (
    <DetailFrame title={route.params.label} subtitle={t('Live from the server')} navigation={navigation} state={state}>
      {(r) => (
        <>
          {r.summary ? (
            <Card style={{ gap: space(1) }}>
              {Object.entries(r.summary).map(([k, v]) => (
                <AppText key={k} variant="small">{`${k}: ${k === 'rate' ? formatRate(v) : typeof v === 'number' ? formatMoney(v, r.currency) : v}`}</AppText>
              ))}
            </Card>
          ) : null}
          {(r.rows ?? []).slice(0, 200).map((row, i) => (
            <Card key={i} style={{ gap: 2 }}>
              {(r.columns ?? []).map((c, j) => (
                <View key={c.key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space(2) }}>
                  <AppText variant={j === 0 ? 'cardTitle' : 'caption'} color={j === 0 ? undefined : colors.fgSecondary}>
                    {j === 0 ? cellText(c, row[c.key], r.currency) : c.label}
                  </AppText>
                  {j === 0 ? null : <AppText variant="small">{cellText(c, row[c.key], r.currency)}</AppText>}
                </View>
              ))}
            </Card>
          ))}
          {(r.rows ?? []).length > 200 ? <Notice tone="info" message={t('The first 200 rows are shown. Download the full report in the web app.')} /> : null}
          {!(r.rows ?? []).length ? <Notice tone="info" message={t('Nothing to report for this period.')} /> : null}
        </>
      )}
    </DetailFrame>
  );
}
