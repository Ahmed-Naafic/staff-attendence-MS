import { Banknote, FileText, Lock, Percent, Receipt, ShieldCheck, Wallet, Award, ChartColumnBig, ClipboardList, DoorOpen, Grid3x3, LayoutDashboard, NotebookPen, PenLine, SlidersHorizontal, Tags, ArrowRightLeft, CalendarCog, ListOrdered, Table2, LayoutGrid, Backpack, BellRing, BookOpen, Building2, CalendarClock, CalendarDays, CalendarRange, GraduationCap, ChartColumn, ClipboardCheck, Clock, FileCheck, FileChartColumn, UserCheck, House, Megaphone, Presentation, School, ScrollText, Settings, Smartphone, UserCog, UserRound, Users } from 'lucide-react';

import { t } from '../../i18n/index.js';
/*
 * Role-aware navigation. Each role gets its own identity and sidebar sections;
 * roles never share or mix navigation.
 *
 * SUPER_ADMIN (Phase 2), OWNER (Branch Management, Manager accounts) and MANAGER (their branch)
 * are defined. STAFF use the mobile app. New sections only need entries here (and routes).
 */

/** How the shell presents each role. `home` is where "/" redirects. */
export const roleProfiles = {
  SUPER_ADMIN: {
    label: t('Super Admin'),
    subtitle: t('Platform Administrator'),
    home: '/dashboard',
  },
  OWNER: {
    label: t('School Owner'),
    subtitle: t('School Administration'),
    home: '/dashboard',
  },
  MANAGER: {
    label: t('Manager'),
    subtitle: t('Branch Management'),
    home: '/dashboard',
  },
  ACCOUNTANT: {
    label: t('Accountant'),
    subtitle: t('Fee Management'),
    home: '/fees',
  },
};

/**
 * Fee Management under one menu (School Owner, Managers, Accountants), in the order of the work. Fee
 * Clearance sits with the others (examination eligibility). The pages explain when the school has not
 * had Fee Management switched on.
 */
const feeGroup = {
  id: 'fees',
  label: t('Fees'),
  icon: Wallet,
  children: [
    { to: '/fees', label: t('Overview'), icon: LayoutDashboard },
    { to: '/fees/structures', label: t('Fee Structures'), icon: Receipt },
    { to: '/fees/students', label: t('Student Fees'), icon: Users },
    { to: '/fees/invoices', label: t('Invoices'), icon: FileText },
    { to: '/fees/payments', label: t('Payments'), icon: Banknote },
    { to: '/fees/discounts', label: t('Discounts & Scholarships'), icon: Percent },
    { to: '/fees/clearance', label: t('Fee Clearance'), icon: ShieldCheck },
    { to: '/fees/cash-closing', label: t('Cash Closing'), icon: Lock },
    { to: '/fees/reports', label: t('Reports'), icon: ChartColumn },
    { to: '/fees/settings', label: t('Settings'), icon: SlidersHorizontal },
  ],
};

/**
 * The school's schedule under one menu (School Owner and Manager), each page on its own, in the order it is set up: the
 * year, its school days and holidays, the bell times, then the timetables (build and publish, view
 * and print, edit one class by hand). Staff work shifts are the Manager's separate Staff Schedule.
 */
const scheduleGroup = {
  id: 'school-schedule',
  label: t('School Schedule'),
  icon: Table2,
  children: [
    { to: '/academic-years', label: t('Academic Years'), icon: CalendarRange },
    { to: '/academic-calendar', label: t('Academic Calendar'), icon: CalendarDays },
    { to: '/bell-schedules', label: t('Bell Schedules'), icon: BellRing },
    { to: '/timetable-builder', label: t('Timetable Builder'), icon: CalendarCog },
    { to: '/timetable-views', label: t('Timetable Views'), icon: LayoutGrid },
    { to: '/timetables', label: t('Class Timetables'), icon: Clock },
  ],
};

/**
 * Everything about staff under one menu: the staff list, their work shifts (Staff Schedule,
 * Manager only: shifts are set per branch) and their attendance reports.
 */
const staffGroup = (role) => ({
  id: 'staff',
  label: t('Staff'),
  icon: Users,
  children: [
    { to: '/staff', label: t('Staff List'), icon: UserRound },
    ...(role === 'MANAGER' ? [{ to: '/schedule', label: t('Staff Schedule'), icon: CalendarClock }] : []),
    { to: '/attendance', label: t('Staff Attendance'), icon: ClipboardCheck },
    // Phones of the mobile app (at most three per person; revoke, lost or stolen with remote wipe).
    { to: '/staff-devices', label: t('Staff Devices'), icon: Smartphone },
  ],
});

/**
 * Everything about students under one menu (School Owner and Manager): the student list,
 * promotion to the next year, daily attendance, excuses and attendance reports.
 */
