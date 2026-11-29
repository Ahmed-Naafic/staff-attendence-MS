import { t } from '../../../i18n/index.js';
/*
 * The steps of building a timetable, in order (School Schedule → Timetable), in five groups. Each
 * step shows one of the app's own pages or parts (or a grid made for this page); this list only
 * orders and explains them. The keys match the server's progress (GET …/timetable-builder/progress).
 * docs: EduTrack-Timetable-Guide.pdf → "Steps to build a timetable".
 */
export const TIMETABLE_STEPS = [
  { key: 'year', group: t('Calendar'), label: t('Academic Year'), what: t('Create the academic year and make it current. Everything below belongs to it.'), who: t('School Owner') },
  { key: 'school-days', group: t('Calendar'), label: t('School Days'), what: t('Choose the days students come (e.g. Sat–Wed), and add holidays and closures.'), who: t('School Owner; a Manager for their branch when allowed') },
  { key: 'bell-times', group: t('Calendar'), label: t('Periods & Times'), what: t('Make a bell schedule: the lesson periods and breaks of a school day, with their times.'), who: t('Manager for their branch; School Owner for the whole school') },
  { key: 'subjects', group: t('Curriculum'), label: t('Subjects'), what: t('Add the subjects taught in the school (Maths, English…).'), who: t('School Owner') },
  { key: 'classes', group: t('Curriculum'), label: t('Classes & Sections'), what: t('Add the classes (Grade 7) and their sections in this branch (7A, 7B).'), who: t('School Owner (classes); Manager (their branch’s sections)') },
  { key: 'lessons', group: t('Curriculum'), label: t('Lessons per Week'), what: t('Type each class’s lessons a week per subject. A class’s total must equal its lesson periods.'), who: t('School Owner and Managers (one list for the class in every branch)') },
  { key: 'teachers', group: t('Staff'), label: t('Teachers'), what: t('The teachers who can be given subjects: staff with a teacher job title. Register a teacher here if one is missing.'), who: t('Manager for their branch') },
  { key: 'assign', group: t('Staff'), label: t('Assign Teachers'), what: t('Choose a teacher for every subject of every section.'), who: t('Manager for their staff; School Owner for any staff') },
  { key: 'limits', group: t('Staff'), label: t('Teacher Limits'), what: t('Optional: most lessons a teacher teaches a day or week, and times they cannot teach.'), who: t('Manager for their staff; School Owner for any') },
  { key: 'rules', group: t('Build'), label: t('Rules'), what: t('How the timetable is generated, and which bell schedule each class uses.'), who: t('Manager for their branch; School Owner for any branch') },
  { key: 'fixed', group: t('Build'), label: t('Fixed Lessons'), what: t('Optional: lessons that must be at an exact day and period.'), who: t('Manager for their branch; School Owner for any branch') },
  { key: 'readiness', group: t('Build'), label: t('Readiness'), what: t('Everything checked before generating. Fix each item with its buttons.'), who: t('Manager for their branch; School Owner for any branch') },
  { key: 'generate', group: t('Build'), label: t('Generate & Review'), what: t('Generate the draft, then review it: move, lock or reassign lessons. Nobody else sees it yet.'), who: t('Manager for their branch; School Owner for any branch') },
  { key: 'publish', group: t('Build'), label: t('Publish'), what: t('Publish the draft from a first day: every class at once, or none.'), who: t('Manager for their branch; School Owner for any branch') },
  { key: 'view', group: t('Result'), label: t('View & Print'), what: t('Class, teacher and master timetables for any date; Excel and PDF.'), who: t('School Owner and Manager') },
];

export const DEFAULT_STEP = TIMETABLE_STEPS[0].key;

/** The step for a URL value (unknown → the first), with its number and neighbours. */
export function stepOf(key) {
  const index = Math.max(0, TIMETABLE_STEPS.findIndex((s) => s.key === key));
  return { ...TIMETABLE_STEPS[index], number: index + 1, previous: TIMETABLE_STEPS[index - 1] ?? null, next: TIMETABLE_STEPS[index + 1] ?? null };
}

/** The Timetable Builder's tabs → the steps that show them (for its "Open …" links). */
export const BUILDER_TAB_STEP = { readiness: 'readiness', rules: 'rules', setup: 'rules', teachers: 'limits', fixed: 'fixed', draft: 'generate' };

/** The mark on a step's tab for its progress state. */
export const STATE_MARK = { done: '✓', attention: '!', todo: '○', optional: '·' };

/** Only the shared choices travel between steps (each page's own filters and tabs stay behind). */
export function sharedSearch(search) {
  const from = new URLSearchParams(search);
  const next = new URLSearchParams();
  for (const k of ['year', 'branch']) if (from.get(k)) next.set(k, from.get(k));
  const text = next.toString();
  return text ? `?${text}` : '';
}
