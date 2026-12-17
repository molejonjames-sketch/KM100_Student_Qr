import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  X,
} from 'lucide-react';
import { fetchSemesterAttendanceData } from '../services/dataService';
import type {
  ClassSession,
  ProgramCode,
  SessionAttendance,
  Student,
} from '../types';
import {
  exportSemesterMonthCsv,
  type SemesterSubjectExportRow,
} from '../utils/export';
import {
  formatManilaTime,
  formatScheduleRange,
  formatSessionDateLabel,
  formatTrainingHours,
  getManilaDateString,
} from '../utils/time';
import { ModalDialog } from './ModalDialog';

interface SemesterDefinition {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  months: Array<{ key: string; label: string }>; // key: YYYY-MM
}

const SEMESTERS: SemesterDefinition[] = [
  {
    id: '2026-1',
    label: '1st Semester · AY 2026–2027',
    startDate: '2026-08-01',
    endDate: '2026-12-31',
    months: [
      { key: '2026-08', label: 'Aug 2026' },
      { key: '2026-09', label: 'Sep 2026' },
      { key: '2026-10', label: 'Oct 2026' },
      { key: '2026-11', label: 'Nov 2026' },
      { key: '2026-12', label: 'Dec 2026' },
    ],
  },
  {
    id: '2026-2',
    label: '2nd Semester · AY 2026–2027',
    startDate: '2027-01-01',
    endDate: '2027-05-31',
    months: [
      { key: '2027-01', label: 'Jan 2027' },
      { key: '2027-02', label: 'Feb 2027' },
      { key: '2027-03', label: 'Mar 2027' },
      { key: '2027-04', label: 'Apr 2027' },
      { key: '2027-05', label: 'May 2027' },
    ],
  },
  {
    id: '2026-summer',
    label: 'Summer Term · AY 2026–2027',
    startDate: '2027-06-01',
    endDate: '2027-07-31',
    months: [
      { key: '2027-06', label: 'Jun 2027' },
      { key: '2027-07', label: 'Jul 2027' },
    ],
  },
];

interface SemesterAttendanceModalProps {
  students: Student[];
  initialStudentId: string | 'ALL';
  programFilter: ProgramCode | 'ALL';
  onClose: () => void;
}

function getInitialSemesterAndMonth(): { semesterId: string; monthKey: string } {
  const currentMonth = getManilaDateString().slice(0, 7);
  for (const sem of SEMESTERS) {
    if (sem.months.some((m) => m.key === currentMonth)) {
      return { semesterId: sem.id, monthKey: currentMonth };
    }
  }
  return {
    semesterId: SEMESTERS[0].id,
    monthKey: SEMESTERS[0].months[SEMESTERS[0].months.length - 1].key,
  };
}

function deriveSubjectCode(programCode: string, subjectTitle: string): string {
  const match = /^([A-Z]{2,6}[- ]?\d{2,4})\b/.exec(subjectTitle.trim());
  if (match) return match[1].toUpperCase();
  const initials = subjectTitle
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return `${programCode}-${initials || 'SUB'}`;
}

interface SubjectGroup {
  key: string;
  subjectCode: string;
  subjectName: string;
  programCode: ProgramCode;
  meetings: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  minutes: number;
  attendanceRate: number;
  entries: Array<{
    id: string;
    session: ClassSession;
    record: SessionAttendance;
    studentName: string;
    studentCode: string;
  }>;
}

