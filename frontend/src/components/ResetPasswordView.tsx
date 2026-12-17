import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  Sun,
} from 'lucide-react';
import { INSTITUTION_NAME } from '../constants/programs';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

export function ResetPasswordView() {
  const { updatePassword, cancelPasswordRecovery } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter both fields.');
      return;
    }

    setSubmitting(true);
    try {
      await updatePassword(newPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col justify-center bg-[var(--km-bg)] px-4 py-8 transition-colors">
      <div className="absolute top-4 right-4">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle light or dark mode"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] transition-colors cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-600" />
          )}
          <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
        </button>
      </div>

      <main className="mx-auto w-full max-w-md">
        <div className="mb-5 text-center">
          <img
            src="/km100-logo.jpg"
            alt={INSTITUTION_NAME}
            width={72}
            height={72}
            decoding="async"
            fetchPriority="high"
            className="mx-auto mb-3 h-18 w-18 rounded-full object-cover"
          />
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--km-text)]">
            Create New Password
          </h1>
          <p className="mt-1 text-xs font-medium text-[var(--km-text-muted)]">
            {INSTITUTION_NAME}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--km-border-strong)] bg-[var(--km-surface)] p-5 sm:p-6">
          <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-3 text-xs text-[var(--km-text-muted)]">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--km-primary)]" />
            <span>
              Choose a strong new password (minimum 6 characters) to complete your account recovery.
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="reset-new-password"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1.5"
              >
                New Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="reset-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 6 characters"
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-10 pr-10 py-2.5 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)] focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-[var(--km-text-muted)] hover:text-[var(--km-text)] cursor-pointer"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="reset-confirm-password"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1.5"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="reset-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-10 pr-10 py-2.5 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)] focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                  }
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-[var(--km-text-muted)] hover:text-[var(--km-text)] cursor-pointer"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              {submitting ? 'Updating Password…' : 'Update Password'}
            </button>
          </form>

          <div className="mt-4 pt-4 border-t border-[var(--km-border)] text-center">
            <button
              type="button"
              onClick={() => void cancelPasswordRecovery()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--km-text-muted)] hover:text-[var(--km-text)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Cancel &amp; Back to Sign In</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
