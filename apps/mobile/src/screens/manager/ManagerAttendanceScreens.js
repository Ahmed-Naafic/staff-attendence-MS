/*
 * The Manager's attendance on the phone (docs/mobile/workspaces.md → Manager), over the Manager API:
 *
 * - Attendance tab: a day of the branch (today by default, earlier days with the arrows).
 *     Staff: the check-ins and check-outs of the day (GET /attendance/records; review only).
 *     Students: each class's daily sessions and lessons (GET /student-attendance/day). A taken session
 *     opens; one not taken yet is taken by the Manager while it is open or overdue (POST
 *     /student-attendance/sessions). Lessons are the teachers': they open when taken.
 * - A session: mark or correct (PUT …/sessions/:id/marks); an excuse needs a reason, and a correction
 *   after the deadline too when the branch asks for it. The server records and audits every change.
 * - Attendance report: a period (today, yesterday, this month, last month), absences or late arrivals,
 *   the students with the most first (GET /student-attendance/reports); a student's sessions
 *   (GET /student-attendance/students/:id) with a call and a WhatsApp message to the guardian.
 * Online only.
 */
import { useState } from 'react';
import { FlatList, Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Badge, Button, Card, EmptyState, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { callLink, dayChips, deviceToday, familyMessage, MANAGER_MARKS, MARK_LABELS, MARK_TONES, markChanges, REPORT_PRESETS, reportRange, restPresent, shiftDay, whatsappLink } from '../../manager/managerAttendanceRules';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space } from '../../theme/tokens';
import { useOnlineOnly } from '../fees/feeCommon';
import { M, ServerError, useManagerData } from './ManagerScreens';

import { t as tr } from '../../i18n/index.js';

export function Segments({ items, value, onChange, testPrefix, style }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.segments, style]} accessibilityRole="tablist">
      {items.map((it) => (
        <Pressable
          key={it.value}
          testID={`${testPrefix}-${it.value}`}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === it.value }}
          onPress={() => onChange(it.value)}
          style={[styles.segment, { borderColor: value === it.value ? colors.accent : colors.border, backgroundColor: value === it.value ? colors.accentSoft : colors.surface }]}
        >
          <AppText variant="small" style={{ fontWeight: value === it.value ? '700' : '500' }}>
            {it.label}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}

/** ‹ date › with "Today": never after today (the server's today, once known). */
function DayNav({ date, today, onChange }) {
  const { colors } = useTheme();
  const shown = date ?? today;
  const atToday = !today || !shown || shown >= today;
  return (
    <View style={styles.dayNav}>
      <Pressable testID="day-previous" accessibilityRole="button" accessibilityLabel={tr('Previous day')} disabled={!shown} onPress={() => onChange(shiftDay(shown, -1))} style={[styles.navButton, { borderColor: colors.border }]}>
        <AppText variant="cardTitle">‹</AppText>
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <AppText variant="cardTitle" testID="day-shown">{shown ?? '…'}</AppText>
        {shown && today && shown !== today ? (
          <Pressable testID="day-today" accessibilityRole="button" onPress={() => onChange(null)}>
            <AppText variant="caption" color={colors.accent}>{tr('Back to today')}</AppText>
          </Pressable>
        ) : (
          <AppText variant="caption" color={colors.fgMuted}>{tr('Today')}</AppText>
        )}
      </View>
      <Pressable testID="day-next" accessibilityRole="button" accessibilityLabel={tr('Next day')} disabled={atToday} onPress={() => onChange(shiftDay(shown, 1) >= today ? null : shiftDay(shown, 1))} style={[styles.navButton, { borderColor: colors.border, opacity: atToday ? 0.4 : 1 }]}>
        <AppText variant="cardTitle">›</AppText>
      </Pressable>
    </View>
  );
}

// ---- Attendance tab ----

