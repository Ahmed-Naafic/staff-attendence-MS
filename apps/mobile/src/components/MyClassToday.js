/*
 * "My class today": the class teacher's daily attendance of their own class(es) on the Attendance tab
 * (docs/business-rules.md → Student attendance → Class teachers) — each session of the day (before and
 * after the main break, or once) with its state and the action that fits (take, continue, view).
 * Nothing is shown for a teacher who is not a class teacher. Read from the server and kept on the
 * phone like the dashboards; marking itself is online (ClassAttendanceScreen).
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { fetchClassDay } from '../api/endpoints';
import { halfAction, halfBadge, HALF_NAMES } from '../lessons/classAttendanceRules';
import { useCachedResource } from '../lib/useCachedResource';
import { useTheme } from '../theme/ThemeProvider';
import { radius, space } from '../theme/tokens';
import { inBranch } from '../workspace/workspaces';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { AppText, Badge, Icon } from './ui';

import { t } from '../i18n/index.js';

/** The class teacher's day (null while loading or when it cannot be read), only the chosen branch. */
export function useClassDay() {
  const { branchId, branches } = useWorkspace();
  const resource = useCachedResource('class-day', (api) => fetchClassDay(api).catch((e) => (e?.kind === 'http' && e.status !== 401 ? { date: null, items: [] } : Promise.reject(e))));
  const items = (resource.data?.items ?? []).filter((i) => branches.length < 2 || inBranch(i, branchId));
  return { ...resource, items, date: resource.data?.date ?? null };
}

const ACTION_LABELS = { take: t('Take attendance'), continue: t('Continue'), view: t('View') };

/** Opens a daily session of the class teacher's class. */
export const openDaily = (navigation, item, half, date) =>
  navigation.navigate('ClassAttendance', { sectionId: item.section.id, date, half: half.half, sessionId: half.session?.id, title: item.section.displayName });

export function MyClassToday({ navigation, day }) {
  const { colors } = useTheme();
  if (!day.items.length) return null;
  return (
    <View testID="my-class-today" style={{ gap: space(3) }}>
      {day.items.map((item) => (
        <View key={item.section.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
          <View style={[styles.band, { backgroundColor: colors.accent }]} />
          <View style={{ flex: 1, padding: space(4), gap: space(3) }}>
            <View style={styles.head}>
              <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
                <Icon name="people" size={20} color={colors.accentFg} />
              </View>
              <View style={{ flex: 1 }}>
                <AppText variant="caption" color={colors.fgSecondary}>
                  {t('My class · daily attendance')}
                </AppText>
                <AppText variant="cardTitle">{item.section.displayName}</AppText>
              </View>
              <Badge label={item.students === 1 ? t('1 student') : t('{n} students', { n: item.students })} />
            </View>
            {!item.allowed ? (
              <AppText variant="small" color={colors.fgSecondary}>
                {t('Your Manager takes this class’s daily attendance.')}
              </AppText>
            ) : !item.schoolDay && !item.halves.length ? (
              <AppText variant="small" color={colors.fgSecondary}>
                {t('No school today.')}
              </AppText>
            ) : (
              item.halves.map((half) => {
                const badge = halfBadge(half);
                const action = halfAction(half);
                const counts = half.session?.counts;
                return (
                  <Pressable
                    key={half.half}
                    testID={`daily-${item.section.id}-${half.half}`}
                    accessibilityRole="button"
                    disabled={!action}
                    onPress={() => openDaily(navigation, item, half, day.date)}
                    style={({ pressed }) => [styles.half, { borderColor: action === 'take' || action === 'continue' ? colors.accent : colors.border, backgroundColor: pressed ? colors.muted : colors.page }]}
                  >
                    <View style={{ flex: 1 }}>
                      <AppText variant="label" style={{ fontWeight: '600' }}>
                        {HALF_NAMES[half.half] ?? half.label}
                        {half.start && half.end ? <AppText variant="small" color={colors.fgSecondary}>{`  ${half.start}–${half.end}`}</AppText> : null}
                      </AppText>
                      {counts ? (
                        <AppText variant="caption" color={colors.fgSecondary}>
                          {t('{present} present · {absent} absent · {late} late', { present: counts.present ?? 0, absent: counts.absent ?? 0, late: counts.late ?? 0 })}
                        </AppText>
                      ) : null}
                    </View>
                    <Badge label={badge.label} tone={badge.tone} />
                    {action ? (
                      <View style={styles.go}>
                        <AppText variant="label" color={colors.interactive} style={{ fontWeight: '600' }}>
                          {ACTION_LABELS[action]}
                        </AppText>
                        <Icon name="chevron-forward" size={16} color={colors.interactive} />
                      </View>
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', borderWidth: 1, borderRadius: radius.lg, overflow: 'hidden' },
  band: { width: 5 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  half: { flexDirection: 'row', alignItems: 'center', gap: space(2), borderWidth: 1, borderRadius: radius.md, padding: space(3), flexWrap: 'wrap' },
  go: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});
