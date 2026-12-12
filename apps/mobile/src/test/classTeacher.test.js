/*
 * The teacher's classes, daily attendance and marks with a mocked API: the class teacher takes their
 * class's daily attendance (rest present, one absent, one late; a Manager's mark stays), the class
 * cards on the Classes tab (students, marks of one class), and the Marks tab grouped by examination
 * with the reason a paper cannot be marked. UI tests with mocked responses: they do not prove
 * integration with the real backend (backend/test/class-teacher-attendance.test.js does that).
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { resetDatabaseForTests } from '../db/database';
import { sheetGroups, sheetLockReason, submitBlockedReason } from '../exams/examRules';
import { dailyChanges, dailyCounts, halfAction, halfBadge, matching, restPresent, saveLabel } from '../lessons/classAttendanceRules';
import { localDate } from '../lib/format';
import { createServer, renderApp, storeSession, ZONE } from './harness';

beforeEach(() => {
  global.__secureStore.clear();
  resetDatabaseForTests();
  storeSession();
});

const today = () => localDate(new Date(), ZONE);
const SECTION = { id: 'sec-a', displayName: 'Grade 7A', branch: { id: 'b1', name: 'Main', code: 'M' } };
const pupil = (id, name, extra = {}) => ({ student: { id, number: `S-${id}`, name, gender: 'male' }, status: null, effective: 'pending', version: 0, lockedByManager: false, markedBy: null, markedByRole: null, excuse: null, ...extra });
const half = (extra = {}) => ({ half: 'whole_day', label: 'Whole day', start: '07:30', end: '12:30', state: 'open', status: 'open', canTake: true, session: null, ...extra });
const classDay = (halves = [half()], extra = {}) => ({ date: today(), items: [{ section: SECTION, students: 3, allowed: true, schoolDay: true, halves, ...extra }] });
const sessionBody = (students, extra = {}) => ({
  session: { id: 'cs1', kind: 'half_day', date: today(), half: 'whole_day', label: 'Whole day', start: '07:30', end: '12:30', state: 'open', complete: false },
  section: SECTION,
  students,
  counts: { present: 0, absent: 0, late: 0, excused: 0, notMarked: students.length, total: students.length },
  canMark: true,
  statuses: ['present', 'absent', 'late'],
  ...extra,
});
const teachingBody = () => ({
  date: today(),
  academicYear: { id: 'y1', name: '2026-2027' },
  items: [
    { id: 'a1', role: 'class', subject: null, section: { id: 'sec-a', displayName: 'Grade 7A', className: 'Grade 7' }, students: 3, branch: { id: 'b1', name: 'Main', code: 'M' }, academicYear: { id: 'y1', name: '2026-2027', status: 'current' }, startDate: '2026-09-01', endDate: null, state: 'active', weeklyLessons: null, inTimetable: null },
    { id: 'a2', role: 'subject', subject: { id: 'sub-1', name: 'Mathematics', code: '' }, section: { id: 'sec-a', displayName: 'Grade 7A', className: 'Grade 7' }, students: 3, branch: { id: 'b1', name: 'Main', code: 'M' }, academicYear: { id: 'y1', name: '2026-2027', status: 'current' }, startDate: '2026-09-01', endDate: null, state: 'active', weeklyLessons: 5, inTimetable: 5 },
  ],
});
const sheetItem = (extra = {}) => ({ paper: { id: 'p1', subject: { name: 'Mathematics' }, maxMarks: 50 }, section: { id: 'sec-a', name: 'Grade 7A' }, examination: { id: 'e1', name: 'Mid-Term' }, status: 'draft', deadline: '2026-12-20', opened: true, satOn: '2026-12-01', canEdit: true, entered: 1, students: 3, ...extra });

test('rules: changes, rest present, counts, actions, labels; paper groups and reasons', () => {
  const list = [pupil('s1', 'Amina'), pupil('s2', 'Bilan', { status: 'present', version: 2 }), pupil('s3', 'Cali', { status: 'absent', lockedByManager: true })];
  const draft = restPresent(list, {});
  expect(draft).toEqual({ s1: 'present' });
  expect(dailyChanges(list, { ...draft, s2: 'late', s3: 'present' })).toEqual([
    { student: 's1', status: 'present', version: 0 },
    { student: 's2', status: 'late', version: 2 },
  ]);
  expect(dailyCounts(list, { s2: 'late' })).toEqual({ present: 0, absent: 1, late: 1, excused: 0, open: 1 });
  expect(matching(list, 'bil').map((s) => s.student.id)).toEqual(['s2']);
  expect(halfAction(half())).toBe('take');
  expect(halfAction(half({ session: { complete: false } }))).toBe('continue');
  expect(halfAction(half({ canTake: false, session: { complete: true } }))).toBe('view');
  expect(halfAction(half({ canTake: false }))).toBeNull();
  expect(halfBadge({ status: 'missing' }).label).toBe('Missed');
  expect([saveLabel(0), saveLabel(1), saveLabel(4)]).toEqual(['Save attendance', 'Save 1 mark', 'Save 4 marks']);

  const items = [sheetItem(), sheetItem({ paper: { id: 'p2', subject: { name: 'Science' }, maxMarks: 20 }, section: { id: 'sec-b', name: 'Grade 8B' }, examination: { id: 'e2', name: 'Final' }, opened: false, satOn: '2026-12-15' })];
  expect(sheetGroups(items).map((g) => [g.title, g.data.length])).toEqual([['Mid-Term', 1], ['Final', 1]]);
  expect(sheetGroups(items, { sectionId: 'sec-b' }).map((g) => g.title)).toEqual(['Final']);
  expect(sheetGroups(items, { query: 'scie' }).map((g) => g.title)).toEqual(['Final']);
  expect(sheetLockReason(items[0])).toBeNull();
  expect(sheetLockReason(items[1])).toBe('Opens after the paper is sat on 2026-12-15.');
  expect(sheetLockReason(sheetItem({ canEdit: false }))).toBe('The deadline has passed. Your Manager enters these marks now.');
  const sheet = { actions: { edit: true, submit: false }, stats: { entered: 1, students: 3 } };
  expect(submitBlockedReason({ sheet, unsaved: 1, waitingDrafts: 0, online: true, saved: false })).toBe('Save your marks first.');
  expect(submitBlockedReason({ sheet, unsaved: 0, waitingDrafts: 0, online: true, saved: false })).toBe('Enter marks (or Absent) for every student first.');
});

test('the class teacher takes the daily attendance: rest present, one absent, one late; a Manager’s mark stays', async () => {
  let sent = null;
  const students = [pupil('s1', 'Amina Ali'), pupil('s2', 'Bilan Omar'), pupil('s3', 'Cali Nur'), pupil('s4', 'Deeqa Farah', { status: 'absent', effective: 'absent', lockedByManager: true, markedBy: 'The Manager', markedByRole: 'manager' })];
  const server = createServer({
    'GET /api/teacher/lessons': () => [200, { date: today(), serverTime: new Date().toISOString(), teacher: { id: 'staff-1', name: 'Ayaan' }, lessons: [] }],
    'GET /api/teacher/class-attendance': () => [200, classDay()],
    'POST /api/teacher/class-attendance/sessions': ({ body }) => {
      expect(body).toEqual({ section: 'sec-a', date: today(), half: 'whole_day' });
      return [201, { created: true, ...sessionBody(students) }];
    },
    'PUT /api/teacher/class-attendance/sessions/cs1/marks': ({ body }) => {
      sent = body;
      const marked = students.map((s) => {
        const m = body.marks.find((x) => x.student === s.student.id);
        return m ? { ...s, status: m.status, effective: m.status, version: 1 } : s;
      });
      return [200, sessionBody(marked)];
    },
  });
  await renderApp(server);
  await fireEvent.press(await screen.findByText('Attendance'));
  expect(await screen.findByText('My class · daily attendance')).toBeOnTheScreen();
  await fireEvent.press(await screen.findByTestId('daily-sec-a-whole_day'));
  expect(await screen.findByText('Amina Ali')).toBeOnTheScreen();
  expect(screen.getByText(/Set by The Manager/)).toBeOnTheScreen();
  expect(screen.queryByTestId('present-s4')).toBeNull();
  await fireEvent.press(screen.getByTestId('rest-present'));
  await fireEvent.press(screen.getByTestId('absent-s2'));
  await fireEvent.press(screen.getByTestId('late-s3'));
  await fireEvent.press(screen.getByText('Save 3 marks'));
  expect(await screen.findByText('Attendance saved.')).toBeOnTheScreen();
  expect(sent.marks).toEqual([
    { student: 's1', status: 'present', version: 0 },
    { student: 's2', status: 'absent', version: 0 },
    { student: 's3', status: 'late', version: 0 },
  ]);
});

test('the school keeps daily attendance with the Manager: said on the card, nothing to take', async () => {
  const server = createServer({
    'GET /api/teacher/lessons': () => [200, { date: today(), serverTime: new Date().toISOString(), teacher: { id: 'staff-1', name: 'Ayaan' }, lessons: [] }],
    'GET /api/teacher/class-attendance': () => [200, classDay([half({ canTake: false })], { allowed: false })],
  });
  await renderApp(server);
  await fireEvent.press(await screen.findByText('Attendance'));
  expect(await screen.findByText('Your Manager takes this class’s daily attendance.')).toBeOnTheScreen();
  expect(screen.queryByTestId('daily-sec-a-whole_day')).toBeNull();
});

test('a class card: students, today’s daily attendance, and the marks of that class', async () => {
  const server = createServer({
    'GET /api/teacher/lessons': () => [200, { date: today(), serverTime: new Date().toISOString(), teacher: { id: 'staff-1', name: 'Ayaan' }, lessons: [] }],
    'GET /api/teacher/teaching': () => [200, teachingBody()],
    'GET /api/teacher/class-attendance': () => [200, classDay()],
    'GET /api/teacher/sections/sec-a/students': () => [200, { section: { id: 'sec-a', displayName: 'Grade 7A' }, branch: SECTION.branch, students: [{ id: 's1', number: 'S-1', name: 'Amina Ali', gender: 'female' }, { id: 's2', number: 'S-2', name: 'Bilan Omar', gender: 'male' }] }],
    'GET /api/teacher/exams/marks': () => [200, { date: today(), items: [sheetItem(), sheetItem({ paper: { id: 'p2', subject: { name: 'Science' }, maxMarks: 20 }, section: { id: 'sec-b', name: 'Grade 8B' }, examination: { id: 'e2', name: 'Final' }, opened: false, satOn: '2026-12-15' })] }],
  });
  await renderApp(server);
  await fireEvent.press(await screen.findByText('Classes'));
  expect(await screen.findByTestId('class-sec-a')).toBeOnTheScreen();
  expect(screen.getByText('Class teacher')).toBeOnTheScreen();
  expect(screen.getByText('5 lessons a week · 5 in your timetable')).toBeOnTheScreen();
  expect(await screen.findByText('Daily attendance today')).toBeOnTheScreen();
  expect(screen.getByText('Take attendance')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('class-students-sec-a'));
  expect(await screen.findByText('Amina Ali')).toBeOnTheScreen();
  expect(screen.getByText('2 students · 1 boy · 1 girl')).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText('Back'));

  await fireEvent.press(await screen.findByTestId('class-marks-sec-a'));
  expect(await screen.findByText('Only Grade 7A')).toBeOnTheScreen();
  expect(screen.getByText('Mid-Term')).toBeOnTheScreen();
  expect(screen.queryByText('Final')).toBeNull();
  await fireEvent.press(screen.getByTestId('clear-class'));
  await waitFor(() => expect(screen.getByText('Final')).toBeOnTheScreen());
  expect(screen.getByText('Opens after the paper is sat on 2026-12-15.')).toBeOnTheScreen();
});
