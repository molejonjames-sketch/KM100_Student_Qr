import { useMemo } from 'react';
import {
  ArrowRight,
  QrCode,
} from 'lucide-react';
import { DIPLOMA_PROGRAMS, PROGRAM_MAP } from '../constants/programs';
import type { ClassSession, SessionAttendance, Student, UserProfile } from '../types';
import { computeTrainingSummaries } from '../utils/analytics';
import {
  formatHHMMTo12h,
  formatManilaTime,
  formatSessionDateLabel,
  formatTrainingHours,
  getManilaDateString,
} from '../utils/time';

interface DashboardViewProps {
  user: UserProfile;
  students: Student[];
  sessions: ClassSession[];
  attendance: SessionAttendance[];
  onNavigate: (tab: 'attendance' | 'students' | 'programs' | 'logs') => void;
  onOpenSession: (sessionId: string) => void;
}

export function DashboardView({
  user,
  students,
  sessions,
  attendance,
  onNavigate,
  onOpenSession,
}: DashboardViewProps) {
  const today = getManilaDateString();

  const todaySessions = useMemo(
    () => sessions.filter((s) => s.session_date === today),
    [sessions, today]
  );

  const recentScans = useMemo(() => {
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const sessionMap = new Map(sessions.map((s) => [s.id, s]));
    return attendance
      .filter((a) => Boolean(a.scanned_at))
      .sort((a, b) => (b.scanned_at ?? '').localeCompare(a.scanned_at ?? ''))
      .slice(0, 6)
      .map((rec) => ({
        rec,
        student: studentMap.get(rec.student_id),
        session: sessionMap.get(rec.session_id),
      }))
      .filter((x) => x.student && x.session);
  }, [attendance, students, sessions]);

  const summaries = useMemo(
    () => computeTrainingSummaries(students, sessions, attendance),
    [students, sessions, attendance]
  );

  const totalWeekMinutes = useMemo(
    () => summaries.reduce((sum, item) => sum + item.weekMinutes, 0),
    [summaries]
  );

  const visiblePrograms = useMemo(() => {
    if (user.role === 'instructor' && user.assigned_courses.length > 0) {
      return DIPLOMA_PROGRAMS.filter((p) => user.assigned_courses.includes(p.code));
    }
    return DIPLOMA_PROGRAMS;
  }, [user]);

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--km-text)]">
            {user.full_name}
          </h2>
          <span className="rounded-md border border-[var(--km-border)] bg-[var(--km-surface)] px-2 py-0.5 font-mono-tabular text-[11px] font-medium text-[var(--km-text-muted)]">
            {formatSessionDateLabel(today)}
          </span>
        </div>

        {user.role !== 'admin' && (
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer transition-colors shrink-0 self-start sm:self-auto"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            <span>Start Session</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Active / Today's Class Sessions */}
        <div className="lg:col-span-2 rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-5 border-b border-[var(--km-border)]">
            <h3 className="text-sm font-bold text-[var(--km-text)]">
              Today&apos;s Class Sessions
            </h3>
            <button
              type="button"
              onClick={() => onNavigate(user.role === 'admin' ? 'logs' : 'attendance')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
            >
              <span>{user.role === 'admin' ? 'View Logs' : 'Roll Call'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {todaySessions.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--km-text-muted)]">
              No sessions today
            </div>
          ) : (
            <div className="divide-y divide-[var(--km-border)]">
              {todaySessions.map((sess) => {
                const prog = PROGRAM_MAP[sess.program_code];
                const sessAtt = attendance.filter((a) => a.session_id === sess.id);
                const cohortCount = students.filter(
                  (s) =>
                    s.status === 'Active' &&
                    s.program_code === sess.program_code &&
                    s.year_level === sess.year_level &&
                    s.batch_section === sess.batch_section
                ).length;

                return (
                  <div
                    key={sess.id}
                    className="px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--km-surface-muted)]/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          title={prog?.name}
                          className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]"
                        >
                          {sess.program_code}
                        </span>
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {sess.year_level} · {sess.batch_section}
                        </span>
                        <span
                          className={`text-[10px] font-bold ${
                            sess.status === 'open'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[var(--km-text-muted)]'
                          }`}
                        >
                          {sess.status === 'open' ? 'LIVE / OPEN' : 'FINALIZED'}
                        </span>
                      </div>
                      <h4 className="mt-1 text-sm font-bold text-slate-900 dark:text-white truncate">
                        {sess.subject_title}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Instructor: {sess.instructor_name}
                        {sess.start_time ? ` · Start: ${formatHHMMTo12h(sess.start_time)}` : ''} ·{' '}
                        {sessAtt.length}/{cohortCount} recorded
                      </p>
                    </div>

                    {user.role !== 'admin' ? (
                      <button
                        type="button"
                        onClick={() => onOpenSession(sess.id)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2e2e30] dark:bg-[var(--km-primary)] hover:bg-[#3b3b3d] dark:hover:bg-[var(--km-primary-hover)] px-3 py-2 text-xs font-semibold text-white shrink-0 cursor-pointer"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        <span>{sess.status === 'open' ? 'Open Scanner' : 'View Roll Call'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate('logs')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer"
                      >
                        <span>View Logs</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Scan Feed */}
        <div className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-5 border-b border-[var(--km-border)]">
            <h3 className="text-sm font-bold text-[var(--km-text)]">
              Recent Check-Ins
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
            >
              All Logs
            </button>
          </div>

          {recentScans.length === 0 ? (
            <p className="text-xs text-[var(--km-text-muted)] py-8 text-center">
              No check-ins yet
            </p>
          ) : (
            <div className="divide-y divide-[var(--km-border)]">
              {recentScans.map(({ rec, student, session }) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between gap-2 px-4 py-3 sm:px-5 hover:bg-[var(--km-surface-muted)]/40 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {student?.full_name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {student?.program_code} · {session?.subject_title}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-block text-[11px] font-bold ${
                        rec.status === 'Present'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {rec.status}
                    </span>
                    <p className="mt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      {formatManilaTime(rec.scanned_at)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Program Enrollment & Weekly Training Hours Summary */}
      <div className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
          <h3 className="text-sm font-bold text-[var(--km-text)]">
            {user.role === 'instructor' ? 'Assigned Programs' : 'Programs'}
          </h3>
          <span className="text-xs text-[var(--km-text-muted)]">
            This week:{' '}
            <strong className="text-[var(--km-text)] font-mono-tabular">
              {formatTrainingHours(totalWeekMinutes)}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {visiblePrograms.map((prog) => {
            const count = students.filter(
              (s) => s.program_code === prog.code && s.status === 'Active'
            ).length;
            return (
              <div
                key={prog.code}
                className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/60 p-3"
              >
                <span className="inline-block rounded border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]">
                  {prog.code}
                </span>
                <p className="mt-2 text-lg font-bold font-mono-tabular text-[var(--km-text)]">
                  {count}
                </p>
                <p className="text-[10px] text-[var(--km-text-muted)] line-clamp-2 leading-tight">
                  {prog.name}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
