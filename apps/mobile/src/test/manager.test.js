/*
 * The Manager workspace with a mocked API: the branch dashboard, staff attendance review, and a
 * student attendance correction (an excuse needs a reason; the server records it).
 */
import { fireEvent, screen } from '@testing-library/react-native';
import { resetDatabaseForTests } from '../db/database';
import { createServer, renderApp, storeSession } from './harness';

const MANAGER = { id: 'mgr-1', name: 'Faadumo Nur', role: 'MANAGER', mustChangePassword: false, theme: 'light' };
const routes = (extra = {}) => ({
  'GET /api/auth/session': () => [200, { user: MANAGER }],
  'GET /api/manager/branch': () => [200, { branch: { id: 'b1', code: 'B1', name: 'Main Campus' }, school: { id: 's1', name: 'City School' } }],
  'GET /api/manager/dashboard': () => [200, { kpis: { students: { value: 320 }, staff: { value: 24 }, classes: { value: 8 }, sections: { value: 12 }, fees: null }, attendanceToday: { sections: 12, sectionsTaken: 9, sessionsMissing: 3 }, alerts: [{ key: 'missing', tone: 'warning', title: 'Attendance not taken', count: 3 }] }],
  'GET /api/manager/attendance/records': () => [200, { items: [{ id: 'r1', staff: { id: 'st', name: 'Ayaan Ahmed' }, shift: { name: 'Main' }, status: 'LATE', checkIn: { time: '07:58' }, checkOut: null }] }],
  'GET /api/manager/student-attendance/day': () => [200, { date: '2026-11-27', totals: { sessions: 1, taken: 1 }, items: [{ section: { id: 'sec', displayName: 'Grade 7A' }, schoolDay: true, halves: [{ half: 'whole', session: { id: 'ses-1' } }], lessons: [] }] }],
  'GET /api/manager/student-attendance/sessions/ses-1': () => [200, { students: [{ student: { id: 'a', name: 'Amina Hassan' }, status: 'absent', version: 2 }] }],
  ...extra,
});

beforeEach(() => {
  global.__secureStore.clear();
  resetDatabaseForTests();
  storeSession(MANAGER);
});

test('a Manager gets the branch dashboard and reviews staff attendance', async () => {
  const server = createServer(routes());
  await renderApp(server);
  expect(await screen.findByText('9/12')).toBeOnTheScreen();
  expect(screen.getByText('Attendance not taken (3)')).toBeOnTheScreen();
  expect(server.count('GET /api/attendance/today')).toBe(0);
  await fireEvent.press(screen.getByTestId('action-staff-att'));
  expect(await screen.findByText('Ayaan Ahmed')).toBeOnTheScreen();
  expect(screen.getByText('Late')).toBeOnTheScreen();
});

test('a Manager corrects a student mark; an excuse needs a reason', async () => {
  let sent = null;
  const server = createServer(
    routes({
      'PUT /api/manager/student-attendance/sessions/ses-1/marks': ({ body }) => {
        sent = body;
        return [200, { session: { id: 'ses-1' } }];
      },
    }),
  );
  await renderApp(server);
  await fireEvent.press(await screen.findByTestId('action-student-att'));
  await fireEvent.press(await screen.findByText('Day'));
  await fireEvent.press(await screen.findByTestId('mark-a-excused'));
  expect(screen.getByTestId('save-session-marks')).toBeDisabled();
  await fireEvent.changeText(screen.getByTestId('reason-a'), 'Hospital visit');
  await fireEvent.press(screen.getByTestId('save-session-marks'));
  expect(await screen.findByText(/The server recorded the changes/)).toBeOnTheScreen();
  expect(sent).toEqual({ marks: [{ student: 'a', status: 'excused', reason: 'Hospital visit', version: 2 }] });
});

