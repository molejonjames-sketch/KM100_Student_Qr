import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  User,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { DIPLOMA_PROGRAMS, INSTITUTION_NAME, SYSTEM_TITLE } from '../constants/programs';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import type { ProgramCode } from '../types';

export function LoginView() {
  const {
    signIn,
    requestInstructor,
    bootstrapInitialAdmin,
    sendPasswordReset,
    enterDemoRecovery,
    hasApprovedAdmin,
    authNotice,
    clearAuthNotice,
    isDemoMode,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [mode, setMode] = useState<'signin' | 'request' | 'forgot' | 'setup-admin'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [assignedCourses, setAssignedCourses] = useState<ProgramCode[]>(['DCET']);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!hasApprovedAdmin) {
      setMode('setup-admin');
    } else if (mode === 'setup-admin') {
      setMode('signin');
    }
  }, [hasApprovedAdmin]);

  const switchMode = (next: 'signin' | 'request' | 'forgot' | 'setup-admin') => {
    if (next === 'setup-admin' && hasApprovedAdmin) return;
    setMode(next);
    setError(null);
    setInfoMessage(null);
    clearAuthNotice();
    if (next === 'request' || next === 'setup-admin') {
      setEmail('');
      setPassword('');
    }
  };

  const toggleCourse = (code: ProgramCode) => {
    setAssignedCourses((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signIn(email, password);
      } else if (mode === 'forgot') {
        const cleanEmail = email.trim();
        await sendPasswordReset(cleanEmail);
        setInfoMessage(
          `If an account exists for ${cleanEmail}, a password reset link has been sent. Check your inbox or spam folder.`
        );
      } else if (mode === 'setup-admin') {
        const res = await bootstrapInitialAdmin({
          fullName,
          email,
          password,
        });
        if (res.requiresEmailConfirmation) {
          setInfoMessage(
            'Initial Admin account created! Please confirm your email address, then sign in to open the Registrar / Admin workspace.'
          );
          setFullName('');
          setPassword('');
          setMode('signin');
        }
      } else {
        const res = await requestInstructor({
          fullName,
          email,
          password,
          assignedCourses,
        });
        if (res.requiresEmailConfirmation) {
          setInfoMessage(
            'Account request submitted! Please confirm your email address, then wait for an Admin / Registrar to approve your instructor access.'
          );
          setFullName('');
          setPassword('');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete request');
    } finally {
      setSubmitting(false);
    }
  };

  const quickDemoLogin = async (_role: 'admin' | 'instructor') => {
    return;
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
            {SYSTEM_TITLE}
          </h1>
          <p className="mt-1 text-xs font-medium text-[var(--km-text-muted)]">
            {INSTITUTION_NAME}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--km-border-strong)] bg-[var(--km-surface)] shadow-lg p-5 sm:p-6">
          {mode === 'forgot' ? (
            <div className="mb-5">
              <h2 className="text-base font-bold text-[var(--km-text)]">Reset Password</h2>
              <p className="mt-1 text-xs text-[var(--km-text-muted)]">
                Enter your staff email for a reset link.
              </p>
            </div>
          ) : mode === 'setup-admin' && !hasApprovedAdmin ? (
            <div className="mb-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/40 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--km-primary)] dark:text-orange-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  First-Time Setup
                </span>
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="text-xs font-semibold text-[var(--km-text-muted)] hover:text-[var(--km-text)] cursor-pointer"
                >
                  Sign In
                </button>
              </div>
              <h2 className="text-base font-bold text-[var(--km-text)]">
                Primary Admin Setup
              </h2>
              <p className="mt-1 text-xs text-[var(--km-text-muted)]">
                No accounts exist yet. The first account created or signed in becomes the Primary Admin.
              </p>
            </div>
          ) : (
            <>
              {!hasApprovedAdmin && (
                <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/40 px-3 py-2 text-xs">
                  <span className="font-medium text-orange-900 dark:text-orange-200">
                    No users yet — first sign-in automatically becomes the Primary Admin.
                  </span>
                  <button
                    type="button"
                    onClick={() => switchMode('setup-admin')}
                    className="font-bold text-[var(--km-primary)] dark:text-orange-300 hover:underline cursor-pointer shrink-0"
                  >
                    Setup Form
                  </button>
                </div>
              )}
              <div className="mb-5 grid grid-cols-2 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-1">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className={`min-h-[36px] rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-[var(--km-surface)] text-[var(--km-text)] border border-[var(--km-border)] shadow-xs'
                      : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)] border border-transparent'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('request')}
                  className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'request'
                      ? 'bg-[var(--km-surface)] text-[var(--km-text)] border border-[var(--km-border)] shadow-xs'
                      : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)] border border-transparent'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Request Access</span>
                </button>
              </div>
            </>
          )}

          {isDemoMode && (
            <div className="mb-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-2">
                <Database className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="font-semibold">Local Demo Mode Active</p>
                  <p className="mt-0.5 text-amber-800/90 dark:text-amber-300/90">
                    Running in offline local storage mode.
                  </p>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {(infoMessage || authNotice) && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-300"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1 space-y-2">
                <p>{infoMessage || authNotice}</p>
                {mode === 'forgot' && isDemoMode && infoMessage && (
                  <button
                    type="button"
                    onClick={() => enterDemoRecovery(email)}
                    className="inline-flex items-center rounded-md border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 cursor-pointer"
                  >
                    Open Demo Password Reset Screen
                  </button>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'request' || mode === 'setup-admin') && (
              <div>
                <label
                  htmlFor="reg-fullname"
                  className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1.5"
                >
                  Full Name
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="reg-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g., Engr. Elena Reyes"
                    className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-10 pr-3 py-2.5 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)] focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1.5"
              >
                Staff Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="namekm100@gmail.com"
                  className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-10 pr-3 py-2.5 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)] focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)]"
                  >
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-semibold text-[var(--km-primary)] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'request' || mode === 'setup-admin' ? 6 : undefined}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === 'request' || mode === 'setup-admin'
                        ? 'Min. 6 characters'
                        : 'Enter your password'
                    }
                    className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-10 pr-10 py-2.5 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)] focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-[var(--km-text-muted)] hover:text-[var(--km-text)] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'request' && (
              <div>
                <p className="block text-xs font-semibold uppercase tracking-wide text-[var(--km-text-muted)] mb-1.5">
                  Assigned / Primary Diploma Program(s)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {DIPLOMA_PROGRAMS.map((prog) => {
                    const selected = assignedCourses.includes(prog.code);
                    return (
                      <button
                        key={prog.code}
                        type="button"
                        onClick={() => toggleCourse(prog.code)}
                        title={prog.name}
                        className={`min-h-[38px] rounded-md border px-2.5 py-2 text-left font-mono-tabular text-xs font-semibold transition-colors cursor-pointer ${
                          selected
                            ? 'border-[var(--km-primary)] bg-[var(--km-primary)] text-white'
                            : 'border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] text-[var(--km-text)] hover:border-[var(--km-primary)]'
                        }`}
                      >
                        {prog.code}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Your account will remain pending until approved by an Admin / Registrar.
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              {submitting
                ? mode === 'signin'
                  ? 'Signing in…'
                  : mode === 'forgot'
                  ? 'Sending Reset Link…'
                  : mode === 'setup-admin'
                  ? 'Creating Admin Account…'
                  : 'Submitting Request…'
                : mode === 'signin'
                ? 'Sign In to Workspace'
                : mode === 'forgot'
                ? 'Send Reset Link'
                : mode === 'setup-admin'
                ? 'Create Initial Admin Account'
                : 'Submit Instructor Request'}
            </button>
          </form>

          {mode === 'forgot' && (
            <div className="mt-4 pt-4 border-t border-[var(--km-border)] text-center">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--km-text-muted)] hover:text-[var(--km-text)] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Sign In</span>
              </button>
            </div>
          )}

          {mode === 'signin' && isDemoMode && (
            <div className="mt-5 border-t border-slate-200 dark:border-slate-800 pt-4">
              <p className="mb-2.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
                Quick Demo Role Access
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void quickDemoLogin('admin')}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                  <span>Admin / Registrar</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void quickDemoLogin('instructor')}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                >
                  <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Class Instructor</span>
                </button>
              </div>
              <p className="mt-2.5 text-center text-[11px] text-slate-400 dark:text-slate-500">
                Admin: admin@km100.edu.ph / km100admin · Instructor: instructor@km100.edu.ph / km100trainer
              </p>
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <GraduationCap className="h-4 w-4" />
          <span>Students check in via QR badge — no login required.</span>
        </div>
      </main>
    </div>
  );
}
