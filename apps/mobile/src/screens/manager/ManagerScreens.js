/*
 * Manager workspace (docs/mobile/workspaces.md): the Manager's existing modules adapted for the
 * phone, over the Manager API (/api/manager/...). The server scopes everything to the Manager's
 * branch and decides each permission; corrections are recorded and audited by the server.
 *
 * - Home: the branch dashboard (GET /dashboard), kept on the phone for offline viewing and marked
 *   with its freshness (fee figures as not live).
 * - Students: the branch's students (GET /students, /students/:id), possible duplicates (GET
 *   /students/duplicates: the same name twice in a class) and deleting a registration made by mistake
 *   (POST /students/:id/delete, with a reason; refused once anything is recorded for the student).
 * - Attendance: staff attendance of a day (GET /attendance/records, review only: staff attendance
 *   corrections do not exist on the server) and student attendance (GET /student-attendance/day,
 *   sessions and corrections with PUT /student-attendance/sessions/:id/marks; an excuse needs a reason).
 * - More: staff, classes and their timetables, examinations, Fee Management, staff devices.
 * Everything except the dashboard is online only.
 */
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { Freshness, QuickActions, SectionTitle, SkeletonGrid, StatGrid } from '../../components/dashboard';
import { AppText, Badge, Button, Card, EmptyState, LoadingView, Notice, Screen, ScreenHeader, TextField } from '../../components/ui';
import { formatMoney } from '../../fees/feeFormat';
import { fullNameProblem, splitFullName } from '../../lib/fullName';
import { useCachedResource } from '../../lib/useCachedResource';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space } from '../../theme/tokens';
import { useWorkspace } from '../../workspace/WorkspaceProvider';
import { SearchBox, useOnlineOnly } from '../fees/feeCommon';

import { t as tr } from '../../i18n/index.js';
const M = '/api/manager';
const get = (api, path) => api.request(`${M}${path}`).then(({ data }) => data);

/** One online server answer for a screen: loads on mount, on focus and when the branch changes. */
function useManagerData(path) {
  const { api } = useSession();
  const { version } = useWorkspace();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(async () => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await get(api, path), error: null, loading: false });
    } catch (error) {
      setState((s) => ({ ...s, error, loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, path, version]);
  const mounted = useRef(false);
  useEffect(() => {
    load();
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      if (mounted.current) load();
      mounted.current = true;
    }, [load]),
  );
  return { ...state, load };
}

const ServerError = ({ state }) => (state.error ? <Notice title={tr('Could not load from the server')} message={userMessage(state.error)} onRetry={state.load} /> : null);

// ---- Home ----

export function ManagerHomeScreen({ navigation }) {
  const { colors } = useTheme();
  const resource = useCachedResource('manager-dashboard', (api) => get(api, '/dashboard'), { maxAgeMs: 24 * 60 * 60 * 1000 });
  const d = resource.data;
  const k = d?.kpis;
  const att = d?.attendanceToday;
  const stats = k
    ? [
        { key: 'students', label: tr('Students'), value: String(k.students?.value ?? 0), icon: 'school-outline' },
        { key: 'staff', label: tr('Staff'), value: String(k.staff?.value ?? 0), icon: 'people-outline' },
        { key: 'classes', label: tr('Classes · {v1} sections', { v1: k.sections?.value ?? 0 }), value: String(k.classes?.value ?? 0), icon: 'grid-outline' },
        ...(att ? [{ key: 'attendance', label: tr('Attendance taken{v1}', { v1: att.sessionsMissing ? ` · ${att.sessionsMissing} missing` : '' }), value: `${att.sectionsTaken}/${att.sections}`, icon: 'checkbox-outline', tone: att.sessionsMissing ? 'warning' : 'success' }] : []),
        ...(k.fees ? [{ key: 'fees', label: tr('Fees overdue'), value: formatMoney(k.fees.overdue, k.fees.currency), icon: 'cash-outline', tone: k.fees.overdue ? 'error' : undefined }] : []),
      ]
    : [];
  const actions = [
    { key: 'staff-att', label: tr('Staff attendance'), icon: 'finger-print-outline', onPress: () => navigation.navigate('ManagerAttendanceTab', { view: 'staff' }) },
    { key: 'student-att', label: tr('Student attendance'), icon: 'checkbox-outline', onPress: () => navigation.navigate('ManagerAttendanceTab', { view: 'students' }) },
    { key: 'fees', label: tr('Fee Management'), icon: 'cash-outline', onPress: () => navigation.navigate('FeeOverview') },
  ];
  return (
    <ScrollView contentContainerStyle={{ padding: space(5), gap: space(3) }} refreshControl={<RefreshControl refreshing={resource.loading && Boolean(d)} onRefresh={resource.reload} />}>
      <AppText variant="section">{tr('Branch dashboard')}</AppText>
      {d ? <Freshness resource={resource} financial={Boolean(k?.fees)} /> : null}
      {!d && resource.error ? <Notice title={tr('The dashboard could not be loaded')} message={userMessage(resource.error)} onRetry={resource.reload} /> : null}
      {d ? <StatGrid items={stats} /> : resource.loading ? <SkeletonGrid count={5} /> : null}
      <QuickActions items={actions} />
      {d?.alerts?.length ? (
        <View>
          <SectionTitle>{tr('Needs attention')}</SectionTitle>
          <Card style={{ gap: space(2) }}>
            {d.alerts.map((a) => (
              <AppText key={a.key} variant="small" color={a.tone === 'error' ? colors.errorFg : colors.fg}>{`${a.title} (${a.count})`}</AppText>
            ))}
          </Card>
        </View>
      ) : null}
    </ScrollView>
  );
}

