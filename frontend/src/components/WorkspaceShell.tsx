import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  LayoutDashboard,
  LogOut,
  Moon,
  QrCode,
  Sun,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import { INSTITUTION_NAME } from '../constants/programs';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  addBatchSection,
  adminResetStaffPassword,
  createAdminAccountByAdmin,
  createClassSession,
  createStudent,
  deleteAdminAccount,
  deleteClassSession,
  deleteInstructorAccount,
  deleteStudentCascade,
  fetchAppData,
  finalizeOrReopenSession,
  regenerateStudentQrToken,
  removeBatchSection,
  renameBatchSection,
  resetDemoDatabase,
  subscribeToRealtimeUpdates,
  updateClassSession,
  updateInstructorProfile,
  updateStudent,
  upsertAttendanceRecord,
  type AdminAccountPayload,
  type AdminCreationResult,
  type AppDataBundle,
  type SessionPayload,
  type StudentPayload,
} from '../services/dataService';
import type {
  ApprovalStatus,
  AttendanceStatus,
  ClassSession,
  ProgramCode,
  ScanMethod,
  Student,
  UserProfile,
} from '../types';
import { computeDashboardKPIs } from '../utils/analytics';
import { getManilaDateString } from '../utils/time';
import { DashboardView } from './DashboardView';
import { KpiBar, LiveStatusStrip } from './KpiBar';
import { ProfileModal } from './ProfileModal';

const AttendanceLogsView = lazy(() =>
  import('./AttendanceLogsView').then((m) => ({ default: m.AttendanceLogsView }))
);
const AttendanceWorkflowView = lazy(() =>
  import('./AttendanceWorkflowView').then((m) => ({ default: m.AttendanceWorkflowView }))
);
const InstructorApprovalsView = lazy(() =>
  import('./InstructorApprovalsView').then((m) => ({ default: m.InstructorApprovalsView }))
);
const ProgramsBatchesView = lazy(() =>
  import('./ProgramsBatchesView').then((m) => ({ default: m.ProgramsBatchesView }))
);
const StudentDirectoryView = lazy(() =>
  import('./StudentDirectoryView').then((m) => ({ default: m.StudentDirectoryView }))
);

type TabKey = 'dashboard' | 'attendance' | 'students' | 'programs' | 'approvals' | 'logs';

interface WorkspaceShellProps {
  user: UserProfile;
}

const TAB_STORAGE_KEY = 'km100-student-qr:active-tab';
const ADMIN_TABS: TabKey[] = ['dashboard', 'attendance', 'students', 'programs', 'approvals', 'logs'];
const INSTRUCTOR_TABS: TabKey[] = ['attendance', 'logs'];

