import { Suspense } from 'react';
import { loadFresh } from '../stale/staleBuild.js';
import { createBrowserRouter, Navigate, RouterProvider, useSearchParams } from 'react-router';
import { AcademicYearsPage } from '../../features/academic-years';
import { AcademicCalendarPage } from '../../features/academic-calendar';
import { SubjectsPage, TeachingPage } from '../../features/teaching';
import { BellSchedulesPage, TimetablesPage } from '../../features/timetable';
import { TimetableBuilderPage, TimetableStepsPage, TimetableViewsPage } from '../../features/timetable-builder';
import { ExamAnalyticsPage, ExaminationDetailPage, ExaminationsListPage, ExamMarksPage, ExamOverviewPage, ExamResultsPage, ExamRoomsPage, ExamSettingsPage, ExamSetupPage, ExamTimetablePage } from '../../features/examinations';
import { AttendanceCompletionPage, AttendanceSessionPage, AttendanceSettingsPage, StudentAttendancePage, StudentAttendanceReportsPage, StudentExcusesPage } from '../../features/student-attendance';
import { AttendanceReportsPage } from '../../features/attendance-reports';
import { ClassDetailsPage, ClassesPage } from '../../features/classes';
import { PromotionPage, PromotionsPage, StudentProfilePage, StudentsPage } from '../../features/students';
import { AuditLogsPage } from '../../features/audit-logs';
import { BranchesPage } from '../../features/branches';
import { RequireSession, safeNext, useSession } from '../../features/auth';
import { LandingPage } from '../../features/landing';
import HandoffPage from '../../features/auth/HandoffPage.jsx';
import ProfilePage from '../../features/auth/ProfilePage.jsx';
import { SchoolSignInPage } from '../../features/auth/SchoolSignInPage.jsx';
import { CentralSignInPage } from '../../features/auth/CentralSignInPage.jsx';
import { useBranding } from '../../features/branding';
import { DashboardPage, SchoolDashboardPage } from '../../features/dashboard';
import { ManagersPage } from '../../features/managers';
import { MyBranchPage } from '../../features/my-branch';
import { NotificationsPage } from '../../features/notifications';
import { StaffDevicesPage } from '../../features/devices';
import { CashClosingPage, DiscountsPage, FeeClearancePage, FeeOverviewPage, FeeReportsPage, FeeSettingsPage, FeeStructuresPage, InvoicesPage, PaymentsPage, StudentClearancePage, StudentFeeAccountPage, StudentFeesPage } from '../../features/fees';
import { AnnouncementsPage } from '../../features/announcements';
import { SchedulePage } from '../../features/schedules';
import { StaffPage } from '../../features/staff';
import { OwnerStaffPage } from '../../features/staff-transfers';
import { PlatformSettingsPage } from '../../features/platform-settings';
import { PlatformReportsPage } from '../../features/reports';
import { SchoolOwnersPage } from '../../features/school-owners';
import { SchoolsPage } from '../../features/schools';
import { getRoleProfile } from '../config/navigation.js';
import RoleLayout from '../layouts/RoleLayout.jsx';
import NotFoundPage from './NotFoundPage.jsx';

import { t } from '../../i18n/index.js';
// /staff: the Manager manages their branch's staff; the Owner sees the school's staff and transfers them.
function StaffRoute() {
  const { user } = useSession();
  return user.role === 'OWNER' ? <OwnerStaffPage /> : <StaffPage />;
}

// /dashboard: the platform overview (Super Admin), the school's (School Owner) or the branch's (Manager).
function DashboardRoute() {
  const { user } = useSession();
  return user.role === 'SUPER_ADMIN' ? <DashboardPage /> : <SchoolDashboardPage />;
}

// "/" sends the user to their role's start page.
function RoleHome() {
  const { user } = useSession();
  return <Navigate to={getRoleProfile(user.role)?.home ?? '/dashboard'} replace />;
}

// "/" and "/login": the public landing page when signed out (or when the API cannot be reached: it needs
// no data). "/login" is the sign-in page (pages that need a session send people there, with ?next=).
// Signed in: "next" or the role's start page (through RequireSession, which handles a temporary password).
function PublicHome({ signIn = false }) {
  const { status } = useSession();
  const { school, loaded } = useBranding();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  if ((status === 'checking' || status === 'moving')) return <div className="min-h-dvh bg-page" />;
  if (status === 'signed-in') {
    return <RequireSession>{next ? <Navigate to={next} replace /> : <RoleHome />}</RequireSession>;
  }
  if (!loaded) return <div className="min-h-dvh bg-page" />;
  // A school's own address shows the school's sign-in page; the central address EduTrack's landing page.
  if (school) return <SchoolSignInPage next={next} />;
  // The central address: /login is its own sign-in page; / the landing page.
  if (signIn) return <CentralSignInPage next={next} />;
  return (
    <Suspense fallback={<div className="min-h-dvh bg-page" />}>
      <LandingPage />
    </Suspense>
  );
}