// ---- Students ----

export function ManagerStudentsScreen({ navigation }) {
  const { colors } = useTheme();
  const [q, setQ] = useState('');
  const state = useManagerData(`/students?pageSize=50${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const duplicates = useManagerData('/students/duplicates');
  const groups = duplicates.data?.groups?.length ?? 0;
  return (
    <FlatList
      testID="manager-students"
      data={state.data?.items ?? []}
      keyExtractor={(s) => s.id}
      contentContainerStyle={{ padding: space(5), gap: space(2), flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={state.load} />}
      ListHeaderComponent={
        <View style={{ gap: space(3), marginBottom: space(2) }}>
          <Button testID="register-student" title={tr('Register Student')} variant="secondary" icon="person-add-outline" onPress={() => navigation.navigate('ManagerRegisterStudent')} />
          <SearchBox testID="manager-students-search" value={q} onChangeText={setQ} placeholder={tr('Search by name or student number')} />
          {groups > 0 ? (
            <Pressable testID="manager-duplicates-link" accessibilityRole="button" onPress={() => navigation.navigate('ManagerDuplicates')}>
              <Card style={[styles.row, { borderColor: colors.warning, borderWidth: 1 }]}>
                <View style={{ flex: 1 }}>
                  <AppText variant="cardTitle">{tr('Possible duplicates')}</AppText>
                  <AppText variant="small" color={colors.fgSecondary}>
                    {tr('Students with the same name in the same class. Check them and delete any registered twice.')}
                  </AppText>
                </View>
                <Badge label={String(groups)} tone="warning" />
              </Card>
            </Pressable>
          ) : null}
          <ServerError state={state} />
        </View>
      }
      ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="school-outline" title={tr('No students')} message={tr('Students of your branch appear here.')} />}
      renderItem={({ item }) => (
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('ManagerStudent', { studentId: item.id })}>
          <Card>
            <AppText variant="cardTitle">{item.fullName}</AppText>
            <AppText variant="small" color={colors.fgSecondary}>{[item.studentNumber, item.enrollment?.section?.displayName ?? item.enrollment?.sectionName, item.status].filter(Boolean).join(' · ')}</AppText>
          </Card>
        </Pressable>
      )}
    />
  );
}

const recordsText = (r) =>
  r
    ? [r.attendance ? tr('{count} attendance records', { count: r.attendance }) : null, r.examinations ? tr('{count} examination records', { count: r.examinations }) : null, r.unpaidFees ? tr('{count} unpaid fees', { count: r.unpaidFees }) : null, r.payments ? tr('{count} payments', { count: r.payments }) : null]
        .filter(Boolean)
        .join(' · ') || tr('Nothing recorded')
    : '';
const isProtected = (r) => Boolean(r?.payments || r?.promotion);
/** A parent phone compared as the server does: its last nine digits (7–8 digits in full; fewer: none). */
const parentKey = (phone) => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  return digits.length > 9 ? digits.slice(-9) : digits;
};
/** The same child: every copy has the kept registration's parent phone (name and class already match). */
const sameChild = (keep, others) => Boolean(parentKey(keep?.guardianPhone)) && others.every((st) => parentKey(st.guardianPhone) === parentKey(keep.guardianPhone));

/**
 * Possible duplicates: the same full name actively enrolled in the same class (the branch, current year).
 * Keep this one → a warning with what each other copy takes with it, a reason, then they are removed
 * (POST /students/:id/keep-duplicate). The same child (same parent phone too) is merged instead: its
 * payments, fees, attendance and examination records move to the kept one. A promotion never.
 */
export function ManagerDuplicatesScreen({ navigation }) {
  const { colors } = useTheme();
  const { api } = useSession();
  const state = useManagerData('/students/duplicates');
  const groups = state.data?.groups ?? [];
  const [choice, setChoice] = useState(null);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const others = choice ? choice.group.students.filter((st) => st.id !== choice.keep.id) : [];
  // The same child (same parent phone too) is merged: payments and fees move to the kept registration.
  const merge = choice ? sameChild(choice.keep, others) : false;
  const blocked = others.filter((st) => st.records?.promotion || (!merge && isProtected(st.records)));

  async function confirmKeep() {
    if (reason.trim().length < 3) return setProblem(tr('Give a reason (at least 3 characters).'));
    setBusy(true);
    setProblem(null);
    try {
      const { data } = await api.request(`${M}/students/${encodeURIComponent(choice.keep.id)}/keep-duplicate`, { method: 'POST', body: { remove: others.map((st) => st.id), reason: reason.trim(), confirm: 'REMOVE', merge } });
      setDone(
        data.merged
          ? tr('Merged {removed} into {kept}.', { kept: data.kept.studentNumber, removed: data.removed.join(', ') })
          : tr('Kept {kept}; removed {removed}.', { kept: data.kept.studentNumber, removed: data.removed.join(', ') }),
      );
      setChoice(null);
      state.load();
    } catch (error) {
      setProblem(userMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (choice) {
    return (
      <Screen>
        <ScreenHeader title={tr('Keep {studentNumber}', { studentNumber: choice.keep.studentNumber })} subtitle={`${choice.group.name} · ${choice.group.class.name}`} onBack={() => setChoice(null)} />
        <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3) }}>
          {blocked.length ? (
            <Notice
              tone="error"
              title={tr('This cannot be removed')}
              message={
                merge
                  ? tr('{ids} was promoted, and a promotion is never merged. Keep that registration instead.', { ids: blocked.map((st) => st.studentNumber).join(', ') })
                  : tr('{ids} has payments, invoices or a promotion, which are never deleted. Keep that registration instead, or reverse its payments first. Only the same child (the same parent phone) can be merged with its payments.', { ids: blocked.map((st) => st.studentNumber).join(', ') })
              }
            />
          ) : merge ? (
            <Notice tone="warning" title={tr('Merge: this cannot be undone')} message={tr('Same name, class and parent phone: the same child. Their payments, invoices, fees, attendance and examination records move to {studentNumber}; a month charged to both is kept once (the paid one). Then the copies are deleted.', { studentNumber: choice.keep.studentNumber })} />
          ) : (
            <Notice tone="warning" title={tr('This cannot be undone')} message={tr('Only if they are the same child registered twice. The registrations below are deleted with their attendance, examination records and unpaid fees. Two real students can share a name: check the date of birth and guardian first.')} />
          )}
          <Card style={{ gap: space(1), borderColor: colors.success, borderWidth: 1 }}>
            <AppText variant="label">{`${tr('Kept')}: ${choice.keep.studentNumber} · ${choice.keep.section}`}</AppText>
            <AppText variant="small" color={colors.fgSecondary}>{recordsText(choice.keep.records)}</AppText>
          </Card>
          {others.map((st) => (
            <Card key={st.id} style={{ gap: space(1), borderColor: colors.error, borderWidth: 1 }}>
              <AppText variant="label">{`${merge ? tr('Merged') : tr('Removed')}: ${st.studentNumber} · ${st.section}`}</AppText>
              <AppText variant="small" color={colors.fgSecondary}>{[tr('Born {date}', { date: st.dateOfBirth }), recordsText(st.records)].join(' · ')}</AppText>
            </Card>
          ))}
          {!blocked.length ? <TextField testID="keep-reason" label={tr('Reason')} value={reason} onChangeText={setReason} placeholder={tr('Registered twice by mistake')} /> : null}
          {problem ? <Notice message={problem} /> : null}
          {!blocked.length ? <Button testID="confirm-keep" title={merge ? tr('Merge {count} into {studentNumber}', { count: others.length, studentNumber: choice.keep.studentNumber }) : tr('Remove {count} and keep {studentNumber}', { count: others.length, studentNumber: choice.keep.studentNumber })} onPress={confirmKeep} loading={busy} /> : null}
          <Button title={tr('Go back')} variant="ghost" disabled={busy} onPress={() => setChoice(null)} />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader title={tr('Possible duplicates')} subtitle={state.data?.academicYear?.name} onBack={() => navigation.goBack()} />
      <FlatList
        testID="manager-duplicates"
        data={groups}
        keyExtractor={(g) => `${g.class.id}|${g.name}`}
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3), flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={state.load} />}
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(1) }}>
            <ServerError state={state} />
            {done ? <Notice tone="success" message={done} /> : null}
            {groups.length ? (
              <Notice
                tone="info"
                message={tr('If a child was registered twice, choose Keep this one on the registration to keep (usually the one with attendance, marks or payments); the others are removed. Two real students can share a name.')}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="checkmark-circle-outline" title={tr('No possible duplicates')} message={tr('No two students with the same name are in the same class.')} />}
        renderItem={({ item: group }) => (
          <Card style={{ gap: space(2) }}>
            <View style={styles.row}>
              <AppText variant="cardTitle" style={{ flex: 1 }}>
                {group.name}
              </AppText>
              <Badge label={tr('{count} in {className}', { count: group.students.length, className: group.class.name })} tone="warning" />
            </View>
            {group.students.map((st) => (
              <Pressable key={st.id} testID={`duplicate-${st.studentNumber}`} accessibilityRole="button" onPress={() => navigation.navigate('ManagerStudent', { studentId: st.id })} style={[styles.duplicate, { borderColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <AppText variant="label">{`${st.studentNumber} · ${st.section}`}</AppText>
                  <AppText variant="small" color={colors.fgSecondary}>
                    {[tr('Born {date}', { date: st.dateOfBirth }), tr('Guardian {phone}', { phone: st.guardianPhone ?? '—' }), tr('Registered {date}', { date: st.registeredAt.slice(0, 10) })].join(' · ')}
                  </AppText>
                  <AppText variant="small" color={colors.fgSecondary}>
                    {recordsText(st.records)}
                  </AppText>
                </View>
                <Pressable
                  testID={`keep-${st.studentNumber}`}
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    setChoice({ group, keep: st });
                    setReason('');
                    setProblem(null);
                    setDone(null);
                  }}
                >
                  <AppText variant="label" color={colors.interactive}>
                    {tr('Keep this one')}
                  </AppText>
                </Pressable>
              </Pressable>
            ))}
          </Card>
        )}
      />
    </Screen>
  );
}

export function ManagerStudentScreen({ navigation, route }) {
  const { colors } = useTheme();
  const { api } = useSession();
  const state = useManagerData(`/students/${encodeURIComponent(route.params.studentId)}`);
  const s = state.data?.student ?? state.data;
  // Delete a registration made by mistake (e.g. a child registered twice): a reason, then confirm.
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState('');
  const [deleteError, setDeleteError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function confirmDelete() {
    if (reason.trim().length < 3) return setDeleteError(tr('Give a reason (at least 3 characters).'));
    setBusy(true);
    setDeleteError(null);
    try {
      await api.request(`${M}/students/${encodeURIComponent(s.id)}/delete`, { method: 'POST', body: { reason: reason.trim() } });
      navigation.goBack();
    } catch (error) {
      setBusy(false);
      setDeleteError(userMessage(error));
    }
  }
  return (
    <Screen>
      <ScreenHeader title={s?.fullName ?? tr('Student')} subtitle={s?.studentNumber} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3) }}>
        {!s && state.loading ? <LoadingView /> : null}
        <ServerError state={state} />
        {s ? (
          <Card style={{ gap: space(1) }}>
            {[
              ['Status', s.status],
              ['Gender', s.gender],
              [tr('Date of birth'), s.dateOfBirth],
              ['Guardian', s.guardianName],
              [tr('Guardian phone'), s.guardianPhone],
              ['Address', s.address],
            ]
              .filter(([, v]) => v)
              .map(([label, v]) => (
                <View key={label} style={styles.row}>
                  <AppText variant="small" color={colors.fgSecondary}>
                    {label}
                  </AppText>
                  <AppText variant="small">{String(v)}</AppText>
                </View>
              ))}
          </Card>
        ) : null}
        {s ? <Button title={tr('Fee account')} variant="secondary" icon="cash-outline" onPress={() => navigation.navigate('FeeStudent', { studentId: s.id, name: s.fullName })} /> : null}
        {s && !deleting ? <Button testID="delete-registration" title={tr('Delete Registration')} variant="danger" icon="trash-outline" onPress={() => setDeleting(true)} /> : null}
        {s && deleting ? (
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
      </ScrollView>
    </Screen>
  );
}

/**
 * Register a student in the Manager's branch (POST /students): one Full name box (split into first,
 * middle and last name, as on the web), gender, date of birth and the guardian. No section is chosen
 * here (enrollment is separate). A possible duplicate (same name and date of birth) is shown first;
 * "Register anyway" sends confirmDuplicate. Then the new student's page opens.
 */
export function ManagerRegisterStudentScreen({ navigation }) {
  const { api } = useSession();
  const { colors } = useTheme();
  const [form, setForm] = useState({ fullName: '', gender: '', dateOfBirth: '', guardianName: '', guardianPhone: '', address: '' });
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [duplicateOf, setDuplicateOf] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (field) => (value) => {
    setForm((f) => ({ ...f, [field]: value }));
    setDuplicateOf(null);
  };
  function check() {
    const found = {};
    const name = fullNameProblem(form.fullName);
    if (name) found.fullName = name;
    if (!form.gender) found.gender = tr('Choose Male or Female.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dateOfBirth.trim())) found.dateOfBirth = tr('Date of birth is required (YYYY-MM-DD).');
    if (!form.guardianName.trim()) found.guardianName = tr('Guardian name is required.');
    if (!form.guardianPhone.trim()) found.guardianPhone = tr('Guardian phone is required.');
    return found;
  }
  async function save(confirmDuplicate = false) {
    const found = check();
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) return;
    const body = {
      ...splitFullName(form.fullName),
      gender: form.gender,
      dateOfBirth: form.dateOfBirth.trim(),
      guardianName: form.guardianName.trim(),
      guardianPhone: form.guardianPhone.trim(),
      address: form.address.trim() || null,
      ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
    };
    if (!body.middleName) body.middleName = null;
    setBusy(true);
    try {
      const { data } = await api.request(`${M}/students`, { method: 'POST', body });
      setBusy(false);
      navigation.replace('ManagerStudent', { studentId: data.student.id });
    } catch (error) {
      setBusy(false);
      if (error?.code === 'POSSIBLE_DUPLICATE') return setDuplicateOf(userMessage(error));
      // The server's field problems: a name part's problem belongs to the Full name box.
      const details = error?.details && typeof error.details === 'object' ? error.details : {};
      const mapped = {};
      for (const [field, message] of Object.entries(details)) mapped[['firstName', 'middleName', 'lastName'].includes(field) ? 'fullName' : field] ??= message;
      setErrors(mapped);
      setFailure(userMessage(error));
    }
  }
  return (
    <Screen>
      <ScreenHeader title={tr('Register Student')} onBack={() => navigation.goBack()} />
      <ScrollView testID="register-student-form" contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3) }} keyboardShouldPersistTaps="handled">
        <AppText variant="small" color={colors.fgSecondary}>
          {tr('A student is registered once. Enroll them in a section afterwards, for each academic year.')}
        </AppText>
        <TextField testID="student-full-name" label={tr('Full name')} value={form.fullName} onChangeText={set('fullName')} error={errors.fullName} hint={tr('First, middle and last name, e.g. Ayaan Mohamed Ali.')} autoCapitalize="words" />
        <View style={{ gap: space(1) }}>
          <AppText variant="small" color={colors.fgSecondary}>
            {tr('Gender')}
          </AppText>
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            {[
              ['MALE', tr('Male')],
              ['FEMALE', tr('Female')],
            ].map(([value, label]) => (
              <Button key={value} testID={`gender-${value}`} title={label} variant={form.gender === value ? 'primary' : 'secondary'} style={{ flex: 1 }} onPress={() => set('gender')(value)} />
            ))}
          </View>
          {errors.gender ? (
            <AppText variant="small" color={colors.errorFg ?? colors.error}>
              {errors.gender}
            </AppText>
          ) : null}
        </View>
        <TextField testID="student-dob" label={tr('Date of birth')} value={form.dateOfBirth} onChangeText={set('dateOfBirth')} error={errors.dateOfBirth} placeholder="2015-03-21" hint={tr('YYYY-MM-DD')} keyboardType="numbers-and-punctuation" />
        <TextField testID="student-guardian" label={tr('Guardian name')} value={form.guardianName} onChangeText={set('guardianName')} error={errors.guardianName} autoCapitalize="words" />
        <TextField testID="student-guardian-phone" label={tr('Guardian phone')} value={form.guardianPhone} onChangeText={set('guardianPhone')} error={errors.guardianPhone} keyboardType="phone-pad" />
        <TextField testID="student-address" label={tr('Address')} value={form.address} onChangeText={set('address')} error={errors.address} />
        {failure ? <Notice message={failure} /> : null}
        {duplicateOf ? <Notice tone="warning" title={tr('Possible duplicate')} message={duplicateOf} /> : null}
        {duplicateOf ? (
          <Button testID="register-anyway" title={tr('Register anyway')} onPress={() => save(true)} loading={busy} />
        ) : (
          <Button testID="save-student" title={tr('Register Student')} onPress={() => save()} loading={busy} />
        )}
      </ScrollView>
    </Screen>
  );
}

// ---- Attendance ----

export function ManagerAttendanceScreen({ navigation, route }) {
  // A quick action on Home opens a view (route param); a tap here chooses another until the next one.
  const asked = route.params?.view ?? 'staff';
  const [pick, setPick] = useState({ asked, view: null });
  const view = pick.asked === asked && pick.view ? pick.view : asked;
  const setView = (next) => setPick({ asked, view: next });
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.segments} accessibilityRole="tablist">
        {[
          ['staff', 'Staff'],
          ['students', 'Students'],
        ].map(([key, label]) => (
          <Pressable key={key} testID={`attendance-view-${key}`} accessibilityRole="tab" accessibilityState={{ selected: view === key }} onPress={() => setView(key)} style={[styles.segment, { borderColor: view === key ? colors.accent : colors.border, backgroundColor: view === key ? colors.accentSoft : colors.surface }]}>
            <AppText variant="small" style={{ fontWeight: view === key ? '700' : '500' }}>
              {label}
            </AppText>
          </Pressable>
        ))}
      </View>
      {view === 'staff' ? <StaffAttendance /> : <StudentAttendanceDay navigation={navigation} />}
    </View>
  );
}

const STAFF_TONE = { PRESENT: 'success', LATE: 'warning' };

function StaffAttendance() {
  const { colors } = useTheme();
  // Without dates the server answers for today in the branch's time.
  const state = useManagerData('/attendance/records?pageSize=100');
  return (
    <FlatList
      testID="staff-attendance"
      data={state.data?.items ?? []}
      keyExtractor={(r) => r.id}
      contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={state.load} />}
      ListHeaderComponent={
        <View style={{ gap: space(2), marginBottom: space(2) }}>
          <ServerError state={state} />
          <AppText variant="caption" color={colors.fgMuted}>
           {tr('Check-ins and check-outs recorded today. Staff attendance cannot be corrected in the app.')}
          </AppText>
        </View>
      }
      ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="finger-print-outline" title={tr('No check-ins yet today')} message={tr('Staff check-ins of your branch appear here.')} />}
      renderItem={({ item }) => (
        <Card>
          <View style={styles.row}>
            <AppText variant="cardTitle" style={{ flex: 1 }}>
              {item.staff.name}
            </AppText>
            <Badge label={item.status === 'LATE' ? tr('Late') : tr('Present')} tone={STAFF_TONE[item.status] ?? 'neutral'} />
          </View>
          <AppText variant="small" color={colors.fgSecondary}>{tr('{v1} · in {v2}{v3}', { v1: item.shift?.name ?? 'Shift', v2: item.checkIn?.time ?? '—', v3: item.checkOut ? ` · out ${item.checkOut.time}` : '' })}</AppText>
        </Card>
      )}
    />
  );
}

function StudentAttendanceDay({ navigation }) {
  const { colors } = useTheme();
  const state = useManagerData('/student-attendance/day');
  const items = state.data?.items ?? [];
  return (
    <FlatList
      testID="student-attendance-day"
      data={items}
      keyExtractor={(i) => i.section.id}
      contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={state.load} />}
      ListHeaderComponent={
        <View style={{ gap: space(2), marginBottom: space(2) }}>
          <ServerError state={state} />
          {state.error?.code === 'FEATURE_DISABLED' ? <Notice tone="info" message={tr('Student attendance is not switched on for your school.')} /> : null}
          {state.data ? <AppText variant="caption" color={colors.fgMuted}>{tr('{date} · {v2}/{v3} sessions taken', { date: state.data.date, v2: state.data.totals?.taken ?? 0, v3: state.data.totals?.sessions ?? 0 })}</AppText> : null}
        </View>
      }
      ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="checkbox-outline" title={tr('No classes today')} message={tr('Classes with attendance today appear here.')} />}
      renderItem={({ item }) => {
        const sessions = [...(item.halves ?? []).map((h) => ({ key: `h-${h.half}`, label: h.half === 'whole' ? tr('Day') : h.half === 'before' ? 'Morning' : 'Afternoon', session: h.session })), ...(item.lessons ?? []).map((l) => ({ key: `l-${l.period}`, label: `P${l.period} ${l.subject?.name ?? ''}`.trim(), session: l.session }))];
        return (
          <Card style={{ gap: space(2) }}>
            <AppText variant="cardTitle">{item.section.displayName ?? item.section.name}</AppText>
            {!item.schoolDay ? <AppText variant="small" color={colors.fgSecondary}>{item.reasonText ?? tr('No school today')}</AppText> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              {sessions.map((s) => (
                <Pressable
                  key={s.key}
                  disabled={!s.session?.id}
                  accessibilityRole="button"
                  onPress={() => navigation.navigate('SessionMarks', { sessionId: s.session.id, title: `${item.section.displayName ?? item.section.name} · ${s.label}` })}
                  style={[styles.chip, { borderColor: s.session ? colors.accent : colors.border, opacity: s.session ? 1 : 0.6 }]}
                >
                  <AppText variant="caption">{`${s.label}${s.session ? '' : ' · not taken'}`}</AppText>
                </Pressable>
              ))}
            </View>
          </Card>
        );
      }}
    />
  );
}

const MARKS = ['present', 'absent', 'late', 'excused'];

/** One student attendance session: review and correct marks (online; the server audits each change). */
export function SessionMarksScreen({ navigation, route }) {
  const { api } = useSession();
  const guard = useOnlineOnly();
  const { colors } = useTheme();
  const state = useManagerData(`/student-attendance/sessions/${encodeURIComponent(route.params.sessionId)}`);
  const [changes, setChanges] = useState({});
  const [reasons, setReasons] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const students = state.data?.students ?? [];
  const pending = Object.entries(changes);
  const missingReason = pending.some(([id, status]) => status === 'excused' && !(reasons[id] ?? '').trim());

  async function save() {
    setMessage(null);
    const blocked = await guard();
    if (blocked) return setMessage({ tone: 'error', text: blocked.replace('Payments and cash closing need', 'Corrections need') });
    setBusy(true);
    try {
      const marks = pending.map(([id, status]) => ({ student: id, status, ...(status === 'excused' ? { reason: reasons[id].trim() } : {}), version: students.find((s) => s.student.id === id)?.version }));
      await api.request(`${M}/student-attendance/sessions/${encodeURIComponent(route.params.sessionId)}/marks`, { method: 'PUT', body: { marks } });
      setChanges({});
      setReasons({});
      await state.load();
      setMessage({ tone: 'success', text: tr('Saved. The server recorded the changes in the attendance history.') });
    } catch (e) {
      setMessage({ tone: 'error', text: userMessage(e) });
      if (e?.code === 'STALE_MARKS') state.load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <ScreenHeader title={route.params.title ?? tr('Attendance')} onBack={() => navigation.goBack()} />
      <FlatList
        data={students}
        keyExtractor={(s) => s.student.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
        ListHeaderComponent={
          <View style={{ gap: space(2), marginBottom: space(2) }}>
            <ServerError state={state} />
            {message ? <Notice tone={message.tone} message={message.text} /> : null}
          </View>
        }
        ListEmptyComponent={state.loading ? <LoadingView /> : null}
        renderItem={({ item }) => {
          const id = item.student.id;
          const current = changes[id] ?? item.status;
          return (
            <Card style={{ gap: space(2) }}>
              <AppText variant="cardTitle">{item.student.name}</AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
                {MARKS.map((m) => (
                  <Pressable
                    key={m}
                    testID={`mark-${id}-${m}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: current === m }}
                    onPress={() => setChanges((c) => (m === item.status ? Object.fromEntries(Object.entries(c).filter(([k]) => k !== id)) : { ...c, [id]: m }))}
                    style={[styles.chip, { borderColor: current === m ? colors.accent : colors.border, backgroundColor: current === m ? colors.accentSoft : colors.surface }]}
                  >
                    <AppText variant="caption">{m}</AppText>
                  </Pressable>
                ))}
              </View>
              {changes[id] === 'excused' ? (
                <TextInput testID={`reason-${id}`} value={reasons[id] ?? ''} onChangeText={(t) => setReasons((r) => ({ ...r, [id]: t }))} placeholder={tr('Reason for the excuse (required)')} placeholderTextColor={colors.fgMuted} style={[styles.reason, { borderColor: colors.border, color: colors.fg }]} />
              ) : null}
            </Card>
          );
        }}
        ListFooterComponent={pending.length ? <Button testID="save-session-marks" title={tr('Save {length} change{v2}', { length: pending.length, v2: pending.length === 1 ? '' : 's' })} loading={busy} disabled={busy || missingReason} onPress={save} style={{ marginTop: space(3) }} /> : null}
      />
    </Screen>
  );
}

