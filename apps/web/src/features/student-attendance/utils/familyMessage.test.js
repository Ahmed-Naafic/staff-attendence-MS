import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { familyMessage, whatsappLink } from './familyMessage.js';

const boy = { name: 'Ayaan Ali', gender: 'male', guardianName: 'Maryan Cali' };
const girl = { name: 'Hodan Ali', gender: 'female', guardianName: 'Maryan Cali' };
const mark = (date, effective, extra = {}) => ({ date, effective, kind: 'half_day', night: false, ...extra });
const items = [
  mark('2026-12-01', 'absent'),
  mark('2026-12-01', 'absent'), // the same day's second session: still one day
  mark('2026-12-02', 'absent'),
  mark('2026-12-03', 'late'),
  mark('2026-12-04', 'excused'), // excused: never in the message
  mark('2026-12-05', 'present'),
];

describe('message to the guardian', () => {
  test('absences only: days without an excuse, the same day once', () => {
    assert.equal(
      familyMessage({ student: boy, items, show: 'absent' }),
      'ASC Maryan Cali, waxaan rajeyneynaa inaad fiican tahay. Wiilkaaga Ayaan Ali wuxuu maqnaa 2 maalmood, wax cudurdaar ahna ma haysto. Fadlan la soco haddii aadan ka war hayn.',
    );
  });

  test('late arrivals only, for a girl', () => {
    assert.equal(familyMessage({ student: girl, items, show: 'late' }), 'ASC Maryan Cali, waxaan rajeyneynaa inaad fiican tahay. Gabadhaada Hodan Ali waxay soo daahday 1 jeer. Fadlan la soco haddii aadan ka war hayn.');
  });

  test('both (all sessions shown): absences and late arrivals in one message', () => {
    assert.equal(
      familyMessage({ student: boy, items, show: '' }),
      'ASC Maryan Cali, waxaan rajeyneynaa inaad fiican tahay. Wiilkaaga Ayaan Ali wuxuu maqnaa 2 maalmood, wuxuuna soo daahay 1 jeer, wax cudurdaar ahna ma haysto. Fadlan la soco haddii aadan ka war hayn.',
    );
  });

  test('night sessions count as habeen; one day or night is singular', () => {
    const night = [mark('2026-12-01', 'absent', { night: true }), mark('2026-12-02', 'absent', { night: true }), mark('2026-12-03', 'absent')];
    assert.match(familyMessage({ student: girl, items: night, show: 'absent' }), /waxay maqnayd 1 maalin iyo 2 habeen,/);
  });

  test('nothing to tell: no message; lessons count only without daily attendance', () => {
    assert.equal(familyMessage({ student: boy, items: [mark('2026-12-01', 'present')], show: '' }), null);
    assert.equal(familyMessage({ student: boy, items: [mark('2026-12-01', 'absent')], show: 'late' }), null);
    const lessons = [mark('2026-12-01', 'absent', { kind: 'lesson' }), mark('2026-12-01', 'present')];
    assert.equal(familyMessage({ student: boy, items: lessons, show: 'absent' }), null, 'the daily attendance says present');
    assert.match(familyMessage({ student: boy, items: [mark('2026-12-01', 'absent', { kind: 'lesson' })], show: 'absent' }), /maqnaa 1 maalin/);
  });

  test('signed with the school name when the history has it', () => {
    const msg = familyMessage({ student: { ...boy, schoolName: 'City School' }, items, show: 'late' });
    assert.ok(msg.endsWith('Fadlan la soco haddii aadan ka war hayn. Mahadsanid, City School.'), msg);
    assert.ok(!familyMessage({ student: { ...boy, schoolName: '  ' }, items, show: 'late' }).includes('Mahadsanid'));
  });

  test('the WhatsApp link: digits only, the message encoded', () => {
    assert.equal(whatsappLink('+252 61 234-5678', 'ASC Maryan'), 'https://wa.me/252612345678?text=ASC%20Maryan');
    assert.equal(whatsappLink('+252 61 2345678', null), 'https://wa.me/252612345678');
    assert.equal(whatsappLink('', 'x'), null);
  });
});
