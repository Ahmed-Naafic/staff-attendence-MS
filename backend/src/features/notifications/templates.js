import { DEFAULT_LANGUAGE } from './notificationTypes.js';
import { AR, EN, PUSH_I18N } from './templates.i18n.js';

/*
 * Notification texts: Somali here, English and Arabic in templates.i18n.js (docs/i18n.md). A
 * notification is rendered in its reader's language (their account language; Somali, the original
 * default, when they have none). A notification stores its type,
 * its language and template values (params); the title and body are rendered here when it is read,
 * so a wording fix applies to history and nothing beyond the params can leak into a text.
 *
 * Adding a language later means adding a table below with every type; render() never falls back to
 * another language (a missing template is an error, not English text). Texts use the approved
 * Somali attendance labels (Xadirey, Daahay) and a "label: value" style for facts.
 */

const SO_DAYS = { MON: 'Isniin', TUE: 'Talaado', WED: 'Arbaco', THU: 'Khamiis', FRI: 'Jimce', SAT: 'Sabti', SUN: 'Axad' };
const soDays = (days = []) => days.map((d) => SO_DAYS[d] ?? d).join(', ');
const shiftLine = (s) => `${s.name} (${soDays(s.days)}) ${s.start}–${s.end}`;
const zone = (tz) => (tz ? ` (${tz})` : '');
const branchLabel = (b) => (b ? `${b.name}${b.code ? ` (${b.code})` : ''}` : '');

/** Daily digest lines (counts only, D19; no absence, D20). */
function digestLines(day, previous) {
  const lines = [
    `Imaansho: ${day.checkIns} · Xadirey: ${day.present} · Daahay: ${day.late}`,
    `Shaqaalaha yimid: ${day.staff}`,
    `Bixitaan la diiwaangeliyay: ${day.checkedOut} · Weli lama bixin: ${day.open} · Bixitaan looma baahna: ${day.notRequired}`,
  ];
  if (previous) {
    lines.push(`${previous.date} (tirada kama dambaysta ah): Imaansho ${previous.checkIns} · Daahay ${previous.late} · Bixitaan la'aan ${previous.missing}`);
  }
  lines.push('Maqnaanshaha lama xisaabin.');
  return lines;
}

const transferShiftLines = (shifts) => (shifts?.length ? ['Wareegyadaada laanta cusub:', ...shifts.map(shiftLine)] : ['Wareeg shaqo weli laguuma qoondeyn laanta cusub.']);

