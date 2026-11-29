/*
 * "More" tab of every workspace: the workspace's other features, then the shared ones
 * (notifications, sync status, profile and settings). Only features of the open workspace are
 * listed; the server still checks every request.
 */
import { ScrollView, StyleSheet, View } from 'react-native';
import { useAttendance } from '../../attendance/AttendanceProvider';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Card, Divider, ListRow, Screen } from '../../components/ui';
import { useNotifications } from '../../notifications/NotificationsProvider';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';
import { useWorkspace } from '../../workspace/WorkspaceProvider';

import { t } from '../../i18n/index.js';
/** The workspace features under More: [{ route, label, icon }]. */
export const MORE_ITEMS = {
  teacher: [
    { route: 'MySubjects', label: t('My Subjects'), icon: 'library-outline' },
    { route: 'Timetable', label: t('Timetable'), icon: 'calendar-outline' },
    { route: 'ExamDuties', label: t('Examinations: invigilation duties'), icon: 'clipboard-outline' },
    { route: 'ExamMarks', label: t('Examinations: marks entry'), icon: 'create-outline' },
    { route: 'History', label: t('My attendance history'), icon: 'time-outline' },
  ],
  accountant: [
    { route: 'FeeStructures', label: t('Fee Structures'), icon: 'layers-outline' },
    { route: 'Invoices', label: t('Invoices'), icon: 'document-text-outline' },
    { route: 'Receipts', label: t('Receipts'), icon: 'receipt-outline' },
    { route: 'Discounts', label: t('Discounts & Scholarships'), icon: 'pricetags-outline' },
    { route: 'CashClosing', label: t('Cash Closing'), icon: 'lock-closed-outline' },
    { route: 'FeeReports', label: t('Reports'), icon: 'bar-chart-outline' },
  ],
  manager: [
    { route: 'ManagerStaff', label: t('Staff'), icon: 'people-outline' },
    { route: 'ManagerClasses', label: t('Classes'), icon: 'school-outline' },
    { route: 'ManagerTimetable', label: t('Timetables'), icon: 'calendar-outline' },
    { route: 'ManagerExams', label: t('Examinations'), icon: 'clipboard-outline' },
    { route: 'FeeOverview', label: t('Fee Management'), icon: 'cash-outline' },
    { route: 'ManagerDevices', label: t('Staff devices'), icon: 'phone-portrait-outline' },
  ],
};

export default function MoreScreen({ navigation }) {
  const { colors } = useTheme();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const { unreadCount } = useNotifications();
  const { pendingCount, lessonPendingCount } = useAttendance();
  const waiting = (pendingCount ?? 0) + (lessonPendingCount ?? 0);
  const items = MORE_ITEMS[workspace] ?? [];
  const shared = [
    { route: 'Notifications', label: t('Notifications'), icon: 'notifications-outline', value: unreadCount ? `${unreadCount} unread` : undefined },
    ...(user?.role === 'STAFF' ? [{ route: 'Sync', label: t('Sync status'), icon: 'sync-outline', value: waiting ? `${waiting} waiting` : undefined }] : []),
    { route: 'Devices', label: t('My devices'), icon: 'phone-portrait-outline' },
    { route: 'Profile', label: t('Profile'), icon: 'person-circle-outline' },
    { route: 'Settings', label: t('Settings'), icon: 'settings-outline' },
  ];
  const group = (title, rows) => (
    <View style={{ marginBottom: space(5) }}>
      <AppText variant="label" color={colors.fgSecondary} style={styles.groupLabel}>
        {title}
      </AppText>
      <Card style={styles.list}>
        {rows.map((row, index) => (
          <View key={row.route}>
            {index ? <Divider /> : null}
            <ListRow testID={`more-${row.route}`} icon={row.icon} label={row.label} value={row.value} onPress={() => navigation.navigate(row.route)} />
          </View>
        ))}
      </Card>
    </View>
  );
  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        {items.length ? group('Workspace', items) : null}
        {group('General', shared)}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: space(5) },
  groupLabel: { marginBottom: space(2), marginLeft: space(1) },
  list: { padding: 0, overflow: 'hidden' },
});
