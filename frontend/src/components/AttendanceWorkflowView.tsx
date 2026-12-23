import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  Lock,
  Pencil,
  Plus,
  QrCode,
  Trash2,
  Unlock,
  UserCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_GRACE_MINUTES,
  DIPLOMA_PROGRAMS,
  PROGRAM_MAP,
  YEAR_LEVELS,
} from '../constants/programs';
import type { SessionPayload } from '../services/dataService';
import type {
  AttendanceStatus,
  ClassSession,
  ProgramCode,
  ScanMethod,
  SessionAttendance,
  Student,
  UserProfile,
  YearLevel,
} from '../types';
import { playScanCue } from '../utils/audio';
import { exportSessionRollCallToXlsx } from '../utils/export';
import { resolveStudentFromScanValue } from '../utils/qr';
import {
  evaluateScanStatus,
  formatHHMMTo12h,
  formatManilaDateTime,
  formatManilaTime,
  formatSessionDateLabel,
  getManilaDateString,
  getManilaTimeHHMM,
} from '../utils/time';
import { QrScannerPanel, type ScanFeedback } from './QrScannerPanel';
import { ModalDialog } from './ModalDialog';

const SCHEDULE_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function getShortDayFromYmd(ymd: string): (typeof SCHEDULE_DAYS)[number] {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return 'Mon';
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const idx = jsDay === 0 ? 6 : jsDay - 1;
  return SCHEDULE_DAYS[idx];
}

interface AttendanceWorkflowViewProps {
  user: UserProfile;
  students: Student[];
  sessions: ClassSession[];
  attendance: SessionAttendance[];
  batches: string[];
  selectedSessionId: string | null;
  onSelectSession: (sessionId: string) => void;
  onCreateSession: (payload: SessionPayload) => Promise<ClassSession>;
  onUpdateSession?: (
    sessionId: string,
    payload: {
      subject_title?: string;
      schedule_days?: string[];
      start_time?: string | null;
      end_time?: string | null;
      grace_minutes?: number;
    }
  ) => Promise<void>;
  onRecordAttendance: (params: {
    session: ClassSession;
    studentId: string;
    status: AttendanceStatus;
    scanMethod: ScanMethod;
    scannedAt?: string | null;
    remarks?: string;
  }) => Promise<void>;
  onFinalizeOrReopen: (
    session: ClassSession,
    action: 'finalized' | 'open',
    pendingStudentIdsToMarkAbsent: string[]
  ) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
}