export function ManagerAttendanceScreen({ navigation, route }) {
  // A quick action on Home opens a view (route param); a tap here chooses another until the next one.
  const asked = route.params?.view ?? 'staff';
  const [pick, setPick] = useState({ asked, view: null });
  const view = pick.asked === asked && pick.view ? pick.view : asked;
  const [date, setDate] = useState(null); // null: today
  return (
    <View style={{ flex: 1 }}>
      <Segments
        testPrefix="attendance-view"
        items={[
          { value: 'staff', label: tr('Staff') },
          { value: 'students', label: tr('Students') },
        ]}
        value={view}
        onChange={(next) => setPick({ asked, view: next })}
      />
      {view === 'staff' ? <StaffAttendance date={date} onDate={setDate} /> : <StudentAttendanceDay navigation={navigation} date={date} onDate={setDate} />}
    </View>
  );
}

const STAFF_TONE = { PRESENT: 'success', LATE: 'warning' };

function StaffAttendance({ date, onDate }) {
  const { colors } = useTheme();
  // Without dates the server answers for today in the branch's time.
  const state = useManagerData(`/attendance/records?pageSize=200${date ? `&from=${date}&to=${date}` : ''}`);
  const items = state.data?.items ?? [];
  // Without a date the server answers for its today; with one, the phone's today bounds the arrows.
  const today = (!date && state.data?.filters?.to) || deviceToday();
  const late = items.filter((r) => r.status === 'LATE').length;
  return (
    <FlatList
      testID="staff-attendance"
      data={items}
      keyExtractor={(r) => r.id}
      contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
      onRefresh={state.load}
      refreshing={false}
      ListHeaderComponent={
        <View style={{ gap: space(2), marginBottom: space(2) }}>
          <DayNav date={date} today={today} onChange={onDate} />
          <ServerError state={state} />
          {state.data ? <AppText variant="small" color={colors.fgSecondary}>{tr('{n} checked in · {late} late', { n: items.length, late })}</AppText> : null}
          <AppText variant="caption" color={colors.fgMuted}>{tr('Staff attendance is reviewed here; it cannot be corrected in the app.')}</AppText>
        </View>
      }
      ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="finger-print-outline" title={tr('No check-ins on this day')} message={tr('Staff check-ins of your branch appear here.')} />}
      renderItem={({ item }) => (
        <Card>
          <View style={styles.row}>
            <AppText variant="cardTitle" style={{ flex: 1 }}>
              {item.staff.name}
            </AppText>
            <Badge label={item.status === 'LATE' ? tr('Late') : tr('Present')} tone={STAFF_TONE[item.status] ?? 'neutral'} />
          </View>
          <AppText variant="small" color={colors.fgSecondary}>
            {[item.shift?.name, tr('In {time}', { time: item.checkIn?.time ?? '—' }), item.checkOut ? tr('Out {time}', { time: item.checkOut.time }) : tr('Not checked out')].filter(Boolean).join(' · ')}
          </AppText>
        </Card>
      )}
    />
  );
}

