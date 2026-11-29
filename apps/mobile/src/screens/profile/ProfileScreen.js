/*
 * 12. Profile (read only, GET /api/attendance/profile): name, job title, phone, Staff ID, branch
 * and school; sync status, settings, about and sign out. There is no account editing and no
 * voluntary password change in the app (not approved); a forgotten password is reset by the
 * branch Manager.
 */
import { ScrollView, StyleSheet, View } from 'react-native';
import { userMessage } from '../../api/errors';
import { useAttendance } from '../../attendance/AttendanceProvider';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Card, Divider, ListRow, Notice, Screen, ScreenHeader } from '../../components/ui';
import { APP_VERSION } from '../../config';
import { initials } from '../../lib/format';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space } from '../../theme/tokens';
import { useWorkspace } from '../../workspace/WorkspaceProvider';
import { useSignOut } from './useSignOut';

import { t } from '../../i18n/index.js';
export default function ProfileScreen({ navigation }) {
  const { colors } = useTheme();
  const { user } = useSession();
  const { profile, pendingCount, loadError, refresh } = useAttendance();
  const { requestSignOut, dialog } = useSignOut();
  const name = profile?.name ?? user?.name ?? '';
  const staff = user?.role === 'STAFF';
  const { branch } = useWorkspace();
  const roleLabel = { MANAGER: t('Manager'), ACCOUNTANT: t('Accountant') }[user?.role];

  return (
    <Screen>
      <ScreenHeader title={t('Profile')} onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined} />
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.identity}>
          <View style={[styles.avatar, { backgroundColor: colors.interactive }]} importantForAccessibility="no-hide-descendants">
            <AppText variant="section" color="#FFFFFF">
              {initials(name)}
            </AppText>
          </View>
          <View style={{ marginLeft: space(4), flex: 1 }}>
            <AppText variant="section">{name}</AppText>
            {!staff && roleLabel ? (
              <AppText variant="small" color={colors.fgSecondary}>
                {branch ? `${roleLabel} · ${branch.name}` : roleLabel}
              </AppText>
            ) : null}
            {profile?.jobTitle ? (
              <AppText variant="small" color={colors.fgSecondary}>
                {profile.jobTitle}
              </AppText>
            ) : null}
          </View>
        </Card>

        {!profile && loadError ? (
          <View style={{ marginTop: space(3) }}>
            <Notice tone="error" message={t('Your profile couldn’t be loaded. {userMessage}', { userMessage: userMessage(loadError) })} onRetry={refresh} />
          </View>
        ) : null}

        {profile ? (
          <Card style={styles.list}>
            <ListRow icon="call-outline" label={t('Phone number')} value={profile.phone ?? '—'} />
            <Divider />
            <ListRow icon="id-card-outline" label={t('Staff ID')} value={profile.staffId ?? '—'} />
            <Divider />
            <ListRow icon="office-building" family="mci" label={t('Branch')} value={`${profile.branch.code} · ${profile.branch.name}`} />
            {profile.upcomingTransfer ? (
              <>
                <Divider />
                <ListRow
                  testID="upcoming-transfer"
                  icon="swap-horizontal"
                  label={t('Moving to')}
                  value={`${profile.upcomingTransfer.branch.code} · ${profile.upcomingTransfer.branch.name} from ${profile.upcomingTransfer.effectiveFrom}${profile.upcomingTransfer.effectiveTime && profile.upcomingTransfer.effectiveTime !== '00:00' ? ` ${profile.upcomingTransfer.effectiveTime}` : ''}`}
                />
              </>
            ) : null}
            <Divider />
            <ListRow icon="school-outline" label={t('School')} value={profile.school.name} />
            {profile.email ? (
              <>
                <Divider />
                <ListRow icon="mail-outline" label={t('Email')} value={profile.email} />
              </>
            ) : null}
          </Card>
        ) : null}

        {staff ? (
        <Card style={styles.list}>
          <ListRow testID="profile-teaching" icon="people-outline" label={t('My classes & subjects')} onPress={() => navigation.navigate('Teaching')} />
          <Divider />
          <ListRow testID="profile-timetable" icon="calendar-outline" label={t('My week')} onPress={() => navigation.navigate('Timetable')} />
          <Divider />
          <ListRow testID="profile-exam-duties" icon="clipboard-outline" label={t('Examination duties')} onPress={() => navigation.navigate('ExamDuties')} />
          <Divider />
          <ListRow testID="profile-exam-marks" icon="create-outline" label={t('Examination marks')} onPress={() => navigation.navigate('ExamMarks')} />
        </Card>
        ) : null}

        <Card style={styles.list}>
          {staff ? (
            <>
              <ListRow testID="open-sync" icon="sync" label={t('Sync status')} value={pendingCount ? `${pendingCount} pending` : 'All uploaded'} onPress={() => navigation.navigate('Sync')} />
              <Divider />
            </>
          ) : null}
          <ListRow testID="open-devices" icon="phone-portrait-outline" label={t('My devices')} onPress={() => navigation.navigate('Devices')} />
          <Divider />
          <ListRow testID="open-settings" icon="settings-outline" label={t('Settings')} onPress={() => navigation.navigate('Settings')} />
          <Divider />
          <ListRow icon="information-circle-outline" label={t('About EduTrack')} value={`v${APP_VERSION}`} onPress={() => navigation.navigate('About')} />
        </Card>

        <Card style={styles.list}>
          <ListRow testID="sign-out" icon="log-out-outline" label={t('Sign out')} tone="danger" onPress={requestSignOut} />
        </Card>
      </ScrollView>
      {dialog}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space(5), paddingVertical: space(3) },
  content: { padding: space(5), paddingTop: 0, paddingBottom: space(8) },
  identity: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 60, height: 60, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  list: { marginTop: space(3), padding: 0, overflow: 'hidden' },
});