const SO = {
  STAFF_TRANSFERRED: (p) => ({
    title: 'Waxaa laguu wareejiyay laan kale',
    body: [
      `Laga bilaabo ${p.effectiveFrom}, laantaadu waa ${branchLabel(p.toBranch)}. Laantii hore: ${branchLabel(p.fromBranch)}.`,
      ...transferShiftLines(p.shifts),
      'Imaanshahaagii hore wuxuu ku jiraa laantii hore; waxba lagama beddelin.',
    ].join('\n'),
  }),
  STAFF_TRANSFER_IN: (p) => ({
    title: 'Shaqaale cusub ayaa laantaada ku soo biiraya',
    body: [`Shaqaale: ${p.staffName} (${p.staffCode})`, `Laga bilaabo: ${p.effectiveFrom}`, `Laanta: ${branchLabel(p.toBranch)}`].join('\n'),
  }),
  STAFF_TRANSFER_CANCELLED: (p) => ({
    title: 'Wareejinta waa la baajiyay',
    body:
      p.audience === 'staff'
        ? `Wareejintii laanta ${branchLabel(p.toBranch)} ee ${p.effectiveFrom} waa la baajiyay. Waxaad sii joogaysaa laantaada hadda.`
        : `Wareejintii ${p.staffName} (${p.staffCode}) ee laantaada, ${p.effectiveFrom}, waa la baajiyay.`,
  }),
  LATE_CHECK_IN: (p) => ({
    title: 'Imaansho daahay',
    body: [
      `Shaqaale: ${p.staffName} (${p.staffCode})`,
      `Wareegga shaqada: ${p.shiftName}, bilowga ${p.shiftStart}`,
      `Imaanshaha: ${p.date} ${p.time}${zone(p.timeZone)}`,
      'Xaaladda: Daahay',
    ].join('\n'),
  }),
  MISSING_CHECK_OUT: (p) => ({
    title: 'Bixitaan lama diiwaangelin',
    body: [
      `Taariikhda: ${p.date}`,
      `Wareegga shaqada: ${p.shiftName} (${p.shiftStart}–${p.shiftEnd})`,
      `Imaanshaha: ${p.checkInTime}${zone(p.timeZone)}`,
      'Bixitaan lama helin 24 saac kadib dhammaadka maalinta shaqada. Waqti dhammaad lama qiyaasin, saacadaha shaqadana lama xisaabin.',
    ].join('\n'),
  }),
  ASSIGNMENT_CHANGED: (p) => ({
    title: 'Wareegyadaada shaqada waa la beddelay',
    body: [`Laga bilaabo ${p.effectiveFrom}:`, ...(p.shifts?.length ? p.shifts.map(shiftLine) : ['Wareeg shaqo laguuma qoondeyn.'])].join('\n'),
  }),
  ASSIGNMENT_CANCELLED: (p) => ({
    title: 'Isbeddelka wareegyadaada waa la baajiyay',
    body: `Isbeddelkii loo qorsheeyay ${p.effectiveFrom} waa la baajiyay. Wareegyadaada hadda jira ayaa sii socda.`,
  }),
  SCHEDULE_CHANGED: (p) => ({
    title: 'Jadwalka laanta waa isbeddelay',
    body: [
      `Laga bilaabo ${p.effectiveFrom}, jadwalka laanta ${p.branchName} wuxuu beddelayaa wareegyadaada:`,
      ...(p.shifts ?? []).map((s) => (s.removed ? `${s.name}: jadwalka kama jiro` : shiftLine(s))),
      ...(p.checkOutChanged ? [p.checkOutEnabled ? 'Bixitaanka waa la diiwaangelin doonaa.' : 'Bixitaan looma baahna.'] : []),
    ].join('\n'),
  }),
  SCHEDULE_CHANGE_CANCELLED: (p) => ({
    title: 'Isbeddelka jadwalka waa la baajiyay',
    body: `Isbeddelkii jadwalka laanta ${p.branchName} ee ${p.effectiveFrom} waa la baajiyay. Wareegyadaada hadda jira ayaa sii socda.`,
  }),
  BRANCH_NO_SCHEDULE: (p) => ({
    title: 'Laantu jadwal ma leh',
    body: `Laanta ${branchLabel(p.branch)} ma laha jadwal shaqeynaya ${p.date}. Shaqaaluhu ma diiwaangelin karaan imaansho ilaa jadwal la dejiyo.`,
  }),
  MANAGER_TRANSFERRED: (p) => ({
    title: 'Waxaa laguu wareejiyay laan kale',
    body: `Hadda waxaad maamushaa laanta ${branchLabel(p.toBranch)}. Laantii hore: ${branchLabel(p.fromBranch)}. Ogeysiisyada laantii hore lagama heli karo.`,
  }),
  BRANCH_SUSPENDED: (p) => ({
    title: 'Laanta waa la hakiyay',
    body: `Laanta ${branchLabel(p.branch)} waa la hakiyay. Imaansho cusub lama diiwaangelin karo inta hakintu socoto.`,
  }),
  BRANCH_REACTIVATED: (p) => ({
    title: 'Laanta dib ayaa loo hawlgeliyay',
    body: `Laanta ${branchLabel(p.branch)} dib ayaa loo hawlgeliyay. Imaanshaha waa la diiwaangelin karaa mar kale.`,
  }),
  SCHOOL_SUSPENDED: (p) => ({
    title: 'Dugsiga waa la hakiyay',
    // The reason is stored only in the Owner's notification (N11).
    body: [`Dugsiga ${p.schoolName} waa la hakiyay. Imaansho cusub lama diiwaangelin karo inta hakintu socoto.`, ...(p.reason ? [`Sababta: ${p.reason}`] : [])].join('\n'),
  }),
  SCHOOL_REACTIVATED: (p) => ({
    title: 'Dugsiga dib ayaa loo hawlgeliyay',
    body: `Dugsiga ${p.schoolName} dib ayaa loo hawlgeliyay.`,
  }),
  BRANCH_NO_MANAGER: (p) => ({
    title: 'Laantu maamule firfircoon ma leh',
    body: `Laanta ${branchLabel(p.branch)} hadda ma laha maamule firfircoon. Ogeysiisyada imaanshaha ee laantan cidna ma gaarayaan ilaa maamule loo qoondeeyo.`,
  }),
  BRANCH_DIGEST: (p) => ({
    title: `Warbixinta imaanshaha ee ${p.date}`,
    body: [`Laanta: ${branchLabel(p.branch)}`, ...digestLines(p.day, p.previous)].join('\n'),
  }),
  SCHOOL_DIGEST: (p) => ({
    title: `Warbixinta imaanshaha dugsiga ee ${p.date}`,
    body: [`Dugsiga: ${p.schoolName} · Laamaha: ${p.branches?.length ?? 0}`, ...digestLines(p.day, p.previous)].join('\n'),
  }),
};