function getInitialTab(isAdmin: boolean): TabKey {
  const fallback: TabKey = isAdmin ? 'dashboard' : 'attendance';
  const allowed = isAdmin ? ADMIN_TABS : INSTRUCTOR_TABS;
  try {
    const saved = window.localStorage.getItem(TAB_STORAGE_KEY) as TabKey | null;
    if (saved && allowed.includes(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

export function WorkspaceShell({ user }: WorkspaceShellProps) {
  const { signOut, isDemoMode, authNotice, clearAuthNotice, refreshProfile } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const isAdmin = user.role === 'admin';

  const [activeTab, setActiveTab] = useState<TabKey>(() => getInitialTab(isAdmin));

  useEffect(() => {
    try {
      window.localStorage.setItem(TAB_STORAGE_KEY, activeTab);
    } catch {
      // Ignore storage errors
    }
  }, [activeTab]);
  const [data, setData] = useState<AppDataBundle>({
    students: [],
    sessions: [],
    attendance: [],
    batches: [],
    profiles: [],
  });
  const [loadingData, setLoadingData] = useState(true);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const userInitials = useMemo(() => {
    const parts = user.full_name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'KM';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [user.full_name]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  const loadData = useCallback(async () => {
    try {
      const bundle = await fetchAppData(user);
      setData(bundle);
      const today = getManilaDateString();
      setSelectedSessionId((prev) =>
        prev && bundle.sessions.some((s) => s.id === prev)
          ? prev
          : bundle.sessions.find((s) => s.session_date === today)?.id ?? null
      );
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Failed to load workspace data');
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    void loadData();
    const unsubscribe = subscribeToRealtimeUpdates(() => {
      void loadData();
    });
    return () => unsubscribe();
  }, [loadData]);

  const kpis = useMemo(
    () => computeDashboardKPIs(data.students, data.sessions, data.attendance),
    [data.students, data.sessions, data.attendance]
  );

  const pendingInstructorCount = useMemo(
    () =>
      data.profiles.filter(
        (p) => p.role === 'instructor' && p.approval_status === 'pending'
      ).length,
    [data.profiles]
  );

  const navItems = useMemo(() => {
    const base: Array<{
      key: TabKey;
      label: string;
      shortLabel: string;
      icon: typeof LayoutDashboard;
      badge?: number;
    }> = [
      { key: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
      ...(!isAdmin
        ? [{ key: 'attendance' as TabKey, label: 'QR & Roll Call', shortLabel: 'Scan', icon: QrCode }]
        : []),
      { key: 'students', label: 'Students', shortLabel: 'Students', icon: Users },
      { key: 'logs', label: 'Attendance & Hours', shortLabel: 'Hours', icon: BarChart3 },
    ];
    if (isAdmin) {
      base.splice(2, 0, {
        key: 'programs',
        label: 'Programs & Batches',
        shortLabel: 'Programs',
        icon: BookOpen,
      });
      base.splice(3, 0, {
        key: 'approvals',
        label: 'Staff & Approvals',
        shortLabel: 'Staff',
        icon: UserCheck,
        badge: pendingInstructorCount,
      });
    }
    return base;
  }, [isAdmin, pendingInstructorCount]);

  const runAction = async (fn: () => Promise<void>) => {
    setToastError(null);
    try {
      await fn();
      await loadData();
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Operation failed');
    }
  };

  const handleSaveStudent = async (payload: StudentPayload, existingId?: string) => {
    await runAction(async () => {
      if (existingId) {
        await updateStudent(existingId, payload, user);
      } else {
        await createStudent(payload, user);
      }
    });
  };

  const handleToggleStudentStatus = async (student: Student) => {
    await runAction(async () => {
      await updateStudent(
        student.id,
        { status: student.status === 'Active' ? 'Inactive' : 'Active' },
        user
      );
    });
  };

  const handleReissueToken = async (student: Student): Promise<Student> => {
    const updated = await regenerateStudentQrToken(student.id, user);
    await loadData();
    return updated;
  };

  const handleDeleteStudent = async (student: Student) => {
    await runAction(async () => {
      await deleteStudentCascade(student.id, user);
    });
  };

  const handleAddBatch = async (batchName: string) => {
    await runAction(async () => {
      await addBatchSection(batchName, user);
    });
  };

  const handleRenameBatch = async (oldName: string, newName: string) => {
    await runAction(async () => {
      await renameBatchSection(oldName, newName, user);
    });
  };

  const handleRemoveBatch = async (batchName: string) => {
    await runAction(async () => {
      await removeBatchSection(batchName, user);
    });
  };

  const handleResetDemo = async () => {
    await runAction(async () => {
      const fresh = await resetDemoDatabase(user);
      setData(fresh);
      setSelectedSessionId(fresh.sessions[0]?.id ?? null);
    });
  };

  const handleCreateSession = async (payload: SessionPayload): Promise<ClassSession> => {
    const created = await createClassSession(payload);
    await loadData();
    return created;
  };

  const handleUpdateSession = async (
    sessionId: string,
    payload: {
      subject_title?: string;
      schedule_days?: string[];
      start_time?: string | null;
      end_time?: string | null;
      grace_minutes?: number;
    }
  ) => {
    await runAction(async () => {
      await updateClassSession(sessionId, payload);
    });
  };

  const handleRecordAttendance = async (params: {
    session: ClassSession;
    studentId: string;
    status: AttendanceStatus;
    scanMethod: ScanMethod;
    scannedAt?: string | null;
    remarks?: string;
  }) => {
    await runAction(async () => {
      await upsertAttendanceRecord({
        ...params,
        recordedBy: user.id,
      });
    });
  };

  const handleFinalizeOrReopen = async (
    session: ClassSession,
    action: 'finalized' | 'open',
    pendingIds: string[]
  ) => {
    await runAction(async () => {
      await finalizeOrReopenSession(session, action, user, pendingIds);
    });
  };

  const handleDeleteSession = async (sessionId: string) => {
    await runAction(async () => {
      await deleteClassSession(sessionId, user);
    });
  };

  const handleUpdateInstructor = async (params: {
    targetId: string;
    approval_status?: ApprovalStatus;
    assigned_courses?: ProgramCode[];
    is_active?: boolean;
  }) => {
    await runAction(async () => {
      await updateInstructorProfile(params, user);
    });
  };

  const handleDeleteInstructor = async (instructor: UserProfile) => {
    await runAction(async () => {
      await deleteInstructorAccount(instructor.id, user);
    });
  };

  const handleDeleteAdmin = async (admin: UserProfile) => {
    await runAction(async () => {
      await deleteAdminAccount(admin.id, user);
    });
  };

  const handleCreateAdmin = async (
    payload: AdminAccountPayload
  ): Promise<AdminCreationResult> => {
    const res = await createAdminAccountByAdmin(payload, user);
    await loadData();
    return res;
  };

  const handleResetStaffPassword = async (targetId: string, newPassword: string) => {
    await runAction(async () => {
      await adminResetStaffPassword(targetId, newPassword, user);
    });
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--km-bg)] text-[var(--km-text)] animate-workspace-enter pb-24 md:pb-0">
      {/* Sticky Top Header — Sign Out & Controls always visible on mobile and desktop */}
      <header className="sticky top-0 z-40 border-b border-[var(--km-border)] bg-[var(--km-surface)]">
        <div className="w-full px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveTab(isAdmin ? 'dashboard' : 'attendance')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--km-primary)]"
          >
            <img
              src="/km100-logo.jpg"
              alt={INSTITUTION_NAME}
              width={32}
              height={32}
              decoding="async"
              fetchPriority="high"
              className="h-8 w-8 rounded-full object-cover shrink-0"
            />
            <span className="text-sm font-bold tracking-tight text-[var(--km-text)] truncate">
              <span className="sm:hidden">KM100 QR</span>
              <span className="hidden sm:inline">KM100 Attendance</span>
            </span>
          </button>

          {/* Right Controls: Circular Account Avatar & Dropdown */}
          <div className="flex items-center shrink-0">
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setAccountMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-label={`Account menu for ${user.full_name}`}
                title={`${user.full_name} (${user.role})`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] text-xs font-bold text-white cursor-pointer transition-colors overflow-hidden ring-2 ring-transparent focus-visible:ring-[var(--km-primary)]"
              >
                {user.photo_url ? (
                  <img
                    src={user.photo_url}
                    alt={user.full_name}
                    className="h-9 w-9 rounded-full object-cover"
                  />
                ) : (
                  userInitials
                )}
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  aria-label="Account options"
                  className="absolute right-0 mt-1.5 w-60 rounded-xl border border-[var(--km-border-strong)] bg-[var(--km-surface)] shadow-xl py-1.5 z-50"
                >
                  <div className="px-3 py-2 border-b border-[var(--km-border)]">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[var(--km-text)] truncate">
                        {user.full_name}
                      </p>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono-tabular text-[9px] font-bold uppercase tracking-wide shrink-0 ${
                          isAdmin
                            ? 'bg-orange-50 text-[#C2410C] dark:bg-orange-950/50 dark:text-orange-300'
                            : 'bg-[var(--km-surface-muted)] text-[var(--km-text-muted)]'
                        }`}
                      >
                        {user.role}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--km-text-muted)] truncate">
                      {user.email}
                    </p>
                  </div>

                  <div className="p-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setProfileOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer text-left"
                    >
                      <User className="h-3.5 w-3.5 text-[var(--km-text-muted)]" />
                      <span>My Profile &amp; Password</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={toggleTheme}
                      className="w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer text-left"
                    >
                      <span className="flex items-center gap-2.5">
                        {theme === 'dark' ? (
                          <Sun className="h-3.5 w-3.5 text-amber-400" />
                        ) : (
                          <Moon className="h-3.5 w-3.5 text-[var(--km-text-muted)]" />
                        )}
                        <span>Appearance</span>
                      </span>
                      <span className="rounded bg-[var(--km-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--km-text-muted)]">
                        {theme === 'dark' ? 'Dark' : 'Light'}
                      </span>
                    </button>
                  </div>

                  <div className="my-1 border-t border-[var(--km-border)]" />

                  <div className="p-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        void signOut();
                      }}
                      className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer text-left"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Body with Desktop Sidebar */}
      <div className="w-full flex-1 flex">
        {/* Desktop Sidebar (sticky below 56px header so it stays visible while scrolling) */}
        <aside className="hidden md:flex sticky top-14 h-[calc(100dvh-3.5rem)] self-start overflow-y-auto w-60 shrink-0 flex-col justify-between border-r border-[var(--km-border)] bg-[var(--km-surface)] p-3.5">
          <nav aria-label="Primary Sidebar Navigation" className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`w-full min-h-[42px] flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--km-primary)] text-white'
                      : 'text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] hover:text-[var(--km-text)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate flex-1 text-left">{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        active
                          ? 'bg-white text-orange-600'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Workspace Main Pane */}
        <main className="flex-1 min-w-0 p-3.5 sm:p-5 lg:p-6 space-y-5">
          {authNotice && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
            >
              <span>{authNotice}</span>
              <button
                type="button"
                onClick={clearAuthNotice}
                className="font-semibold underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {toastError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
            >
              <span>{toastError}</span>
              <button
                type="button"
                onClick={() => setToastError(null)}
                className="font-bold hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Full Executive KPI Cards on Dashboard only; compact Live Status Strip on all other pages */}
          {activeTab === 'dashboard' ? <KpiBar kpis={kpis} /> : <LiveStatusStrip kpis={kpis} />}

          {loadingData ? (
            <div className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface)] p-8 text-center text-xs text-[var(--km-text-muted)]">
              Loading KM100 workspace…
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface)] p-8 text-center text-xs text-[var(--km-text-muted)]">
                  Loading view…
                </div>
              }
            >
              {activeTab === 'dashboard' && (
                <DashboardView
                  user={user}
                  students={data.students}
                  sessions={data.sessions}
                  attendance={data.attendance}
                  onNavigate={(tab) => setActiveTab(tab)}
                  onOpenSession={(sid) => {
                    setSelectedSessionId(sid);
                    setActiveTab('attendance');
                  }}
                />
              )}

              {activeTab === 'attendance' && !isAdmin && (
                <AttendanceWorkflowView
                  user={user}
                  students={data.students}
                  sessions={data.sessions}
                  attendance={data.attendance}
                  batches={data.batches}
                  selectedSessionId={selectedSessionId}
                  onSelectSession={setSelectedSessionId}
                  onCreateSession={handleCreateSession}
                  onUpdateSession={handleUpdateSession}
                  onRecordAttendance={handleRecordAttendance}
                  onFinalizeOrReopen={handleFinalizeOrReopen}
                  onDeleteSession={handleDeleteSession}
                />
              )}

              {activeTab === 'students' && (
                <StudentDirectoryView
                  students={data.students}
                  batches={data.batches}
                  isAdmin={isAdmin}
                  onSaveStudent={handleSaveStudent}
                  onToggleStatus={handleToggleStudentStatus}
                  onReissueToken={handleReissueToken}
                  onDeleteStudent={handleDeleteStudent}
                />
              )}

              {activeTab === 'programs' && isAdmin && (
                <ProgramsBatchesView
                  students={data.students}
                  batches={data.batches}
                  isAdmin={isAdmin}
                  isDemoMode={isDemoMode}
                  onAddBatch={handleAddBatch}
                  onRenameBatch={handleRenameBatch}
                  onRemoveBatch={handleRemoveBatch}
                  onResetDemo={handleResetDemo}
                />
              )}

              {activeTab === 'approvals' && isAdmin && (
                <InstructorApprovalsView
                  currentUser={user}
                  profiles={data.profiles}
                  onUpdateInstructor={handleUpdateInstructor}
                  onDeleteInstructor={handleDeleteInstructor}
                  onDeleteAdmin={handleDeleteAdmin}
                  onCreateAdmin={handleCreateAdmin}
                  onResetStaffPassword={handleResetStaffPassword}
                />
              )}

              {activeTab === 'logs' && (
                <AttendanceLogsView
                  user={user}
                  students={data.students}
                  sessions={data.sessions}
                  attendance={data.attendance}
                />
              )}
            </Suspense>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar — Always visible & unclipped on mobile viewports */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--km-border)] bg-[var(--km-surface)] pb-[env(safe-area-inset-bottom)]"
      >
        <div
          className={`grid ${
            navItems.length === 6
              ? 'grid-cols-6'
              : navItems.length === 5
              ? 'grid-cols-5'
              : navItems.length === 4
              ? 'grid-cols-4'
              : 'grid-cols-3'
          } h-16 px-1`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'text-orange-600 dark:text-orange-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute top-1.5 right-2 rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white leading-tight">
                    {item.badge}
                  </span>
                )}
                <span className="truncate max-w-full px-0.5">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {profileOpen && (
        <ProfileModal
          user={user}
          onClose={() => setProfileOpen(false)}
          onProfileUpdated={refreshProfile}
        />
      )}
    </div>
  );
}
