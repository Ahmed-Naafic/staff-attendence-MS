/*
 * The students of a class the teacher teaches (from the class card on the Classes tab): name, student
 * number and gender, with a search. Read from GET /api/teacher/sections/:id/students and kept on the
 * phone for offline reading. Read only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, TextInput, View } from 'react-native';
import { fetchSectionStudents } from '../../api/endpoints';
import { userMessage } from '../../api/errors';
import { useAttendance } from '../../attendance/AttendanceProvider';
import { useSession } from '../../auth/SessionProvider';
import { AppText, EmptyState, Icon, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { readValue, writeValue } from '../../db/database';
import { matching } from '../../lessons/classAttendanceRules';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space, TOUCH } from '../../theme/tokens';

import { t } from '../../i18n/index.js';

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

export default function SectionStudentsScreen({ navigation, route }) {
  const { api, user } = useSession();
  const { openDatabase } = useAttendance();
  const { colors } = useTheme();
  const { sectionId, title } = route.params;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const key = `section-students:${user.id}:${sectionId}`;

  const load = useCallback(async () => {
    const db = await openDatabase();
    try {
      const fresh = await fetchSectionStudents(api, sectionId);
      setData(fresh);
      setSaved(false);
      setError(null);
      await writeValue(db, key, fresh);
    } catch (e) {
      setError(e);
      const copy = await readValue(db, key);
      if (copy) {
        setData(copy);
        setSaved(true);
      }
    }
  }, [api, sectionId, openDatabase, key]);

  useEffect(() => {
    // State is set only after the server (or the phone's copy) answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch(() => {});
  }, [load]);

  const students = useMemo(() => matching(data?.students ?? [], query), [data, query]);
  const all = data?.students ?? [];
  const girls = all.filter((s) => s.gender === 'female').length;
  const boys = all.filter((s) => s.gender === 'male').length;
  const subtitle = data ? [all.length === 1 ? t('1 student') : t('{n} students', { n: all.length }), boys ? (boys === 1 ? t('1 boy') : t('{n} boys', { n: boys })) : null, girls ? (girls === 1 ? t('1 girl') : t('{n} girls', { n: girls })) : null].filter(Boolean).join(' · ') : undefined;

  if (!data && !error) return <LoadingView label={t('Loading the students…')} />;
  return (
    <Screen>
      <ScreenHeader title={title ?? data?.section.displayName ?? t('Students')} subtitle={subtitle} onBack={() => navigation.goBack()} />
      <FlatList
        testID="section-students"
        data={students}
        keyExtractor={(s) => s.id}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load().finally(() => setRefreshing(false));
            }}
          />
        }
        contentContainerStyle={{ padding: space(5), paddingTop: 0, flexGrow: 1 }}
        ItemSeparatorComponent={() => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />}
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(3) }}>
            {!data && error ? <Notice title={t('The students could not be loaded')} message={userMessage(error)} onRetry={load} /> : null}
            {saved ? <Notice tone="warning" icon="wifi" title={t('Showing the saved list')} message={t('Pull down to update when you’re back online.')} /> : null}
            {data ? (
              <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                <Icon name="search" size={18} color={colors.fgMuted} />
                <TextInput value={query} onChangeText={setQuery} placeholder={t('Find a student')} placeholderTextColor={colors.fgMuted} accessibilityLabel={t('Find a student')} style={[styles.input, { color: colors.fg }]} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={data ? <EmptyState icon="people-outline" title={query ? t('No student matches the search.') : t('No students in this class yet')} /> : null}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={[styles.avatar, { backgroundColor: item.gender === 'female' ? colors.accentSoft : colors.interactiveSoft }]}>
              <AppText variant="label" color={item.gender === 'female' ? colors.accentFg : colors.interactive} style={{ fontWeight: '700' }}>
                {initials(item.name)}
              </AppText>
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="cardTitle">{item.name}</AppText>
              <AppText variant="caption" color={colors.fgMuted}>
                {[item.number, item.gender === 'female' ? t('Girl') : item.gender === 'male' ? t('Boy') : null].filter(Boolean).join(' · ')}
              </AppText>
            </View>
          </View>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: space(2), borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space(3), minHeight: TOUCH },
  input: { flex: 1, fontSize: 16, paddingVertical: space(2) },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(3) },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