function StudentAttendanceDay({ navigation, date, onDate }) {
  const { colors } = useTheme();
  const { api } = useSession();
  const guard = useOnlineOnly();
  const state = useManagerData(`/student-attendance/day${date ? `?date=${date}` : ''}`);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const items = state.data?.items ?? [];
  const totals = state.data?.totals;

  async function take(item, chip) {
    setError(null);
    const blocked = await guard();
    if (blocked) return setError(tr('Taking attendance needs a connection to the server.'));
    setBusy(chip.key + item.section.id);
    try {
      const { data } = await api.request(`${M}/student-attendance/sessions`, { method: 'POST', body: { section: item.section.id, date: state.data.date, half: chip.half } });
      navigation.navigate('SessionMarks', { sessionId: data.session.id, title: `${item.section.displayName ?? item.section.name} · ${chip.label}` });
    } catch (e) {
      setError(userMessage(e));
      state.load();
    } finally {
      setBusy(null);
    }
  }

  const chip = (item, c) => (
    <Pressable
      key={c.key}
      testID={`chip-${item.section.id}-${c.key}`}
      disabled={!c.action || Boolean(busy)}
      accessibilityRole="button"
      onPress={() => (c.action === 'open' ? navigation.navigate('SessionMarks', { sessionId: c.session.id, title: `${item.section.displayName ?? item.section.name} · ${c.label}` }) : take(item, c))}
      style={[styles.session, { borderColor: c.action ? colors.accent : colors.border, opacity: c.action ? 1 : 0.7 }]}
    >
      <View style={{ flex: 1 }}>
        <AppText variant="small" style={{ fontWeight: '600' }}>{c.label}</AppText>
        {c.time ? <AppText variant="caption" color={colors.fgMuted}>{c.time}</AppText> : null}
      </View>
      {c.action === 'take' ? <Badge label={busy === c.key + item.section.id ? tr('Opening…') : tr('Take now')} tone="warning" /> : <Badge label={c.badge.label} tone={c.badge.tone} />}
    </Pressable>
  );

  return (
    <FlatList
      testID="student-attendance-day"
      data={items}
      keyExtractor={(i) => i.section.id}
      contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
      onRefresh={state.load}
      refreshing={false}
      ListHeaderComponent={
        <View style={{ gap: space(2), marginBottom: space(2) }}>
          <DayNav date={date} today={state.data?.today ?? null} onChange={onDate} />
          <ServerError state={state} />
          {error ? <Notice message={error} /> : null}
          {state.error?.code === 'FEATURE_DISABLED' ? <Notice tone="info" message={tr('Student attendance is not switched on for your school.')} /> : null}
          {totals ? (
            <Card style={styles.totals}>
              <Total label={tr('Taken')} value={`${totals.taken}/${totals.sessions}`} />
              <Total label={tr('Complete')} value={String(totals.complete ?? 0)} />
              <Total label={tr('Missed')} value={String(totals.missing ?? 0)} tone={totals.missing ? 'error' : undefined} />
            </Card>
          ) : null}
        </View>
      }
      ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="checkbox-outline" title={tr('No classes on this day')} message={tr('Classes with attendance appear here.')} />}
      renderItem={({ item }) => {
        const { halves, lessons } = dayChips(item);
        return (
          <Card style={{ gap: space(2) }}>
            <View style={styles.row}>
              <AppText variant="cardTitle" style={{ flex: 1 }}>{item.section.displayName ?? item.section.name}</AppText>
              {item.students !== undefined ? <AppText variant="caption" color={colors.fgMuted}>{tr('{count} students', { count: item.students })}</AppText> : null}
            </View>
            {!item.schoolDay ? <AppText variant="small" color={colors.fgSecondary}>{item.reasonText ?? tr('No school on this day')}</AppText> : null}
            {halves.map((c) => chip(item, c))}
            {lessons.length ? <AppText variant="caption" color={colors.fgMuted}>{tr('Lessons (taken by the teachers)')}</AppText> : null}
            {lessons.map((c) => chip(item, c))}
          </Card>
        );
      }}
    />
  );
}

function Total({ label, value, tone }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <AppText variant="section" color={tone === 'error' ? colors.errorFg : colors.fg}>{value}</AppText>
      <AppText variant="caption" color={colors.fgMuted}>{label}</AppText>
    </View>
  );
}

// ---- One session ----

