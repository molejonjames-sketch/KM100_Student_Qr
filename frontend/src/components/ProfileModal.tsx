import React, { useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { updateOwnProfile, updateUserPassword } from '../services/dataService';
import type { UserProfile } from '../types';
import { compressPhotoFile } from '../utils/qr';
import { ModalDialog } from './ModalDialog';

interface ProfileModalProps {
  user: UserProfile;
  onClose: () => void;
  onProfileUpdated: () => Promise<void>;
}

export function ProfileModal({ user, onClose, onProfileUpdated }: ProfileModalProps) {
  const [fullName, setFullName] = useState(user.full_name);
  const [savingName, setSavingName] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const busy = savingName || savingPassword || savingPhoto;
  const nameChanged = fullName.trim().length > 0 && fullName.trim() !== user.full_name;
  const passwordReady = Boolean(currentPassword && newPassword.length >= 6 && confirmPassword);

  const initials = (() => {
    const parts = user.full_name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'KM';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  })();

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileError(null);
    setProfileSuccess(null);
    setSavingPhoto(true);
    try {
      const dataUrl = await compressPhotoFile(file, 256);
      await updateOwnProfile({ photoUrl: dataUrl });
      await onProfileUpdated();
      setProfileSuccess('Profile photo updated.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to upload profile photo.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    setProfileError(null);
    setProfileSuccess(null);
    setSavingPhoto(true);
    try {
      await updateOwnProfile({ photoUrl: null });
      await onProfileUpdated();
      setProfileSuccess('Profile photo removed.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to remove profile photo.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);
    const clean = fullName.trim();
    if (!clean) {
      setProfileError('Full name is required.');
      return;
    }
    setSavingName(true);
    try {
      await updateOwnProfile({ fullName: clean });
      await onProfileUpdated();
      setProfileSuccess('Profile details saved.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to update name.');
    } finally {
      setSavingName(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await updateUserPassword(newPassword, null, currentPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Password updated successfully.');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <ModalDialog
      ariaLabel="Account Settings"
      onClose={onClose}
      disabled={busy}
      maxWidthClass="max-w-lg"
      className="p-0 overflow-hidden max-h-[90dvh] flex flex-col"
    >
      {/* Modal Header */}
      <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--km-border)]">
        <div>
          <h3 className="text-base font-bold tracking-tight text-[var(--km-text)]">
            Account Settings
          </h3>
          <p className="text-xs text-[var(--km-text-muted)]">
            Manage your profile photo, display name, and password.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Close Account Settings"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--km-text-muted)] hover:text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-6 py-5 space-y-6 overflow-y-auto">
        {/* Identity Header */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="relative shrink-0 self-start">
            {user.photo_url ? (
              <img
                src={user.photo_url}
                alt={user.full_name}
                className="h-16 w-16 rounded-full object-cover border border-[var(--km-border-strong)]"
              />
            ) : (
              <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-[var(--km-primary)] text-lg font-bold text-white">
                {initials}
              </div>
            )}
            <label
              title="Change Profile Photo"
              className={`absolute -bottom-1 -right-1 inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--km-border-strong)] bg-[var(--km-surface)] text-[var(--km-text)] shadow-sm hover:bg-[var(--km-surface-muted)] transition-colors ${
                busy ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                onChange={handlePhotoUpload}
                className="sr-only"
              />
            </label>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-[var(--km-text)] truncate">
                {user.full_name}
              </p>
              <span
                className={`rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase tracking-wide ${
                  user.role === 'admin'
                    ? 'bg-orange-50 text-[#C2410C] dark:bg-orange-950/50 dark:text-orange-300'
                    : 'bg-[var(--km-surface-muted)] text-[var(--km-text-muted)]'
                }`}
              >
                {user.role}
              </span>
              {user.role === 'instructor' &&
                user.assigned_courses.map((code) => (
                  <span
                    key={code}
                    className="rounded border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[var(--km-text)]"
                  >
                    {code}
                  </span>
                ))}
            </div>
            <p className="mt-0.5 text-xs text-[var(--km-text-muted)] truncate">{user.email}</p>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <label
                className={`inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-2.5 text-[11px] font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] transition-colors ${
                  busy ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <span>{savingPhoto ? 'Uploading…' : 'Upload Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={busy}
                  onChange={handlePhotoUpload}
                  className="sr-only"
                />
              </label>
              {user.photo_url && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRemovePhoto()}
                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Profile Details Form */}
        <form onSubmit={handleSaveName} className="pt-5 border-t border-[var(--km-border)] space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="profile-full-name" className="block text-xs font-semibold text-[var(--km-text)] mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--km-text-muted)]" />
                <input
                  id="profile-full-name"
                  type="text"
                  required
                  disabled={busy}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-9 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-8.5 pr-3 text-xs text-[var(--km-text)] focus:border-[var(--km-primary)]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="profile-email" className="block text-xs font-semibold text-[var(--km-text)] mb-1.5">
                Email Address
              </label>
              <input
                id="profile-email"
                type="email"
                readOnly
                disabled
                value={user.email}
                className="w-full h-9 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] px-3 text-xs text-[var(--km-text-muted)] cursor-not-allowed"
              />
            </div>
          </div>

          {profileError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{profileError}</span>
            </div>
          )}
          {profileSuccess && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{profileSuccess}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy || !nameChanged}
              className="min-h-[44px] sm:min-h-0 sm:h-9 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] px-4 text-xs font-semibold text-white transition-colors cursor-pointer disabled:bg-[var(--km-surface-muted)] disabled:text-[var(--km-text-muted)] disabled:border disabled:border-[var(--km-border)] disabled:cursor-not-allowed"
            >
              {savingName ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>

        {/* Security / Change Password Form */}
        <form
          onSubmit={handleChangePassword}
          className="pt-5 border-t border-[var(--km-border)] space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-xs font-bold text-[var(--km-text)]">Security</h4>
              <p className="text-[11px] text-[var(--km-text-muted)]">
                Update your password using your current credentials.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] hover:text-[var(--km-text)] cursor-pointer transition-colors"
            >
              {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showPasswords ? 'Hide' : 'Show'}</span>
            </button>
          </div>

          <div>
            <label htmlFor="profile-current-password" className="block text-xs font-semibold text-[var(--km-text)] mb-1.5">
              Current Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--km-text-muted)]" />
              <input
                id="profile-current-password"
                type={showPasswords ? 'text' : 'password'}
                required
                disabled={busy}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full h-9 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] pl-8.5 pr-3 text-xs text-[var(--km-text)] focus:border-[var(--km-primary)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="profile-new-password" className="block text-xs font-semibold text-[var(--km-text)] mb-1.5">
                New Password
              </label>
              <input
                id="profile-new-password"
                type={showPasswords ? 'text' : 'password'}
                required
                minLength={6}
                disabled={busy}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full h-9 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 text-xs text-[var(--km-text)] focus:border-[var(--km-primary)]"
              />
            </div>
            <div>
              <label htmlFor="profile-confirm-password" className="block text-xs font-semibold text-[var(--km-text)] mb-1.5">
                Confirm Password
              </label>
              <input
                id="profile-confirm-password"
                type={showPasswords ? 'text' : 'password'}
                required
                minLength={6}
                disabled={busy}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="w-full h-9 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 text-xs text-[var(--km-text)] focus:border-[var(--km-primary)]"
              />
            </div>
          </div>

          {passwordError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{passwordError}</span>
            </div>
          )}
          {passwordSuccess && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{passwordSuccess}</span>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={busy || !passwordReady}
              className="min-h-[44px] sm:min-h-0 sm:h-9 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] px-4 text-xs font-semibold text-white transition-colors cursor-pointer disabled:bg-[var(--km-surface-muted)] disabled:text-[var(--km-text-muted)] disabled:border disabled:border-[var(--km-border)] disabled:cursor-not-allowed"
            >
              {savingPassword ? 'Updating…' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>
    </ModalDialog>
  );
}