// ---- More: staff, classes, timetables, examinations ----

function SimpleList({ navigation, title, path, keyOf, titleOf, subtitleOf, empty, onPress, header = null }) {
  const { colors } = useTheme();
  const state = useManagerData(path);
  const items = Array.isArray(state.data) ? state.data : (state.data?.items ?? state.data?.examinations ?? state.data?.sections ?? []);
  return (
    <Screen>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} />
      <FlatList
        data={items}
        keyExtractor={keyOf}
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2), flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={state.load} />}
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            {header}
            <ServerError state={state} />
          </View>
        }
        ListEmptyComponent={state.loading ? <LoadingView /> : <EmptyState icon="file-tray-outline" title={empty} message="" />}
        renderItem={({ item }) => (
          <Pressable disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} onPress={() => onPress?.(item)}>
            <Card>
              <AppText variant="cardTitle">{titleOf(item)}</AppText>
              {subtitleOf(item) ? <AppText variant="small" color={colors.fgSecondary}>{subtitleOf(item)}</AppText> : null}
            </Card>
          </Pressable>
        )}
      />
    </Screen>
  );
}

export const ManagerStaffScreen = ({ navigation }) => (
  <SimpleList navigation={navigation} title={tr('Staff')} path="/staff?pageSize=100" keyOf={(s) => s.id} titleOf={(s) => s.name} subtitleOf={(s) => [s.staffId, s.jobTitle, s.status].filter(Boolean).join(' · ')} empty={tr('No staff')} />
);

