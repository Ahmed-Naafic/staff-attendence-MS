/*
 * The WhatsApp message to a student's guardian about their attendance (Somali, as the school writes
 * to families), from the student's history in the report's dates and what the history shows:
 *   show 'absent' → the absences only; 'late' → the late arrivals only; anything else → both.
 * Absences count school days (or nights) without an excuse: an absent mark that an excuse covers is
 * "excused", not absent, so it is never in the message. A day with two absent sessions is one day.
 * Night sessions (`night`, from 17:00) count as habeen, the others as maalin. Late arrivals count
 * each late session (jeer). Daily attendance is used; lessons only when there is no daily attendance.
 * The message is signed with the student's school (`student.schoolName`), so the family knows who writes.
 * → the text, or null when there is nothing to tell (no absence or late arrival to report).
 */

const plural = (n, one, many) => (n === 1 ? one : many);

/** "2 maalmood iyo 1 habeen" from the absent days and nights. */
function absentSpan(days, nights) {
  const parts = [];
  if (days) parts.push(`${days} ${plural(days, 'maalin', 'maalmood')}`);
  if (nights) parts.push(`${nights} habeen`);
  return parts.join(' iyo ');
}

export function familyMessage({ student, items, show = '' }) {
  if (!student) return null;
  const daily = items.filter((i) => i.kind !== 'lesson');
  const list = daily.length ? daily : items;
  const absent = list.filter((i) => i.effective === 'absent');
  const late = list.filter((i) => i.effective === 'late');
  const nights = new Set(absent.filter((i) => i.night).map((i) => i.date)).size;
  const days = new Set(absent.filter((i) => !i.night).map((i) => i.date)).size;
  const wantAbsent = show !== 'late' && absent.length > 0;
  const wantLate = show !== 'absent' && late.length > 0;
  if (!wantAbsent && !wantLate) return null;

  const male = student.gender !== 'female';
  const child = `${male ? 'Wiilkaaga' : 'Gabadhaada'} ${student.name}`;
  const facts = [];
  if (wantAbsent) facts.push(`${male ? 'wuxuu maqnaa' : 'waxay maqnayd'} ${absentSpan(days, nights)}`);
  if (wantLate) facts.push(`${wantAbsent ? (male ? 'wuxuuna' : 'waxayna') : male ? 'wuxuu' : 'waxay'} ${male ? 'soo daahay' : 'soo daahday'} ${late.length} jeer`);
  const greeting = student.guardianName ? `ASC ${student.guardianName}, waxaan rajeyneynaa inaad fiican tahay.` : 'ASC, waxaan rajeyneynaa inaad fiican tahay.';
  const excuse = wantAbsent ? ', wax cudurdaar ahna ma haysto' : '';
  const school = String(student.schoolName ?? '').trim();
  const sign = school ? ` Mahadsanid, ${school}.` : '';
  return `${greeting} ${child} ${facts.join(', ')}${excuse}. Fadlan la soco haddii aadan ka war hayn.${sign}`;
}

/** The wa.me link for a phone (digits; a leading + is dropped) with the message, if any. */
export function whatsappLink(phone, text) {
  const digits = String(phone ?? '').replace(/[^\d]/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