export function AttendanceWorkflowView({
  user,
  students,
  sessions,
  attendance,
  batches,
  selectedSessionId,
  onSelectSession,
  onCreateSession,
  onUpdateSession,
  onRecordAttendance,
  onFinalizeOrReopen,
  onDeleteSession,
}: AttendanceWorkflowViewProps) {
  const [today, setToday] = useState(() => getManilaDateString());
  const [viewDate, setViewDate] = useState(() => getManilaDateString());
  const [showNewSessionForm, setShowNewSessionForm] = useState(false);

  // Automatic daily rollover check (resets view to the new day at midnight Asia/Manila)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = getManilaDateString();
      setToday((prevToday) => {
        if (current !== prevToday) {
          setViewDate((prevView) => (prevView === prevToday ? current : prevView));
          setSessionDate((prevSessDate) => (prevSessDate === prevToday ? current : prevSessDate));
          return current;
        }
        return prevToday;
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Step 1 form state
  const availablePrograms = useMemo(() => {
    if (user.role === 'instructor' && user.assigned_courses.length > 0) {
      return DIPLOMA_PROGRAMS.filter((p) => user.assigned_courses.includes(p.code));
    }
    return DIPLOMA_PROGRAMS;
  }, [user]);

  const [sessionDate, setSessionDate] = useState(today);
  const [scheduleDays, setScheduleDays] = useState<string[]>(() => [getShortDayFromYmd(today)]);

  const toggleScheduleDay = (day: string) => {
    setScheduleDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };
  const [programCode, setProgramCode] = useState<ProgramCode>(
    availablePrograms[0]?.code ?? 'DCET'
  );
  const [yearLevel, setYearLevel] = useState<YearLevel>('1st Year');
  const [batchSection, setBatchSection] = useState(batches[0] ?? 'Section A');
  const [subjectTitle, setSubjectTitle] = useState('');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('11:00');
  const [graceMinutes, setGraceMinutes] = useState(DEFAULT_GRACE_MINUTES);
  const [creating, setCreating] = useState(false);

  // Edit / Delete Subject modal state
  const [editingSession, setEditingSession] = useState<ClassSession | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDays, setEditDays] = useState<string[]>([]);
  const [editStartTime, setEditStartTime] = useState('08:00');
  const [editEndTime, setEditEndTime] = useState('11:00');
  const [editGraceMinutes, setEditGraceMinutes] = useState(DEFAULT_GRACE_MINUTES);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTargetSession, setDeleteTargetSession] = useState<ClassSession | null>(null);
  const [deletingSession, setDeletingSession] = useState(false);

  // Scanner & Roll Call UI state
  const [rollCallSearch, setRollCallSearch] = useState('');
  const [rollCallStatusFilter, setRollCallStatusFilter] = useState<'ALL' | 'Pending' | AttendanceStatus>('ALL');
  const [mobilePane, setMobilePane] = useState<'scanner' | 'rollcall'>('scanner');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [allowCrossCohort, setAllowCrossCohort] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<ScanFeedback | null>(null);
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [finalizing, setFinalizing] = useState(false);
  const [selectedClassKey, setSelectedClassKey] = useState<string>('');
  const ensuringSessionRef = useRef<Map<string, Promise<ClassSession>>>(new Map());

  const getClassKey = (s: Pick<ClassSession, 'program_code' | 'year_level' | 'batch_section' | 'subject_title'>) =>
    `${s.program_code}::${s.year_level}::${s.batch_section}::${s.subject_title.trim().toLowerCase()}`;

  // Persistent list of unique classes — stays available every day without needing to recreate
  const classList = useMemo(() => {
    const map = new Map<string, ClassSession & { key: string }>();
    for (const s of sessions) {
      const key = getClassKey(s);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { ...s, key });
      } else if (
        (!existing.schedule_days || existing.schedule_days.length === 0) &&
        s.schedule_days &&
        s.schedule_days.length > 0
      ) {
        map.set(key, { ...existing, schedule_days: s.schedule_days });
      }
    }
    return Array.from(map.values());
  }, [sessions]);

  const selectedClass = useMemo(
    () => classList.find((c) => c.key === selectedClassKey) ?? classList[0] ?? null,
    [classList, selectedClassKey]
  );

  // Sync selectedClassKey if a specific session was chosen externally (e.g. from Dashboard)
  useEffect(() => {
    if (!selectedSessionId) return;
    const matched = sessions.find((s) => s.id === selectedSessionId);
    if (matched) {
      const key = getClassKey(matched);
      setSelectedClassKey((prev) => (prev ? prev : key));
    }
  }, [selectedSessionId, sessions]);

  // Dates that have recorded attendance sessions for the currently selected class
  const recordedDatesForClass = useMemo(() => {
    if (!selectedClass) return [];
    const unique = Array.from(
      new Set(
        sessions
          .filter((s) => getClassKey(s) === selectedClass.key)
          .map((s) => s.session_date)
      )
    ).sort((a, b) => b.localeCompare(a));
    return unique.slice(0, 6);
  }, [sessions, selectedClass]);

  // Active session row for (selectedClass, viewDate) — null on a brand-new day until first scan/action
  const activeSession = useMemo(() => {
    if (!selectedClass) return null;
    return (
      sessions.find(
        (s) => s.session_date === viewDate && getClassKey(s) === selectedClass.key
      ) ?? null
    );
  }, [sessions, viewDate, selectedClass]);

  const isLocked = activeSession?.status === 'finalized';

  useEffect(() => {
    if (activeSession && activeSession.id !== selectedSessionId) {
      onSelectSession(activeSession.id);
    }
  }, [activeSession, selectedSessionId, onSelectSession]);

  /**
   * Auto-creates the daily class_sessions row for (selectedClass, viewDate)
   * on the first QR scan, roll-call tap, or finalize action — deduplicated so
   * rapid back-to-back scans never create duplicate sessions.
   */
  const ensureSessionForViewDate = async (): Promise<ClassSession | null> => {
    if (activeSession) return activeSession;
    if (!selectedClass) return null;

    const inflightKey = `${selectedClass.key}::${viewDate}`;
    const existingPromise = ensuringSessionRef.current.get(inflightKey);
    if (existingPromise) return existingPromise;

    const promise = onCreateSession({
      session_date: viewDate,
      schedule_days: selectedClass.schedule_days,
      program_code: selectedClass.program_code,
      year_level: selectedClass.year_level,
      batch_section: selectedClass.batch_section,
      subject_title: selectedClass.subject_title,
      start_time: selectedClass.start_time ?? null,
      end_time: selectedClass.end_time ?? null,
      grace_minutes: selectedClass.grace_minutes,
      duration_minutes: selectedClass.duration_minutes,
      instructor_id: user.id,
      instructor_name: user.full_name,
    })
      .then((created) => {
        onSelectSession(created.id);
        return created;
      })
      .finally(() => {
        ensuringSessionRef.current.delete(inflightKey);
      });

    ensuringSessionRef.current.set(inflightKey, promise);
    return promise;
  };

  const sessionAttendance = useMemo(() => {
    if (!activeSession) return [];
    return attendance.filter((a) => a.session_id === activeSession.id);
  }, [attendance, activeSession]);

  const attendanceByStudent = useMemo(
    () => new Map(sessionAttendance.map((a) => [a.student_id, a])),
    [sessionAttendance]
  );

  // Roster = active students matching the selected class's Program + Year + Batch, plus anyone recorded on viewDate
  const roster = useMemo(() => {
    if (!selectedClass) return [];
    const cohortStudents = students.filter(
      (s) =>
        (s.status === 'Active' &&
          s.program_code === selectedClass.program_code &&
          s.year_level === selectedClass.year_level &&
          s.batch_section === selectedClass.batch_section) ||
        attendanceByStudent.has(s.id)
    );
    return cohortStudents
      .sort((a, b) => a.student_code.localeCompare(b.student_code))
      .map((student) => ({
        student,
        record: attendanceByStudent.get(student.id),
      }));
  }, [selectedClass, students, attendanceByStudent]);

  const counters = useMemo(() => {
    let scanned = 0;
    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    let pending = 0;

    for (const row of roster) {
      const rec = row.record;
      if (!rec) {
        pending += 1;
        continue;
      }
      if (rec.scan_method === 'qr' || rec.scan_method === 'manual_code') {
        scanned += 1;
      }
      if (rec.status === 'Present') present += 1;
      else if (rec.status === 'Late') late += 1;
      else if (rec.status === 'Absent') absent += 1;
      else if (rec.status === 'Excused') excused += 1;
    }

    return {
      total: roster.length,
      scanned,
      present,
      late,
      absent,
      excused,
      pending,
    };
  }, [roster]);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectTitle.trim()) return;
    setCreating(true);
    try {
      const created = await onCreateSession({
        session_date: sessionDate,
        schedule_days: scheduleDays,
        program_code: programCode,
        year_level: yearLevel,
        batch_section: batchSection,
        subject_title: subjectTitle.trim(),
        start_time: startTime || null,
        end_time: endTime || null,
        grace_minutes: graceMinutes,
        instructor_id: user.id,
        instructor_name: user.full_name,
      });
      setSelectedClassKey(getClassKey(created));
      setViewDate(created.session_date);
      onSelectSession(created.id);
      setSubjectTitle('');
      setShowNewSessionForm(false);
    } finally {
      setCreating(false);
    }
  };

  const handleScanValue = async (rawValue: string, method: ScanMethod) => {
    if (!selectedClass || isLocked) return;
    const now = new Date();
    const nowLabel = formatManilaTime(now);

    if (rawValue === '__UNREADABLE_QR_IMAGE__') {
      playScanCue('error', soundEnabled);
      setLastFeedback({
        type: 'error',
        title: 'No QR code detected in image',
        subtitle: 'Please upload a clearer photo or enter the student code manually.',
        timestamp: nowLabel,
      });
      return;
    }

    const student = resolveStudentFromScanValue(rawValue, students);
    if (!student) {
      playScanCue('error', soundEnabled);
      setLastFeedback({
        type: 'error',
        title: 'Unrecognized QR / Student Code',
        subtitle: `Value "${rawValue.slice(0, 32)}" does not match any registered KM100 student.`,
        timestamp: nowLabel,
      });
      return;
    }

    if (student.status !== 'Active') {
      playScanCue('error', soundEnabled);
      setLastFeedback({
        type: 'error',
        title: `Inactive Student (${student.student_code})`,
        subtitle: `${student.full_name} is marked Inactive. Contact the Registrar.`,
        timestamp: nowLabel,
      });
      return;
    }

    const sameCohort =
      student.program_code === selectedClass.program_code &&
      student.year_level === selectedClass.year_level &&
      student.batch_section === selectedClass.batch_section;

    if (!sameCohort && !allowCrossCohort) {
      playScanCue('error', soundEnabled);
      setLastFeedback({
        type: 'error',
        title: `Cohort Mismatch: ${student.full_name}`,
        subtitle: `Enrolled in ${student.program_code} ${student.year_level} (${student.batch_section}), not this class. Enable "Allow Cross-Cohort" to accept.`,
        timestamp: nowLabel,
      });
      return;
    }

    const existing = attendanceByStudent.get(student.id);
    if (
      existing &&
      (existing.scan_method === 'qr' ||
        existing.scan_method === 'nfc' ||
        existing.scan_method === 'manual_code')
    ) {
      playScanCue('duplicate', soundEnabled);
      setLastFeedback({
        type: 'duplicate',
        title: `Already Scanned: ${student.full_name}`,
        subtitle: `Checked in at ${formatManilaTime(existing.scanned_at)} as ${existing.status}. Anti-duplicate protection active.`,
        timestamp: nowLabel,
      });
      return;
    }

    const targetSession = await ensureSessionForViewDate();
    if (!targetSession) return;

    const evaluatedStatus = evaluateScanStatus(
      targetSession.session_date,
      targetSession.start_time,
      targetSession.grace_minutes,
      now
    );

    await onRecordAttendance({
      session: targetSession,
      studentId: student.id,
      status: evaluatedStatus,
      scanMethod: method,
      scannedAt: now.toISOString(),
      remarks: existing?.remarks ?? (sameCohort ? '' : `Cross-cohort (${student.program_code})`),
    });

    playScanCue(evaluatedStatus === 'Late' ? 'late' : 'present', soundEnabled);
    setLastFeedback({
      type: evaluatedStatus === 'Late' ? 'late' : 'present',
      title: `${evaluatedStatus}: ${student.full_name} (${student.student_code})`,
      subtitle: `${student.program_code} · ${student.year_level} · ${student.batch_section} checked in via ${method === 'qr' ? 'QR Scan' : 'Manual Code'}.`,
      timestamp: nowLabel,
    });
  };

  const handleManualRollCallStatus = async (
    student: Student,
    nextStatus: AttendanceStatus
  ) => {
    if (!selectedClass || isLocked) return;
    const targetSession = await ensureSessionForViewDate();
    if (!targetSession) return;
    const existing = attendanceByStudent.get(student.id);
    const draftRemark = remarkDrafts[student.id] ?? existing?.remarks ?? '';
    await onRecordAttendance({
      session: targetSession,
      studentId: student.id,
      status: nextStatus,
      scanMethod: existing?.scan_method ?? 'roll_call',
      scannedAt:
        existing?.scanned_at ??
        (nextStatus === 'Present' || nextStatus === 'Late' ? new Date().toISOString() : null),
      remarks: draftRemark,
    });
  };

  const handleSaveRemark = async (student: Student) => {
    if (!activeSession || isLocked) return;
    const existing = attendanceByStudent.get(student.id);
    if (!existing) return;
    const nextRemark = remarkDrafts[student.id] ?? '';
    await onRecordAttendance({
      session: activeSession,
      studentId: student.id,
      status: existing.status,
      scanMethod: existing.scan_method,
      scannedAt: existing.scanned_at,
      remarks: nextRemark.trim(),
    });
  };

  const filteredRoster = useMemo(() => {
    const q = rollCallSearch.trim().toLowerCase();
    return roster.filter(({ student, record }) => {
      if (rollCallStatusFilter === 'Pending' && record) return false;
      if (
        rollCallStatusFilter !== 'ALL' &&
        rollCallStatusFilter !== 'Pending' &&
        record?.status !== rollCallStatusFilter
      ) {
        return false;
      }
      if (q) {
        const match =
          student.full_name.toLowerCase().includes(q) ||
          student.student_code.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [roster, rollCallSearch, rollCallStatusFilter]);

  const handleFinalizeSession = async (markPendingAbsent: boolean) => {
    if (!selectedClass) return;
    setFinalizing(true);
    try {
      const targetSession = await ensureSessionForViewDate();
      if (!targetSession) return;
      const pendingIds = markPendingAbsent
        ? roster.filter((r) => !r.record).map((r) => r.student.id)
        : [];
      await onFinalizeOrReopen(targetSession, 'finalized', pendingIds);
    } finally {
      setFinalizing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* SESSION SETUP BAR */}
      <section className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-[var(--km-primary)] shrink-0" />
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-[var(--km-text)]">
              QR &amp; Roll Call
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setShowNewSessionForm((v) => !v)}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] px-3.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>{showNewSessionForm ? 'Close' : 'New Class'}</span>
          </button>
        </div>

        {showNewSessionForm && (
          <form
            onSubmit={handleCreateSession}
            className="rounded-xl border border-orange-200 dark:border-orange-900/60 bg-orange-50/50 dark:bg-orange-950/20 p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="sess-date" className="block text-[11px] font-semibold text-[var(--km-text)] mb-1">
                  Session Date
                </label>
                <input
                  id="sess-date"
                  type="date"
                  required
                  value={sessionDate}
                  onChange={(e) => setSessionDate(e.target.value)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                />
              </div>

              <div>
                <label htmlFor="sess-program" className="block text-[11px] font-semibold text-[var(--km-text)] mb-1">
                  Diploma Program
                </label>
                <select
                  id="sess-program"
                  value={programCode}
                  onChange={(e) => setProgramCode(e.target.value as ProgramCode)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                >
                  {availablePrograms.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="sess-year" className="block text-[11px] font-semibold text-[var(--km-text)] mb-1">
                  Year Level
                </label>
                <select
                  id="sess-year"
                  value={yearLevel}
                  onChange={(e) => setYearLevel(e.target.value as YearLevel)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                >
                  {YEAR_LEVELS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="sess-batch" className="block text-[11px] font-semibold text-[var(--km-text)] mb-1">
                  Batch / Section
                </label>
                <select
                  id="sess-batch"
                  value={batchSection}
                  onChange={(e) => setBatchSection(e.target.value)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                >
                  {batches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold text-[var(--km-text)] mb-1.5">
                Schedule Days
              </span>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Schedule days">
                {SCHEDULE_DAYS.map((day) => {
                  const selected = scheduleDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleScheduleDay(day)}
                      className={`min-h-[44px] sm:min-h-0 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--km-primary)] bg-[var(--km-primary)] text-white'
                          : 'border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text-muted)] hover:border-[var(--km-primary)] hover:text-[var(--km-text)]'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="lg:col-span-2">
                <label htmlFor="sess-subject" className="block text-[11px] font-semibold text-[var(--km-text)] mb-1">
                  Class / Subject Title *
                </label>
                <input
                  id="sess-subject"
                  type="text"
                  required
                  value={subjectTitle}
                  onChange={(e) => setSubjectTitle(e.target.value)}
                  placeholder="e.g., Microcontroller Interfacing Lab"
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)] placeholder:text-[var(--km-text-muted)]"
                />
              </div>

              <div>
                <label htmlFor="sess-start" className="block text-[11px] font-semibold text-[var(--km-text)] mb-1">
                  Start Time (Late Check)
                </label>
                <input
                  id="sess-start"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                />
              </div>

              <div>
                <label htmlFor="sess-end" className="block text-[11px] font-semibold text-[var(--km-text)] mb-1">
                  End Time
                </label>
                <input
                  id="sess-end"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                />
              </div>

              <div>
                <label htmlFor="sess-grace" className="block text-[11px] font-semibold text-[var(--km-text)] mb-1">
                  Grace Window (mins)
                </label>
                <input
                  id="sess-grace"
                  type="number"
                  min={0}
                  max={120}
                  value={graceMinutes}
                  onChange={(e) => setGraceMinutes(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewSessionForm(false)}
                className="rounded-lg border border-[var(--km-border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                {creating ? 'Starting…' : 'Launch Class Session'}
              </button>
            </div>
          </form>
        )}

        {/* Date Filter & Session Picker */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 flex-1 min-w-0">
            <div className="sm:col-span-4 lg:col-span-4">
              <label
                htmlFor="view-session-date"
                className="block text-[11px] font-semibold text-[var(--km-text-muted)] mb-1"
              >
                Attendance Date
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Calendar className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--km-text-muted)]" />
                  <input
                    id="view-session-date"
                    type="date"
                    value={viewDate}
                    onChange={(e) => {
                      const nextDate = e.target.value || today;
                      setLastFeedback(null);
                      setViewDate(nextDate);
                      setSessionDate(nextDate);
                    }}
                    className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)]/60 pl-8 pr-2.5 py-2 text-base sm:text-xs font-mono-tabular font-semibold text-[var(--km-text)] focus:border-[var(--km-primary)]"
                  />
                </div>
                {viewDate !== today && (
                  <button
                    type="button"
                    onClick={() => {
                      setLastFeedback(null);
                      setViewDate(today);
                      setSessionDate(today);
                    }}
                    className="inline-flex h-9 sm:h-[34px] items-center gap-1 rounded-lg border border-[var(--km-primary)] bg-orange-50 dark:bg-orange-950/40 px-2.5 text-[11px] font-semibold text-[var(--km-primary)] dark:text-orange-300 hover:bg-orange-100 cursor-pointer shrink-0"
                  >
                    Today
                  </button>
                )}
              </div>
            </div>

            <div className="sm:col-span-8 lg:col-span-8 min-w-0">
              <label
                htmlFor="sess-active"
                className="block text-[11px] font-semibold text-[var(--km-text-muted)] mb-1"
              >
                Class
              </label>
              <select
                id="sess-active"
                aria-label="Select class"
                value={selectedClass?.key ?? ''}
                onChange={(e) => {
                  setLastFeedback(null);
                  setSelectedClassKey(e.target.value);
                }}
                className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)]/60 px-3 py-2 text-base sm:text-xs font-semibold text-[var(--km-text)] focus:border-[var(--km-primary)]"
              >
                {classList.length === 0 ? (
                  <option value="">No classes yet</option>
                ) : (
                  classList.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.program_code} · {c.year_level} ({c.batch_section}) — {c.subject_title}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {selectedClass && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--km-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowCrossCohort}
                  onChange={(e) => setAllowCrossCohort(e.target.checked)}
                  className="rounded text-orange-600 accent-orange-600"
                />
                <span>Allow Cross-Cohort</span>
              </label>

              {selectedClass && onUpdateSession && (
                <button
                  type="button"
                  onClick={() => {
                    const target = activeSession ?? selectedClass;
                    setEditingSession(target);
                    setEditTitle(target.subject_title);
                    setEditDays(
                      target.schedule_days && target.schedule_days.length > 0
                        ? target.schedule_days
                        : [getShortDayFromYmd(target.session_date)]
                    );
                    setEditStartTime(target.start_time ?? '08:00');
                    setEditEndTime(target.end_time ?? '11:00');
                    setEditGraceMinutes(target.grace_minutes ?? DEFAULT_GRACE_MINUTES);
                  }}
                  title="Edit Subject / Schedule"
                  className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>
              )}

              {selectedClass && (
                <button
                  type="button"
                  onClick={() => setDeleteTargetSession(activeSession ?? selectedClass)}
                  title="Delete Session & Subject"
                  className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          )}
        </div>

        {selectedClass && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--km-border)]">
            <span className="inline-flex items-center gap-1 rounded border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/40 px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-[var(--km-primary)] dark:text-orange-300 mr-1">
              <Calendar className="h-3 w-3" />
              <span>
                {(activeSession?.schedule_days?.length
                  ? activeSession.schedule_days
                  : selectedClass.schedule_days?.length
                  ? selectedClass.schedule_days
                  : [getShortDayFromYmd((activeSession ?? selectedClass).session_date)]
                ).join(', ')}
              </span>
            </span>
            {recordedDatesForClass.length > 0 && (
              <>
                <span className="text-[11px] font-medium text-[var(--km-text-muted)] mr-1">
                  Recorded Dates:
                </span>
                {recordedDatesForClass.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setLastFeedback(null);
                      setViewDate(d);
                    }}
                    className={`rounded-md border px-2 py-0.5 font-mono-tabular text-[11px] font-semibold transition-colors cursor-pointer ${
                      viewDate === d
                        ? 'border-[var(--km-primary)] bg-[var(--km-primary)] text-white'
                        : 'border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] text-[var(--km-text)] hover:border-[var(--km-primary)]'
                    }`}
                  >
                    {d === today ? `${d} (Today)` : d}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </section>

      {!selectedClass && (
        <section className="rounded-lg border border-dashed border-[var(--km-border-strong)] bg-[var(--km-surface)] p-6 text-center space-y-3">
          <Calendar className="mx-auto h-6 w-6 text-[var(--km-primary)]" />
          <h3 className="text-sm font-bold text-[var(--km-text)]">No classes yet</h3>
          <button
            type="button"
            onClick={() => {
              setSessionDate(today);
              setShowNewSessionForm(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] px-4 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>New Class</span>
          </button>
        </section>
      )}

      {selectedClass && (
        <div className="space-y-4">
          {/* Mobile / Tablet Workbench Switcher (< xl) */}
          <div className="xl:hidden grid grid-cols-2 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-1">
            <button
              type="button"
              onClick={() => setMobilePane('scanner')}
              className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mobilePane === 'scanner'
                  ? 'bg-[var(--km-surface)] text-[var(--km-text)] border border-[var(--km-border)]'
                  : 'text-[var(--km-text-muted)] border border-transparent'
              }`}
            >
              QR Scanner
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('rollcall')}
              className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mobilePane === 'rollcall'
                  ? 'bg-[var(--km-surface)] text-[var(--km-text)] border border-[var(--km-border)]'
                  : 'text-[var(--km-text-muted)] border border-transparent'
              }`}
            >
              Roll Call Roster ({counters.total})
            </button>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* LEFT PANE: STUDENT QR SCAN-IN */}
            <div
              className={`xl:col-span-5 space-y-3 ${
                mobilePane === 'scanner' ? 'block' : 'hidden xl:block'
              }`}
            >
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--km-text)]">
                  QR Scanner
                </h3>
                {selectedClass.start_time && (
                  <span className="inline-flex items-center gap-1 font-mono-tabular text-[11px] text-[var(--km-text-muted)]">
                    <Clock className="h-3 w-3" />
                    Late after {formatHHMMTo12h(selectedClass.start_time)} (+{selectedClass.grace_minutes}m)
                  </span>
                )}
              </div>

              <QrScannerPanel
                disabled={isLocked}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((s) => !s)}
                onScanValue={handleScanValue}
                lastFeedback={lastFeedback}
              />
            </div>

            {/* RIGHT PANE: INSTRUCTOR ROLL CALL REVIEW & FINALIZATION */}
            <div
              className={`xl:col-span-7 space-y-3 ${
                mobilePane === 'rollcall' ? 'block' : 'hidden xl:block'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--km-text)]">
                  Roll Call · {viewDate === today ? formatSessionDateLabel(today) : formatSessionDateLabel(viewDate)}
                </h3>
                <span
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono-tabular text-[10px] font-bold ${
                    !isLocked
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {!isLocked ? (
                    <>
                      <Unlock className="h-3 w-3" /> {activeSession ? 'OPEN SESSION' : 'READY FOR SCANS'}
                    </>
                  ) : (
                    <>
                      <Lock className="h-3 w-3" /> FINALIZED{' '}
                      {activeSession?.finalized_at
                        ? `(${formatManilaDateTime(activeSession.finalized_at)})`
                        : ''}
                    </>
                  )}
                </span>
              </div>

              {selectedClass &&
                !isLocked &&
                viewDate === today &&
                selectedClass.end_time &&
                getManilaTimeHHMM() >= selectedClass.end_time &&
                counters.pending > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                    <span className="font-semibold">
                      Class ended at {formatHHMMTo12h(selectedClass.end_time)} · {counters.pending}{' '}
                      unscanned
                    </span>
                    <button
                      type="button"
                      disabled={finalizing}
                      onClick={() => void handleFinalizeSession(true)}
                      className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded-md bg-amber-600 hover:bg-amber-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Finalize &amp; Mark Absent</span>
                    </button>
                  </div>
                )}

              <div className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] p-4 space-y-4">
                {/* Session Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--km-border)] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        title={PROGRAM_MAP[selectedClass.program_code]?.name}
                        className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]"
                      >
                        {selectedClass.program_code}
                      </span>
                      <span className="text-xs font-semibold text-[var(--km-text-muted)]">
                        {selectedClass.year_level} · {selectedClass.batch_section}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/40 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[var(--km-primary)] dark:text-orange-300">
                        <Calendar className="h-3 w-3" />
                        <span>
                          {(activeSession?.schedule_days?.length
                            ? activeSession.schedule_days
                            : selectedClass.schedule_days?.length
                            ? selectedClass.schedule_days
                            : [getShortDayFromYmd((activeSession ?? selectedClass).session_date)]
                          ).join(', ')}
                        </span>
                      </span>
                    </div>
                    <h4 className="mt-1 text-sm font-bold text-[var(--km-text)]">
                      {selectedClass.subject_title}
                    </h4>
                  </div>

                <button
                  type="button"
                  onClick={() =>
                    void exportSessionRollCallToXlsx(
                      activeSession ?? { ...selectedClass, session_date: viewDate },
                      roster
                    )
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-3 text-xs font-semibold text-[var(--km-text)] hover:bg-slate-200 dark:hover:bg-slate-700 self-start cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Export (.xlsx)</span>
                </button>
              </div>

              {/* Live Summary Counters */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                {[
                  { label: 'Total', value: counters.total, cls: 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white' },
                  { label: 'Scanned', value: counters.scanned, cls: 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300' },
                  { label: 'Present', value: counters.present, cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300' },
                  { label: 'Late', value: counters.late, cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300' },
                  { label: 'Absent', value: counters.absent, cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300' },
                  { label: 'Excused', value: counters.excused, cls: 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300' },
                ].map((c) => (
                  <div key={c.label} className={`rounded-xl px-2 py-2 ${c.cls}`}>
                    <p className="text-base font-bold font-mono-tabular">{c.value}</p>
                    <p className="text-[10px] font-semibold uppercase tracking-wide opacity-80">
                      {c.label}
                    </p>
                  </div>
                ))}
              </div>

              {/* Dense Hairline-Divided Roll Call Roster */}
              {roster.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--km-border-strong)] p-6 text-center text-xs text-[var(--km-text-muted)]">
                  No students in cohort
                </div>
              ) : (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="text"
                      aria-label="Filter roll call students"
                      value={rollCallSearch}
                      onChange={(e) => setRollCallSearch(e.target.value)}
                      placeholder="Search student name or ID…"
                      className="flex-1 min-h-[40px] sm:min-h-0 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-1.5 text-base sm:text-xs text-[var(--km-text)] placeholder:text-[var(--km-text-muted)] focus:border-[var(--km-primary)]"
                    />
                    <div className="flex flex-wrap gap-1">
                      {(['ALL', 'Pending', 'Present', 'Late', 'Absent', 'Excused'] as const).map(
                        (st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setRollCallStatusFilter(st)}
                            className={`min-h-[36px] sm:min-h-0 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                              rollCallStatusFilter === st
                                ? 'bg-[var(--km-primary)] text-white'
                                : 'border border-[var(--km-border)] bg-[var(--km-surface-muted)] text-[var(--km-text-muted)] hover:text-[var(--km-text)]'
                            }`}
                          >
                            {st === 'ALL' ? 'All' : st}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--km-border)] divide-y divide-[var(--km-border)] max-h-[520px] overflow-y-auto">
                    {filteredRoster.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[var(--km-text-muted)]">
                        No matching students
                      </div>
                    ) : (
                      filteredRoster.map(({ student, record }) => {
                        const isScanned =
                          record?.scan_method === 'qr' ||
                          record?.scan_method === 'nfc' ||
                          record?.scan_method === 'manual_code';
                        const currentRemark = remarkDrafts[student.id] ?? record?.remarks ?? '';

                        return (
                          <div
                            key={student.id}
                            className="px-3 py-2.5 bg-[var(--km-surface)] hover:bg-[var(--km-surface-muted)]/40 transition-colors space-y-2"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-[var(--km-text)]">
                                  {student.full_name}
                                </span>
                                <span className="font-mono-tabular text-[11px] text-[var(--km-text-muted)]">
                                  {student.student_code}
                                </span>
                                {isScanned ? (
                                  <span className="inline-flex items-center gap-1 rounded bg-orange-100 dark:bg-orange-950/60 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-orange-800 dark:text-orange-300">
                                    <UserCheck className="h-3 w-3" />
                                    {formatManilaTime(record?.scanned_at)}
                                  </span>
                                ) : record ? (
                                  <span className="rounded bg-[var(--km-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--km-text-muted)]">
                                    Manual
                                  </span>
                                ) : (
                                  <span className="rounded bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                    Pending
                                  </span>
                                )}
                              </div>

                              {/* Segmented Status Controls */}
                              <div
                                className="inline-grid w-full sm:w-auto grid-cols-4 rounded-md border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] p-0.5 shrink-0"
                                role="group"
                                aria-label={`Attendance status for ${student.full_name}`}
                              >
                            {(['Present', 'Late', 'Absent', 'Excused'] as AttendanceStatus[]).map(
                              (st) => {
                                const selected = record?.status === st;
                                const activeStyles =
                                  st === 'Present'
                                    ? 'bg-emerald-600 text-white'
                                    : st === 'Late'
                                    ? 'bg-amber-600 text-white'
                                    : st === 'Absent'
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-slate-700 text-white dark:bg-slate-600';

                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    disabled={isLocked}
                                    aria-pressed={selected}
                                    onClick={() => void handleManualRollCallStatus(student, st)}
                                    className={`min-h-[40px] sm:min-h-[28px] rounded px-2 text-[11px] font-semibold transition-colors ${
                                      selected
                                        ? activeStyles
                                        : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)]'
                                    } disabled:opacity-60 cursor-pointer`}
                                  >
                                    {st}
                                  </button>
                                );
                              }
                            )}
                          </div>
                        </div>

                        {/* Inline Remark */}
                        <input
                          type="text"
                          aria-label={`Remark for ${student.full_name}`}
                          disabled={isLocked}
                          value={currentRemark}
                          onChange={(e) =>
                            setRemarkDrafts((prev) => ({
                              ...prev,
                              [student.id]: e.target.value,
                            }))
                          }
                          onBlur={() => void handleSaveRemark(student)}
                          placeholder="Remark (e.g., Forgot ID, Medical excuse)…"
                          className="w-full rounded-md border border-[var(--km-border)] bg-[var(--km-surface-muted)]/40 px-2.5 py-1 text-base sm:text-[11px] text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)] disabled:opacity-60"
                        />
                      </div>
                    );
                  })
                )}
                </div>
                </>
              )}

              {/* Finalize / Reopen Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                <p className="text-[11px] font-mono-tabular text-[var(--km-text-muted)]">
                  {counters.pending > 0 ? `${counters.pending} pending` : 'All accounted for'}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {!isLocked ? (
                    <>
                      {counters.pending > 0 && (
                        <button
                          type="button"
                          disabled={finalizing}
                          onClick={() => void handleFinalizeSession(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                        >
                          <ClipboardCheck className="h-4 w-4" />
                          <span>Finalize &amp; Mark Absent</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={finalizing}
                        onClick={() => void handleFinalizeSession(false)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2e2e30] dark:bg-[var(--km-primary)] hover:bg-[#3b3b3d] dark:hover:bg-[var(--km-primary-hover)] disabled:opacity-60 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Finalize</span>
                      </button>
                    </>
                  ) : (
                    activeSession && (
                      <button
                        type="button"
                        disabled={finalizing}
                        onClick={() => void onFinalizeOrReopen(activeSession, 'open', [])}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                      >
                        <Unlock className="h-4 w-4" />
                        <span>Reopen</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
          </div>
        </div>
      )}
      {editingSession && onUpdateSession && (
        <ModalDialog
          ariaLabel="Edit Subject and Session Schedule"
          onClose={() => !savingEdit && setEditingSession(null)}
          disabled={savingEdit}
          maxWidthClass="max-w-lg"
        >
          <div className="flex items-center justify-between border-b border-[var(--km-border)] px-5 py-4">
            <h3 className="text-base font-bold text-[var(--km-text)]">
              Edit Class / Subject
            </h3>
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => setEditingSession(null)}
              aria-label="Close edit subject modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!editTitle.trim()) return;
              setSavingEdit(true);
              try {
                await onUpdateSession(editingSession.id, {
                  subject_title: editTitle.trim(),
                  schedule_days: editDays,
                  start_time: editStartTime || null,
                  end_time: editEndTime || null,
                  grace_minutes: editGraceMinutes,
                });
                setEditingSession(null);
              } finally {
                setSavingEdit(false);
              }
            }}
            className="p-5 space-y-4"
          >
            <div>
              <label htmlFor="edit-sess-title" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                Subject Title *
              </label>
              <input
                id="edit-sess-title"
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm text-[var(--km-text)] focus:border-[var(--km-primary)]"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold text-[var(--km-text)] mb-1.5">
                Schedule Days
              </span>
              <div className="flex flex-wrap gap-1.5">
                {SCHEDULE_DAYS.map((day) => {
                  const selected = editDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setEditDays((prev) =>
                          prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
                        )
                      }
                      className={`min-h-[44px] sm:min-h-0 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--km-primary)] bg-[var(--km-primary)] text-white'
                          : 'border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text-muted)] hover:border-[var(--km-primary)]'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="edit-sess-start" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                  Start Time
                </label>
                <input
                  id="edit-sess-start"
                  type="time"
                  value={editStartTime}
                  onChange={(e) => setEditStartTime(e.target.value)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                />
              </div>
              <div>
                <label htmlFor="edit-sess-end" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                  End Time
                </label>
                <input
                  id="edit-sess-end"
                  type="time"
                  value={editEndTime}
                  onChange={(e) => setEditEndTime(e.target.value)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                />
              </div>
              <div>
                <label htmlFor="edit-sess-grace" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                  Grace (mins)
                </label>
                <input
                  id="edit-sess-grace"
                  type="number"
                  min={0}
                  max={120}
                  value={editGraceMinutes}
                  onChange={(e) => setEditGraceMinutes(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 py-2 text-base sm:text-xs text-[var(--km-text)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--km-border)]">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditingSession(null)}
                className="rounded-lg border border-[var(--km-border-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || !editTitle.trim()}
                className="rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {deleteTargetSession && (
        <ModalDialog
          ariaLabel="Confirm Delete Class Session"
          onClose={() => !deletingSession && setDeleteTargetSession(null)}
          disabled={deletingSession}
          maxWidthClass="max-w-md"
        >
          <div className="p-5 space-y-4">
            <h3 className="text-base font-bold text-[var(--km-text)]">
              Delete Class Session?
            </h3>
            <p className="text-xs text-[var(--km-text-muted)]">
              This will permanently delete{' '}
              <span className="font-semibold text-[var(--km-text)]">
                {deleteTargetSession.subject_title}
              </span>{' '}
              ({deleteTargetSession.session_date}) and{' '}
              {sessionAttendance.length > 0
                ? `all ${sessionAttendance.length} attendance record(s) linked to it`
                : 'its record'}{' '}
              from the MySQL database.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingSession}
                onClick={() => setDeleteTargetSession(null)}
                className="rounded-lg border border-[var(--km-border-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingSession}
                onClick={async () => {
                  setDeletingSession(true);
                  try {
                    await onDeleteSession(deleteTargetSession.id);
                    setDeleteTargetSession(null);
                  } finally {
                    setDeletingSession(false);
                  }
                }}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {deletingSession ? 'Deleting…' : 'Delete Session'}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </div>
  );
}
