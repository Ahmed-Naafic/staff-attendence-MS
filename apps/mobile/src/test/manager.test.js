/*
 * The Manager workspace with a mocked API: the branch dashboard, staff attendance review, and a
 * student attendance correction (an excuse needs a reason; the server records it).
 */
import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { resetDatabaseForTests } from '../db/database';
import { createServer, renderApp, storeSession } from './harness';

const MANAGER = { id: 'mgr-1', name: 'Faadumo Nur', role: 'MANAGER', mustChangePassword: false, theme: 'light' };
const routes = (extra = {}) => ({
  'GET /api/auth/session': () => [200, { user: MANAGER }],
  'GET /api/manager/branch': () => [200, { branch: { id: 'b1', code: 'B1', name: 'Main Campus' }, school: { id: 's1', name: 'City School' } }],
  'GET /api/manager/dashboard': () => [200, { kpis: { students: { value: 320 }, staff: { value: 24 }, classes: { value: 8 }, sections: { value: 12 }, fees: null }, attendanceToday: { sections: 12, sectionsTaken: 9, sessionsMissing: 3 }, alerts: [{ key: 'missing', tone: 'warning', title: 'Attendance not taken', count: 3 }] }],
  'GET /api/manager/attendance/records': () => [200, { items: [{ id: 'r1', staff: { id: 'st', name: 'Ayaan Ahmed' }, shift: { name: 'Main' }, status: 'LATE', checkIn: { time: '07:58' }, checkOut: null }] }],
  'GET /api/manager/student-attendance/day': () => [200, { date: '2026-11-27', totals: { sessions: 1, taken: 1 }, items: [{ section: { id: 'sec', displayName: 'Grade 7A' }, schoolDay: true, halves: [{ half: 'whole_day', start: '07:30', end: '12:30', state: 'open', status: 'incomplete', canTake: true, session: { id: 'ses-1' } }], lessons: [] }] }],
  'GET /api/manager/student-attendance/sessions/ses-1': () => [200, { session: { id: 'ses-1', date: '2026-11-27', start: '07:30', end: '12:30', state: 'open' }, canMark: true, counts: { present: 0, absent: 1, late: 0, notMarked: 0 }, students: [{ student: { id: 'a', name: 'Amina Hassan', number: 'C0001' }, status: 'absent', effective: 'absent', version: 2 }] }],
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
  await fireEvent.press(await screen.findByTestId('chip-sec-h-whole_day'));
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

test('a Manager takes a daily session not taken yet, then marks the rest present', async () => {
  let opened = null;
  let sent = null;
  const server = createServer(
    routes({
      'GET /api/manager/student-attendance/day': () => [200, { date: '2026-11-27', today: '2026-11-27', totals: { sessions: 2, taken: 0, complete: 0, missing: 0 }, items: [{ section: { id: 'sec', displayName: 'Grade 7A' }, students: 2, schoolDay: true, halves: [{ half: 'before_break', state: 'open', status: 'open', canTake: true, session: null }, { half: 'after_break', state: 'upcoming', status: 'upcoming', canTake: false, session: null }], lessons: [{ period: 1, subject: { name: 'Maths' }, state: 'open', status: 'open', session: null }] }] }],
      'POST /api/manager/student-attendance/sessions': ({ body }) => {
        opened = body;
        return [201, { session: { id: 'ses-2' } }];
      },
      'GET /api/manager/student-attendance/sessions/ses-2': () => [200, { session: { id: 'ses-2', date: '2026-11-27', state: 'open' }, canMark: true, counts: { present: 0, absent: 0, late: 0, notMarked: 2 }, students: [{ student: { id: 'a', name: 'Amina Hassan' }, status: null, version: 1 }, { student: { id: 'b', name: 'Bashir Ali' }, status: null, version: 1 }] }],
      'PUT /api/manager/student-attendance/sessions/ses-2/marks': ({ body }) => {
        sent = body;
        return [200, {}];
      },
    }),
  );
  await renderApp(server);
  await fireEvent.press(await screen.findByTestId('action-student-att'));
  expect(await screen.findByText('Before the break')).toBeOnTheScreen();
  expect(screen.getByText('After the break')).toBeOnTheScreen();
  expect(screen.getByText('Period 1 · Maths')).toBeOnTheScreen();
  expect(screen.getByTestId('chip-sec-h-after_break')).toBeDisabled();
  expect(screen.getByTestId('chip-sec-l-1')).toBeDisabled();
  await fireEvent.press(screen.getByTestId('chip-sec-h-before_break'));
  expect(opened).toEqual({ section: 'sec', date: '2026-11-27', half: 'before_break' });
  await fireEvent.press(await screen.findByTestId('rest-present'));
  await fireEvent.press(screen.getByTestId('mark-b-absent'));
  await fireEvent.press(screen.getByTestId('save-session-marks'));
  expect(await screen.findByText(/The server recorded the changes/)).toBeOnTheScreen();
  expect(sent).toEqual({ marks: [{ student: 'a', status: 'present', version: 1 }, { student: 'b', status: 'absent', version: 1 }] });
});

test('the Attendance tab goes back a day and returns to today', async () => {
  const server = createServer(routes({ 'GET /api/manager/attendance/records': () => [200, { items: [], filters: { from: '2026-11-27', to: '2026-11-27' } }] }));
  await renderApp(server);
  await fireEvent.press(await screen.findByTestId('action-staff-att'));
  expect(await screen.findByText('2026-11-27')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('day-previous'));
  expect(await screen.findByText('2026-11-26')).toBeOnTheScreen();
  expect(server.calls.some((c) => c.url.includes('/attendance/records?') && c.url.includes('from=2026-11-26&to=2026-11-26'))).toBe(true);
  await fireEvent.press(screen.getByTestId('day-today'));
  expect(await screen.findByText('2026-11-27')).toBeOnTheScreen();
});

test('the attendance report lists absences; a student opens with a WhatsApp message to the guardian', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const server = createServer(
    routes({
      'GET /api/manager/student-attendance/reports': () => [200, { today: '2026-12-10', filters: { from: '2026-12-01', to: '2026-12-10' }, totals: { present: 40, absent: 3, late: 1, excused: 0, rate: 91 }, students: { items: [{ student: { id: 'st1', number: 'C0001', name: 'Ayaan Ali' }, sections: ['Grade 7A'], counts: { present: 8, absent: 2, late: 1, excused: 0 } }], total: 1 } }],
      'GET /api/manager/student-attendance/students/st1': () => [
        200,
        {
          student: { id: 'st1', name: 'Ayaan Ali', gender: 'male', guardianName: 'Maryan Cali', guardianPhone: '+252 61 2345678', schoolName: 'City School' },
          items: [
            { sessionId: 's1', date: '2026-12-02', kind: 'half_day', label: 'Whole day', effective: 'absent', night: false },
            { sessionId: 's2', date: '2026-12-03', kind: 'half_day', label: 'Whole day', effective: 'absent', night: false },
            { sessionId: 's3', date: '2026-12-04', kind: 'half_day', label: 'Whole day', effective: 'late', night: false },
          ],
        },
      ],
    }),
  );
  await renderApp(server);
  await fireEvent.press(await screen.findByTestId('action-report'));
  await fireEvent.press(await screen.findByTestId('report-period-this_month'));
  expect(await screen.findByText('Ayaan Ali')).toBeOnTheScreen();
  expect(screen.getByText('91%')).toBeOnTheScreen();
  expect(server.calls.some((c) => c.url.includes('/student-attendance/reports?') && c.url.includes('status=absent'))).toBe(true);
  await fireEvent.press(screen.getByTestId('report-student-st1'));
  const text = await screen.findByTestId('guardian-message');
  expect(text).toHaveTextContent('ASC Maryan Cali, waxaan rajeyneynaa inaad fiican tahay. Wiilkaaga Ayaan Ali wuxuu maqnaa 2 maalmood, wax cudurdaar ahna ma haysto. Fadlan la soco haddii aadan ka war hayn. Mahadsanid, City School.');
  expect(screen.queryByText('2026-12-04')).toBeNull();
  await fireEvent.press(screen.getByTestId('guardian-whatsapp'));
  expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/wa\.me\/252612345678\?text=ASC%20Maryan/));
  await fireEvent.press(screen.getByTestId('guardian-call'));
  expect(open).toHaveBeenCalledWith('tel:+252612345678');
  open.mockRestore();
});

