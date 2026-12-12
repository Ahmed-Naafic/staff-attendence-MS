import { Router } from 'express';
import { badRequest, forbidden } from '../common/httpError.js';
import { jsonBody } from '../common/validate.js';
import { getPrisma } from '../config/prisma.js';
import { calendarToday } from '../features/academic-calendar/calendar.service.js';
import { saveLessonMarks, teacherDay } from '../features/student-attendance/lessonAttendance.service.js';
import { readLessonMarks, readMarks, readSessionOpening, readTeacherDayQuery } from '../features/student-attendance/studentAttendanceInput.js';
import { classTeacherDay, classTeacherSession, openClassTeacherSession, saveClassTeacherMarks } from '../features/student-attendance/classTeacher.service.js';
import { settleIfDue } from '../features/staff/transfers.service.js';
import { requireAuth, requireRole } from '../middleware/requireAuth.js';
import { requireStudentAttendance } from '../middleware/requireStudentAttendance.js';
import { myTimetable } from '../features/timetable-builder/views.service.js';
import { myTeaching, sectionStudents } from './teacher.service.js';
import { saveTeacherAttendance, teacherDuties, teacherRoom } from '../features/examinations/examAttendance.service.js';
import { saveTeacherMarks, submitTeacherMarks, teacherSheet, teacherSheets } from '../features/examinations/examMarks.service.js';
import { readExamAttendance, readMarkEntries } from '../features/examinations/examInput.js';
import { requireExaminations } from '../middleware/requireExaminations.js';

/**
 * Teacher API (/api/teacher), used by the Staff mobile app (bearer token): a teacher's lessons and
 * their students' lesson attendance (docs/business-rules.md → Student attendance → Teacher lesson
 * attendance). Every route requires a signed-in STAFF account (requireAuth: the temporary password
 * replaced) whose school has Student Attendance switched on (403 FEATURE_DISABLED). Which lessons
 * are theirs comes from timetables and teaching assignments, never from the job title or the request;
 * a staff member without lessons simply has none. The school is read from the database each time.
 */
export const teacherRouter = Router();
teacherRouter.use(requireAuth, requireRole('STAFF'), async (req, res, next) => {
  try {
    await settleIfDue();
    const staff = await getPrisma().user.findFirst({
      where: { id: req.user.id, role: 'STAFF' },
      select: { id: true, name: true, role: true, branch: { select: { id: true, school: { select: { id: true, name: true, status: true } } } } },
    });
    if (!staff?.branch) return next(forbidden('No branch is assigned to your account.'));
    req.teacher = { id: staff.id, name: staff.name, role: staff.role, branchId: staff.branch.id, school: staff.branch.school };
    next();
  } catch (error) {
    next(error);
  }
});
// The teacher's own week (published timetables, every branch). Academic setup: not gated by the
// Student Attendance switch, so it sits before it.
const dayParam = (req) => (typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined);
teacherRouter.get('/timetable', async (req, res) => {
  res.json(await myTimetable(req.teacher, { date: dayParam(req) }));
});
// The teacher's classes and subjects (live teaching assignments, every branch). Academic setup too.
teacherRouter.get('/teaching', async (req, res) => {
  res.json(await myTeaching(req.teacher, { date: dayParam(req) }));
});
// The students of a class the teacher teaches (name, number, gender). Academic setup too.
teacherRouter.get('/sections/:id/students', async (req, res) => {
  res.json(await sectionStudents(req.teacher, req.params.id));
});
// Examinations (invigilation duties and their attendance; marks): need Examinations switched on,
// not Student Attendance, so they sit before that gate.
const exams = Router();
exams.use(requireExaminations((req) => req.teacher.school.id));
exams.get('/duties', async (req, res) => {
  res.json(await teacherDuties(req.teacher));
});
exams.get('/duties/:sessionId/rooms/:roomId', async (req, res) => {
  res.json(await teacherRoom(req.teacher, req.params.sessionId, req.params.roomId));
});
exams.put('/attendance', async (req, res) => {
  res.json(await saveTeacherAttendance(req.teacher, readExamAttendance(jsonBody(req), { teacher: true }), req));
});
exams.get('/marks', async (req, res) => {
  res.json(await teacherSheets(req.teacher));
});
exams.get('/marks/:paperId/:sectionId', async (req, res) => {
  res.json(await teacherSheet(req.teacher, req.params.paperId, req.params.sectionId));
});
exams.put('/marks/:paperId/:sectionId', async (req, res) => {
  res.json(await saveTeacherMarks(req.teacher, req.params.paperId, req.params.sectionId, readMarkEntries(jsonBody(req)), req));
});
exams.post('/marks/:paperId/:sectionId/submit', async (req, res) => {
  res.json(await submitTeacherMarks(req.teacher, req.params.paperId, req.params.sectionId, req));
});
teacherRouter.use('/exams', exams);
teacherRouter.use(requireStudentAttendance((req) => req.teacher.school.id));

// The teacher's lessons of a day (default today), with class lists and marks.
teacherRouter.get('/lessons', async (req, res) => {
  res.json(await teacherDay(req.teacher, readTeacherDayQuery(req.query, { today: await calendarToday() })));
});

// Marks for one lesson, online or uploaded later from the device. Each mark gets its own answer.
teacherRouter.put('/lessons/marks', async (req, res) => {
  const receivedAt = new Date();
  res.json(await saveLessonMarks(req.teacher, readLessonMarks(jsonBody(req)), receivedAt, req));
});

// The class teacher's daily attendance of their own class (docs/business-rules.md → Student
// attendance → Class teachers): the day, opening a session, the session and its marks.
teacherRouter.get('/class-attendance', async (req, res) => {
  res.json(await classTeacherDay(req.teacher, readTeacherDayQuery(req.query, { today: await calendarToday() })));
});
teacherRouter.post('/class-attendance/sessions', async (req, res) => {
  const values = readSessionOpening(jsonBody(req));
  if (values.period !== undefined) throw badRequest('Check the highlighted fields.', { period: 'Lesson attendance is taken from My lessons.' });
  const result = await openClassTeacherSession(req.teacher, values, req);
  res.status(result.created ? 201 : 200).json(result);
});
teacherRouter.get('/class-attendance/sessions/:id', async (req, res) => {
  res.json(await classTeacherSession(req.teacher, req.params.id));
});
teacherRouter.put('/class-attendance/sessions/:id/marks', async (req, res) => {
  res.json(await saveClassTeacherMarks(req.teacher, req.params.id, readMarks(jsonBody(req)), req));
});