/** A student attendance session: mark or correct (online; the server records and audits each change). */
export function SessionMarksScreen({ navigation, route }) {
  const { api } = useSession();
  const guard = useOnlineOnly();
  const { colors } = useTheme();
  const state = useManagerData(`/student-attendance/sessions/${encodeURIComponent(route.params.sessionId)}`);
  const [changes, setChanges] = useState({});
  const [reasons, setReasons] = useState({});
  const [changeReason, setChangeReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const data = state.data;
  const students = data?.students ?? [];
  const canMark = data ? data.canMark !== false : false;
  const pending = Object.keys(changes).length;
  const needsReason = Boolean(data?.reasonRequiredForChanges) && Object.values(changes).some((s) => s !== 'excused');
  const missingReason = Object.entries(changes).some(([id, s]) => s === 'excused' && !(reasons[id] ?? '').trim()) || (needsReason && !changeReason.trim());
  const unmarked = students.filter((s) => !s.status && !changes[s.student.id]).length;

  async function save() {
    setMessage(null);
    const blocked = await guard();
    if (blocked) return setMessage({ tone: 'error', text: tr('Attendance needs a connection to the server.') });
    setBusy(true);
    try {
      const marks = markChanges(students, changes, reasons, needsReason ? changeReason : '');
      await api.request(`${M}/student-attendance/sessions/${encodeURIComponent(route.params.sessionId)}/marks`, { method: 'PUT', body: { marks } });
      setChanges({});
      setReasons({});
      setChangeReason('');
      await state.load();
      setMessage({ tone: 'success', text: tr('Saved. The server recorded the changes in the attendance history.') });
    } catch (e) {
      setMessage({ tone: 'error', text: userMessage(e) });
      if (e?.code === 'STALE_MARKS') state.load();
    } finally {
      setBusy(false);
    }
  }

  const counts = data?.counts;
  return (
    <Screen edges={['top', 'bottom']}>
      <ScreenHeader title={route.params.title ?? tr('Attendance')} subtitle={data?.session ? [data.session.date, data.session.start && data.session.end ? `${data.session.start}–${data.session.end}` : null].filter(Boolean).join(' · ') : undefined} onBack={() => navigation.goBack()} />
      <FlatList
        data={students}
        keyExtractor={(s) => s.student.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
        ListHeaderComponent={
          <View style={{ gap: space(2), marginBottom: space(2) }}>
            <ServerError state={state} />
            {message ? <Notice tone={message.tone} message={message.text} /> : null}
            {data && !canMark ? <Notice tone="info" message={tr('This attendance can no longer be changed in the app.')} /> : null}
            {counts ? (
              <Card style={styles.totals}>
                <Total label={tr('Present')} value={String(counts.present ?? 0)} />
                <Total label={tr('Absent')} value={String(counts.absent ?? 0)} tone={counts.absent ? 'error' : undefined} />
                <Total label={tr('Late')} value={String(counts.late ?? 0)} />
                <Total label={tr('Not marked')} value={String(counts.notMarked ?? 0)} />
              </Card>
            ) : null}
            {canMark && unmarked > 0 ? <Button testID="rest-present" title={tr('Mark the rest present ({n})', { n: unmarked })} variant="secondary" icon="checkmark-done-outline" onPress={() => setChanges((c) => restPresent(students, c))} /> : null}
          </View>
        }
        ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="people-outline" title={tr('No students')} message="" />}
        renderItem={({ item }) => {
          const id = item.student.id;
          const current = changes[id] ?? item.status;
          return (
            <Card style={{ gap: space(2) }}>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <AppText variant="cardTitle">{item.student.name}</AppText>
                  <AppText variant="caption" color={colors.fgMuted}>{[item.student.number, item.excuse ? tr('Excused: {reason}', { reason: item.excuse.reason ?? '' }) : null].filter(Boolean).join(' · ')}</AppText>
                </View>
                {!canMark && item.effective ? <Badge label={MARK_LABELS[item.effective] ?? item.effective} tone={MARK_TONES[item.effective] ?? 'neutral'} /> : null}
              </View>
              {canMark ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
                  {MANAGER_MARKS.map((m) => (
                    <Pressable
                      key={m}
                      testID={`mark-${id}-${m}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: current === m }}
                      onPress={() => setChanges((c) => (m === item.status ? Object.fromEntries(Object.entries(c).filter(([k]) => k !== id)) : { ...c, [id]: m }))}
                      style={[styles.chip, { borderColor: current === m ? colors[`${MARK_TONES[m]}Fg`] ?? colors.accent : colors.border, backgroundColor: current === m ? colors[`${MARK_TONES[m]}Soft`] ?? colors.accentSoft : colors.surface }]}
                    >
                      <AppText variant="caption" style={{ fontWeight: current === m ? '700' : '500' }}>{MARK_LABELS[m]}</AppText>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {changes[id] === 'excused' ? (
                <TextInput testID={`reason-${id}`} value={reasons[id] ?? ''} onChangeText={(v) => setReasons((r) => ({ ...r, [id]: v }))} placeholder={tr('Reason for the excuse (required)')} placeholderTextColor={colors.fgMuted} style={[styles.reason, { borderColor: colors.border, color: colors.fg }]} />
              ) : null}
            </Card>
          );
        }}
        ListFooterComponent={
          pending ? (
            <View style={{ gap: space(2), marginTop: space(3) }}>
              {needsReason ? <TextInput testID="change-reason" value={changeReason} onChangeText={setChangeReason} placeholder={tr('Reason for the correction (required after the deadline)')} placeholderTextColor={colors.fgMuted} style={[styles.reason, { borderColor: colors.border, color: colors.fg }]} /> : null}
              <Button testID="save-session-marks" title={pending === 1 ? tr('Save 1 change') : tr('Save {n} changes', { n: pending })} loading={busy} disabled={busy || missingReason} onPress={save} />
            </View>
          ) : null
        }
      />
    </Screen>
  );
}

// ---- Attendance report ----

const SHOW = [
  { value: 'absent', label: tr('Absences') },
  { value: 'late', label: tr('Late arrivals') },
  { value: '', label: tr('All') },
];

export function ManagerAttendanceReportScreen({ navigation }) {
  const { colors } = useTheme();
  const [preset, setPreset] = useState('today');
  const [show, setShow] = useState('absent');
  // The periods follow the school's today: the phone's until the server answers with its own.
  const [serverToday, setServerToday] = useState(null);
  const range = reportRange(preset, serverToday ?? deviceToday());
  const state = useManagerData(`/student-attendance/reports?source=manager&page=1&pageSize=100&from=${range.from}&to=${range.to}${show ? `&status=${show}` : ''}`);
  if (state.data?.today && state.data.today !== serverToday) setServerToday(state.data.today);
  const data = state.data;
  const totals = data?.totals;
  const items = data?.students?.items ?? [];
  const from = data?.filters?.from;
  const to = data?.filters?.to;
  return (
    <Screen>
      <ScreenHeader title={tr('Attendance report')} subtitle={from ? (from === to ? from : `${from} – ${to}`) : undefined} onBack={() => navigation.goBack()} />
      <FlatList
        testID="attendance-report"
        data={items}
        keyExtractor={(r) => r.student.id}
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
        onRefresh={state.load}
        refreshing={false}
        ListHeaderComponent={
          <View style={{ gap: space(2), marginBottom: space(2) }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <Segments testPrefix="report-period" items={REPORT_PRESETS} value={preset} onChange={setPreset} />
            </ScrollView>
            <Segments testPrefix="report-show" items={SHOW} value={show} onChange={setShow} />
            <ServerError state={state} />
            {state.error?.code === 'FEATURE_DISABLED' ? <Notice tone="info" message={tr('Student attendance is not switched on for your school.')} /> : null}
            {totals ? (
              <Card style={styles.totals}>
                <Total label={tr('Attendance')} value={totals.rate === null || totals.rate === undefined ? '—' : `${totals.rate}%`} />
                <Total label={tr('Absent')} value={String(totals.absent ?? 0)} tone={totals.absent ? 'error' : undefined} />
                <Total label={tr('Late')} value={String(totals.late ?? 0)} />
                <Total label={tr('Excused')} value={String(totals.excused ?? 0)} />
              </Card>
            ) : null}
            {data ? <AppText variant="caption" color={colors.fgMuted}>{show === 'absent' ? tr('Students with absences, the most first. Tap one to message the guardian.') : show === 'late' ? tr('Students who came late, the most first. Tap one to message the guardian.') : tr('Every student, the lowest attendance first.')}</AppText> : null}
          </View>
        }
        ListEmptyComponent={state.loading || !data ? <LoadingView /> : <EmptyState icon="happy-outline" title={show === 'absent' ? tr('No absences in this period') : show === 'late' ? tr('No late arrivals in this period') : tr('No attendance in this period')} message="" />}
        renderItem={({ item }) => (
          <Pressable testID={`report-student-${item.student.id}`} accessibilityRole="button" onPress={() => navigation.navigate('ManagerStudentAttendance', { studentId: item.student.id, name: item.student.name, from, to, show })}>
            <Card>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <AppText variant="cardTitle">{item.student.name}</AppText>
                  <AppText variant="small" color={colors.fgSecondary}>{[item.student.number, item.sections?.join(', ')].filter(Boolean).join(' · ')}</AppText>
                </View>
                {item.counts.absent ? <Badge label={tr('{n} absent', { n: item.counts.absent })} tone="error" /> : null}
                {item.counts.late ? <Badge label={tr('{n} late', { n: item.counts.late })} tone="warning" /> : null}
              </View>
            </Card>
          </Pressable>
        )}
      />
    </Screen>
  );
}

/** One student's sessions in the period, with a call and a WhatsApp message to the guardian. */
export function ManagerStudentAttendanceScreen({ navigation, route }) {
  const { colors } = useTheme();
  const { studentId, from, to, show = '' } = route.params;
  const state = useManagerData(`/student-attendance/students/${encodeURIComponent(studentId)}${from ? `?from=${from}&to=${to}` : ''}`);
  const h = state.data;
  const items = h?.items ?? [];
  const shown = show ? items.filter((i) => i.effective === show) : items;
  const message = h ? familyMessage({ student: h.student, items, show }) : null;
  const whatsapp = h ? whatsappLink(h.student.guardianPhone, message) : null;
  const call = h ? callLink(h.student.guardianPhone) : null;
  return (
    <Screen>
      <ScreenHeader title={route.params.name ?? h?.student.name ?? tr('Student')} subtitle={from ? (from === to ? from : `${from} – ${to}`) : undefined} onBack={() => navigation.goBack()} />
      <FlatList
        data={shown}
        keyExtractor={(i) => `${i.sessionId}`}
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
        ListHeaderComponent={
          <View style={{ gap: space(2), marginBottom: space(2) }}>
            <ServerError state={state} />
            {h ? (
              <Card style={{ gap: space(2) }}>
                <AppText variant="small" color={colors.fgSecondary}>{tr('Guardian')}</AppText>
                <AppText variant="cardTitle">{[h.student.guardianName, h.student.guardianPhone].filter(Boolean).join(' · ') || tr('No guardian phone recorded')}</AppText>
                <View style={{ flexDirection: 'row', gap: space(2) }}>
                  {call ? <Button testID="guardian-call" title={tr('Call')} variant="secondary" icon="call-outline" onPress={() => Linking.openURL(call)} style={{ flex: 1 }} /> : null}
                  {whatsapp ? <Button testID="guardian-whatsapp" title={tr('WhatsApp')} icon="logo-whatsapp" onPress={() => Linking.openURL(whatsapp)} style={{ flex: 1 }} /> : null}
                </View>
                {message ? (
                  <View style={[styles.message, { borderColor: colors.border, backgroundColor: colors.muted }]}>
                    <AppText variant="caption" color={colors.fgMuted}>{tr('WhatsApp message')}</AppText>
                    <AppText variant="small" testID="guardian-message">{message}</AppText>
                    <AppText variant="caption" color={colors.fgMuted}>{tr('You can edit the text in WhatsApp before sending.')}</AppText>
                  </View>
                ) : (
                  <AppText variant="caption" color={colors.fgMuted}>{tr('No absence or late arrival to tell the guardian about in this period.')}</AppText>
                )}
              </Card>
            ) : null}
          </View>
        }
        ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="calendar-outline" title={tr('No sessions in this period')} message="" />}
        renderItem={({ item }) => (
          <Card>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <AppText variant="cardTitle">{item.date}</AppText>
                <AppText variant="small" color={colors.fgSecondary}>{[item.label, item.start, item.section].filter(Boolean).join(' · ')}</AppText>
                {item.excuse ? <AppText variant="caption" color={colors.fgMuted}>{tr('Excused: {reason}', { reason: item.excuse })}</AppText> : null}
              </View>
              <Badge label={MARK_LABELS[item.effective] ?? tr('Not marked')} tone={MARK_TONES[item.effective] ?? 'neutral'} />
            </View>
          </Card>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space(2) },
  segments: { flexDirection: 'row', gap: space(2), padding: space(5), paddingBottom: space(3) },
  segment: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space(4), minHeight: 36, justifyContent: 'center' },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space(3), minHeight: 36, justifyContent: 'center' },
  session: { flexDirection: 'row', alignItems: 'center', gap: space(2), borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space(3), paddingVertical: space(2), minHeight: 48 },
  reason: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space(3), minHeight: 44 },
  dayNav: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  navButton: { borderWidth: 1, borderRadius: radius.pill, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  totals: { flexDirection: 'row', gap: space(2) },
  message: { borderWidth: 1, borderRadius: radius.md, padding: space(3), gap: space(1) },
});