test('a Manager sees possible duplicates and deletes the registration made twice (with a reason)', async () => {
  const twins = [
    { id: 'st1', studentNumber: 'C0012', name: 'Amina Ali Hassan', section: 'Grade 7A', dateOfBirth: '2014-01-01', gender: 'FEMALE', guardianPhone: '+252611111111', registeredAt: '2026-09-01T08:00:00.000Z', branch: { id: 'b1', name: 'Main Campus' } },
    { id: 'st2', studentNumber: 'C0040', name: 'Amina Ali Hassan', section: 'Grade 7B', dateOfBirth: '2015-02-02', gender: 'FEMALE', guardianPhone: '+252611111111', registeredAt: '2026-11-30T08:00:00.000Z', branch: { id: 'b1', name: 'Main Campus' } },
  ];
  let deleted = null;
  const server = createServer(
    routes({
      'GET /api/manager/students': () => [200, { items: [], total: 0 }],
      'GET /api/manager/students/duplicates': () => [200, { academicYear: { id: 'y', name: '2026/2027' }, groups: deleted ? [] : [{ class: { id: 'c7', name: 'Grade 7' }, name: 'Amina Ali Hassan', students: twins }] }],
      'GET /api/manager/students/st2': () => [200, { student: { id: 'st2', fullName: 'Amina Ali Hassan', studentNumber: 'C0040', status: 'enrolled' } }],
      'POST /api/manager/students/st2/delete': ({ body }) => {
        deleted = body;
        return [200, { id: 'st2' }];
      },
    }),
  );
  await renderApp(server);
  await fireEvent.press((await screen.findAllByText('Students')).at(-1));
  await fireEvent.press(await screen.findByTestId('manager-duplicates-link'));
  expect(await screen.findByText('2 in Grade 7')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('duplicate-C0040'));
  await fireEvent.press(await screen.findByTestId('delete-registration'));
  await fireEvent.press(screen.getByTestId('confirm-delete'));
  expect(await screen.findByText('Give a reason (at least 3 characters).')).toBeOnTheScreen();
  expect(deleted).toBeNull();
  await fireEvent.changeText(screen.getByTestId('delete-reason'), 'Registered twice by mistake');
  await fireEvent.press(screen.getByTestId('confirm-delete'));
  expect(await screen.findByText('No possible duplicates')).toBeOnTheScreen();
  expect(deleted).toEqual({ reason: 'Registered twice by mistake' });
});

