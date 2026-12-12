/*
 * Examination marks (the Marks tab): the papers this teacher marks (their subjects in their sections),
 * grouped by examination, each with its progress bar, deadline and state; a search, and one class
 * when opened from a class card (route params { sectionId, sectionName }). A paper that cannot be
 * marked says why. A sheet opens once the paper has been sat. Needs a connection.
 */
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { Pressable, SectionList, StyleSheet, TextInput, View } from 'react-native';
import { fetchMarkSheets } from '../../api/endpoints';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Badge, Card, EmptyState, Icon, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { SHEET_LABELS, SHEET_TONES, sheetGroups, sheetLockReason } from '../../exams/examRules';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space, TOUCH } from '../../theme/tokens';

import { t } from '../../i18n/index.js';

function Progress({ entered, students }) {
  const { colors } = useTheme();
  const share = students ? Math.min(1, entered / students) : 0;
  return (
    <View style={[styles.track, { backgroundColor: colors.muted }]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: students, now: entered }}>
      <View style={[styles.fill, { width: `${Math.round(share * 100)}%`, backgroundColor: share >= 1 ? colors.success : colors.accent }]} />
    </View>
  );
}

export default function ExamMarksScreen({ navigation, route }) {
  const { api } = useSession();
  const { colors } = useTheme();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const sectionId = route?.params?.sectionId ?? null;
  const sectionName = route?.params?.sectionName ?? null;
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchMarkSheets(api));
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [api]);
  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );
  if (!data && loading) return <LoadingView label={t('Loading your marks…')} />;
  if (!data && error?.code === 'FEATURE_DISABLED') {
    return (
      <Screen>
        <ScreenHeader title={t('Examination marks')} onBack={() => navigation.goBack()} />
        <EmptyState icon="create-outline" title={t('Examinations are not on')} message={t('Your school has not switched on examinations yet.')} />
      </Screen>
    );
  }
  const items = data?.items ?? [];
  const groups = sheetGroups(items, { sectionId, query });
  const todo = items.filter((i) => i.opened && i.canEdit && i.status !== 'submitted' && i.status !== 'approved').length;
  return (
    <Screen>
      <ScreenHeader title={t('Examination marks')} subtitle={data ? (todo === 1 ? t('1 paper to mark') : t('{n} papers to mark', { n: todo })) : t('Your papers')} onBack={() => navigation.goBack()} />
      <SectionList
        testID="mark-sheets"
        sections={groups}
        keyExtractor={(i) => `${i.paper.id}|${i.section.id}`}
        refreshing={loading}
        onRefresh={load}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space(5), paddingTop: 0, flexGrow: 1 }}
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(1) }}>
            {error ? <Notice title={t('Your marks could not be loaded')} message={userMessage(error)} onRetry={load} /> : null}
            {items.length ? (
              <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                <Icon name="search" size={18} color={colors.fgMuted} />
                <TextInput value={query} onChangeText={setQuery} placeholder={t('Find a subject or class')} placeholderTextColor={colors.fgMuted} accessibilityLabel={t('Find a subject or class')} style={[styles.input, { color: colors.fg }]} />
              </View>
            ) : null}
            {sectionId ? (
              <Pressable testID="clear-class" accessibilityRole="button" onPress={() => navigation.setParams({ sectionId: undefined, sectionName: undefined })} style={[styles.filter, { backgroundColor: colors.interactiveSoft }]}>
                <AppText variant="caption" color={colors.interactive} style={{ fontWeight: '700' }}>
                  {t('Only {name}', { name: sectionName ?? t('this class') })}
                </AppText>
                <Icon name="close" size={16} color={colors.interactive} />
              </Pressable>
            ) : null}
          </View>
        }
        ListEmptyComponent={data ? <EmptyState icon="create-outline" title={items.length ? t('No paper matches') : t('No papers to mark')} message={items.length ? t('Change the search or show every class.') : t('Papers of your subjects in your classes appear here.')} /> : null}
        renderSectionHeader={({ section }) => (
          <AppText variant="label" color={colors.fgSecondary} style={{ marginTop: space(4), marginBottom: space(2) }} accessibilityRole="header">
            {section.title}
          </AppText>
        )}
        ItemSeparatorComponent={() => <View style={{ height: space(3) }} />}
        renderItem={({ item }) => {
          const reason = sheetLockReason(item);
          const markable = item.opened && !reason;
          return (
            <Pressable
              testID={`sheet-${item.paper.id}-${item.section.id}`}
              accessibilityRole="button"
              disabled={!item.opened}
              onPress={() => navigation.navigate('ExamMarkSheet', { paperId: item.paper.id, sectionId: item.section.id })}
            >
              {({ pressed }) => (
                <Card style={[{ gap: space(2) }, pressed ? { opacity: 0.85 } : null, !item.opened ? { opacity: 0.75 } : null]}>
                  <View style={styles.row}>
                    <AppText variant="cardTitle" style={{ flex: 1 }}>
                      {item.paper.subject.name} · {item.section.name}
                    </AppText>
                    <Badge tone={item.opened ? SHEET_TONES[item.status] : 'neutral'} label={item.opened ? SHEET_LABELS[item.status] : t('Not sat yet')} />
                  </View>
                  <Progress entered={item.entered} students={item.students} />
                  <View style={styles.row}>
                    <AppText variant="caption" color={colors.fgSecondary}>
                      {t('{entered}/{students} entered · out of {max}', { entered: item.entered, students: item.students, max: item.paper.maxMarks })}
                    </AppText>
                    <AppText variant="caption" color={markable ? colors.warningFg : colors.fgMuted} style={{ fontWeight: markable ? '700' : '400' }}>
                      {t('Due {deadline}', { deadline: item.deadline })}
                    </AppText>
                  </View>
                  {reason ? (
                    <View style={styles.reason}>
                      <Icon name={item.opened ? 'lock-closed-outline' : 'time-outline'} size={14} color={colors.fgMuted} />
                      <AppText variant="caption" color={colors.fgMuted} style={{ flex: 1 }}>
                        {reason}
                      </AppText>
                    </View>
                  ) : null}
                </Card>
              )}
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  track: { height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.pill },
  search: { flexDirection: 'row', alignItems: 'center', gap: space(2), borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space(3), minHeight: TOUCH },
  input: { flex: 1, fontSize: 16, paddingVertical: space(2) },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: 6 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
