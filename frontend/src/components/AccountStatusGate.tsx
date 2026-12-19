import { useState } from 'react';
import { Ban, Clock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { INSTITUTION_NAME, PROGRAM_MAP } from '../constants/programs';
import { useAuth } from '../contexts/AuthContext';
import type { UserProfile } from '../types';

interface AccountStatusGateProps {
  user: UserProfile;
}

export function AccountStatusGate({ user }: AccountStatusGateProps) {
  const { signOut, refreshProfile } = useAuth();
  const [checking, setChecking] = useState(false);

  const isRejected = user.approval_status === 'rejected' || user.is_active === false;

  const handleRefresh = async () => {
    setChecking(true);
    try {
      await refreshProfile();
    } finally {
      setChecking(false);
    }
  };

  return (
    <main className="min-h-dvh flex items-center justify-center bg-[var(--km-bg)] px-4 py-8">
      <div className="w-full max-w-md rounded-xl border border-[var(--km-border-strong)] bg-[var(--km-surface)] p-6 text-center space-y-4">
        <img
          src="/km100-logo.jpg"
          alt={INSTITUTION_NAME}
          width={64}
          height={64}
          decoding="async"
          fetchPriority="high"
          className="mx-auto h-16 w-16 rounded-full object-cover"
        />
        <div
          className={`mx-auto inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${
            isRejected
              ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300'
              : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300'
          }`}
        >
          {isRejected ? <Ban className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
          <span>{isRejected ? 'Rejected / Inactive' : 'Pending Review'}</span>
        </div>

        <div>
          <h1 className="text-lg font-bold tracking-tight text-[var(--km-text)]">
            {isRejected ? 'Instructor Access Denied' : 'Pending Admin Approval'}
          </h1>
          <p className="mt-1 text-xs font-medium text-[var(--km-text-muted)]">
            {INSTITUTION_NAME}
          </p>
          <p className="mt-2.5 text-xs text-[var(--km-text-muted)] leading-relaxed">
            {isRejected
              ? 'Your instructor account was rejected or deactivated. Contact the Registrar.'
              : 'Your instructor request is awaiting Admin approval.'}
          </p>
        </div>

        <div className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-3.5 text-left text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--km-text-muted)]">Applicant</span>
            <span className="font-semibold text-[var(--km-text)]">{user.full_name}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--km-text-muted)]">Email</span>
            <span className="font-mono-tabular text-[11px] text-[var(--km-text)] truncate">
              {user.email}
            </span>
          </div>
          <div className="flex items-start justify-between gap-2">
            <span className="text-[var(--km-text-muted)] shrink-0">Requested Courses</span>
            <div className="flex flex-wrap justify-end gap-1">
              {user.assigned_courses.length > 0 ? (
                user.assigned_courses.map((code) => (
                  <span
                    key={code}
                    title={PROGRAM_MAP[code]?.name}
                    className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[var(--km-text)]"
                  >
                    {code}
                  </span>
                ))
              ) : (
                <span className="text-[var(--km-text-muted)]">None specified</span>
              )}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--km-border)]">
            <span className="text-[var(--km-text-muted)]">Status</span>
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                isRejected
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              <ShieldAlert className="h-3 w-3" />
              {user.approval_status}
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          {!isRejected && (
            <button
              type="button"
              disabled={checking}
              onClick={() => void handleRefresh()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Checking…' : 'Check Approval Status'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </main>
  );
}
