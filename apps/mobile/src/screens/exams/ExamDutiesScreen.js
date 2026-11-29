/*
 * My examination duties: the rooms this teacher invigilates today and in the next two weeks (published
 * or not, scheduled examinations). Today's rooms open the attendance list. The list is kept on the
 * phone and readable offline (marked as saved); taking a room's attendance needs a connection.
 */
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { fetchExamDuties } from '../../api/endpoints';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { readValue, writeValue } from '../../db/database';
import { useAttendance } from '../../attendance/AttendanceProvider';
import { AppText, Badge, Card, EmptyState, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

import { t } from '../../i18n/index.js';
export default function ExamDutiesScreen({ navigation }) {
  const { api, user } = useSession();
  const { openDatabase } = useAttendance();
  const { colors } = useTheme();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [offlineCopy, setOfflineCopy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const db = await openDatabase();
    try {
      const duties = await fetchExamDuties(api);
      setData(duties);
      setError(null);
      setOfflineCopy(false);
      await writeValue(db, `duties:${user.id}`, duties);
    } catch (e) {
      setError(e);
      const saved = e?.code === 'FEATURE_DISABLED' ? null : await readValue(db, `duties:${user.id}`);
      if (saved) {
        setData(saved);
        setOfflineCopy(true);
      }
    } finally {
      setLoading(false);
    }
  }, [api, openDatabase, user.id]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  if (!data && loading) return <LoadingView label={t('Loading your duties…')} />;
  return (
    <Screen>
      <ScreenHeader title={t('Examination duties')} subtitle={t('Rooms you invigilate')} onBack={() => navigation.goBack()} />
      <FlatList
        testID="exam-duties"
        data={data?.duties ?? []}
        keyExtractor={(d) => `${d.session.id}|${d.room.id}`}
        refreshing={loading}
        onRefresh={load}
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3), flexGrow: 1 }}
        ListHeaderComponent={
          offlineCopy ? (
            <Notice tone="warning" icon="wifi" title={t('Showing your saved duties')} message={t('Saved on this phone. Room attendance needs a connection; pull down to update.')} />
          ) : error ? (
            <Notice title={t('Your duties could not be loaded')} message={userMessage(error)} onRetry={load} />
          ) : null
        }
        ListEmptyComponent={data ? <EmptyState icon="clipboard-outline" title={t('No duties')} message={t('Rooms you invigilate in the next two weeks appear here.')} /> : null}
        renderItem={({ item }) => (
          <Pressable
            testID={`duty-${item.session.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${item.examination.name}, ${item.room.name}, ${item.session.date} ${item.session.start}`}
            onPress={() => navigation.navigate('ExamRoom', { sessionId: item.session.id, roomId: item.room.id })}
          >
            <Card>
              <View style={styles.row}>
                <AppText variant="cardTitle">
                  {item.room.name} · {item.session.start}–{item.session.end}
                </AppText>
                {item.canMark ? <Badge tone="success" label={t('Today')} /> : <Badge tone="neutral" label={item.session.date} />}
              </View>
              <AppText variant="small" color={colors.fgSecondary} style={{ marginTop: space(1) }}>
                {item.examination.name} · {item.branch?.name}
              </AppText>
              <AppText variant="small" color={colors.fgMuted} style={{ marginTop: space(1) }}>
                {item.papers.join(', ')}
              </AppText>
              <AppText variant="caption" color={colors.fgMuted} style={{ marginTop: space(1) }}>
               {t('{students} students', { students: item.summary.students })}{item.summary.notTaken < item.summary.students ? t(' · {v1} marked', { v1: item.summary.students - item.summary.notTaken }) : ''}
              </AppText>
            </Card>
          </Pressable>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
});
