/*
 * One student of the Manager's branch, the whole record (as the web app's student page), online only:
 * - Profile: the profile (GET /students/:id), the guardian and the emergency contact with Call and
 *   WhatsApp, and the enrollment history with how the student arrived and each year's end.
 * - Attendance: this or last month (GET /student-attendance/students/:id): daily and lesson rates,
 *   absences, late arrivals, and the sessions in the attendance report's student view.
 * - Exams: the year's examinations with the student's total, grade, class position and marks per
 *   subject (GET /exams/students/:id/results).
 * - Fees: the year's paid and outstanding, and clearance (GET /fees/students/:id), and the fee account.
 * Each section reads its own module with that module's rules; a module not switched on says so.
 * Delete Registration (a registration made by mistake) stays at the end of the profile.
 */
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Badge, Button, Card, EmptyState, LoadingView, Notice, Screen, ScreenHeader, TextField } from '../../components/ui';
import { formatMoney } from '../../fees/feeFormat';
import { callLink, deviceToday, REPORT_PRESETS, reportRange, whatsappLink } from '../../manager/managerAttendanceRules';
import { attendanceSummary, CLEARANCE, contacts, currentEnrollment, enrollmentLine, examLine, PAPER_STATUS, profileRows, RECORD_TABS, STUDENT_STATUS } from '../../manager/studentRecord';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space } from '../../theme/tokens';
import { Segments } from './ManagerAttendanceScreens';
import { M, ServerError, useManagerData } from './ManagerScreens';

import { t as tr } from '../../i18n/index.js';

const enc = encodeURIComponent;

function Row({ label, value, onPress, testID }) {
  const { colors } = useTheme();
  const text = (
    <AppText variant="small" color={onPress ? colors.interactive : undefined} style={styles.value}>
      {String(value)}
    </AppText>
  );
  return (
    <View style={styles.row}>
      <AppText variant="small" color={colors.fgSecondary}>
        {label}
      </AppText>
      {onPress ? (
        <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={styles.valueBox}>
          {text}
        </Pressable>
      ) : (
        text
      )}
    </View>
  );
}

