/*
 * 13. Settings: appearance (system, light, dark; saved on this phone), notifications and reminders,
 * location access, about and sign out. Help, privacy and terms pages from the reference image are
 * not approved or written yet, so they are not shown.
 */
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Card, Divider, Icon, ListRow, Screen, ScreenHeader } from '../../components/ui';
import { LockSettings } from '../../lock/LockSettings';
import { useChooseTheme } from '../../theme/AccountThemeSync';
import { useTheme } from '../../theme/ThemeProvider';
import { space, TOUCH } from '../../theme/tokens';
import { useSignOut } from './useSignOut';
import { saveLanguage } from '../../api/endpoints';
import { useSession } from '../../auth/SessionProvider';
import { changeLanguage, getLanguage, LANGUAGES } from '../../i18n';

import { t } from '../../i18n/index.js';
const APPEARANCE = [
  ['system', t('Use phone setting'), 'phone-portrait-outline'],
  ['light', t('Light'), 'sunny-outline'],
  ['dark', t('Dark'), 'moon-outline'],
];

export default function SettingsScreen({ navigation }) {
  const { colors, preference } = useTheme();
  const setPreference = useChooseTheme();
  const { requestSignOut, dialog } = useSignOut();
  const { api, user } = useSession();
  const [changingLanguage, setChangingLanguage] = useState(false);
  const current = getLanguage();
  // The language is saved on the account (shared with the web app) and the app restarts in it.
  async function chooseLanguage(code) {
    if (code === current || changingLanguage) return;
    setChangingLanguage(true);
    if (user) await saveLanguage(api, code).catch(() => {});
    await changeLanguage(code);
    setChangingLanguage(false);
  }
  const [location, setLocation] = useState(null);

  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then((p) => setLocation(p.granted ? t('Allowed') : t('Not allowed')))
      .catch(() => setLocation(t('Unknown')));
  }, []);

  return (
    <Screen edges={['top', 'bottom']}>
      <ScreenHeader title={t('Settings')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <AppText variant="label" color={colors.fgSecondary} style={styles.groupLabel}>
         {t('Appearance')}
        </AppText>
        <Card style={styles.list} accessibilityRole="radiogroup">
          {APPEARANCE.map(([key, label, icon], index) => {
            const selected = preference === key;
            return (
              <View key={key}>
                {index ? <Divider /> : null}
                <Pressable testID={`theme-${key}`} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => setPreference(key)} style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.muted }]}>
                  <Icon name={icon} size={22} />
                  <AppText variant="body" style={{ flex: 1, marginLeft: space(4) }}>
                    {label}
                  </AppText>
                  <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? colors.accent : colors.fgMuted} />
                </Pressable>
              </View>
            );
          })}
        </Card>

        <AppText variant="label" color={colors.fgSecondary} style={styles.groupLabel}>
          {t('Language')}
        </AppText>
        <Card style={styles.list} accessibilityRole="radiogroup">
          {LANGUAGES.map((l, index) => {
            const selected = current === l.code;
            return (
              <View key={l.code}>
                {index ? <Divider /> : null}
                <Pressable testID={`language-${l.code}`} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: changingLanguage }} onPress={() => chooseLanguage(l.code)} style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.muted }]}>
                  <Icon name="language-outline" size={22} />
                  <AppText variant="body" style={{ flex: 1, marginStart: space(4), writingDirection: l.dir }}>
                    {l.nativeLabel}
                  </AppText>
                  <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? colors.accent : colors.fgMuted} />
                </Pressable>
              </View>
            );
          })}
        </Card>

        <AppText variant="label" color={colors.fgSecondary} style={styles.groupLabel}>
         {t('App lock')}
        </AppText>
        <LockSettings />

        <AppText variant="label" color={colors.fgSecondary} style={styles.groupLabel}>
         {t('Notifications')}
        </AppText>
        <Card style={styles.list}>
          <ListRow testID="settings-notifications" icon="notifications-outline" label={t('Notifications and reminders')} onPress={() => navigation.navigate('ReminderSettings')} />
        </Card>

        <AppText variant="label" color={colors.fgSecondary} style={styles.groupLabel}>
         {t('Privacy')}
        </AppText>
        <Card style={styles.list}>
          <ListRow icon="location-outline" label={t('Location access')} value={location ?? '…'} onPress={() => Linking.openSettings()} />
        </Card>

        <AppText variant="label" color={colors.fgSecondary} style={styles.groupLabel}>
         {t('App')}
        </AppText>
        <Card style={styles.list}>
          <ListRow icon="information-circle-outline" label={t('About Kormeer platform')} onPress={() => navigation.navigate('About')} />
        </Card>
        <Card style={[styles.list, { marginTop: space(5) }]}>
          <ListRow icon="log-out-outline" label={t('Sign out')} tone="danger" onPress={requestSignOut} />
        </Card>
      </ScrollView>
      {dialog}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: space(5), paddingTop: 0, paddingBottom: space(8) },
  groupLabel: { marginTop: space(4), marginBottom: space(2), marginLeft: space(1) },
  list: { padding: 0, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', minHeight: TOUCH + 8, paddingHorizontal: space(4) },
});