/**
 * Add a class (POST /classes): a school class used by every branch, with a name and its order
 * (the next free order is suggested). Editing and deactivating classes stay with the School Owner.
 */
function AddClassCard({ onAdded }) {
  const { api } = useSession();
  const classes = useManagerData('/classes');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [order, setOrder] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const nextOrder = String(Math.max(0, ...(classes.data?.items ?? []).map((c) => c.sequence ?? 0)) + 1);
  function start() {
    setName('');
    setOrder(nextOrder);
    setError(null);
    setOpen(true);
  }
  async function save() {
    const sequence = Number(order);
    if (!name.trim()) return setError(tr('Enter the class name.'));
    if (!Number.isInteger(sequence) || sequence < 1) return setError(tr('The order must be a whole number from 1.'));
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.request(`${M}/classes`, { method: 'POST', body: { name: name.trim(), sequence } });
      setBusy(false);
      setOpen(false);
      classes.load();
      onAdded(data.class);
    } catch (failure) {
      setBusy(false);
      setError(userMessage(failure));
    }
  }
  if (!open) return <Button testID="add-class" title={tr('Add Class')} variant="secondary" icon="add-outline" onPress={start} />;
  return (
    <Card style={{ gap: space(3) }}>
      <AppText variant="cardTitle">{tr('Add Class')}</AppText>
      <AppText variant="small">{tr('A class you add is used by every branch of the school. Add its sections for your branch on the web.')}</AppText>
      <TextField testID="class-name" label={tr('Class name')} value={name} onChangeText={setName} placeholder={tr('Grade 7')} />
      <TextField testID="class-order" label={tr('Order')} value={order} onChangeText={setOrder} keyboardType="number-pad" />
      {error ? <Notice message={error} /> : null}
      <Button testID="save-class" title={tr('Save')} onPress={save} loading={busy} />
      <Button title={tr('Cancel')} variant="ghost" disabled={busy} onPress={() => setOpen(false)} />
    </Card>
  );
}

