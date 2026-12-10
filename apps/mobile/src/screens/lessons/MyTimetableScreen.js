/*
 * My week: the teacher's timetable (every class and branch they teach), grouped by school day with
 * today first. Read from GET /api/teacher/timetable and kept on the phone, so it can be read offline.
 * A timetable is academic setup: it shows whether or not the school uses student attendance.
 */
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { fetchMyTimetable } from '../../api/endpoints';
import { userMessage } from '../../api/errors';
import { useAttendance } from '../../attendance/AttendanceProvider';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Card, EmptyState, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { readValue, writeValue } from '../../db/database';
import { weekSections, weekText } from '../../lessons/timetableRules';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

import { inBranch } from '../../workspace/workspaces';
import { useWorkspace } from '../../workspace/WorkspaceProvider';

import { t } from '../../i18n/index.js';
export default function MyTimetableScreen({ navigation }) {
  const { api, user } = useSession();
  const { online, openDatabase } = useAttendance();
  const { colors } = useTheme();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [offlineCopy, setOfflineCopy] = useState(false);
  const { branchId, branches, version } = useWorkspace();

  const load = useCallback(async () => {
    const db = await openDatabase();
    setLoading(true);
    try {
      const week = await fetchMyTimetable(api);
      setData(week);
      setError(null);
      setOfflineCopy(false);
      await writeValue(db, `timetable:${user.id}`, week);
    } catch (e) {
      setError(e);
      const saved = await readValue(db, `timetable:${user.id}`);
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

  const header = <ScreenHeader title={t('My week')} subtitle={data ? weekText(data) : undefined} onBack={() => navigation.goBack()} />;
  if (!data && loading) return <LoadingView label={t('Loading your week…')} />;
  const view = data && branches.length > 1 ? { ...data, lessons: data.lessons.filter((l) => inBranch(l, branchId)) } : data;
  const sections = view ? weekSections(view, view.date) : [];
  return (
    <Screen>
      {header}
      <SectionList
        testID="timetable-list"
        sections={sections}
        keyExtractor={(l) => `${l.weekday}-${l.start}-${l.section.id}`}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        contentContainerStyle={{ padding: space(5), paddingTop: 0, flexGrow: 1 }}
        stickySectionHeadersEnabled={false}
        // A teacher's week is a few dozen lessons: render it all at once so every day is there without waiting.
        initialNumToRender={80}
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(2) }}>
            {!data && error ? <Notice title={t('Your week could not be loaded')} message={userMessage(error)} onRetry={load} /> : null}
            {offlineCopy ? <Notice tone="warning" icon="wifi" title={online ? t('Showing your saved week') : t('You’re offline')} message={t('Pull down to update when you’re back online.')} /> : null}
          </View>
        }
        ListEmptyComponent={data ? <EmptyState icon="calendar-outline" title={t('No lessons this week')} message={t('Lessons from your school’s timetables appear here.')} /> : null}
        renderSectionHeader={({ section }) => (
          <View style={styles.dayHeader}>
            <AppText variant="cardTitle" accessibilityRole="header">
              {section.title}
            </AppText>
            <AppText variant="small" color={colors.fgSecondary}>
              {section.data.length ? t('{length} lesson{v2}', { length: section.data.length, v2: section.data.length === 1 ? '' : 's' }) : t('Free')}
            </AppText>
          </View>
        )}
        renderItem={({ item }) => (
          <Card style={{ marginBottom: space(2) }}>
            <View style={styles.row}>
              <AppText variant="label" color={colors.fgSecondary}>
               {t('{start}–{end} · Period {period}', { start: item.start, end: item.end, period: item.period })}
              </AppText>
              {item.room ? (
                <AppText variant="small" color={colors.fgMuted}>
                 {t('Room {room}', { room: item.room })}
                </AppText>
              ) : null}
            </View>
            <AppText variant="cardTitle" style={{ marginTop: space(1) }}>
              {item.subject.name} · {item.section.displayName}
            </AppText>
            {item.section.branch?.name ? (
              <AppText variant="small" color={colors.fgSecondary}>
                {item.section.branch.name}
              </AppText>
            ) : null}
          </Card>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: space(4), marginBottom: space(2) },
});