export function SemesterAttendanceModal({
  students,
  initialStudentId,
  programFilter,
  onClose,
}: SemesterAttendanceModalProps) {
  const initial = useMemo(() => getInitialSemesterAndMonth(), []);
  const [semesterId, setSemesterId] = useState(initial.semesterId);
  const [activeMonth, setActiveMonth] = useState<string>(initial.monthKey); // YYYY-MM or 'ALL'
  const [selectedStudentId, setSelectedStudentId] = useState<string | 'ALL'>(initialStudentId);
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});

  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [attendance, setAttendance] = useState<SessionAttendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const semester = useMemo(
    () => SEMESTERS.find((s) => s.id === semesterId) ?? SEMESTERS[0],
    [semesterId]
  );

  const scopedStudents = useMemo(() => {
    if (programFilter === 'ALL') return students;
    return students.filter((s) => s.program_code === programFilter);
  }, [students, programFilter]);

  const studentMap = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students]
  );

  const selectedStudent =
    selectedStudentId === 'ALL' ? null : studentMap.get(selectedStudentId) ?? null;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchSemesterAttendanceData({
      startDate: semester.startDate,
      endDate: semester.endDate,
      programFilter: selectedStudent ? 'ALL' : programFilter,
      studentId: selectedStudentId,
    })
      .then((res) => {
        if (active) {
          setSessions(res.sessions);
          setAttendance(res.attendance);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load semester attendance.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [semester.startDate, semester.endDate, programFilter, selectedStudentId, selectedStudent]);

  const sessionMap = useMemo(
    () => new Map(sessions.map((s) => [s.id, s])),
    [sessions]
  );

  const allowedStudentIds = useMemo(
    () => new Set(scopedStudents.map((s) => s.id)),
    [scopedStudents]
  );

  // Filter attendance rows by selected month and student/cohort scope
  const monthRecords = useMemo(() => {
    return attendance.filter((rec) => {
      const sess = sessionMap.get(rec.session_id);
      if (!sess) return false;
      if (activeMonth !== 'ALL' && !sess.session_date.startsWith(activeMonth)) return false;
      if (selectedStudentId !== 'ALL') {
        if (rec.student_id !== selectedStudentId) return false;
      } else if (!allowedStudentIds.has(rec.student_id)) {
        return false;
      }
      return true;
    });
  }, [attendance, sessionMap, activeMonth, selectedStudentId, allowedStudentIds]);

  const kpi = useMemo(() => {
    const uniqueSessions = new Set<string>();
    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    let minutes = 0;

    for (const rec of monthRecords) {
      uniqueSessions.add(rec.session_id);
      minutes += rec.training_minutes || 0;
      if (rec.status === 'Present') present += 1;
      else if (rec.status === 'Late') late += 1;
      else if (rec.status === 'Absent') absent += 1;
      else if (rec.status === 'Excused') excused += 1;
    }

    const total = present + late + absent + excused;
    const attended = present + late;
    const rate = total > 0 ? Math.round((attended / total) * 100) : 0;

    return {
      sessionsCount: uniqueSessions.size,
      present,
      late,
      absent,
      excused,
      minutes,
      rate,
    };
  }, [monthRecords]);

  // Group records by subject for the Subject-by-Subject Monthly Breakdown Table
  const subjectGroups = useMemo<SubjectGroup[]>(() => {
    const map = new Map<string, SubjectGroup & { sessionIds: Set<string> }>();

    for (const rec of monthRecords) {
      const sess = sessionMap.get(rec.session_id);
      if (!sess) continue;
      const st = studentMap.get(rec.student_id);
      const key = `${sess.program_code}::${sess.subject_title.trim().toLowerCase()}`;

      let group = map.get(key);
      if (!group) {
        group = {
          key,
          subjectCode: deriveSubjectCode(sess.program_code, sess.subject_title),
          subjectName: sess.subject_title,
          programCode: sess.program_code,
          meetings: 0,
          present: 0,
          late: 0,
          absent: 0,
          excused: 0,
          minutes: 0,
          attendanceRate: 0,
          entries: [],
          sessionIds: new Set<string>(),
        };
        map.set(key, group);
      }

      group.sessionIds.add(sess.id);
      group.minutes += rec.training_minutes || 0;
      if (rec.status === 'Present') group.present += 1;
      else if (rec.status === 'Late') group.late += 1;
      else if (rec.status === 'Absent') group.absent += 1;
      else if (rec.status === 'Excused') group.excused += 1;

      group.entries.push({
        id: rec.id,
        session: sess,
        record: rec,
        studentName: st?.full_name ?? 'Student',
        studentCode: st?.student_code ?? '—',
      });
    }

    return Array.from(map.values())
      .map(({ sessionIds, ...g }) => {
        const total = g.present + g.late + g.absent + g.excused;
        const rate = total > 0 ? Math.round(((g.present + g.late) / total) * 100) : 0;
        g.entries.sort((a, b) =>
          b.session.session_date.localeCompare(a.session.session_date) ||
          (b.record.scanned_at ?? '').localeCompare(a.record.scanned_at ?? '')
        );
        return {
          ...g,
          meetings: sessionIds.size,
          attendanceRate: rate,
        };
      })
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName));
  }, [monthRecords, sessionMap, studentMap]);

  const activeMonthLabel =
    activeMonth === 'ALL'
      ? 'All Months Overview'
      : semester.months.find((m) => m.key === activeMonth)?.label ?? activeMonth;

  const scopeLabel = selectedStudent
    ? `${selectedStudent.full_name} (${selectedStudent.student_code})`
    : programFilter === 'ALL'
    ? 'All Students'
    : `All ${programFilter} Students`;

  const handleExportCsv = () => {
    const rows: SemesterSubjectExportRow[] = subjectGroups.map((g) => ({
      monthLabel: activeMonthLabel,
      subjectCode: g.subjectCode,
      subjectName: g.subjectName,
      meetings: g.meetings,
      present: g.present,
      late: g.late,
      absent: g.absent,
      excused: g.excused,
      minutes: g.minutes,
      attendanceRate: g.attendanceRate,
    }));
    exportSemesterMonthCsv({
      semesterLabel: semester.label,
      monthLabel: activeMonthLabel,
      scopeLabel,
      rows,
    });
  };

  return (
    <ModalDialog
      ariaLabel="Full Semester Attendance Report"
      onClose={onClose}
      maxWidthClass="max-w-5xl"
      className="max-h-[92vh] flex flex-col overflow-hidden"
    >
      {/* Modal Header */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--km-border)] px-5 py-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <CalendarDays className="h-5 w-5 text-[var(--km-primary)] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-base font-bold tracking-tight text-[var(--km-text)] truncate">
              Full Semester Attendance
            </h2>
            <p className="text-xs text-[var(--km-text-muted)] truncate">{scopeLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={subjectGroups.length === 0}
            onClick={handleExportCsv}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[var(--km-primary)]" />
            <span>Export Month CSV</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close semester report"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Controls & Filters */}
      <div className="border-b border-[var(--km-border)] bg-[var(--km-surface-muted)]/40 px-5 py-3.5 space-y-3 shrink-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="sem-student-select"
              className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1"
            >
              Student
            </label>
            <select
              id="sem-student-select"
              value={selectedStudentId}
              onChange={(e) => {
                setSelectedStudentId(e.target.value);
                setExpandedSubjects({});
              }}
              className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-xs font-semibold text-[var(--km-text)] focus:border-[var(--km-primary)] focus:outline-none"
            >
              <option value="ALL">
                All Students ({scopedStudents.length})
              </option>
              {scopedStudents.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.full_name} ({st.student_code} · {st.program_code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sem-term-select"
              className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1"
            >
              Semester
            </label>
            <select
              id="sem-term-select"
              value={semesterId}
              onChange={(e) => {
                const nextSem = SEMESTERS.find((s) => s.id === e.target.value) ?? SEMESTERS[0];
                setSemesterId(nextSem.id);
                setActiveMonth(nextSem.months[nextSem.months.length - 1].key);
                setExpandedSubjects({});
              }}
              className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-xs font-semibold text-[var(--km-text)] focus:border-[var(--km-primary)] focus:outline-none"
            >
              {SEMESTERS.map((sem) => (
                <option key={sem.id} value={sem.id}>
                  {sem.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Month Navigation Tabs */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Semester Months"
        >
          {semester.months.map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={activeMonth === m.key}
              onClick={() => {
                setActiveMonth(m.key);
                setExpandedSubjects({});
              }}
              className={`rounded-md border px-3 py-1.5 font-mono-tabular text-xs font-semibold transition-colors cursor-pointer ${
                activeMonth === m.key
                  ? 'border-[var(--km-primary)] bg-[var(--km-primary)] text-white'
                  : 'border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text-muted)] hover:text-[var(--km-text)]'
              }`}
            >
              {m.label}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={activeMonth === 'ALL'}
            onClick={() => {
              setActiveMonth('ALL');
              setExpandedSubjects({});
            }}
            className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              activeMonth === 'ALL'
                ? 'border-[var(--km-primary)] bg-[var(--km-primary)] text-white'
                : 'border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text-muted)] hover:text-[var(--km-text)]'
            }`}
          >
            All Months Overview
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        {/* Monthly Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {[
            { label: 'Sessions', value: kpi.sessionsCount, tone: 'text-[var(--km-text)]' },
            { label: 'Present (P)', value: kpi.present, tone: 'text-emerald-700 dark:text-emerald-400' },
            { label: 'Late (L)', value: kpi.late, tone: 'text-amber-700 dark:text-amber-400' },
            { label: 'Absent (A)', value: kpi.absent, tone: 'text-rose-700 dark:text-rose-400' },
            { label: 'Excused (E)', value: kpi.excused, tone: 'text-sky-700 dark:text-sky-400' },
            { label: 'Rate', value: `${kpi.rate}%`, tone: 'text-[var(--km-primary)]' },
            { label: 'Hours', value: formatTrainingHours(kpi.minutes), tone: 'text-[var(--km-text)]' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/50 px-3 py-2.5"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                {stat.label}
              </p>
              <p className={`mt-1 font-mono-tabular text-base font-bold ${stat.tone}`}>
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {/* Subject-by-Subject Monthly Breakdown Table */}
        {loading ? (
          <div className="space-y-2" aria-busy="true">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-12 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)]/70"
              />
            ))}
          </div>
        ) : subjectGroups.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--km-border-strong)] p-10 text-center text-xs text-[var(--km-text-muted)]">
            No attendance records for {activeMonthLabel}
          </div>
        ) : (
          <div className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--km-border)] bg-[var(--km-surface-muted)] text-[11px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                    <th className="px-4 py-2.5">Subject Code</th>
                    <th className="px-3 py-2.5">Subject Name</th>
                    <th className="px-3 py-2.5 text-right">Meetings</th>
                    <th className="px-3 py-2.5 text-center">P / L / A / E</th>
                    <th className="px-3 py-2.5 text-right">Hours Logged</th>
                    <th className="px-4 py-2.5 text-right">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--km-border)]">
                  {subjectGroups.map((group) => {
                    const isExpanded = Boolean(expandedSubjects[group.key]);
                    return (
                      <Fragment key={group.key}>
                        <tr
                          onClick={() =>
                            setExpandedSubjects((prev) => ({
                              ...prev,
                              [group.key]: !prev[group.key],
                            }))
                          }
                          className="hover:bg-[var(--km-surface-muted)]/60 cursor-pointer transition-colors"
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 text-[var(--km-text-muted)]" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-[var(--km-text-muted)]" />
                              )}
                              <span className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]">
                                {group.subjectCode}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 font-semibold text-[var(--km-text)]">
                            {group.subjectName}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular text-[var(--km-text)]">
                            {group.meetings}
                          </td>
                          <td className="px-3 py-3 text-center font-mono-tabular text-[11px] text-[var(--km-text-muted)]">
                            {group.present} / {group.late} / {group.absent} / {group.excused}
                          </td>
                          <td className="px-3 py-3 text-right font-mono-tabular font-semibold text-[var(--km-text)]">
                            {formatTrainingHours(group.minutes)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular font-bold">
                            <span
                              className={
                                group.attendanceRate >= 85
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : group.attendanceRate >= 70
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }
                            >
                              {group.attendanceRate}%
                            </span>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-[var(--km-surface-muted)]/40">
                            <td colSpan={6} className="px-4 py-3">
                              <div className="rounded-md border border-[var(--km-border)] bg-[var(--km-surface)] overflow-hidden">
                                <table className="w-full text-left border-collapse text-[11px]">
                                  <thead>
                                    <tr className="border-b border-[var(--km-border)] bg-[var(--km-surface-muted)]/70 text-[10px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                                      <th className="px-3 py-2">Date</th>
                                      {selectedStudentId === 'ALL' && (
                                        <th className="px-3 py-2">Student</th>
                                      )}
                                      <th className="px-3 py-2">Schedule</th>
                                      <th className="px-3 py-2">Instructor</th>
                                      <th className="px-3 py-2">Scanned At</th>
                                      <th className="px-3 py-2 text-right">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[var(--km-border)]">
                                    {group.entries.map(({ id, session, record, studentName, studentCode }) => {
                                      const statusClass =
                                        record.status === 'Present'
                                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                          : record.status === 'Late'
                                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                          : record.status === 'Excused'
                                          ? 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300';

                                      return (
                                        <tr key={id}>
                                          <td className="px-3 py-2 font-mono-tabular text-[var(--km-text)] whitespace-nowrap">
                                            {formatSessionDateLabel(session.session_date)}
                                          </td>
                                          {selectedStudentId === 'ALL' && (
                                            <td className="px-3 py-2 whitespace-nowrap">
                                              <span className="font-semibold text-[var(--km-text)]">
                                                {studentName}
                                              </span>{' '}
                                              <span className="font-mono-tabular text-[10px] text-[var(--km-text-muted)]">
                                                {studentCode}
                                              </span>
                                            </td>
                                          )}
                                          <td className="px-3 py-2 font-mono-tabular text-[var(--km-text-muted)] whitespace-nowrap">
                                            {formatScheduleRange(session.start_time, session.end_time)}
                                          </td>
                                          <td className="px-3 py-2 text-[var(--km-text-muted)]">
                                            {session.instructor_name}
                                          </td>
                                          <td className="px-3 py-2 font-mono-tabular text-[var(--km-text-muted)] whitespace-nowrap">
                                            {record.scanned_at ? formatManilaTime(record.scanned_at) : '—'}
                                          </td>
                                          <td className="px-3 py-2 text-right whitespace-nowrap">
                                            <span
                                              className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${statusClass}`}
                                            >
                                              {record.status}
                                            </span>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
