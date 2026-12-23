import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Clock,
  LayoutList,
  Users,
  X,
} from 'lucide-react';
import {
  fetchInstructorSubjects,
  type InstructorSubjectItem,
} from '../services/dataService';
import type { UserProfile } from '../types';
import {
  formatScheduleRange,
  formatSessionDateLabel,
  formatTrainingHours,
} from '../utils/time';

interface InstructorSubjectsDrawerProps {
  instructor: UserProfile;
  onClose: () => void;
}

type DayFilter = 'all' | 'mwf' | 'tth' | 'weekend';
type ViewMode = 'list' | 'weekly';

const WEEKDAY_ORDER = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const SHORT_TO_FULL_DAY: Record<string, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};

function getItemDays(item: InstructorSubjectItem): string[] {
  if (item.schedule_days && item.schedule_days.length > 0) {
    return item.schedule_days;
  }
  return item.day_short ? [item.day_short] : [];
}

function deriveSubjectCode(programCode: string, subjectTitle: string, index: number): string {
  const match = /^([A-Z]{2,6}[- ]?\d{2,4})\b/.exec(subjectTitle.trim());
  if (match) return match[1].toUpperCase();
  return `${programCode}-${String(index + 1).padStart(2, '0')}`;
}

export function InstructorSubjectsDrawer({
  instructor,
  onClose,
}: InstructorSubjectsDrawerProps) {
  const [subjects, setSubjects] = useState<InstructorSubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dayFilter, setDayFilter] = useState<DayFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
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
    fetchInstructorSubjects(instructor.id)
      .then((rows) => {
        if (!active) return;
        setSubjects(rows);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load instructor subjects.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [instructor.id]);

  const filteredSubjects = useMemo(() => {
    if (dayFilter === 'all') return subjects;
    return subjects.filter((item) => {
      const days = getItemDays(item);
      if (dayFilter === 'mwf') {
        return days.some((d) => d === 'Mon' || d === 'Wed' || d === 'Fri');
      }
      if (dayFilter === 'tth') {
        return days.some((d) => d === 'Tue' || d === 'Thu');
      }
      return days.some((d) => d === 'Sat' || d === 'Sun');
    });
  }, [subjects, dayFilter]);

  const summary = useMemo(() => {
    const totalMinutes = subjects.reduce((acc, s) => acc + (s.duration_minutes || 0), 0);
    const cohortMap = new Map<string, number>();
    for (const s of subjects) {
      const key = `${s.program_code}|${s.year_level}|${s.batch_section}`;
      if (!cohortMap.has(key)) {
        cohortMap.set(key, s.enrolled_count);
      }
    }
    const totalStudents = Array.from(cohortMap.values()).reduce((acc, n) => acc + n, 0);
    return {
      totalSubjects: subjects.length,
      totalMinutes,
      totalStudents,
      totalCohorts: cohortMap.size,
    };
  }, [subjects]);

  const groupedByDay = useMemo(() => {
    const map = new Map<string, InstructorSubjectItem[]>();
    for (const item of filteredSubjects) {
      const shortDays = getItemDays(item);
      const dayNames =
        shortDays.length > 0
          ? shortDays.map((d) => SHORT_TO_FULL_DAY[d] ?? d)
          : [item.day_name || 'Unscheduled'];
      for (const day of dayNames) {
        const list = map.get(day) ?? [];
        list.push(item);
        map.set(day, list);
      }
    }
    return Array.from(map.entries()).sort((a, b) => {
      const ia = WEEKDAY_ORDER.indexOf(a[0]);
      const ib = WEEKDAY_ORDER.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [filteredSubjects]);

  const statusBadge =
    instructor.approval_status === 'approved'
      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
      : instructor.approval_status === 'rejected'
      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Subjects and schedule for ${instructor.full_name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-full max-w-xl flex-col border-l border-[var(--km-border)] bg-[var(--km-surface)] shadow-2xl">
        {/* Header */}
        <div className="border-b border-[var(--km-border)] px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[var(--km-text)] truncate">
                  {instructor.full_name}
                </h2>
                <span className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase text-[var(--km-text-muted)]">
                  INSTRUCTOR
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusBadge}`}
                >
                  {instructor.approval_status}
                </span>
              </div>
              <p className="mt-0.5 font-mono-tabular text-xs text-[var(--km-text-muted)]">
                {instructor.email}
              </p>
              {instructor.assigned_courses.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {instructor.assigned_courses.map((code) => (
                    <span
                      key={code}
                      className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]"
                    >
                      {code}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close instructor subjects drawer"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] hover:text-[var(--km-text)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Summary Strip */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/60 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                Subjects / Sessions
              </p>
              <p className="mt-0.5 font-mono-tabular text-sm font-bold text-[var(--km-text)]">
                {summary.totalSubjects}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/60 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                Scheduled Hours
              </p>
              <p className="mt-0.5 font-mono-tabular text-sm font-bold text-[var(--km-text)]">
                {formatTrainingHours(summary.totalMinutes)}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/60 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                Students ({summary.totalCohorts} sec)
              </p>
              <p className="mt-0.5 font-mono-tabular text-sm font-bold text-[var(--km-text)]">
                {summary.totalStudents}
              </p>
            </div>
          </div>
        </div>

        {/* Filters & View Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--km-border)] bg-[var(--km-surface-muted)]/40 px-5 py-2.5">
          <div className="inline-flex flex-wrap rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-0.5">
            {(
              [
                ['all', 'All Subjects'],
                ['mwf', 'MWF'],
                ['tth', 'TTh'],
                ['weekend', 'Saturday'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDayFilter(key)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  dayFilter === key
                    ? 'bg-[var(--km-surface)] text-[var(--km-text)] border border-[var(--km-border)] shadow-xs'
                    : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)] border border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[var(--km-surface)] text-[var(--km-text)] border border-[var(--km-border)] shadow-xs'
                  : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)] border border-transparent'
              }`}
            >
              <LayoutList className="h-3 w-3" />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('weekly')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                viewMode === 'weekly'
                  ? 'bg-[var(--km-surface)] text-[var(--km-text)] border border-[var(--km-border)] shadow-xs'
                  : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)] border border-transparent'
              }`}
            >
              <CalendarDays className="h-3 w-3" />
              <span>Weekly</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {loading ? (
            <div className="space-y-3" aria-busy="true" aria-label="Loading instructor subjects">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="animate-pulse rounded-xl border border-[var(--km-border)] bg-[var(--km-surface-muted)]/50 p-4 space-y-2.5"
                >
                  <div className="h-4 w-2/3 rounded bg-[var(--km-border)]" />
                  <div className="h-3 w-1/2 rounded bg-[var(--km-border)]" />
                  <div className="h-3 w-1/3 rounded bg-[var(--km-border)]" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-4 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          ) : filteredSubjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--km-border-strong)] p-8 text-center">
              <BookOpen className="mx-auto h-7 w-7 text-[var(--km-text-muted)] mb-2" />
              <p className="text-sm font-semibold text-[var(--km-text)]">
                {subjects.length === 0
                  ? 'No assigned subjects yet'
                  : 'No subjects match this day filter'}
              </p>
              <p className="mt-1 text-xs text-[var(--km-text-muted)]">
                {subjects.length === 0
                  ? `Sessions created by ${instructor.full_name} will appear here with their schedule.`
                  : 'Switch to All Subjects to view every scheduled class.'}
              </p>
            </div>
          ) : viewMode === 'list' ? (
            <div className="space-y-2.5">
              {filteredSubjects.map((item, idx) => (
                <SubjectCard
                  key={item.id}
                  item={item}
                  code={deriveSubjectCode(item.program_code, item.subject_title, idx)}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {groupedByDay.map(([day, list]) => (
                <div key={day} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--km-text-muted)]">
                      {day}
                    </h3>
                    <span className="font-mono-tabular text-[11px] text-[var(--km-text-muted)]">
                      {list.length} {list.length === 1 ? 'session' : 'sessions'}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {list.map((item, idx) => (
                      <SubjectCard
                        key={item.id}
                        item={item}
                        code={deriveSubjectCode(item.program_code, item.subject_title, idx)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function formatFullDayList(shortDays: string[]): string {
  const full = shortDays.map((d) => SHORT_TO_FULL_DAY[d] ?? d);
  if (full.length <= 1) return full[0] ?? '';
  if (full.length === 2) return `${full[0]} and ${full[1]}`;
  return `${full.slice(0, -1).join(', ')} and ${full[full.length - 1]}`;
}

function SubjectCard({ item, code }: { item: InstructorSubjectItem; code: string }) {
  const timeRange = formatScheduleRange(item.start_time, item.end_time);
  const dateLabel = formatSessionDateLabel(item.session_date);
  const days = getItemDays(item);
  const fullDaysLabel = days.length > 0 ? formatFullDayList(days) : '';

  return (
    <div className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] p-3.5 space-y-2 hover:border-[var(--km-border-strong)] transition-colors">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]">
              {code}
            </span>
            <h4 className="text-xs font-bold text-[var(--km-text)] truncate">
              {item.subject_title}
            </h4>
          </div>
          <p className="mt-1 text-[11px] font-medium text-[var(--km-text-muted)]">
            {item.program_code} · {item.year_level} · {item.batch_section}
          </p>
        </div>

        <span
          className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
            item.status === 'finalized'
              ? 'bg-[var(--km-surface-muted)] text-[var(--km-text-muted)]'
              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
          }`}
        >
          {item.status === 'finalized' ? 'Finalized' : 'Open'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--km-text-muted)]">
        <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[var(--km-text)]">
          <CalendarDays className="h-3.5 w-3.5 text-[var(--km-primary)]" />
          <span>
            {item.schedule_days && item.schedule_days.length > 0
              ? `${fullDaysLabel} · ${dateLabel}`
              : dateLabel}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[var(--km-text)]">
          <Clock className="h-3.5 w-3.5 text-[var(--km-text-muted)]" />
          <span>{timeRange}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono-tabular">
          <Users className="h-3.5 w-3.5 text-[var(--km-text-muted)]" />
          <span>{item.enrolled_count} enrolled</span>
        </span>
      </div>
    </div>
  );
}
