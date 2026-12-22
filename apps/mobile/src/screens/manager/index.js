/*
 * Manager workspace (docs/mobile/workspaces.md): Home · Students · Attendance · More (with the
 * attendance report). Fee Management
 * uses the shared fee screens (registered with the Accountant workspace) on the Manager API.
 */
import MoreScreen from '../more/MoreScreen';
import { ManagerStudentScreen } from './ManagerStudentScreen';
import { ManagerAttendanceReportScreen, ManagerAttendanceScreen, ManagerStudentAttendanceScreen, SessionMarksScreen } from './ManagerAttendanceScreens';
import {
  ManagerClassesScreen,
  ManagerDuplicatesScreen,
  ManagerExamsScreen,
  ManagerHomeScreen,
  ManagerRegisterStudentScreen,
  ManagerSectionTimetableScreen,
  ManagerStaffScreen,
  ManagerStudentsScreen,
} from './ManagerScreens';
import ManagerDevicesScreen from '../devices/ManagerDevicesScreen';


import { t } from '../../i18n/index.js';
export const managerTabs = [
  { name: 'ManagerHome', label: t('Home'), component: ManagerHomeScreen, icon: 'home' },
  { name: 'ManagerStudentsTab', label: t('Students'), component: ManagerStudentsScreen, icon: 'school' },
  { name: 'ManagerAttendanceTab', label: t('Attendance'), component: ManagerAttendanceScreen, icon: 'checkbox' },
  { name: 'More', label: t('More'), component: MoreScreen, icon: 'grid' },
];

export const managerStack = [
  ['ManagerStudent', ManagerStudentScreen],
  ['ManagerDuplicates', ManagerDuplicatesScreen],
  ['ManagerRegisterStudent', ManagerRegisterStudentScreen],
  ['SessionMarks', SessionMarksScreen],
  ['ManagerAttendanceReport', ManagerAttendanceReportScreen],
  ['ManagerStudentAttendance', ManagerStudentAttendanceScreen],
  ['ManagerStaff', ManagerStaffScreen],
  ['ManagerClasses', ManagerClassesScreen],
  ['ManagerSectionTimetable', ManagerSectionTimetableScreen],
  ['ManagerTimetable', ManagerClassesScreen],
  ['ManagerExams', ManagerExamsScreen],
  ['ManagerDevices', ManagerDevicesScreen],
];
