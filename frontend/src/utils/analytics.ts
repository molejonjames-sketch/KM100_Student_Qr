import type {
  ClassSession,
  DashboardKPIs,
  SessionAttendance,
  Student,
  StudentTrainingSummary,
} from '../types';
import { getManilaPeriodBounds } from './time';

export function computeDashboardKPIs(
  students: Student[],
  sessions: ClassSession[],
  attendance: SessionAttendance[],
  referenceDate: Date = new Date()
): DashboardKPIs {
  const { today } = getManilaPeriodBounds(referenceDate);
  const activeStudentsList = students.filter((s) => s.status === 'Active');

  const todaySessions = sessions.filter((s) => s.session_date === today);
  const todaySessionIds = new Set(todaySessions.map((s) => s.id));
  const openTodaySessionIds = new Set(
    todaySessions.filter((s) => s.status === 'open').map((s) => s.id)
  );

  const todayAttendance = attendance.filter((a) => todaySessionIds.has(a.session_id));

  // Track unique students per category today so multi-class students aren't double-counted in daily KPIs
  const onSiteStudents = new Set<string>();
  const presentStudents = new Set<string>();
  const lateStudents = new Set<string>();
  const absentStudents = new Set<string>();
  const excusedStudents = new Set<string>();

  for (const rec of todayAttendance) {
    if (rec.status === 'Present') {
      presentStudents.add(rec.student_id);
      if (openTodaySessionIds.has(rec.session_id)) {
        onSiteStudents.add(rec.student_id);
      }
    } else if (rec.status === 'Late') {
      lateStudents.add(rec.student_id);
      if (openTodaySessionIds.has(rec.session_id)) {
        onSiteStudents.add(rec.student_id);
      }
    } else if (rec.status === 'Absent') {
      absentStudents.add(rec.student_id);
    } else if (rec.status === 'Excused') {
      excusedStudents.add(rec.student_id);
    }
  }

  return {
    activeStudents: activeStudentsList.length,
    totalStudents: students.length,
    currentlyOnSite: onSiteStudents.size,
    presentToday: presentStudents.size,
    lateToday: lateStudents.size,
    absentToday: absentStudents.size,
    excusedToday: excusedStudents.size,
    openSessionsToday: openTodaySessionIds.size,
  };
}

export function computeTrainingSummaries(
  students: Student[],
  sessions: ClassSession[],
  attendance: SessionAttendance[],
  referenceDate: Date = new Date()
): StudentTrainingSummary[] {
  const { today, weekStart, weekEnd, monthPrefix } = getManilaPeriodBounds(referenceDate);
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));

  const summaryMap = new Map<string, StudentTrainingSummary>();
  for (const student of students) {
    summaryMap.set(student.id, {
      student,
      todayMinutes: 0,
      weekMinutes: 0,
      monthMinutes: 0,
      presentCount: 0,
      lateCount: 0,
      absentCount: 0,
      excusedCount: 0,
      totalSessions: 0,
      lastScannedAt: null,
    });
  }

  for (const rec of attendance) {
    const entry = summaryMap.get(rec.student_id);
    const sess = sessionMap.get(rec.session_id);
    if (!entry || !sess) continue;

    entry.totalSessions += 1;
    if (rec.status === 'Present') entry.presentCount += 1;
    else if (rec.status === 'Late') entry.lateCount += 1;
    else if (rec.status === 'Absent') entry.absentCount += 1;
    else if (rec.status === 'Excused') entry.excusedCount += 1;

    if (rec.scanned_at) {
      if (!entry.lastScannedAt || rec.scanned_at > entry.lastScannedAt) {
        entry.lastScannedAt = rec.scanned_at;
      }
    }

    const earnedMinutes =
      rec.status === 'Present' || rec.status === 'Late'
        ? Math.max(0, rec.training_minutes || sess.duration_minutes || 0)
        : 0;

    const d = sess.session_date;
    if (d === today) {
      entry.todayMinutes += earnedMinutes;
    }
    if (d >= weekStart && d <= weekEnd) {
      entry.weekMinutes += earnedMinutes;
    }
    if (d.startsWith(monthPrefix)) {
      entry.monthMinutes += earnedMinutes;
    }
  }

  return Array.from(summaryMap.values()).sort((a, b) =>
    a.student.student_code.localeCompare(b.student.student_code)
  );
}