test('possible duplicates → keep one: a warning with what goes, a reason, then the others are removed', async () => {
  const records = (extra) => ({ attendance: 0, examinations: 0, unpaidFees: 0, payments: 0, promotion: 0, ...extra });
  const twins = [
    { id: 'k1', studentNumber: 'C0012', name: 'Amina Ali', section: 'Grade 7A', dateOfBirth: '2014-01-01', guardianPhone: null, registeredAt: '2026-09-01T08:00:00.000Z', records: records({ attendance: 40 }) },
    { id: 'k2', studentNumber: 'C0040', name: 'Amina Ali', section: 'Grade 7B', dateOfBirth: '2015-02-02', guardianPhone: null, registeredAt: '2026-11-30T08:00:00.000Z', records: records({ unpaidFees: 2 }) },
  ];
  let sent = null;
  const server = createServer(
    routes({
      'GET /api/manager/students': () => [200, { items: [], total: 0 }],
      'GET /api/manager/students/duplicates': () => [200, { academicYear: { id: 'y', name: '2026/2027' }, groups: sent ? [] : [{ class: { id: 'c7', name: 'Grade 7' }, name: 'Amina Ali', students: twins }] }],
      'POST /api/manager/students/k1/keep-duplicate': ({ body }) => {
        sent = body;
        return [200, { kept: { id: 'k1', studentNumber: 'C0012' }, removed: ['C0040'] }];
      },
    }),
  );
  await renderApp(server);
  await fireEvent.press((await screen.findAllByText('Students')).at(-1));
  await fireEvent.press(await screen.findByTestId('manager-duplicates-link'));
  await fireEvent.press(await screen.findByTestId('keep-C0012'));
  expect(await screen.findByText('This cannot be undone')).toBeOnTheScreen();
  expect(screen.getByText(/2 unpaid fees/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('confirm-keep'));
  expect(await screen.findByText('Give a reason (at least 3 characters).')).toBeOnTheScreen();
  expect(sent).toBeNull();
  await fireEvent.changeText(screen.getByTestId('keep-reason'), 'Registered twice by mistake');
  await fireEvent.press(screen.getByTestId('confirm-keep'));
  expect(await screen.findByText('Kept C0012; removed C0040.')).toBeOnTheScreen();
  expect(sent).toEqual({ remove: ['k2'], reason: 'Registered twice by mistake', confirm: 'REMOVE', merge: false });
});

test('possible duplicates → keep one is refused on the phone when the other copy has payments', async () => {
  const records = (extra) => ({ attendance: 0, examinations: 0, unpaidFees: 0, payments: 0, promotion: 0, ...extra });
  const twins = [
    { id: 'k1', studentNumber: 'C0012', name: 'Amina Ali', section: 'Grade 7A', dateOfBirth: '2014-01-01', guardianPhone: null, registeredAt: '2026-09-01T08:00:00.000Z', records: records() },
    { id: 'k2', studentNumber: 'C0040', name: 'Amina Ali', section: 'Grade 7B', dateOfBirth: '2015-02-02', guardianPhone: null, registeredAt: '2026-11-30T08:00:00.000Z', records: records({ payments: 1 }) },
  ];
  const server = createServer(
    routes({
      'GET /api/manager/students': () => [200, { items: [], total: 0 }],
      'GET /api/manager/students/duplicates': () => [200, { academicYear: { id: 'y', name: '2026/2027' }, groups: [{ class: { id: 'c7', name: 'Grade 7' }, name: 'Amina Ali', students: twins }] }],
    }),
  );
  await renderApp(server);
  await fireEvent.press((await screen.findAllByText('Students')).at(-1));
  await fireEvent.press(await screen.findByTestId('manager-duplicates-link'));
  await fireEvent.press(await screen.findByTestId('keep-C0012'));
  expect(await screen.findByText('This cannot be removed')).toBeOnTheScreen();
  expect(screen.queryByTestId('confirm-keep')).toBeNull();
  expect(server.count('POST /api/manager/students/k1/keep-duplicate')).toBe(0);
});

test('possible duplicates → the same child (same parent phone) with payments is merged into the kept one', async () => {
  const records = (extra) => ({ attendance: 0, examinations: 0, unpaidFees: 0, payments: 0, promotion: 0, ...extra });
  const twins = [
    { id: 'k1', studentNumber: 'C0012', name: 'Amina Ali', section: 'Grade 7A', dateOfBirth: '2014-01-01', guardianPhone: '+252 61 2345678', registeredAt: '2026-09-01T08:00:00.000Z', records: records() },
    { id: 'k2', studentNumber: 'C0040', name: 'Amina Ali', section: 'Grade 7B', dateOfBirth: '2014-01-01', guardianPhone: '0612345678', registeredAt: '2026-11-30T08:00:00.000Z', records: records({ payments: 2 }) },
  ];
  let sent = null;
  const server = createServer(
    routes({
      'GET /api/manager/students': () => [200, { items: [], total: 0 }],
      'GET /api/manager/students/duplicates': () => [200, { academicYear: { id: 'y', name: '2026/2027' }, groups: sent ? [] : [{ class: { id: 'c7', name: 'Grade 7' }, name: 'Amina Ali', students: twins }] }],
      'POST /api/manager/students/k1/keep-duplicate': ({ body }) => {
        sent = body;
        return [200, { kept: { id: 'k1', studentNumber: 'C0012' }, removed: ['C0040'], merged: true }];
      },
    }),
  );
  await renderApp(server);
  await fireEvent.press((await screen.findAllByText('Students')).at(-1));
  await fireEvent.press(await screen.findByTestId('manager-duplicates-link'));
  await fireEvent.press(await screen.findByTestId('keep-C0012'));
  expect(await screen.findByText('Merge: this cannot be undone')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByTestId('keep-reason'), 'Registered twice by mistake');
  await fireEvent.press(screen.getByTestId('confirm-keep'));
  expect(await screen.findByText('Merged C0040 into C0012.')).toBeOnTheScreen();
  expect(sent).toEqual({ remove: ['k2'], reason: 'Registered twice by mistake', confirm: 'REMOVE', merge: true });
});

test('a Manager adds a class from the Classes screen (the next order is suggested)', async () => {
  let sent = null;
  const server = createServer(
    routes({
      'GET /api/manager/sections': () => [200, { academicYear: { id: 'y', name: '2026/2027' }, items: [{ id: 'sec', displayName: 'Grade 7A', students: 30, status: 'active' }] }],
      'GET /api/manager/classes': () => [200, { items: [{ id: 'c7', name: 'Grade 7', sequence: 7 }] }],
      'POST /api/manager/classes': ({ body }) => {
        sent = body;
        return [201, { class: { id: 'c8', name: 'Grade 8', sequence: 8 } }];
      },
    }),
  );
  await renderApp(server);
  await fireEvent.press(await screen.findByText('More'));
  await fireEvent.press(await screen.findByText('Classes'));
  expect(await screen.findByText('Grade 7A')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('add-class'));
  await fireEvent.press(screen.getByTestId('save-class'));
  expect(await screen.findByText('Enter the class name.')).toBeOnTheScreen();
  expect(sent).toBeNull();
  await fireEvent.changeText(screen.getByTestId('class-name'), '  Grade 8 ');
  expect(screen.getByTestId('class-order').props.value).toBe('8');
  await fireEvent.press(screen.getByTestId('save-class'));
  expect(await screen.findByText('Grade 8 was added.')).toBeOnTheScreen();
  expect(sent).toEqual({ name: 'Grade 8', sequence: 8 });
});

test('a Manager registers a student with one Full name box (split into first, middle and last name)', async () => {
  let sent = null;
  let tries = 0;
  const server = createServer(
    routes({
      'GET /api/manager/students': () => [200, { items: [] }],
      'GET /api/manager/students/duplicates': () => [200, { groups: [] }],
      'POST /api/manager/students': ({ body }) => {
        sent = body;
        tries += 1;
        if (!body.confirmDuplicate) return [409, { error: 'A student with this name and date of birth is already registered (C0012).', code: 'POSSIBLE_DUPLICATE' }];
        return [201, { student: { id: 'new', studentNumber: 'C0050', fullName: 'Ayaan Mohamed Ali' } }];
      },
      'GET /api/manager/students/new': () => [200, { student: { id: 'new', studentNumber: 'C0050', fullName: 'Ayaan Mohamed Ali', status: 'PENDING_ENROLLMENT' } }],
    }),
  );
  await renderApp(server);
  await fireEvent.press((await screen.findAllByText('Students')).at(-1));
  await fireEvent.press(await screen.findByTestId('register-student'));
  await fireEvent.changeText(await screen.findByTestId('student-full-name'), 'Ayaan');
  await fireEvent.press(screen.getByTestId('save-student'));
  expect(await screen.findByText('Enter at least the first and last name.')).toBeOnTheScreen();
  expect(sent).toBeNull();
  await fireEvent.changeText(screen.getByTestId('student-full-name'), '  Ayaan  Mohamed Ali ');
  await fireEvent.press(screen.getByTestId('gender-MALE'));
  await fireEvent.changeText(screen.getByTestId('student-dob'), '2015-03-21');
  await fireEvent.changeText(screen.getByTestId('student-guardian'), 'Mohamed Ali');
  await fireEvent.changeText(screen.getByTestId('student-guardian-phone'), '0612345678');
  await fireEvent.press(screen.getByTestId('save-student'));
  expect(await screen.findByText('Possible duplicate')).toBeOnTheScreen();
  expect(sent).toEqual({ firstName: 'Ayaan', middleName: 'Mohamed', lastName: 'Ali', gender: 'MALE', dateOfBirth: '2015-03-21', guardianName: 'Mohamed Ali', guardianPhone: '0612345678', address: null });
  await fireEvent.press(screen.getByTestId('register-anyway'));
  expect(await screen.findByText('C0050')).toBeOnTheScreen();
  expect(sent.confirmDuplicate).toBe(true);
  expect(tries).toBe(2);
});
