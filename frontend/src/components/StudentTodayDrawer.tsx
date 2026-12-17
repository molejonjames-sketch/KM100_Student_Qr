import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Clock,
  MapPin,
  QrCode,
  User,
  X,
} from 'lucide-react';
import { PROGRAM_MAP } from '../constants/programs';
import {
  fetchStudentTodaySchedule,
  type StudentTodayClassItem,
} from '../services/dataService';
import type { Student } from '../types';
import {
  formatManilaTime,
  formatScheduleRange,
  formatSessionDateLabel,
  formatTrainingHours,
  getManilaDateString,
  getManilaTimeHHMM,
} from '../utils/time';

interface StudentTodayDrawerProps {
  student: Student;
  dateYmd?: string;
  onClose: () => void;
  onOpenSemester: (student: Student) => void;
}

type DisplayStatus = 'Present' | 'Late' | 'Absent' | 'Excused' | 'Upcoming' | 'Pending';

function deriveSubjectCode(programCode: string, subjectTitle: string, index: number): string {
  const match = /^([A-Z]{2,6}[- ]?\d{2,4})\b/.exec(subjectTitle.trim());
  if (match) return match[1].toUpperCase();
  return `${programCode}-${String(index + 1).padStart(2, '0')}`;
}

export function StudentTodayDrawer({
  student,
  dateYmd,
  onClose,
  onOpenSemester,
}: StudentTodayDrawerProps) {
  const targetDate = dateYmd ?? getManilaDateString();
  const [items, setItems] = useState<StudentTodayClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchStudentTodaySchedule(student, targetDate)
      .then((rows) => {
        if (active) setItems(rows);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load today’s classes.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [student, targetDate]);

  const nowHHMM = getManilaTimeHHMM();
  const todayYmd = getManilaDateString();

  const summary = useMemo(() => {
    let minutes = 0;
    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    for (const { record } of items) {
      if (!record) continue;
      minutes += record.training_minutes || 0;
      if (record.status === 'Present') present += 1;
      else if (record.status === 'Late') late += 1;
      else if (record.status === 'Absent') absent += 1;
      else if (record.status === 'Excused') excused += 1;
    }
    return { minutes, present, late, absent, excused };
  }, [items]);

  const program = PROGRAM_MAP[student.program_code];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-label={`Today's Classes for ${student.full_name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex h-full w-full max-w-lg flex-col border-l border-[var(--km-border-strong)] bg-[var(--km-surface)]">
        {/* Drawer Header */}
        <div className="border-b border-[var(--km-border)] px-5 py-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold tracking-tight text-[var(--km-text)] truncate">
                  {student.full_name}
                </h2>
                <span className="font-mono-tabular text-xs font-semibold text-[var(--km-primary)]">
                  {student.student_code}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                <span
                  title={program?.name}
                  className="inline-block rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]"
                >
                  {student.program_code}
                </span>
                <span className="text-[var(--km-text-muted)]">
                  {student.year_level} · {student.batch_section}
                </span>
                <span className="text-[var(--km-border-strong)]">|</span>
                <span className="font-mono-tabular text-[11px] font-medium text-[var(--km-text-muted)]">
                  {formatSessionDateLabel(targetDate)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Today Summary Strip */}
          <div className="grid grid-cols-5 gap-2 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/60 p-2.5 text-center">
            <div className="col-span-1 border-r border-[var(--km-border)] pr-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                Hours
              </p>
              <p className="mt-0.5 font-mono-tabular text-xs font-bold text-[var(--km-text)]">
                {formatTrainingHours(summary.minutes)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                P
              </p>
              <p className="mt-0.5 font-mono-tabular text-xs font-bold text-emerald-700 dark:text-emerald-400">
                {summary.present}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase text-amber-700 dark:text-amber-400">
                L
              </p>
              <p className="mt-0.5 font-mono-tabular text-xs font-bold text-amber-700 dark:text-amber-400">
                {summary.late}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase text-rose-700 dark:text-rose-400">
                A
              </p>
              <p className="mt-0.5 font-mono-tabular text-xs font-bold text-rose-700 dark:text-rose-400">
                {summary.absent}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase text-sky-700 dark:text-sky-400">
                E
              </p>
              <p className="mt-0.5 font-mono-tabular text-xs font-bold text-sky-700 dark:text-sky-400">
                {summary.excused}
              </p>
            </div>
          </div>
        </div>

        {/* Class Schedule & Attendance List */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--km-text-muted)]">
              Today&apos;s Classes &amp; Subjects
            </h3>
            <span className="font-mono-tabular text-[11px] text-[var(--km-text-muted)]">
              {items.length} {items.length === 1 ? 'class' : 'classes'}
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-2.5" aria-busy="true">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-24 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/70"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--km-border-strong)] p-8 text-center">
              <BookOpen className="mx-auto h-6 w-6 text-[var(--km-text-muted)]" />
              <p className="mt-2 text-xs font-semibold text-[var(--km-text)]">
                No classes scheduled today
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map(({ session, record }, idx) => {
                const subjectCode = deriveSubjectCode(
                  session.program_code,
                  session.subject_title,
                  idx
                );
                let displayStatus: DisplayStatus;
                if (record) {
                  displayStatus = record.status;
                } else if (
                  session.status === 'open' &&
                  targetDate === todayYmd &&
                  session.start_time &&
                  session.start_time > nowHHMM
                ) {
                  displayStatus = 'Upcoming';
                } else if (session.status === 'finalized') {
                  displayStatus = 'Absent';
                } else {
                  displayStatus = 'Pending';
                }

                const statusStyles: Record<DisplayStatus, string> = {
                  Present:
                    'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
                  Late: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
                  Absent: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
                  Excused: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
                  Upcoming:
                    'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                  Pending:
                    'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                };

                return (
                  <div
                    key={session.id}
                    className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface)] p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]">
                            {subjectCode}
                          </span>
                          <p className="text-xs font-bold text-[var(--km-text)] truncate">
                            {session.subject_title}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusStyles[displayStatus]}`}
                      >
                        {displayStatus}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-[var(--km-text-muted)]">
                      <div className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span className="font-mono-tabular">
                          {formatScheduleRange(session.start_time, session.end_time)}
                        </span>
                      </div>
                      <div className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {session.program_code} Lab · {session.batch_section}
                        </span>
                      </div>
                      <div className="inline-flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{session.instructor_name}</span>
                      </div>
                      <div className="inline-flex items-center gap-1.5">
                        <QrCode className="h-3.5 w-3.5 shrink-0" />
                        <span className="font-mono-tabular">
                          {record?.scanned_at ? formatManilaTime(record.scanned_at) : '—'}
                        </span>
                      </div>
                    </div>

                    {record?.remarks && (
                      <p className="border-t border-[var(--km-border)] pt-1.5 text-[11px] text-[var(--km-text-muted)]">
                        Remark: {record.remarks}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Drawer Footer */}
        <div className="border-t border-[var(--km-border)] bg-[var(--km-surface)] px-5 py-3.5">
          <button
            type="button"
            onClick={() => onOpenSemester(student)}
            className="w-full inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] px-4 text-xs font-semibold text-white cursor-pointer"
          >
            <CalendarDays className="h-4 w-4" />
            <span>View Full Semester Attendance (Per Month)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