// Student attendance (docs/business-rules.md → Student attendance → Completion and notifications).
// Approved labels: Xadirey (present), Daahay (late); Maqan (absent), Fasax (excused).
SO.LESSON_ATTENDANCE_MISSING = (p) => ({
  title: 'Imaanshaha casharka lama qaadin',
  body: [
    `Fasalka: ${p.section} · Maaddada: ${p.subject}`,
    `Xiisadda ${p.period} (${p.start}–${p.end}), ${p.date}`,
    p.uploadUntil ? `Haddii aad imaanshaha ku qaadday taleefanka adigoo aan internet haysan, soo dir ka hor ${p.uploadUntil}.` : 'Fadlan la xiriir maamulahaaga si uu u diiwaangeliyo.',
  ].join('\n'),
});
SO.STUDENT_ATTENDANCE_INCOMPLETE = (p) => ({
  title: `Imaanshaha ardayda lama dhammaystirin: ${p.date}`,
  body: [
    `Laanta: ${branchLabel(p.branch)}`,
    `Kalfadhiyada maamulaha: ${p.halves.due} · La dhammaystiray: ${p.halves.complete} · Aan la qaadin: ${p.halves.missing} · Aan la dhammaystirin: ${p.halves.incomplete}`,
    `Casharrada: ${p.lessons.due} · La qaaday: ${p.lessons.taken} · Aan la qaadin: ${p.lessons.missing}`,
    ...(p.sections?.length ? [`Fasallada: ${p.sections.join(', ')}${p.moreSections ? ` iyo ${p.moreSections} kale` : ''}`] : []),
  ].join('\n'),
});
SO.STUDENT_ATTENDANCE_SUMMARY = (p) => ({
  title: `Warbixinta imaanshaha ardayda ee ${p.date}`,
  body: [
    `Dugsiga: ${p.schoolName} · Laamaha: ${p.branches?.length ?? 0}`,
    `Kalfadhiyada maamulaha: ${p.halves.due} · La dhammaystiray: ${p.halves.complete} · Aan la qaadin: ${p.halves.missing}`,
    `Casharrada: ${p.lessons.due} · La qaaday: ${p.lessons.taken} · Aan la qaadin: ${p.lessons.missing}`,
    `Ardayda: Xadirey ${p.students.present} · Maqan ${p.students.absent} · Daahay ${p.students.late} · Fasax ${p.students.excused} · Aan la calaamadin ${p.students.notMarked}`,
  ].join('\n'),
});

SO.EXAM_DUTIES = (p) => ({
  title: `Ilaalinta imtixaanka: ${p.examination}`,
  body: [
    `Laanta: ${p.branch} · Fadhiyada aad ilaalinayso: ${p.duties.length}`,
    ...p.duties.slice(0, 8).map((d) => `${d.date} ${d.start}–${d.end} · Qolka ${d.room}`),
    ...(p.duties.length > 8 ? [`iyo ${p.duties.length - 8} kale.`] : []),
    p.republished ? 'Jadwalka waa la beddelay: fadhiyadaada hadda waa kuwan.' : '',
  ].filter(Boolean).join('\n'),
});

SO.EXAM_MARKS_RETURNED = (p) => ({
  title: `Dhibcaha waa laguu soo celiyey: ${p.subject}`,
  body: [`Imtixaanka: ${p.examination} · Fasalka: ${p.section}`, `Sababta: ${p.reason}`, 'Fadlan sax oo dib u dir.'].join('\n'),
});