export function ManagerClassesScreen({ navigation }) {
  // A new class has no sections yet: the section list stays as it is; the class is confirmed above.
  const [added, setAdded] = useState(null);
  return (
  <SimpleList
    header={
      <>
        {added ? <Notice tone="success" title={tr('{name} was added.', { name: added.name })} message="" /> : null}
        <AddClassCard onAdded={setAdded} />
      </>
    }
    navigation={navigation}
    title={tr('Classes')}
    path="/sections?pageSize=100"
    keyOf={(s) => s.id}
    titleOf={(s) => s.displayName ?? `${s.class?.name ?? ''}${s.name ?? ''}`}
    subtitleOf={(s) => [s.students !== undefined ? `${s.students} students` : null, s.classTeacher?.name ? `Class teacher: ${s.classTeacher.name}` : null, s.status].filter(Boolean).join(' · ')}
    empty={tr('No classes')}
    onPress={(s) => navigation.navigate('ManagerSectionTimetable', { sectionId: s.id, title: s.displayName ?? s.name })}
  />
  );
}

export function ManagerSectionTimetableScreen({ navigation, route }) {
  const { colors } = useTheme();
  const state = useManagerData(`/sections/${encodeURIComponent(route.params.sectionId)}/timetable`);
  const slots = state.data?.slots ?? state.data?.lessons ?? state.data?.timetable?.slots ?? [];
  return (
    <Screen>
      <ScreenHeader title={route.params.title ?? tr('Timetable')} subtitle={tr('Published timetable')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2) }}>
        <ServerError state={state} />
        {!state.data && state.loading ? <LoadingView /> : null}
        {state.data && !slots.length ? <Notice tone="info" message={tr('No published timetable for this class.')} /> : null}
        {slots.map((l, i) => (
          <Card key={l.id ?? i}>
            <AppText variant="cardTitle">{`${l.weekday ?? l.day ?? ''} · P${l.period ?? l.periodNumber ?? ''}`}</AppText>
            <AppText variant="small" color={colors.fgSecondary}>{[l.subject?.name, l.teacher?.name].filter(Boolean).join(' · ')}</AppText>
          </Card>
        ))}
      </ScrollView>
    </Screen>
  );
}

export const ManagerExamsScreen = ({ navigation }) => (
  <SimpleList
    navigation={navigation}
    title={tr('Examinations')}
    path="/exams/examinations"
    keyOf={(e) => e.id}
    titleOf={(e) => e.name}
    subtitleOf={(e) => [e.status, e.startDate && e.endDate ? `${e.startDate} – ${e.endDate}` : null].filter(Boolean).join(' · ')}
    empty={tr('No examinations')}
  />
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space(2) },
  segments: { flexDirection: 'row', gap: space(2), padding: space(5), paddingBottom: space(3) },
  segment: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space(4), minHeight: 36, justifyContent: 'center' },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space(3), minHeight: 32, justifyContent: 'center' },
  reason: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space(3), minHeight: 44 },
  duplicate: { flexDirection: 'row', alignItems: 'center', gap: space(2), borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space(2) },
});