test('a student opens with the whole record: profile, contacts, enrollments, attendance, exams and fees', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const student = {
    id: 'st1', studentNumber: 'C0001', firstName: 'Ayaan', lastName: 'Ali', fullName: 'Ayaan Ali', gender: 'male', dateOfBirth: '2014-03-02', phone: '', address: 'Hodan',
    guardianName: 'Maryan Cali', guardianPhone: '+252 61 2345678', guardianRelationship: 'Mother', emergencyContactName: 'Cali Nuur', emergencyContactPhone: '+252 61 7654321',
    status: 'enrolled', registeredAt: '2025-09-01T08:00:00.000Z', branch: { id: 'b1', name: 'Main Campus' },
    enrollments: [
      { id: 'e1', status: 'completed', entry: 'new', result: 'passed', academicYear: { id: 'y1', name: '2025/2026' }, section: { id: 's6', displayName: 'Grade 6A' }, decision: { decision: 'promote', status: 'done', toYear: '2026/2027' } },
      { id: 'e2', status: 'active', entry: 'promoted', result: null, academicYear: { id: 'y2', name: '2026/2027' }, section: { id: 's7', displayName: 'Grade 7A' }, decision: null },
    ],
  };
  const server = createServer(
    routes({
      'GET /api/manager/students': () => [200, { items: [{ ...student, enrollment: student.enrollments[1] }], total: 1 }],
      'GET /api/manager/students/duplicates': () => [200, { groups: [] }],
      'GET /api/manager/students/st1': () => [200, student],
      'GET /api/manager/student-attendance/students/st1': () => [200, { summary: { manager: { rate: 92 }, lessons: { rate: 88 } }, items: [{ sessionId: 'a', date: '2026-12-02', kind: 'half_day', effective: 'absent' }] }],
      'GET /api/manager/exams/students/st1/results': () => [200, { academicYear: { id: 'y2', name: '2026/2027' }, section: { id: 's7', name: 'Grade 7A' }, examinations: [{ id: 'x1', name: 'Midterm', type: 'Midterm', period: 'Term 1', startDate: '2026-11-01', endDate: '2026-11-05', state: 'completed', status: 'published', provisional: false, students: 30, result: { papers: [{ subject: { id: 'm', name: 'Mathematics' }, maxMarks: 100, marks: 81, grade: 'A', status: 'present' }], totalMarks: 81, totalMax: 100, percent: 81, grade: 'A', passed: true, rank: 4 } }] }],
      'GET /api/manager/fees/students/st1': () => [200, { currency: 'USD', academicYear: { name: '2026/2027' }, totals: { paid: 5000, balance: 2000, overdue: 0 }, allTotals: { balance: 2000 }, clearance: { status: 'PARTIALLY_CLEARED' } }],
    }),
  );
  await renderApp(server);
  await fireEvent.press((await screen.findAllByText('Students')).at(-1));
  await fireEvent.press(await screen.findByText('Ayaan Ali'));
  expect(await screen.findByText('Grade 7A · 2026/2027')).toBeOnTheScreen();
  expect(screen.getByText('Enrolled')).toBeOnTheScreen();
  expect(screen.getByText('Male')).toBeOnTheScreen();
  expect(screen.getByText('Maryan Cali · Mother')).toBeOnTheScreen();
  expect(screen.getByText('New enrollment · Passed · Promote → 2026/2027')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('emergency-call'));
  expect(open).toHaveBeenCalledWith('tel:+252617654321');
  await fireEvent.press(screen.getByTestId('guardian-whatsapp'));
  expect(open).toHaveBeenCalledWith('https://wa.me/252612345678');

  await fireEvent.press(screen.getByTestId('student-tab-attendance'));
  expect(await screen.findByText('92%')).toBeOnTheScreen();
  expect(screen.getByText('88%')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('student-tab-exams'));
  expect(await screen.findByText('Midterm')).toBeOnTheScreen();
  expect(screen.getByText('4 of 30')).toBeOnTheScreen();
  expect(screen.getByText('81 / 100 · A')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('student-tab-fees'));
  expect(await screen.findByText('Partially cleared')).toBeOnTheScreen();
  expect(server.calls.some((c) => c.url.includes('/exams/students/st1/results?academicYear=current'))).toBe(true);
  open.mockRestore();
});
