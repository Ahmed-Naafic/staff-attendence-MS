/*
 * The class teacher's daily attendance of their class (docs/business-rules.md → Student attendance →
 * Class teachers): one session (before or after the main break, or the whole day) with Present,
 * Absent and Late for each student, a search, "All present" for the rest, and live counts. Opened
 * from the Attendance tab or the class card (route params: { sectionId, date, half, title } or
 * { sessionId }). Online only: the server opens the session with its class list and checks every
 * mark (until the deadline; never over a Manager's mark). Excuses and later corrections are the
 * Manager's.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { fetchClassSession, openClassSession, putClassMarks } from '../../api/endpoints';
import { userMessage } from '../../api/errors';
import { useAttendance } from '../../attendance/AttendanceProvider';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Badge, Button, Icon, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { DAILY_LABELS, DAILY_STATUSES, DAILY_TONES, dailyChanges, dailyCounts, HALF_NAMES, matching, restPresent, saveLabel, shownStatus } from '../../lessons/classAttendanceRules';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space, TOUCH } from '../../theme/tokens';

import { t } from '../../i18n/index.js';

// The first letter of each status in the app's language (P / A / L in English).
const SHORT = Object.fromEntries(DAILY_STATUSES.map((s) => [s, DAILY_LABELS[s].charAt(0).toUpperCase()]));

export default function ClassAttendanceScreen({ navigation, route }) {
  const { api } = useSession();
  const { online } = useAttendance();
  const { colors } = useTheme();
  const { sectionId, date, half, sessionId, title } = route.params ?? {};
  const [view, setView] = useState(null);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState({});
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const id = view?.session.id ?? sessionId;
      setView(id ? await fetchClassSession(api, id) : await openClassSession(api, { section: sectionId, date, half }));
    } catch (e) {
      setError(e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, sectionId, date, half, sessionId]);

  useEffect(() => {
    // State is set only after the server answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch(() => {});
  }, [load]);

  const students = useMemo(() => view?.students ?? [], [view]);
  const shown = useMemo(() => matching(students, query), [students, query]);
  const counts = dailyCounts(students, draft);
  const changes = dailyChanges(students, draft);
  const editable = Boolean(view?.canMark);

  async function save() {
    if (!changes.length) return;
    setSaving(true);
    setMessage(null);
    try {
      setView(await putClassMarks(api, view.session.id, changes));
      setDraft({});
      setMessage({ tone: 'success', text: t('Attendance saved.') });
    } catch (e) {
      if (e?.code === 'STALE_MARKS') {
        setDraft({});
        await load();
      }
      setMessage({ tone: 'error', text: userMessage(e) });
    } finally {
      setSaving(false);
    }
  }

  const heading = view ? view.section.displayName : (title ?? t('Daily attendance'));
  const sub = view ? [HALF_NAMES[view.session.half] ?? view.session.label, view.session.start && view.session.end ? `${view.session.start}–${view.session.end}` : null].filter(Boolean).join(' · ') : HALF_NAMES[half];

  if (!view && !error) return <LoadingView label={t('Opening the class list…')} />;
  if (!view) {
    return (
      <Screen>
        <ScreenHeader title={heading} subtitle={sub} onBack={() => navigation.goBack()} />
        <View style={{ padding: space(5) }}>
          <Notice title={t('The attendance could not be opened')} message={userMessage(error)} onRetry={load} />
        </View>
      </Screen>
    );
  }

  const tiles = [
    { key: 'present', n: counts.present, tone: 'success' },
    { key: 'absent', n: counts.absent, tone: 'error' },
    { key: 'late', n: counts.late, tone: 'warning' },
    { key: 'not_marked', n: counts.open, tone: 'neutral' },
  ];

  return (
    <Screen edges={['top', 'bottom']}>
      <ScreenHeader title={heading} subtitle={sub} onBack={() => navigation.goBack()} />
      <FlatList
        testID="class-attendance"
        data={shown}
        keyExtractor={(s) => s.student.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space(5), paddingTop: 0, paddingBottom: space(4), flexGrow: 1 }}
        ItemSeparatorComponent={() => <View style={{ height: space(2) }} />}
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(3) }}>
            <View style={styles.tiles} accessibilityLabel={t('Counts')}>
              {tiles.map((x) => (
                <View key={x.key} style={[styles.tile, { backgroundColor: x.tone === 'neutral' ? colors.muted : colors[`${x.tone}Soft`] }]}>
                  <AppText variant="section" color={x.tone === 'neutral' ? colors.fg : colors[`${x.tone}Fg`]} style={{ fontWeight: '700' }}>
                    {x.n}
                  </AppText>
                  <AppText variant="caption" color={x.tone === 'neutral' ? colors.fgSecondary : colors[`${x.tone}Fg`]} numberOfLines={1}>
                    {DAILY_LABELS[x.key]}
                  </AppText>
                </View>
              ))}
            </View>
            {!online ? <Notice tone="warning" icon="wifi" title={t('You’re offline')} message={t('Daily attendance is saved online. Connect to save these marks.')} /> : null}
            {!editable ? (
              <Notice
                tone="info"
                message={view.session.state === 'upcoming' ? t('This attendance cannot be taken yet.') : t('This attendance is closed for teachers. Your Manager corrects it and records excuses.')}
              />
            ) : null}
            {message ? <Notice tone={message.tone} message={message.text} /> : null}
            <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Icon name="search" size={18} color={colors.fgMuted} />
              <TextInput
                testID="class-search"
                value={query}
                onChangeText={setQuery}
                placeholder={t('Find a student')}
                placeholderTextColor={colors.fgMuted}
                accessibilityLabel={t('Find a student')}
                style={[styles.searchInput, { color: colors.fg }]}
              />
            </View>
            {editable && counts.open > 0 ? (
              <Button testID="rest-present" title={t('Mark the rest present ({n})', { n: counts.open })} variant="secondary" icon="checkmark-done" onPress={() => setDraft((d) => restPresent(students, d))} />
            ) : null}
          </View>
        }
        ListEmptyComponent={<AppText variant="small" color={colors.fgSecondary} style={{ textAlign: 'center', marginTop: space(6) }}>{query ? t('No student matches the search.') : t('No students')}</AppText>}
        renderItem={({ item, index }) => {
          const status = shownStatus(item, draft);
          const changed = draft[item.student.id] && draft[item.student.id] !== item.status;
          const locked = !editable || item.lockedByManager;
          return (
            <View style={[styles.row, { backgroundColor: colors.surface, borderColor: changed ? colors.interactive : colors.borderSubtle }]}>
              <View style={[styles.avatar, { backgroundColor: status ? colors[`${DAILY_TONES[status]}Soft`] ?? colors.muted : colors.muted }]}>
                <AppText variant="label" color={status ? colors[`${DAILY_TONES[status]}Fg`] ?? colors.fg : colors.fgSecondary} style={{ fontWeight: '700' }}>
                  {index + 1}
                </AppText>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText variant="cardTitle" numberOfLines={1}>{item.student.name}</AppText>
                <AppText variant="caption" color={colors.fgMuted} numberOfLines={1}>
                  {[item.student.number, item.lockedByManager ? t('Set by {name}', { name: item.markedBy ?? t('a Manager') }) : null, item.excuse ? t('Excused: {reason}', { reason: item.excuse.reason }) : null].filter(Boolean).join(' · ')}
                </AppText>
              </View>
              {locked ? (
                <Badge label={DAILY_LABELS[item.effective] ?? DAILY_LABELS[status] ?? t('Not marked')} tone={DAILY_TONES[item.effective] ?? 'neutral'} />
              ) : (
                <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={t('Attendance of {name}', { name: item.student.name })}>
                  {DAILY_STATUSES.map((s) => {
                    const on = status === s;
                    const tone = DAILY_TONES[s];
                    return (
                      <Pressable
                        key={s}
                        testID={`${s}-${item.student.id}`}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={`${DAILY_LABELS[s]}: ${item.student.name}`}
                        onPress={() => setDraft((d) => ({ ...d, [item.student.id]: s }))}
                        style={[styles.choice, { borderColor: on ? colors[tone] : colors.border, backgroundColor: on ? colors[tone] : colors.surface }]}
                      >
                        <AppText variant="label" color={on ? colors.fgInverse : colors.fgSecondary} style={{ fontWeight: '700' }}>
                          {SHORT[s]}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          );
        }}
      />
      {editable ? (
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
          <Button testID="save-class" title={saveLabel(changes.length)} icon="checkmark" onPress={save} loading={saving} disabled={!changes.length || !online} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: space(2) },
  tile: { flex: 1, borderRadius: radius.md, paddingVertical: space(2), alignItems: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: space(2), borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space(3), minHeight: TOUCH },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: space(2) },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3), borderWidth: 1, borderRadius: radius.lg, padding: space(3) },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  choices: { flexDirection: 'row', gap: space(1) },
  choice: { width: 40, height: 40, borderRadius: radius.md, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  footer: { padding: space(4), borderTopWidth: StyleSheet.hairlineWidth },
});
