/*
 * My classes & subjects (the Classes tab): one card per class the teacher teaches (every class and
 * branch of their live teaching assignments; the branch chosen in the header), with the number of
 * students, "Class teacher" and the subjects they teach there (lessons a week and how many are in the
 * published timetable), today's daily attendance for their own class, and quick actions: take
 * attendance, enter marks, see the students. Read from GET /api/teacher/teaching and kept on the
 * phone, so it can be read offline. Assignments are made on the web (Teaching).
 */
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { fetchMyTeaching } from '../../api/endpoints';
import { userMessage } from '../../api/errors';
import { useAttendance } from '../../attendance/AttendanceProvider';
import { useSession } from '../../auth/SessionProvider';
import { openDaily, useClassDay } from '../../components/MyClassToday';
import { AppText, Badge, EmptyState, Icon, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { readValue, writeValue } from '../../db/database';
import { halfAction, halfBadge, HALF_NAMES } from '../../lessons/classAttendanceRules';
import { assignmentTitle, datesText, lessonsText, teachingSections, teachingSummary } from '../../lessons/teachingRules';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space } from '../../theme/tokens';
import { inBranch } from '../../workspace/workspaces';
import { useWorkspace } from '../../workspace/WorkspaceProvider';

import { t } from '../../i18n/index.js';

/** A small pressable action on a class card. */
function CardAction({ testID, icon, label, onPress, strong }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: pressed ? colors.border : strong ? colors.accentSoft : colors.muted }]}
    >
      <Icon name={icon} size={18} color={strong ? colors.accentFg : colors.interactive} />
      <AppText variant="caption" color={strong ? colors.accentFg : colors.interactive} style={{ fontWeight: '700' }} numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