const studentGroup = {
  id: 'students',
  label: t('Students'),
  icon: Backpack,
  children: [
    { to: '/students', label: t('Student List'), icon: UserRound },
    { to: '/promotions', label: t('Promotion'), icon: ArrowRightLeft },
    { to: '/student-attendance', label: t('Student Attendance'), icon: UserCheck },
    { to: '/student-excuses', label: t('Student Excuses'), icon: FileCheck },
    { to: '/student-attendance/reports', label: t('Student Reports'), icon: FileChartColumn },
  ],
};

/**
 * Examinations under one menu (School Owner and Manager), in the order of the work: overview, the
 * examinations, their configuration and rooms, the timetable, marks, results, analytics, settings.
 * The pages explain when the school has not had Examinations switched on.
 */
const examGroup = {
  id: 'examinations',
  label: t('Examinations'),
  icon: NotebookPen,
  children: [
    { to: '/examinations', label: t('Overview'), icon: LayoutDashboard },
    { to: '/examinations/list', label: t('Examinations'), icon: ClipboardList },
    { to: '/examinations/setup', label: t('Types & Periods'), icon: Tags },
    { to: '/examinations/rooms', label: t('Rooms'), icon: DoorOpen },
    { to: '/examinations/timetable', label: t('Timetable & Allocation'), icon: Grid3x3 },
    { to: '/examinations/marks', label: t('Marks Entry'), icon: PenLine },
    { to: '/examinations/results', label: t('Results & Report Cards'), icon: Award },
    { to: '/examinations/analytics', label: t('Analytics'), icon: ChartColumnBig },
    { to: '/examinations/settings', label: t('Settings'), icon: SlidersHorizontal },
  ],
};

/**
 * Sidebar sections per role: [{ label?, items: [item] }], an item being a link { to, label, icon }
 * or a group { id, label, icon, children: [link] } shown as a menu that opens and closes.
 */
export const navigationByRole = {
  // Platform scope only. Branches, Managers, Staff and Daily Attendance belong to
  // the Owner / Manager scopes and must not appear here.
  SUPER_ADMIN: [
    {
      items: [
        { to: '/dashboard', label: t('Dashboard'), icon: House },
        { to: '/schools', label: t('Schools'), icon: School },
        { to: '/school-owners', label: t('School Owners'), icon: Users },
      ],
    },
    {
      items: [
        { to: '/platform-reports', label: t('Platform Reports'), icon: ChartColumn },
        { to: '/announcements', label: t('Announcements'), icon: Megaphone },
        { to: '/audit-logs', label: t('Audit Logs'), icon: ScrollText },
        { to: '/platform-settings', label: t('Platform Settings'), icon: Settings },
      ],
    },
  ],
  // School scope: their own school only. Attendance: read-only reports for every branch of the school.
  OWNER: [
    {
      items: [
        // School-wide overview (every branch, or one): figures, trends, alerts and shortcuts.
        { to: '/dashboard', label: t('Dashboard'), icon: House },
        { to: '/branches', label: t('Branches'), icon: Building2 },
        { to: '/managers', label: t('Managers'), icon: UserCog },
        staffGroup('OWNER'),
        scheduleGroup,
        // Every page needed to build a timetable, as steps in tabs (its own menu item).
        { to: '/timetable', label: t('Timetable'), icon: ListOrdered },
        { to: '/classes', label: t('Classes'), icon: GraduationCap },
        { to: '/subjects', label: t('Subjects'), icon: BookOpen },
        { to: '/teaching', label: t('Teaching'), icon: Presentation },
        studentGroup,
        examGroup,
        feeGroup,
      ],
    },
  ],
  // Branch scope: their own branch only. Attendance: read-only reports for that branch.
  MANAGER: [
    {
      items: [
        // The branch's overview and the day's operations.
        { to: '/dashboard', label: t('Dashboard'), icon: House },
        { to: '/my-branch', label: t('My Branch'), icon: Building2 },
        staffGroup('MANAGER'),
        scheduleGroup,
        // Every page needed to build a timetable, as steps in tabs (its own menu item).
        { to: '/timetable', label: t('Timetable'), icon: ListOrdered },
        { to: '/classes', label: t('Classes'), icon: GraduationCap },
        { to: '/subjects', label: t('Subjects'), icon: BookOpen },
        { to: '/teaching', label: t('Teaching'), icon: Presentation },
        studentGroup,
        examGroup,
        feeGroup,
      ],
    },
  ],
  // Branch scope, Fee Management only (payments, receipts, invoices, cash closing, reports).
  // Fee Management is the Accountant's whole workspace: its pages directly, not inside a group. What
  // each page lets them do is decided by the API (permissions in /fees/status; every change re-checked).
  ACCOUNTANT: [{ label: t('Fee Management'), items: feeGroup.children }],
};

export function getNavigationForRole(role) {
  return navigationByRole[role] ?? [];
}

export function getRoleProfile(role) {
  return roleProfiles[role] ?? null;
}
