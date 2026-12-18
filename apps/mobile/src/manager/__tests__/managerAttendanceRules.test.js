import { callLink, dayChips, deviceToday, familyMessage, markChanges, reportRange, restPresent, shiftDay, whatsappLink } from '../managerAttendanceRules';

test('days and report periods', () => {
  expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
  expect(deviceToday(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  expect(reportRange('today', '2026-12-11')).toEqual({ from: '2026-12-11', to: '2026-12-11' });
  expect(reportRange('yesterday', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' });
  expect(reportRange('this_month', '2026-12-11')).toEqual({ from: '2026-12-01', to: '2026-12-11' });
  expect(reportRange('last_month', '2027-01-04')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
});

test("a day's chips: taken sessions open, the Manager takes open ones, lessons only open", () => {
  const { halves, lessons } = dayChips({
    halves: [
      { half: 'before_break', status: 'complete', session: { id: 's1' } },
      { half: 'after_break', status: 'open', canTake: true, session: null },
      { half: 'whole_day', status: 'missing', canTake: false, session: null },
    ],
    lessons: [{ period: 2, subject: { name: 'Maths' }, status: 'open', canTake: true, session: null }],
  });
  expect(halves.map((h) => [h.label, h.action, h.badge.label])).toEqual([
    ['Before the break', 'open', 'Done'],
    ['After the break', 'take', 'To take'],
    ['Whole day', null, 'Missed'],
  ]);
  expect(lessons[0]).toMatchObject({ label: 'Period 2 · Maths', action: null });
});

test('marks to send: versions, the excuse reason, a correction reason; the rest present', () => {
  const students = [{ student: { id: 'a' }, status: null, version: 1 }, { student: { id: 'b' }, status: 'absent', version: 3 }];
  expect(restPresent(students, {})).toEqual({ a: 'present' });
  expect(markChanges(students, { a: 'present', b: 'excused' }, { b: ' Sick ' }, 'Late entry')).toEqual([
    { student: 'a', status: 'present', reason: 'Late entry', version: 1 },
    { student: 'b', status: 'excused', reason: 'Sick', version: 3 },
  ]);
});

test('the guardian message and links', () => {
  const student = { name: 'Hodan Ali', gender: 'female', guardianName: 'Maryan Cali', schoolName: 'City School' };
  const items = [{ date: '2026-12-01', effective: 'late', kind: 'half_day' }];
  expect(familyMessage({ student, items, show: '' })).toBe('ASC Maryan Cali, waxaan rajeyneynaa inaad fiican tahay. Gabadhaada Hodan Ali waxay soo daahday 1 jeer. Fadlan la soco haddii aadan ka war hayn. Mahadsanid, City School.');
  expect(familyMessage({ student, items, show: 'absent' })).toBeNull();
  expect(whatsappLink('+252 61 234', 'A B')).toBe('https://wa.me/25261234?text=A%20B');
  expect(callLink('+252 61-234')).toBe('tel:+25261234');
  expect(callLink('')).toBeNull();
});