// `handle.title` names the page for the topbar and the browser tab; `handle.roles` lists the roles
// the page belongs to (another role gets the not-found page; the API enforces access either way).
const SUPER_ADMIN = ['SUPER_ADMIN'];
const OWNER = ['OWNER'];
const MANAGER = ['MANAGER'];
const OWNER_OR_MANAGER = ['OWNER', 'MANAGER'];
// Fee Management: the School Owner, Managers and Accountants (each sees what the API allows).
const FEE_ROLES = ['OWNER', 'MANAGER', 'ACCOUNTANT'];
const routes = [
  // Public: the landing page ("/" signed out; "/login" with its Sign In dialog open). Everything else requires a session.
  { path: '/', element: <PublicHome /> },
  { path: '/login', element: <PublicHome signIn /> },
  // The end of a one-time sign-in hand-off from another EduTrack address (docs/branding/domains.md).
  { path: '/auth/continue', element: <HandoffPage /> },
  {
    // The signed-in application (no path of its own: its pages keep their URLs).
    element: (
      <RequireSession>
        <RoleLayout />
      </RequireSession>
    ),
    children: [
      // SUPER_ADMIN — platform scope
      { path: 'dashboard', element: <DashboardRoute />, handle: { title: t('Dashboard'), roles: ['SUPER_ADMIN', 'OWNER', 'MANAGER'] } },
      {
        path: 'schools',
        element: <SchoolsPage />,
        handle: { title: t('Schools'), roles: SUPER_ADMIN },
        // /schools/:schoolId opens the details panel over the list (the page stays mounted).
        // The panel itself is rendered by SchoolsPage, so the child route renders nothing.
        children: [{ path: ':schoolId', element: <></> }],
      },
      // Platform → Schools → school → Branding (docs/branding/).
      { path: 'schools/:schoolId/branding', lazy: async () => ({ Component: (await loadFresh(() => import('../../features/school-branding/pages/SchoolBrandingPage.jsx'))).default }), handle: { title: t('School branding'), roles: SUPER_ADMIN } },
      {
        path: 'school-owners',
        element: <SchoolOwnersPage />,
        handle: { title: t('School Owners'), roles: SUPER_ADMIN },
        // /school-owners/:ownerId opens the details panel over the list (rendered by the page).
        children: [{ path: ':ownerId', element: <></> }],
      },
      { path: 'platform-reports', element: <PlatformReportsPage />, handle: { title: t('Platform Reports'), roles: SUPER_ADMIN } },
      {
        path: 'audit-logs',
        element: <AuditLogsPage />,
        handle: { title: t('Audit Logs'), roles: SUPER_ADMIN },
        // /audit-logs/:logId opens the event's details panel over the list (rendered by the page).
        children: [{ path: ':logId', element: <></> }],
      },
      { path: 'platform-settings', element: <PlatformSettingsPage />, handle: { title: t('Platform Settings'), roles: SUPER_ADMIN } },
      { path: 'announcements', element: <AnnouncementsPage />, handle: { title: t('Announcements'), roles: SUPER_ADMIN } },

      // OWNER — school scope
      {
        path: 'branches',
        element: <BranchesPage />,
        handle: { title: t('Branches'), roles: OWNER },
        // /branches/:branchId opens the branch details panel over the list (rendered by the page).
        children: [{ path: ':branchId', element: <></> }],
      },
      {
        path: 'managers',
        element: <ManagersPage />,
        handle: { title: t('Managers'), roles: OWNER },
        // /managers/:managerId opens the Manager details panel over the list (rendered by the page).
        children: [{ path: ':managerId', element: <></> }],
      },

      // MANAGER — branch scope
      { path: 'my-branch', element: <MyBranchPage />, handle: { title: t('My Branch'), roles: MANAGER } },
      { path: 'schedule', element: <SchedulePage />, handle: { title: t('Staff Schedule'), roles: OWNER_OR_MANAGER } },
      {
        path: 'staff',
        element: <StaffRoute />,
        handle: { title: t('Staff'), roles: OWNER_OR_MANAGER },
        // /staff/:staffId opens the staff details panel over the list (rendered by the Manager's page).
        children: [{ path: ':staffId', element: <></> }],
      },

      // OWNER and MANAGER — academic years (school level: the Owner manages them, Managers read them; enforced by the API)
      { path: 'academic-years', element: <AcademicYearsPage />, handle: { title: t('Academic Years'), roles: OWNER_OR_MANAGER } },
      { path: 'academic-calendar', element: <AcademicCalendarPage />, handle: { title: t('Academic Calendar'), roles: OWNER_OR_MANAGER } },
      { path: 'subjects', element: <SubjectsPage />, handle: { title: t('Subjects'), roles: OWNER_OR_MANAGER } },
      { path: 'teaching', element: <TeachingPage />, handle: { title: t('Teaching'), roles: OWNER_OR_MANAGER } },
      { path: 'bell-schedules', element: <BellSchedulesPage />, handle: { title: t('Bell Schedules'), roles: OWNER_OR_MANAGER } },
      { path: 'timetables', element: <TimetablesPage />, handle: { title: t('Timetables'), roles: OWNER_OR_MANAGER } },
      // School Schedule → Timetable: every page needed to build a timetable, as steps in tabs.
      { path: 'timetable', element: <Navigate to="/timetable/year" replace />, handle: { title: t('Timetable'), roles: OWNER_OR_MANAGER } },
      { path: 'timetable/:step', element: <TimetableStepsPage />, handle: { title: t('Timetable'), roles: OWNER_OR_MANAGER } },
      { path: 'timetable-builder', element: <TimetableBuilderPage />, handle: { title: t('Timetable Builder'), roles: OWNER_OR_MANAGER } },
      { path: 'timetable-views', element: <TimetableViewsPage />, handle: { title: t('Timetable Views'), roles: OWNER_OR_MANAGER } },
      // OWNER and MANAGER — Examinations (switched on per school by the Super Admin; the pages say when it is off)
      { path: 'examinations', element: <ExamOverviewPage />, handle: { title: t('Examinations'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/list', element: <ExaminationsListPage />, handle: { title: t('Examinations'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/list/:examId', element: <ExaminationDetailPage />, handle: { title: t('Examination'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/setup', element: <ExamSetupPage />, handle: { title: t('Types & Periods'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/rooms', element: <ExamRoomsPage />, handle: { title: t('Examination Rooms'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/timetable', element: <ExamTimetablePage />, handle: { title: t('Timetable & Allocation'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/marks', element: <ExamMarksPage />, handle: { title: t('Marks Entry'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/results', element: <ExamResultsPage />, handle: { title: t('Results & Report Cards'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/analytics', element: <ExamAnalyticsPage />, handle: { title: t('Examination Analytics'), roles: OWNER_OR_MANAGER } },
      { path: 'examinations/settings', element: <ExamSettingsPage />, handle: { title: t('Examination Settings'), roles: OWNER_OR_MANAGER } },
      // OWNER and MANAGER — classes (Owner manages; Managers read) and sections (Owner: any branch; Manager: own branch)
      { path: 'classes', element: <ClassesPage />, handle: { title: t('Class Management'), roles: OWNER_OR_MANAGER } },
      { path: 'classes/:classId', element: <ClassDetailsPage />, handle: { title: t('Class'), roles: OWNER_OR_MANAGER } },
      // OWNER and MANAGER — students (Owner: every branch; Manager: own branch, enrollment) and promotions (Manager prepares; Owner reads)
      { path: 'students', element: <StudentsPage />, handle: { title: t('Students'), roles: OWNER_OR_MANAGER } },
      { path: 'students/:studentId', element: <StudentProfilePage />, handle: { title: t('Student'), roles: OWNER_OR_MANAGER } },
      { path: 'promotions', element: <PromotionsPage />, handle: { title: t('Promotion'), roles: OWNER_OR_MANAGER } },
      { path: 'promotions/:batchId', element: <PromotionPage />, handle: { title: t('Promotion'), roles: OWNER_OR_MANAGER } },
      // OWNER and MANAGER — attendance reports (read only; each role sees its own scope, decided by the API)
      { path: 'attendance', element: <AttendanceReportsPage />, handle: { title: t('Staff Attendance'), roles: OWNER_OR_MANAGER } },
      { path: 'student-attendance', element: <StudentAttendancePage />, handle: { title: t('Student Attendance'), roles: OWNER_OR_MANAGER } },
      { path: 'student-attendance/reports', element: <StudentAttendanceReportsPage />, handle: { title: t('Student Attendance Reports'), roles: OWNER_OR_MANAGER } },
      { path: 'student-attendance/completion', element: <AttendanceCompletionPage />, handle: { title: t('Attendance Completion'), roles: OWNER_OR_MANAGER } },
      { path: 'student-attendance/settings', element: <AttendanceSettingsPage />, handle: { title: t('Attendance Settings'), roles: OWNER_OR_MANAGER } },
      { path: 'student-attendance/sessions/:sessionId', element: <AttendanceSessionPage />, handle: { title: t('Student Attendance'), roles: OWNER_OR_MANAGER } },
      { path: 'student-excuses', element: <StudentExcusesPage />, handle: { title: t('Student Excuses'), roles: OWNER_OR_MANAGER } },
      // OWNER and MANAGER — phones of the mobile app (the API decides the scope)
      { path: 'staff-devices', element: <StaffDevicesPage />, handle: { title: t('Staff Devices'), roles: OWNER_OR_MANAGER } },
      // OWNER and MANAGER — notification centre (each sees only their own notifications, decided by the API)
      // Super Admins see their platform alerts here too.
      // Every role: the account's own Profile (from the account menu).
      { path: 'profile', element: <ProfilePage />, handle: { title: t('Profile') } },
      { path: 'notifications', element: <NotificationsPage />, handle: { title: t('Notifications'), roles: [...FEE_ROLES, 'SUPER_ADMIN'] } },

      // Fee Management (OWNER, MANAGER, ACCOUNTANT)
      { path: 'fees', element: <FeeOverviewPage />, handle: { title: t('Fee Management'), roles: FEE_ROLES } },
      { path: 'fees/structures', element: <FeeStructuresPage />, handle: { title: t('Fee Structures'), roles: FEE_ROLES } },
      { path: 'fees/students', element: <StudentFeesPage />, handle: { title: t('Student Fees'), roles: FEE_ROLES } },
      { path: 'fees/students/:studentId', element: <StudentFeeAccountPage />, handle: { title: t('Student Fees'), roles: FEE_ROLES } },
      { path: 'fees/invoices', element: <InvoicesPage />, handle: { title: t('Invoices'), roles: FEE_ROLES } },
      { path: 'fees/payments', element: <PaymentsPage />, handle: { title: t('Payments'), roles: FEE_ROLES } },
      { path: 'fees/discounts', element: <DiscountsPage />, handle: { title: t('Discounts & Scholarships'), roles: FEE_ROLES } },
      { path: 'fees/clearance', element: <FeeClearancePage />, handle: { title: t('Fee Clearance'), roles: FEE_ROLES } },
      { path: 'fees/clearance/:studentId', element: <StudentClearancePage />, handle: { title: t('Fee Clearance'), roles: FEE_ROLES } },
      { path: 'fees/cash-closing', element: <CashClosingPage />, handle: { title: t('Cash Closing'), roles: FEE_ROLES } },
      { path: 'fees/reports', element: <FeeReportsPage />, handle: { title: t('Fee Reports'), roles: FEE_ROLES } },
      { path: 'fees/settings', element: <FeeSettingsPage />, handle: { title: t('Fee Settings'), roles: FEE_ROLES } },

      { path: '*', element: <NotFoundPage />, handle: { title: t('Page not found') } },
    ],
  },
];

// Development-only design system preview. Vite removes this branch from production builds.
if (import.meta.env.DEV) {
  routes.push({
    path: '/design-system',
    // Shown while the lazily loaded preview downloads on first visit.
    HydrateFallback: () => null,
    lazy: async () => ({ Component: (await loadFresh(() => import('../dev/DesignSystemLayout.jsx'))).default }),
    children: [
      { index: true, lazy: async () => ({ Component: (await loadFresh(() => import('../dev/FoundationsPreview.jsx'))).default }) },
      {
        path: 'components',
        lazy: async () => ({ Component: (await loadFresh(() => import('../dev/ComponentsPreview.jsx'))).default }),
      },
      { path: 'layout', lazy: async () => ({ Component: (await loadFresh(() => import('../dev/LayoutPreview.jsx'))).default }) },
    ],
  });
}

const router = createBrowserRouter(routes);

export default function AppRouter() {
  return <RouterProvider router={router} />;
}
