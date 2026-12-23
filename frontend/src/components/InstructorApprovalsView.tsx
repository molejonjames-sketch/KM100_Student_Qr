import React, { Fragment, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { DIPLOMA_PROGRAMS, PROGRAM_MAP } from '../constants/programs';
import type { AdminAccountPayload, AdminCreationResult } from '../services/dataService';
import type { ApprovalStatus, ProgramCode, UserProfile } from '../types';
import { formatManilaDateTime } from '../utils/time';
import { InstructorSubjectsDrawer } from './InstructorSubjectsDrawer';
import { ModalDialog } from './ModalDialog';

interface InstructorApprovalsViewProps {
  currentUser: UserProfile;
  profiles: UserProfile[];
  onUpdateInstructor: (params: {
    targetId: string;
    approval_status?: ApprovalStatus;
    assigned_courses?: ProgramCode[];
    is_active?: boolean;
  }) => Promise<void>;
  onDeleteInstructor: (instructor: UserProfile) => Promise<void>;
  onDeleteAdmin: (admin: UserProfile) => Promise<void>;
  onCreateAdmin: (payload: AdminAccountPayload) => Promise<AdminCreationResult>;
  onResetStaffPassword: (targetId: string, newPassword: string) => Promise<void>;
}

type StaffFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'admin';

export function InstructorApprovalsView({
  currentUser,
  profiles,
  onUpdateInstructor,
  onDeleteInstructor,
  onDeleteAdmin,
  onCreateAdmin,
  onResetStaffPassword,
}: InstructorApprovalsViewProps) {
  const [statusFilter, setStatusFilter] = useState<StaffFilter>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingCoursesId, setEditingCoursesId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [drawerInstructor, setDrawerInstructor] = useState<UserProfile | null>(null);

  // Create Admin Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Reset Password Modal state
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const pendingCount = useMemo(
    () =>
      profiles.filter((p) => p.role === 'instructor' && p.approval_status === 'pending').length,
    [profiles]
  );

  const instructorCount = useMemo(
    () =>
      profiles.filter((p) => p.role === 'instructor' && p.approval_status === 'approved').length,
    [profiles]
  );

  const adminCount = useMemo(
    () => profiles.filter((p) => p.role === 'admin').length,
    [profiles]
  );

  const primaryAdminId = useMemo(() => {
    const approvedAdmins = profiles
      .filter((p) => p.role === 'admin' && p.approval_status === 'approved')
      .sort((a, b) => {
        const cmp = (a.created_at ?? '').localeCompare(b.created_at ?? '');
        return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
      });
    return approvedAdmins[0]?.id ?? null;
  }, [profiles]);

  const isPrimaryAdmin = Boolean(primaryAdminId && currentUser.id === primaryAdminId);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles
      .filter((p) => {
        if (statusFilter === 'admin' && p.role !== 'admin') return false;
        if (
          statusFilter !== 'all' &&
          statusFilter !== 'admin' &&
          (p.role !== 'instructor' || p.approval_status !== statusFilter)
        ) {
          return false;
        }
        if (q) {
          const match =
            p.full_name.toLowerCase().includes(q) ||
            p.email.toLowerCase().includes(q) ||
            p.role.toLowerCase().includes(q) ||
            p.assigned_courses.some((c) => c.toLowerCase().includes(q));
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Pending instructors first, then admins, then approved/rejected instructors
        const rank = (p: UserProfile) => {
          if (p.role === 'instructor' && p.approval_status === 'pending') return 0;
          if (p.role === 'admin') return 1;
          if (p.approval_status === 'approved') return 2;
          return 3;
        };
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        return (b.created_at ?? '').localeCompare(a.created_at ?? '');
      });
  }, [profiles, statusFilter, search]);

  const handleStatusChange = async (targetId: string, approval_status: ApprovalStatus) => {
    setBusyId(targetId);
    try {
      await onUpdateInstructor({
        targetId,
        approval_status,
        is_active: approval_status === 'approved',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (account: UserProfile) => {
    setBusyId(account.id);
    try {
      const nextActive = account.is_active === false;
      await onUpdateInstructor({
        targetId: account.id,
        is_active: nextActive,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleCourse = async (instructor: UserProfile, code: ProgramCode) => {
    setBusyId(instructor.id);
    try {
      const next = instructor.assigned_courses.includes(code)
        ? instructor.assigned_courses.filter((c) => c !== code)
        : [...instructor.assigned_courses, code];
      await onUpdateInstructor({ targetId: instructor.id, assigned_courses: next });
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.role === 'admin') {
        await onDeleteAdmin(deleteTarget);
      } else {
        await onDeleteInstructor(deleteTarget);
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const openCreateModal = () => {
    setAdminFullName('');
    setAdminEmail('');
    setAdminPassword('');
    setShowAdminPassword(false);
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleCreateAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!adminFullName.trim()) {
      setCreateError('Full name is required.');
      return;
    }
    if (!adminEmail.trim()) {
      setCreateError('Email address is required.');
      return;
    }
    if (adminPassword.length < 6) {
      setCreateError('Temporary password must be at least 6 characters.');
      return;
    }

    setCreatingAdmin(true);
    try {
      const res = await onCreateAdmin({
        fullName: adminFullName.trim(),
        email: adminEmail.trim(),
        password: adminPassword,
      });
      setCreateOpen(false);
      if (statusFilter !== 'all' && statusFilter !== 'admin') {
        setStatusFilter('all');
      }
      setSuccessNotice(
        res.requiresEmailConfirmation
          ? `Admin account created for ${adminFullName.trim()} (${adminEmail.trim()}). A confirmation email has been sent before they can sign in.`
          : `Admin account created for ${adminFullName.trim()} (${adminEmail.trim()}). They can now sign in with their temporary password.`
      );
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create Admin account.');
    } finally {
      setCreatingAdmin(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold tracking-tight text-[var(--km-text)]">
            Staff &amp; Approvals
          </h2>
          {pendingCount > 0 && (
            <span className="rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 font-mono-tabular text-[11px] font-bold">
              {pendingCount} Pending
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] px-3.5 text-xs font-semibold text-white cursor-pointer self-start sm:self-auto shrink-0"
        >
          <UserPlus className="h-4 w-4" />
          <span>+ Add Admin</span>
        </button>
      </div>

      {successNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{successNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessNotice(null)}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-0.5 self-start">
          {(
            [
              ['all', `All (${profiles.length})`],
              ['pending', `Pending (${pendingCount})`],
              ['approved', `Instructors (${instructorCount})`],
              ['rejected', 'Rejected'],
              ['admin', `Admins (${adminCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-[44px] sm:min-h-0 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                statusFilter === key
                  ? 'bg-[var(--km-surface)] text-[var(--km-text)] border border-[var(--km-border)] shadow-xs'
                  : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)] border border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--km-text-muted)]" />
          <input
            type="text"
            aria-label="Search staff account or program"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, or program…"
            className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-9 pr-3 py-1.5 text-base sm:text-xs text-[var(--km-text)] placeholder:text-[var(--km-text-muted)] focus:border-[var(--km-primary)]"
          />
        </div>
      </div>

      {/* Staff & Approval Queue Table */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--km-border-strong)] bg-[var(--km-surface)] p-8 text-center">
          <UserCheck className="mx-auto h-6 w-6 text-[var(--km-text-muted)]" />
          <p className="mt-2 text-xs font-semibold text-[var(--km-text)]">
            No matching staff
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] overflow-hidden">
          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-[var(--km-border)]">
            {filtered.map((account) => {
              const isBusy = busyId === account.id;
              const isAdminAccount = account.role === 'admin';
              const isEditingCourses = editingCoursesId === account.id;
              const statusBadge =
                account.approval_status === 'approved'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : account.approval_status === 'rejected'
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';

              return (
                <div
                  key={account.id}
                  onClick={isAdminAccount ? undefined : () => setDrawerInstructor(account)}
                  className={`p-3.5 space-y-3 ${
                    isAdminAccount ? '' : 'active:bg-[var(--km-surface-muted)]/60 cursor-pointer'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-semibold text-sm text-[var(--km-text)] truncate">
                          {account.full_name}
                        </p>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase ${
                            isAdminAccount
                              ? 'border-orange-200 bg-orange-50 text-[var(--km-primary)] dark:border-orange-900/60 dark:bg-orange-950/50 dark:text-orange-300'
                              : 'border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] text-[var(--km-text-muted)]'
                          }`}
                        >
                          {account.id === primaryAdminId ? 'PRIMARY ADMIN' : account.role}
                        </span>
                      </div>
                      <p className="font-mono-tabular text-[11px] text-[var(--km-text-muted)] mt-0.5 truncate">
                        {account.email}
                      </p>
                    </div>

                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusBadge}`}
                    >
                      {account.approval_status}
                    </span>
                  </div>

                  {!isAdminAccount && account.assigned_courses.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {account.assigned_courses.map((c) => (
                        <span
                          key={c}
                          className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  )}

                  {!isAdminAccount && (
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {account.approval_status !== 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(account.id, 'approved')}
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 text-xs font-semibold text-white cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Approve</span>
                        </button>
                      )}
                      {account.approval_status === 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleActive(account)}
                          className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                            account.is_active === false
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          <span>{account.is_active === false ? 'Activate' : 'Deactivate'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setEditingCoursesId(isEditingCourses ? null : account.id)
                        }
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 text-xs font-semibold text-[var(--km-text)] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{isEditingCourses ? 'Done' : 'Courses'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setResetTarget(account);
                          setResetPasswordValue('');
                          setResetError(null);
                          setShowResetPassword(false);
                        }}
                        aria-label={`Reset password for ${account.full_name}`}
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text)] cursor-pointer"
                      >
                        <KeyRound className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setDeleteTarget(account)}
                        aria-label={`Delete ${account.full_name}`}
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  {!isAdminAccount && isEditingCourses && (
                    <div
                      className="flex flex-wrap gap-1.5 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {DIPLOMA_PROGRAMS.map((prog) => {
                        const assigned = account.assigned_courses.includes(prog.code);
                        return (
                          <button
                            key={prog.code}
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleCourse(account, prog.code)}
                            className={`min-h-[36px] rounded-md border px-2.5 py-1 font-mono-tabular text-[11px] font-bold cursor-pointer ${
                              assigned
                                ? 'border-[var(--km-primary)] bg-[var(--km-primary)] text-white'
                                : 'border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text-muted)]'
                            }`}
                          >
                            {prog.code}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--km-border)] bg-[var(--km-surface-muted)] text-[11px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                  <th className="px-4 py-2.5">Staff Member</th>
                  <th className="px-3 py-2.5">Scope / Courses</th>
                  <th className="px-3 py-2.5">Created</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--km-border)]">
                {filtered.map((account) => {
                  const isBusy = busyId === account.id;
                  const isAdminAccount = account.role === 'admin';
                  const isEditingCourses = editingCoursesId === account.id;
                  const statusBadge =
                    account.approval_status === 'approved'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : account.approval_status === 'rejected'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';

                  return (
                    <Fragment key={account.id}>
                      <tr
                        onClick={
                          isAdminAccount ? undefined : () => setDrawerInstructor(account)
                        }
                        className={
                          isAdminAccount
                            ? 'hover:bg-[var(--km-surface-muted)]/50 transition-colors'
                            : 'hover:bg-slate-50 dark:hover:bg-[var(--km-surface-muted)]/60 cursor-pointer transition-colors'
                        }
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-[var(--km-text)]">
                              {account.full_name}
                            </p>
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase ${
                                isAdminAccount
                                  ? 'border-orange-200 bg-orange-50 text-[var(--km-primary)] dark:border-orange-900/60 dark:bg-orange-950/50 dark:text-orange-300'
                                  : 'border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] text-[var(--km-text-muted)]'
                              }`}
                            >
                              {account.id === primaryAdminId ? 'PRIMARY ADMIN' : account.role}
                            </span>
                          </div>
                          <p className="font-mono-tabular text-[11px] text-[var(--km-text-muted)] mt-0.5">
                            {account.email}
                          </p>
                        </td>

                        <td className="px-3 py-3">
                          {isAdminAccount ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--km-text-muted)]">
                              <ShieldCheck className="h-3.5 w-3.5 text-[var(--km-primary)]" />
                              All Programs
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1">
                              {account.assigned_courses.length > 0 ? (
                                account.assigned_courses.map((code) => (
                                  <span
                                    key={code}
                                    title={PROGRAM_MAP[code]?.name}
                                    className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[var(--km-text)]"
                                  >
                                    {code}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[11px] text-[var(--km-text-muted)]">
                                  None
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 whitespace-nowrap font-mono-tabular text-[11px] text-[var(--km-text-muted)]">
                          {formatManilaDateTime(account.created_at)}
                        </td>

                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusBadge}`}
                            >
                              {account.approval_status === 'pending' && (
                                <Clock className="h-3 w-3" />
                              )}
                              {account.approval_status}
                            </span>
                            {account.is_active === false && (
                              <span className="inline-flex items-center rounded bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                                Inactive
                              </span>
                            )}
                          </div>
                        </td>

                        <td
                          className="px-4 py-3 whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isAdminAccount ? (
                            account.id === primaryAdminId ? (
                              <div className="text-right text-[11px] font-semibold text-[var(--km-text-muted)]">
                                Protected
                              </div>
                            ) : isPrimaryAdmin ? (
                              <div className="flex items-center justify-end">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setDeleteTarget(account)}
                                  aria-label={`Delete Admin ${account.full_name}`}
                                  title="Delete Admin"
                                  className="inline-flex h-8 items-center gap-1 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-2.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-50 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            ) : (
                              <div className="text-right text-[11px] text-[var(--km-text-muted)]">
                                Protected
                              </div>
                            )
                          ) : (
                            <div className="flex items-center justify-end gap-1.5">
                              {account.approval_status !== 'approved' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleStatusChange(account.id, 'approved');
                                  }}
                                  className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Approve</span>
                                </button>
                              )}

                              {account.approval_status === 'pending' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleStatusChange(account.id, 'rejected');
                                  }}
                                  className="inline-flex h-8 items-center gap-1 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50 px-2.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 cursor-pointer"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  <span>Reject</span>
                                </button>
                              )}

                              {account.approval_status === 'approved' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleToggleActive(account);
                                  }}
                                  className={`inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold disabled:opacity-50 cursor-pointer ${
                                    account.is_active === false
                                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                                      : 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                                  }`}
                                >
                                  {account.is_active === false ? (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  ) : (
                                    <XCircle className="h-3.5 w-3.5" />
                                  )}
                                  <span>
                                    {account.is_active === false ? 'Activate' : 'Deactivate'}
                                  </span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingCoursesId(isEditingCourses ? null : account.id);
                                }}
                                className={`inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold cursor-pointer ${
                                  isEditingCourses
                                    ? 'border-[var(--km-primary)] bg-orange-50 dark:bg-orange-950/40 text-[var(--km-primary)]'
                                    : 'border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text)] hover:bg-[var(--km-surface-muted)]'
                                }`}
                              >
                                {isEditingCourses ? (
                                  <X className="h-3.5 w-3.5" />
                                ) : (
                                  <Pencil className="h-3.5 w-3.5" />
                                )}
                                <span>{isEditingCourses ? 'Done' : 'Courses'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setResetTarget(account);
                                  setResetPasswordValue('');
                                  setResetError(null);
                                  setShowResetPassword(false);
                                }}
                                aria-label={`Reset password for ${account.full_name}`}
                                title="Reset Password"
                                className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-md border border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] disabled:opacity-50 cursor-pointer"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteTarget(account);
                                }}
                                aria-label={`Delete ${account.full_name}`}
                                title="Delete Instructor Account"
                                className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>

                      {!isAdminAccount && isEditingCourses && (
                        <tr className="bg-[var(--km-surface-muted)]/60">
                          <td colSpan={5} className="px-4 py-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-[var(--km-text-muted)]">
                                Assigned courses:
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {DIPLOMA_PROGRAMS.map((prog) => {
                                  const assigned = account.assigned_courses.includes(prog.code);
                                  return (
                                    <button
                                      key={prog.code}
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleToggleCourse(account, prog.code)}
                                      title={prog.name}
                                      className={`rounded-md border px-2.5 py-1 font-mono-tabular text-[11px] font-bold transition-colors cursor-pointer ${
                                        assigned
                                          ? 'border-[var(--km-primary)] bg-[var(--km-primary)] text-white'
                                          : 'border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text-muted)] hover:border-[var(--km-primary)] hover:text-[var(--km-text)]'
                                      }`}
                                    >
                                      {prog.code}
                                    </button>
                                  );
                                })}
                              </div>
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

      {/* Create Admin Account Modal */}
      {createOpen && (
        <ModalDialog
          ariaLabel="Create Admin Account"
          onClose={() => setCreateOpen(false)}
          disabled={creatingAdmin}
          maxWidthClass="max-w-md"
          className="overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[var(--km-border)] px-5 py-4">
            <h3 className="text-base font-bold text-[var(--km-text)]">
              Add Admin
            </h3>
            <button
              type="button"
              disabled={creatingAdmin}
              onClick={() => setCreateOpen(false)}
              aria-label="Close modal"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleCreateAdminSubmit} className="p-5 space-y-4">
            {createError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{createError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="admin-create-name"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1.5"
              >
                Full Name *
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="admin-create-name"
                  type="text"
                  required
                  value={adminFullName}
                  onChange={(e) => setAdminFullName(e.target.value)}
                  placeholder="e.g., Maria Clara Santos"
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-10 pr-3 py-2 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-create-email"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1.5"
              >
                Staff Email *
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="admin-create-email"
                  type="email"
                  required
                  autoComplete="off"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="namekm100@gmail.com"
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-10 pr-3 py-2 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-create-password"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1.5"
              >
                Temporary Password *
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="admin-create-password"
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Min. 6 characters"
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-10 pr-10 py-2 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)]"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword((prev) => !prev)}
                  aria-label={showAdminPassword ? 'Hide temporary password' : 'Show temporary password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-[var(--km-text-muted)] hover:text-[var(--km-text)] cursor-pointer"
                >
                  {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--km-border)] pt-4">
              <button
                type="button"
                disabled={creatingAdmin}
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-[var(--km-border-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingAdmin}
                className="rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {creatingAdmin ? 'Creating…' : 'Create Admin Account'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {deleteTarget && (
        <ModalDialog
          ariaLabel={
            deleteTarget.role === 'admin'
              ? 'Confirm Delete Admin Account'
              : 'Confirm Delete Instructor Account'
          }
          onClose={() => setDeleteTarget(null)}
          disabled={deleting}
          className="p-5"
        >
          <h3 className="text-base font-bold text-[var(--km-text)]">
            {deleteTarget.role === 'admin'
              ? 'Delete Admin Account?'
              : 'Delete Instructor Account?'}
          </h3>
          <p className="mt-2 text-xs text-[var(--km-text-muted)] leading-relaxed">
            You are about to permanently delete{' '}
            <span className="font-bold text-[var(--km-text)]">
              {deleteTarget.full_name} ({deleteTarget.email})
            </span>
            .{' '}
            {deleteTarget.role === 'admin'
              ? 'Their login access and Admin profile will be permanently removed from authentication and staff records.'
              : 'Their login access and instructor profile will be removed, while historical class session logs are preserved.'}
          </p>
          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="rounded-lg border border-[var(--km-border-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {deleting ? 'Deleting…' : 'Delete Account'}
            </button>
          </div>
        </ModalDialog>
      )}

      {resetTarget && (
        <ModalDialog
          ariaLabel="Reset Staff Password"
          onClose={() => setResetTarget(null)}
          disabled={resettingPassword}
          className="p-5"
        >
          <h3 className="text-base font-bold text-[var(--km-text)]">
            Reset Staff Password
          </h3>
          <p className="mt-1 text-xs text-[var(--km-text-muted)]">
            Set a new temporary password for{' '}
            <span className="font-bold text-[var(--km-text)]">
              {resetTarget.full_name} ({resetTarget.email})
            </span>
            . Active sessions for this user will be signed out.
          </p>

          <form
            className="mt-4 space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setResetError(null);
              if (resetPasswordValue.length < 6) {
                setResetError('Temporary password must be at least 6 characters.');
                return;
              }
              setResettingPassword(true);
              try {
                await onResetStaffPassword(resetTarget.id, resetPasswordValue);
                setSuccessNotice(`Password reset for ${resetTarget.full_name}.`);
                setResetTarget(null);
                setResetPasswordValue('');
              } catch (err) {
                setResetError(err instanceof Error ? err.message : 'Failed to reset password.');
              } finally {
                setResettingPassword(false);
              }
            }}
          >
            <div>
              <label htmlFor="reset-temp-password" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                New Temporary Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--km-text-muted)]" />
                <input
                  id="reset-temp-password"
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={resetPasswordValue}
                  onChange={(e) => setResetPasswordValue(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-9 pr-10 py-2 text-xs text-[var(--km-text)]"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--km-text-muted)] hover:text-[var(--km-text)] cursor-pointer"
                  aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                >
                  {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {resetError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{resetError}</span>
              </div>
            )}

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={resettingPassword}
                onClick={() => setResetTarget(null)}
                className="rounded-lg border border-[var(--km-border-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resettingPassword}
                className="rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {resettingPassword ? 'Resetting…' : 'Reset Password'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {drawerInstructor && (
        <InstructorSubjectsDrawer
          instructor={drawerInstructor}
          onClose={() => setDrawerInstructor(null)}
        />
      )}
    </div>
  );
}