function Stat({ label, value, tone }) {
  const { colors } = useTheme();
  const fg = { error: colors.errorFg, warning: colors.warningFg, success: colors.successFg }[tone];
  return (
    <View style={[styles.stat, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <AppText variant="caption" color={colors.fgSecondary}>
        {label}
      </AppText>
      <AppText variant="cardTitle" color={fg}>
        {String(value)}
      </AppText>
    </View>
  );
}

/** A module's failure: "not switched on" is information, anything else an error with retry. */
function Failure({ state, message }) {
  if (!state.error) return null;
  if (state.error.code === 'FEATURE_DISABLED') return <Notice tone="info" message={userMessage(state.error)} />;
  if (state.error.status === 404) return <Notice tone="info" message={tr('Nothing to show for this student.')} />;
  return <Notice title={message} message={userMessage(state.error)} onRetry={state.load} />;
}

const open = (url) => url && Linking.openURL(url).catch(() => {});

function Profile({ s, navigation }) {
  const { colors } = useTheme();
  const { api } = useSession();
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState('');
  const [deleteError, setDeleteError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function confirmDelete() {
    if (reason.trim().length < 3) return setDeleteError(tr('Give a reason (at least 3 characters).'));
    setBusy(true);
    setDeleteError(null);
    try {
      await api.request(`${M}/students/${enc(s.id)}/delete`, { method: 'POST', body: { reason: reason.trim() } });
      navigation.goBack();
    } catch (error) {
      setBusy(false);
      setDeleteError(userMessage(error));
    }
  }
  return (
    <>
      <Card style={{ gap: space(1) }}>
        {profileRows(s).map((r) => (
          <Row key={r.key} label={r.label} value={r.value} testID={`call-${r.key}`} onPress={r.phone && callLink(r.phone) ? () => open(callLink(r.phone)) : undefined} />
        ))}
        {s.statusReason ? <Row label={tr('Reason')} value={s.statusReason} /> : null}
      </Card>

      {contacts(s).map((c) => (
        <Card key={c.key} style={{ gap: space(2) }}>
          <AppText variant="cardTitle">{c.title}</AppText>
          <AppText>{[c.name, c.note].filter(Boolean).join(' · ') || '—'}</AppText>
          {c.phone ? (
            <>
              <AppText variant="small" color={colors.fgSecondary}>
                {c.phone}
              </AppText>
              <View style={styles.actions}>
                <Button testID={`${c.key}-call`} title={tr('Call')} variant="secondary" icon="call-outline" disabled={!callLink(c.phone)} onPress={() => open(callLink(c.phone))} />
                <Button testID={`${c.key}-whatsapp`} title={tr('WhatsApp')} variant="secondary" icon="logo-whatsapp" disabled={!whatsappLink(c.phone)} onPress={() => open(whatsappLink(c.phone))} />
              </View>
            </>
          ) : (
            <AppText variant="small" color={colors.fgMuted}>
              {tr('No phone recorded')}
            </AppText>
          )}
        </Card>
      ))}

      <Card style={{ gap: space(2) }}>
        <AppText variant="cardTitle">{tr('Enrollment history')}</AppText>
        {!(s.enrollments ?? []).length ? (
          <AppText variant="small" color={colors.fgMuted}>
            {tr('Not enrolled yet')}
          </AppText>
        ) : null}
        {[...(s.enrollments ?? [])].reverse().map((e) => {
          const line = enrollmentLine(e);
          return (
            <View key={e.id} testID={`enrollment-${e.id}`} style={[styles.line, { borderColor: colors.borderSubtle }]}>
              <View style={styles.row}>
                <AppText variant="label" style={styles.value}>
                  {line.title}
                </AppText>
                <Badge label={line.status.label} tone={line.status.tone} />
              </View>
              {line.facts ? (
                <AppText variant="caption" color={colors.fgSecondary}>
                  {line.facts}
                </AppText>
              ) : null}
            </View>
          );
        })}
      </Card>

      {!deleting ? <Button testID="delete-registration" title={tr('Delete Registration')} variant="danger" icon="trash-outline" onPress={() => setDeleting(true)} /> : null}
      {deleting ? (
        <Card style={{ gap: space(3) }}>
          <AppText variant="cardTitle">{tr('Delete Registration')}</AppText>
          <AppText variant="small" color={colors.fgSecondary}>
            {tr('Only for a registration made by mistake, such as a child registered twice. It cannot be undone. A student with attendance, marks or payments cannot be deleted: transfer them out instead.')}
          </AppText>
          <TextField testID="delete-reason" label={tr('Reason')} value={reason} onChangeText={setReason} placeholder={tr('Registered twice by mistake')} />
          {deleteError ? <Notice message={deleteError} /> : null}
          <Button testID="confirm-delete" title={tr('Delete')} variant="primary" onPress={confirmDelete} loading={busy} />
          <Button
            title={tr('Cancel')}
            variant="ghost"
            disabled={busy}
            onPress={() => {
              setDeleting(false);
              setDeleteError(null);
            }}
          />
        </Card>
      ) : null}
    </>
  );
}

const ATTENDANCE_PERIODS = REPORT_PRESETS.filter((p) => p.value === 'this_month' || p.value === 'last_month');

function Attendance({ s, navigation }) {
  const [period, setPeriod] = useState('this_month');
  const { from, to } = reportRange(period, deviceToday());
  const state = useManagerData(`/student-attendance/students/${enc(s.id)}?from=${from}&to=${to}`);
  const sum = attendanceSummary(state.data);
  return (
    <>
      <Segments items={ATTENDANCE_PERIODS} value={period} onChange={setPeriod} testPrefix="attendance-period" style={styles.tabs} />
      <Failure state={state} message={tr('The attendance could not be loaded.')} />
      {!state.data && state.loading ? <LoadingView /> : null}
      {state.data ? (
        <>
          <View style={styles.stats}>
            <Stat label={tr('Daily attendance')} value={sum.daily} />
            <Stat label={tr('Lessons')} value={sum.lessons} />
            <Stat label={tr('Absent')} value={sum.absent} tone={sum.absent ? 'error' : 'success'} />
            <Stat label={tr('Late')} value={sum.late} tone={sum.late ? 'warning' : 'success'} />
          </View>
          <Button
            testID="attendance-sessions"
            title={tr('Sessions and guardian message')}
            variant="secondary"
            icon="list-outline"
            onPress={() => navigation.navigate('ManagerStudentAttendance', { studentId: s.id, name: s.fullName, from, to, show: '' })}
          />
        </>
      ) : null}
    </>
  );
}

function Exams({ s }) {
  const { colors } = useTheme();
  const state = useManagerData(`/exams/students/${enc(s.id)}/results?academicYear=current`);
  const exams = state.data?.examinations ?? [];
  return (
    <>
      <Failure state={state} message={tr('The examination results could not be loaded.')} />
      {!state.data && state.loading ? <LoadingView /> : null}
      {state.data ? (
        <AppText variant="caption" color={colors.fgMuted}>
          {[state.data.academicYear?.name, state.data.section?.name].filter(Boolean).join(' · ')}
        </AppText>
      ) : null}
      {state.data && !exams.length ? <EmptyState icon="document-text-outline" title={tr('No examinations')} message={tr('Examinations of the student’s class this year appear here.')} /> : null}
      {exams.map((e) => {
        const line = examLine(e);
        return (
          <Card key={e.id} testID={`exam-${e.id}`} style={{ gap: space(2) }}>
            <AppText variant="cardTitle">{e.name}</AppText>
            <AppText variant="caption" color={colors.fgSecondary}>
              {[e.type, e.period, e.startDate === e.endDate ? e.startDate : `${e.startDate} – ${e.endDate}`].filter(Boolean).join(' · ')}
            </AppText>
            {!line ? (
              <AppText variant="small" color={colors.fgMuted}>
                {e.state === 'planned' ? tr('This examination has not started yet.') : tr('No marks entered yet.')}
              </AppText>
            ) : (
              <>
                {e.provisional ? (
                  <AppText variant="caption" color={colors.warningFg}>
                    {tr('Provisional: these results are not published yet and may change.')}
                  </AppText>
                ) : null}
                <View style={styles.stats}>
                  <Stat label={tr('Total')} value={`${line.percent} (${line.marks})`} />
                  <Stat label={tr('Grade')} value={line.grade} />
                  <Stat label={tr('Class position')} value={line.position} />
                  <Stat label={tr('Result')} value={line.passed === null ? '—' : line.passed ? tr('Passed') : tr('Not passed')} tone={line.passed === null ? undefined : line.passed ? 'success' : 'error'} />
                </View>
                {e.result.papers.map((p) => (
                  <Row key={p.subject?.id ?? p.subject?.name} label={p.subject?.name ?? tr('Subject')} value={p.marks === null || p.marks === undefined ? (PAPER_STATUS[p.status] ?? '—') : `${p.marks} / ${p.maxMarks}${p.grade ? ` · ${p.grade}` : ''}`} />
                ))}
              </>
            )}
          </Card>
        );
      })}
    </>
  );
}

function Fees({ s, navigation }) {
  const { colors } = useTheme();
  const state = useManagerData(`/fees/students/${enc(s.id)}`);
  const a = state.data;
  const tot = a?.totals;
  const clearance = a?.clearance ? CLEARANCE[String(a.clearance.status).toLowerCase()] : null;
  return (
    <>
      <Failure state={state} message={tr('The fee account could not be loaded.')} />
      {!a && state.loading ? <LoadingView /> : null}
      {tot ? (
        <>
          {a.academicYear?.name ? (
            <AppText variant="caption" color={colors.fgMuted}>
              {a.academicYear.name}
            </AppText>
          ) : null}
          <View style={styles.stats}>
            <Stat label={tr('Paid')} value={formatMoney(tot.paid, a.currency)} tone="success" />
            <Stat label={tr('Outstanding')} value={formatMoney(tot.balance, a.currency)} tone={tot.balance ? 'error' : 'success'} />
            {tot.overdue ? <Stat label={tr('Overdue')} value={formatMoney(tot.overdue, a.currency)} tone="error" /> : null}
            {clearance ? <Stat label={tr('Clearance')} value={clearance.label} tone={clearance.tone} /> : null}
          </View>
          {a.allTotals && a.allTotals.balance !== tot.balance ? (
            <AppText variant="caption" color={colors.fgMuted}>
              {tr('All years:')} {formatMoney(a.allTotals.balance, a.currency)} {tr('still owed.')}
            </AppText>
          ) : null}
        </>
      ) : null}
      <Button testID="fee-account" title={tr('Fee account')} variant="secondary" icon="cash-outline" onPress={() => navigation.navigate('FeeStudent', { studentId: s.id, name: s.fullName })} />
    </>
  );
}

export function ManagerStudentScreen({ navigation, route }) {
  const { colors } = useTheme();
  const state = useManagerData(`/students/${enc(route.params.studentId)}`);
  const s = state.data?.student ?? state.data;
  const [tab, setTab] = useState(route.params.tab ?? 'profile');
  const enrollment = currentEnrollment(s);
  const status = s ? (STUDENT_STATUS[s.status] ?? { label: s.status, tone: 'neutral' }) : null;
  return (
    <Screen>
      <ScreenHeader title={s?.fullName ?? tr('Student')} subtitle={s ? [s.studentNumber, enrollment?.section?.displayName].filter(Boolean).join(' · ') : undefined} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3) }}>
        {!s && state.loading ? <LoadingView /> : null}
        <ServerError state={state} />
        {s ? (
          <View style={[styles.head, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
              <AppText variant="cardTitle" color={colors.accentFg}>
                {(s.firstName?.[0] ?? '') + (s.lastName?.[0] ?? '')}
              </AppText>
            </View>
            <View style={{ flex: 1, gap: space(1) }}>
              <AppText variant="label">{enrollment ? `${enrollment.section?.displayName ?? ''} · ${enrollment.academicYear?.name ?? ''}` : tr('Not enrolled yet')}</AppText>
              <Badge label={status.label} tone={status.tone} />
            </View>
          </View>
        ) : null}
        {s ? <Segments items={RECORD_TABS} value={tab} onChange={setTab} testPrefix="student-tab" style={styles.tabs} /> : null}
        {s && tab === 'profile' ? <Profile s={s} navigation={navigation} /> : null}
        {s && tab === 'attendance' ? <Attendance s={s} navigation={navigation} /> : null}
        {s && tab === 'exams' ? <Exams s={s} /> : null}
        {s && tab === 'fees' ? <Fees s={s} navigation={navigation} /> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { padding: 0, paddingBottom: 0, flexWrap: 'wrap' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space(3), minHeight: 28 },
  value: { flexShrink: 1, textAlign: 'right' },
  valueBox: { flexShrink: 1, minHeight: 28, justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: space(2), flexWrap: 'wrap' },
  line: { borderTopWidth: 1, paddingTop: space(2), gap: space(1) },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  stat: { flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderRadius: radius.md, padding: space(3), gap: space(1) },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(3), borderWidth: 1, borderRadius: radius.lg, padding: space(4) },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