function ClassCard({ section, daily, date, navigation }) {
  const { colors } = useTheme();
  const classTeacher = section.data.some((a) => a.role === 'class');
  const subjects = section.data.filter((a) => a.role !== 'class');
  const students = section.data[0]?.students;
  const sectionId = section.data[0].section.id;
  const next = daily?.allowed ? daily.halves.find((h) => halfAction(h) === 'take' || halfAction(h) === 'continue') : null;
  const tone = classTeacher ? colors.accent : colors.interactive;
  const takeAttendance = () => (next ? openDaily(navigation, daily, next, date) : navigation.navigate('Tabs', { screen: 'Attendance' }));
  return (
    <View testID={`class-${sectionId}`} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
      <View style={[styles.band, { backgroundColor: tone }]} />
      <View style={{ flex: 1, padding: space(4), gap: space(3) }}>
        <View style={styles.head}>
          <View style={[styles.avatar, { backgroundColor: classTeacher ? colors.accentSoft : colors.interactiveSoft }]}>
            <Icon name={classTeacher ? 'people' : 'book'} size={20} color={classTeacher ? colors.accentFg : colors.interactive} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="cardTitle" accessibilityRole="header" numberOfLines={1}>
              {section.title}
            </AppText>
            <AppText variant="caption" color={colors.fgSecondary} numberOfLines={1}>
              {[section.branch, section.year?.status === 'planned' ? section.year.name : ''].filter(Boolean).join(' · ')}
            </AppText>
          </View>
          {typeof students === 'number' ? <Badge label={students === 1 ? t('1 student') : t('{n} students', { n: students })} /> : null}
        </View>

        {classTeacher ? (
          <View style={[styles.classTeacher, { backgroundColor: colors.accentSoft }]}>
            <Icon name="star" size={14} color={colors.accentFg} />
            <AppText variant="caption" color={colors.accentFg} style={{ fontWeight: '700' }}>
              {assignmentTitle({ role: 'class' })}
            </AppText>
          </View>
        ) : null}

        {subjects.map((a) => {
          const lessons = lessonsText(a);
          return (
            <View key={a.id} style={styles.subject}>
              <View style={[styles.dot, { backgroundColor: colors.interactive }]} />
              <View style={{ flex: 1 }}>
                <View style={styles.row}>
                  <AppText variant="label" style={{ fontWeight: '600', flex: 1 }}>
                    {assignmentTitle(a)}
                  </AppText>
                  {a.state === 'scheduled' ? <Badge tone="info" label={t('Starts later')} /> : null}
                </View>
                {lessons ? (
                  <AppText variant="caption" color={a.inTimetable === 0 ? colors.warningFg : colors.fgSecondary}>
                    {lessons}
                  </AppText>
                ) : null}
                {a.state === 'scheduled' || a.endDate ? (
                  <AppText variant="caption" color={colors.fgMuted}>
                    {datesText(a)}
                  </AppText>
                ) : null}
              </View>
            </View>
          );
        })}

        {daily && daily.allowed && daily.halves.length ? (
          <View style={[styles.today, { borderColor: colors.borderSubtle }]}>
            <AppText variant="caption" color={colors.fgSecondary}>
              {t('Daily attendance today')}
            </AppText>
            <View style={styles.chips}>
              {daily.halves.map((h) => {
                const b = halfBadge(h);
                return (
                  <View key={h.half} style={styles.chip}>
                    <AppText variant="caption">{HALF_NAMES[h.half] ?? h.label}</AppText>
                    <Badge label={b.label} tone={b.tone} />
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.actions}>
          <CardAction testID={`class-attendance-${sectionId}`} icon="checkbox-outline" label={next ? t('Take attendance') : t('Attendance')} strong={Boolean(next)} onPress={takeAttendance} />
          <CardAction testID={`class-marks-${sectionId}`} icon="create-outline" label={t('Marks')} onPress={() => navigation.navigate('Tabs', { screen: 'Marks', params: { sectionId, sectionName: section.title } })} />
          <CardAction testID={`class-students-${sectionId}`} icon="people-outline" label={t('Students')} onPress={() => navigation.navigate('SectionStudents', { sectionId, title: section.title })} />
        </View>
      </View>
    </View>
  );
}

export default function MyTeachingScreen({ navigation }) {
  const { api, user } = useSession();
  const { online, openDatabase } = useAttendance();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [offlineCopy, setOfflineCopy] = useState(false);
  const { branchId, branches, version } = useWorkspace();
  const day = useClassDay();

  const load = useCallback(async () => {
    const db = await openDatabase();
    setLoading(true);
    try {
      const teaching = await fetchMyTeaching(api);
      setData(teaching);
      setError(null);
      setOfflineCopy(false);
      await writeValue(db, `teaching:${user.id}`, teaching);
    } catch (e) {
      setError(e);
      const saved = await readValue(db, `teaching:${user.id}`);
      if (saved) {
        setData(saved);
        setOfflineCopy(true);
      }
    } finally {
      setLoading(false);
    }
    // A new branch chosen in the header reloads (version).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, openDatabase, user.id, version]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  if (!data && loading) return <LoadingView label={t('Loading your classes…')} />;
  // The branch chosen in the header (when the teacher works in more than one).
  const view = data && branches.length > 1 ? { ...data, items: data.items.filter((i) => inBranch(i, branchId)) } : data;
  const sections = view ? teachingSections(view) : [];
  // The summary covers every class and branch the teacher teaches.
  const totalStudents = (data ? teachingSections(data) : []).reduce((n, s) => n + (s.data[0]?.students ?? 0), 0);
  const summary = data?.items?.length ? [teachingSummary(data), totalStudents ? (totalStudents === 1 ? t('1 student') : t('{n} students', { n: totalStudents })) : null].filter(Boolean).join(' · ') : undefined;
  return (
    <Screen>
      <ScreenHeader title={t('My classes & subjects')} subtitle={summary} onBack={() => navigation.goBack()} />
      <FlatList
        testID="teaching-list"
        data={sections}
        keyExtractor={(s) => s.key}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              load();
              day.reload();
            }}
          />
        }
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3), flexGrow: 1 }}
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            {!data && error ? <Notice title={t('Your classes could not be loaded')} message={userMessage(error)} onRetry={load} /> : null}
            {offlineCopy ? <Notice tone="warning" icon="wifi" title={online ? t('Showing your saved classes') : t('You’re offline')} message={t('Pull down to update when you’re back online.')} /> : null}
          </View>
        }
        ListEmptyComponent={data ? <EmptyState icon="people-outline" title={t('No classes yet')} message={t('Your Manager assigns your classes and subjects. They appear here.')} /> : null}
        renderItem={({ item }) => (
          <ClassCard section={item} daily={day.items.find((d) => d.section.id === item.data[0].section.id)} date={day.date} navigation={navigation} />
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', borderWidth: 1, borderRadius: radius.lg, overflow: 'hidden' },
  band: { width: 5 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  classTeacher: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: 4 },
  subject: { flexDirection: 'row', alignItems: 'flex-start', gap: space(2) },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  today: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space(3), gap: space(2) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actions: { flexDirection: 'row', gap: space(2) },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, borderRadius: radius.md, paddingHorizontal: space(2) },
});
