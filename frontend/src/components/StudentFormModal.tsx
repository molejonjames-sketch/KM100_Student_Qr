import React, { useState } from 'react';
import { Camera, Upload, User, X } from 'lucide-react';
import { DIPLOMA_PROGRAMS, YEAR_LEVELS } from '../constants/programs';
import type { StudentPayload } from '../services/dataService';
import type { ProgramCode, Student, StudentStatus, YearLevel } from '../types';
import { compressPhotoFile } from '../utils/qr';
import { ModalDialog } from './ModalDialog';

interface StudentFormModalProps {
  initialStudent?: Student | null;
  batches: string[];
  onSave: (payload: StudentPayload, existingId?: string) => Promise<void>;
  onClose: () => void;
}

export function StudentFormModal({
  initialStudent,
  batches,
  onSave,
  onClose,
}: StudentFormModalProps) {
  const [fullName, setFullName] = useState(initialStudent?.full_name ?? '');
  const [programCode, setProgramCode] = useState<ProgramCode>(
    initialStudent?.program_code ?? 'DCET'
  );
  const [yearLevel, setYearLevel] = useState<YearLevel>(
    initialStudent?.year_level ?? '1st Year'
  );
  const [batchSection, setBatchSection] = useState(
    initialStudent?.batch_section ?? batches[0] ?? 'Section A'
  );
  const [customBatch, setCustomBatch] = useState('');
  const [status, setStatus] = useState<StudentStatus>(initialStudent?.status ?? 'Active');
  const [email, setEmail] = useState(initialStudent?.email ?? '');
  const [contactNumber, setContactNumber] = useState(initialStudent?.contact_number ?? '');
  const [nfcUid, setNfcUid] = useState(initialStudent?.nfc_uid ?? '');
  const [photoUrl, setPhotoUrl] = useState<string | null>(initialStudent?.photo_url ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressPhotoFile(file, 320);
      setPhotoUrl(compressed);
    } catch {
      setError('Could not process the selected photo. Please use PNG or JPG.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const resolvedBatch = batchSection === '__custom__' ? customBatch.trim() : batchSection.trim();
    if (!fullName.trim()) {
      setError('Full name is required.');
      return;
    }
    if (!resolvedBatch) {
      setError('Batch / Section is required.');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          full_name: fullName.trim(),
          program_code: programCode,
          year_level: yearLevel,
          batch_section: resolvedBatch,
          status,
          nfc_uid: nfcUid.trim().toUpperCase() || null,
          photo_url: photoUrl,
          email: email.trim() || null,
          contact_number: contactNumber.trim() || null,
        },
        initialStudent?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save student');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      ariaLabel={initialStudent ? 'Edit Student Profile' : 'Register Diploma Student'}
      onClose={onClose}
      disabled={saving}
      maxWidthClass="max-w-lg"
      className="max-h-[92vh] overflow-y-auto"
    >
        <div className="flex items-center justify-between border-b border-[var(--km-border)] px-5 py-4 sticky top-0 bg-[var(--km-surface)] z-10">
          <h2 className="text-base font-bold text-[var(--km-text)]">
            {initialStudent ? `Edit Student · ${initialStudent.student_code}` : 'Add Student'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close student form"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Photo upload */}
          <div className="flex items-center gap-4">
            <div className="h-20 w-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
              {photoUrl ? (
                <img src={photoUrl} alt="Student preview" className="h-full w-full object-cover" />
              ) : (
                <User className="h-8 w-8 text-slate-400" />
              )}
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                ID Pass Photo (Optional)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer sm:hidden">
                  <Camera className="h-3.5 w-3.5" />
                  <span>Camera</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="user"
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl(null)}
                    className="text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="stu-fullname" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
              Full Name *
            </label>
            <input
              id="stu-fullname"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g., Juan Carlo Dela Cruz"
              className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)] focus:ring-2 focus:ring-orange-500/20"
            />
          </div>

          <div className={`grid grid-cols-1 ${initialStudent ? 'sm:grid-cols-2' : ''} gap-3`}>
            <div>
              <label htmlFor="stu-program" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                3-Year Diploma Program *
              </label>
              <select
                id="stu-program"
                value={programCode}
                onChange={(e) => setProgramCode(e.target.value as ProgramCode)}
                className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm text-[var(--km-text)] focus:border-[var(--km-primary)]"
              >
                {DIPLOMA_PROGRAMS.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="stu-year" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                Year Level *
              </label>
              <select
                id="stu-year"
                value={yearLevel}
                onChange={(e) => setYearLevel(e.target.value as YearLevel)}
                className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm text-[var(--km-text)] focus:border-[var(--km-primary)]"
              >
                {YEAR_LEVELS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={`grid grid-cols-1 ${initialStudent ? 'sm:grid-cols-2' : ''} gap-3`}>
            <div>
              <label htmlFor="stu-batch" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                Batch / Section *
              </label>
              <select
                id="stu-batch"
                value={batches.includes(batchSection) ? batchSection : '__custom__'}
                onChange={(e) => setBatchSection(e.target.value)}
                className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm text-[var(--km-text)] focus:border-[var(--km-primary)]"
              >
                {batches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                <option value="__custom__">+ Custom Batch / Section…</option>
              </select>
              {(batchSection === '__custom__' || !batches.includes(batchSection)) && (
                <input
                  id="stu-custom-batch"
                  type="text"
                  aria-label="Custom Batch or Section"
                  value={batchSection === '__custom__' ? customBatch : batchSection}
                  onChange={(e) => {
                    setBatchSection('__custom__');
                    setCustomBatch(e.target.value);
                  }}
                  placeholder="e.g., Section D"
                  className="mt-2 w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)]"
                />
              )}
            </div>

            {initialStudent && (
              <div>
                <span className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                  Enrollment Status
                </span>
                <div
                  className="grid grid-cols-2 rounded-lg border border-[var(--km-border)] bg-[var(--km-surface-muted)] p-0.5"
                  role="group"
                  aria-label="Enrollment Status"
                >
                  {(['Active', 'Inactive'] as StudentStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      aria-pressed={status === st}
                      onClick={() => setStatus(st)}
                      className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        status === st
                          ? st === 'Active'
                            ? 'bg-[var(--km-surface)] text-emerald-700 dark:text-emerald-400 border border-[var(--km-border)] shadow-xs'
                            : 'bg-[var(--km-surface)] text-rose-700 dark:text-rose-400 border border-[var(--km-border)] shadow-xs'
                          : 'text-[var(--km-text-muted)] hover:text-[var(--km-text)] border border-transparent'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className={`grid grid-cols-1 ${initialStudent ? 'sm:grid-cols-2' : ''} gap-3`}>
            <div>
              <label htmlFor="stu-email" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                Email (Optional)
              </label>
              <input
                id="stu-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@gmail.com"
                className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)]"
              />
            </div>

            <div>
              <label htmlFor="stu-contact" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
                Contact Number (Optional)
              </label>
              <input
                id="stu-contact"
                type="text"
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                placeholder="0917-000-0000"
                className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm text-[var(--km-text)] placeholder-slate-500 dark:placeholder-slate-400 focus:border-[var(--km-primary)]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="stu-nfc-uid" className="block text-xs font-semibold text-[var(--km-text)] mb-1">
              NFC Card UID (Optional)
            </label>
            <input
              id="stu-nfc-uid"
              type="text"
              value={nfcUid}
              onChange={(e) => setNfcUid(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
              placeholder="Tap NFC card on reader or enter UID (e.g., 04A1B2C3)"
              className="w-full rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-sm font-mono-tabular uppercase text-[var(--km-text)] placeholder:normal-case placeholder:font-sans placeholder:text-[var(--km-text-muted)] focus:border-[var(--km-primary)]"
            />
            <p className="mt-1 text-[11px] text-[var(--km-text-muted)]">
              Click this field and tap the student&apos;s NFC card on your USB reader to bind its UID automatically.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--km-border)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--km-border-strong)] px-4 py-2 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {saving ? 'Saving…' : initialStudent ? 'Save Changes' : 'Register & Issue QR'}
            </button>
          </div>
        </form>
    </ModalDialog>
  );
}