SO.EXAM_RESULTS_APPROVED = (p) => ({
  title: `Natiijooyin sugaya daabacaad: ${p.section}`,
  body: [`Imtixaanka: ${p.examination}`, `Waxaa ansixiyey: ${p.by}`, 'Fadlan dib u eeg oo daabac.'].join('\n'),
});
SO.EXAM_RESULTS_PUBLISHED = (p) => ({
  title: `Natiijooyinka waa la daabacay: ${p.section}`,
  body: [`Imtixaanka: ${p.examination}`, p.revision > 1 ? `Sixitaan ${p.revision - 1}` : 'Daabacaaddii koowaad'].join('\n'),
});

SO.FEES_OVERDUE = (p) => ({
  title: `Lacag dugsi oo dib u dhacday: ${p.students} arday`,
  body: [
    `${p.scope} · Wadarta dib u dhacday: ${p.amount}`,
    ...(p.top ?? []).slice(0, 5).map((s) => `${s.name} (${s.studentNumber}) · ${s.amount} · ${s.days} maalmood`),
    ...(p.students > 5 ? [`iyo ${p.students - 5} kale.`] : []),
  ].join('\n'),
});
SO.FEE_GENERATION_FAILED = (p) => ({
  title: `Khidmadda bisha ${p.month} lama abuuri karin`,
  body: [`Isku dayo fashilmay: ${p.failures}. Kormeer platform wuu isku dayi doonaa mar kale.`, 'Waxaad sidoo kale ka bilaabi kartaa Fees → Overview.'].join('\n'),
});

SO.DEVICE_REPORTED_LOST = (p) => ({
  title: `Telefoon la sheegay inuu lumay: ${p.name}`,
  body: [`Telefoonka: ${p.device}`, `Waxaa sheegay: ${p.by}`, 'Telefoonka waa la xiray, xogta Kormeer platform ee ku jirtana waa la tirtiri doonaa marka uu internetka ku xirmo.'].join('\n'),
});
SO.DEVICE_APPROVAL_NEEDED = (p) => ({
  title: `Codsi telefoon kale: ${p.name}`,
  body: [`Telefoonka cusub: ${p.device}`, 'Akoonkan wuxuu horey u isticmaalayaa 3 telefoon. Ogolow ama diid: Staff → Devices.'].join('\n'),
});

SO.SCHOOL_REGISTERED = (p) => ({
  title: `Dugsi cusub ayaa la diiwaangeliyay: ${p.schoolName}`,
  body: [`Koodka dugsiga: ${p.schoolCode}`, `Waxaa diiwaangeliyay: ${p.by}`].join('\n'),
});

SO.BACKUP_FAILED = (p) => ({
  title: p.operation === 'deletion' ? 'Tirtiridda kaydka (backup) way fashilantay' : 'Kaydinta (backup) way fashilantay',
  body: [`Sababta: ${p.reason}`, 'Fiiri Data & Backup.'].join('\n'),
});

SO.RESTORE_FAILED = (p) => ({
  title: 'Soo celinta xogta (restore) way fashilantay',
  body: [`Sababta: ${p.reason}`, 'Fiiri Data & Backup.'].join('\n'),
});

SO.SUPER_ADMIN_PASSWORD_RESET = (p) => ({
  title: 'Digniin amni: furaha Super Admin waa la beddelay',
  body: [`Akoonka: ${p.name}`, `Waxaa beddelay: ${p.by}`, 'Haddii aadan garanayn, isla markiiba hubi.'].join('\n'),
});

const TEMPLATES = { so: SO, en: EN, ar: AR };

/** Generic push texts (N21): never a name, time, status, branch or reason on the lock screen. */
export const PUSH_TEXTS = {
  so: {
    title: 'Kormeer platform',
    attendance: 'Waxaad leedahay ogeysiis cusub oo imaanshaha ah.',
    announcement: 'Waxaad leedahay ogeysiis cusub oo Kormeer platform ah.',
    examination: 'Waxaad leedahay ogeysiis cusub oo imtixaan ah.',
  },
  ...PUSH_I18N,
};

/** { title, body } of a notification. Throws for an unknown type or language (no fallback language). */
export function render(type, params, language = DEFAULT_LANGUAGE) {
  const table = TEMPLATES[language];
  if (!table) throw new Error(`No notification templates for language "${language}".`);
  const template = table[type];
  if (!template) throw new Error(`No "${language}" template for notification type "${type}".`);
  return template(params ?? {});
}

export const templateTypes = (language = DEFAULT_LANGUAGE) => Object.keys(TEMPLATES[language] ?? {});
