import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { DIPLOMA_PROGRAMS, YEAR_LEVELS } from '../constants/programs';
import type { Student } from '../types';
import { ModalDialog } from './ModalDialog';

interface ProgramsBatchesViewProps {
  students: Student[];
  batches: string[];
  isAdmin: boolean;
  isDemoMode: boolean;
  onAddBatch: (batchName: string) => Promise<void>;
  onRenameBatch: (oldName: string, newName: string) => Promise<void>;
  onRemoveBatch: (batchName: string) => Promise<void>;
  onResetDemo?: () => Promise<void>;
}

const PROGRAM_TRACKS = [
  {
    key: 'Hospitality & Culinary',
    title: 'Hospitality, Culinary & Tourism',
  },
  {
    key: 'Engineering & Computing',
    title: 'Engineering Technology',
  },
] as const;

export function ProgramsBatchesView({
  students,
  batches,
  isAdmin,
  isDemoMode,
  onAddBatch,
  onRenameBatch,
  onRemoveBatch,
  onResetDemo,
}: ProgramsBatchesViewProps) {
  const [newBatch, setNewBatch] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingBatch, setEditingBatch] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [busyBatch, setBusyBatch] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  const handleAddBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBatch.trim()) return;
    setAdding(true);
    try {
      await onAddBatch(newBatch.trim());
      setNewBatch('');
    } finally {
      setAdding(false);
    }
  };

  const startEditing = (batch: string) => {
    setEditingBatch(batch);
    setEditValue(batch);
  };

  const cancelEditing = () => {
    setEditingBatch(null);
    setEditValue('');
  };

  const handleSaveRename = async (oldName: string) => {
    const clean = editValue.trim();
    if (!clean || clean === oldName) {
      cancelEditing();
      return;
    }
    setBusyBatch(oldName);
    try {
      await onRenameBatch(oldName, clean);
      cancelEditing();
    } finally {
      setBusyBatch(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyBatch(target);
    try {
      await onRemoveBatch(target);
      if (editingBatch === target) cancelEditing();
      setDeleteTarget(null);
    } finally {
      setBusyBatch(null);
    }
  };

  const handleReset = async () => {
    if (!onResetDemo) return;
    setResetting(true);
    try {
      await onResetDemo();
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight text-[var(--km-text)]">
          Programs &amp; Batches
        </h2>

        {isAdmin && isDemoMode && onResetDemo && (
          <button
            type="button"
            disabled={resetting}
            onClick={() => void handleReset()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer self-start sm:self-auto"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            <span>{resetting ? 'Resetting…' : 'Reset Demo Data'}</span>
          </button>
        )}
      </div>

      {/* Track-Grouped Program Table */}
      <div className="space-y-4">
        {PROGRAM_TRACKS.map((track) => {
          const trackPrograms = DIPLOMA_PROGRAMS.filter((p) => p.department === track.key);
          const trackActive = trackPrograms.reduce(
            (sum, prog) =>
              sum +
              students.filter((s) => s.program_code === prog.code && s.status === 'Active').length,
            0
          );

          return (
            <div
              key={track.key}
              className="rounded-lg border border-[var(--km-border)] bg-[var(--km-surface)] overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--km-border)] bg-[var(--km-surface-muted)] px-4 py-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--km-text)]">
                  {track.title}
                </h3>
                <span className="font-mono-tabular text-[11px] font-medium text-[var(--km-text-muted)]">
                  {trackPrograms.length} programs · {trackActive} active
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--km-border)] text-[11px] font-semibold uppercase tracking-wide text-[var(--km-text-muted)]">
                      <th className="px-4 py-2.5 w-24">Code</th>
                      <th className="px-3 py-2.5">Program Title</th>
                      <th className="px-3 py-2.5 text-right w-16">1Y</th>
                      <th className="px-3 py-2.5 text-right w-16">2Y</th>
                      <th className="px-3 py-2.5 text-right w-16">3Y</th>
                      <th className="px-4 py-2.5 text-right w-32">Active / Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--km-border)]">
                    {trackPrograms.map((prog) => {
                      const enrolled = students.filter((s) => s.program_code === prog.code);
                      const active = enrolled.filter((s) => s.status === 'Active').length;
                      const yearCounts = YEAR_LEVELS.map(
                        (y) => enrolled.filter((s) => s.year_level === y).length
                      );

                      return (
                        <tr
                          key={prog.code}
                          className="hover:bg-[var(--km-surface-muted)]/60 transition-colors"
                        >
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="inline-block rounded border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)] px-2 py-0.5 font-mono-tabular text-[11px] font-bold text-[var(--km-text)]">
                              {prog.code}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-[var(--km-text)]">
                            {prog.name}
                          </td>
                          {yearCounts.map((cnt, idx) => (
                            <td
                              key={YEAR_LEVELS[idx]}
                              className="px-3 py-2.5 text-right font-mono-tabular text-[var(--km-text-muted)]"
                            >
                              {cnt}
                            </td>
                          ))}
                          <td className="px-4 py-2.5 text-right whitespace-nowrap font-mono-tabular">
                            <span className="font-bold text-[var(--km-text)]">{active}</span>
                            <span className="text-[var(--km-text-muted)]">
                              {' '}
                              / {enrolled.length}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      {/* Batch / Section Management */}
      <div className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--km-primary)]" />
            <h3 className="text-sm font-bold text-[var(--km-text)]">
              Batches &amp; Sections
            </h3>
          </div>
          <span className="font-mono-tabular text-[11px] text-[var(--km-text-muted)]">
            {batches.length}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {batches.map((batch) => {
            const count = students.filter((s) => s.batch_section === batch).length;
            const isEditing = editingBatch === batch;
            const isBusy = busyBatch === batch;

            if (isEditing) {
              return (
                <form
                  key={batch}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveRename(batch);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--km-primary)] bg-[var(--km-surface)] px-2.5 py-1.5 text-xs"
                >
                  <input
                    type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') cancelEditing();
                    }}
                    autoFocus
                    disabled={isBusy}
                    className="w-28 bg-transparent text-xs font-semibold text-[var(--km-text)]"
                  />
                  <button
                    type="submit"
                    disabled={isBusy || !editValue.trim()}
                    aria-label={`Save rename for ${batch}`}
                    title="Save"
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 items-center justify-center rounded text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/60 disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelEditing}
                    disabled={isBusy}
                    aria-label="Cancel rename"
                    title="Cancel"
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 items-center justify-center rounded text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              );
            }

            return (
              <div
                key={batch}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface-muted)]/70 px-3 py-1.5 text-xs font-semibold text-[var(--km-text)]"
              >
                <BookOpen className="h-3.5 w-3.5 text-[var(--km-text-muted)]" />
                <span>{batch}</span>
                <span className="rounded bg-[var(--km-surface)] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[var(--km-text-muted)] border border-[var(--km-border)]">
                  {count}
                </span>
                {isAdmin && (
                  <div className="ml-0.5 flex items-center gap-1 border-l border-[var(--km-border-strong)] pl-1.5">
                    <button
                      type="button"
                      onClick={() => startEditing(batch)}
                      disabled={isBusy}
                      aria-label={`Edit ${batch}`}
                      title={`Edit ${batch}`}
                      className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 items-center justify-center rounded text-[var(--km-text-muted)] hover:bg-[var(--km-surface)] hover:text-[var(--km-primary)] disabled:opacity-50 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(batch)}
                      disabled={isBusy}
                      aria-label={`Remove ${batch}`}
                      title={`Remove ${batch}`}
                      className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 items-center justify-center rounded text-[var(--km-text-muted)] hover:bg-[var(--km-surface)] hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {isAdmin && (
          <form onSubmit={handleAddBatch} className="mt-4 flex flex-col sm:flex-row gap-2 max-w-md">
            <input
              type="text"
              aria-label="New batch or section name"
              value={newBatch}
              onChange={(e) => setNewBatch(e.target.value)}
              placeholder="New section (e.g., Section D)"
              className="flex-1 min-h-[44px] sm:min-h-0 rounded-lg border border-[var(--km-border-strong)] bg-[var(--km-surface)] px-3 py-2 text-base sm:text-xs text-[var(--km-text)] placeholder:text-[var(--km-text-muted)] focus:border-[var(--km-primary)]"
            />
            <button
              type="submit"
              disabled={adding || !newBatch.trim()}
              className="inline-flex min-h-[44px] sm:min-h-0 sm:h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--km-primary)] hover:bg-[var(--km-primary-hover)] disabled:opacity-50 px-4 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </form>
        )}
      </div>

      {deleteTarget && (
        <ModalDialog
          ariaLabel="Confirm Remove Batch or Section"
          onClose={() => setDeleteTarget(null)}
          disabled={busyBatch === deleteTarget}
          className="p-5"
        >
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-amber-100 dark:bg-amber-950/60 p-2 text-amber-700 dark:text-amber-400 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[var(--km-text)]">
                  Remove Batch / Section?
                </h3>
                <p className="mt-1.5 text-xs text-[var(--km-text-muted)] leading-relaxed">
                  Are you sure you want to remove{' '}
                  <span className="font-bold text-[var(--km-text)]">{deleteTarget}</span> from the
                  active Batch / Section dropdowns?
                </p>
              </div>
            </div>

            {(() => {
              const assignedCount = students.filter(
                (s) => s.batch_section === deleteTarget
              ).length;
              if (assignedCount > 0) {
                return (
                  <div className="mt-3 rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                    <span className="font-semibold">Caution:</span> {assignedCount}{' '}
                    {assignedCount === 1 ? 'student is' : 'students are'} currently assigned to{' '}
                    <span className="font-semibold">{deleteTarget}</span>. Existing student records
                    will be kept, and you can re-add this section anytime.
                  </div>
                );
              }
              return null;
            })()}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyBatch === deleteTarget}
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-[var(--km-border-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--km-text)] hover:bg-[var(--km-surface-muted)] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyBatch === deleteTarget}
                onClick={() => void handleConfirmRemove()}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {busyBatch === deleteTarget ? 'Removing…' : 'Remove Section'}
              </button>
            </div>
        </ModalDialog>
      )}
    </div>
  );
}
