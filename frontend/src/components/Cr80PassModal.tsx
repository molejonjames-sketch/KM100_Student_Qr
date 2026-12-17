import { useEffect, useState } from 'react';
import { Download, Printer, RefreshCw, Shield, User, X } from 'lucide-react';
import { INSTITUTION_NAME, PROGRAM_MAP } from '../constants/programs';
import type { Student } from '../types';
import { downloadBrandedQrPng, generateQrDataUrl } from '../utils/qr';
import { ModalDialog } from './ModalDialog';

interface Cr80PassModalProps {
  student: Student;
  canReissue?: boolean;
  onReissueToken?: (student: Student) => Promise<void>;
  onClose: () => void;
}

export function Cr80PassModal({
  student,
  canReissue = false,
  onReissueToken,
  onClose,
}: Cr80PassModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [downloading, setDownloading] = useState(false);
  const [reissuing, setReissuing] = useState(false);

  const program = PROGRAM_MAP[student.program_code];

  useEffect(() => {
    let active = true;
    generateQrDataUrl(student.qr_token, 260)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [student.qr_token]);

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      await downloadBrandedQrPng(student);
    } finally {
      setDownloading(false);
    }
  };

  const handleReissue = async () => {
    if (!onReissueToken) return;
    setReissuing(true);
    try {
      await onReissueToken(student);
    } finally {
      setReissuing(false);
    }
  };

  return (
    <ModalDialog
      ariaLabel="Printable CR80 Student ID Pass"
      onClose={onClose}
      maxWidthClass="max-w-lg"
      className="overflow-hidden"
    >
        <div className="flex items-center justify-between border-b border-[var(--km-border)] px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-[var(--km-text)]">
              CR80 Student ID Pass
            </h2>
            <p className="text-xs font-mono-tabular text-[var(--km-text-muted)]">
              85.6 × 53.98 mm · 1000×1000 QR PNG
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--km-text-muted)] hover:bg-[var(--km-surface-muted)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 flex flex-col items-center bg-[var(--km-surface-muted)]">
          {/* CR80 Landscape Card: 85.6mm x 53.98mm aspect ratio (~1.586:1) */}
          <div
            className="cr80-print-area relative w-full max-w-[360px] rounded-lg bg-white text-slate-900 border border-slate-300 overflow-hidden"
            style={{ aspectRatio: '85.6 / 53.98' }}
          >
            {/* Authentic Printed School ID Header Strip */}
            <div className="bg-[#0F172A] text-white px-3.5 py-2 flex items-center justify-between gap-2 border-b-2 border-[#EA580C]">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src="/km100-logo.jpg"
                  alt="KM100"
                  width={28}
                  height={28}
                  className="h-7 w-7 rounded-full object-cover bg-white shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-white truncate">
                    {INSTITUTION_NAME}
                  </p>
                  <p className="text-[8px] font-semibold uppercase tracking-widest text-orange-400">
                    OFFICIAL DIPLOMA STUDENT ID
                  </p>
                </div>
              </div>
              <span className="rounded bg-[#EA580C] px-1.5 py-0.5 font-mono-tabular text-[9px] font-bold text-white shrink-0">
                {student.program_code}
              </span>
            </div>

            {/* Body */}
            <div className="p-3 flex items-center justify-between gap-3 h-[calc(100%-44px)]">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="h-20 w-16 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                  {student.photo_url ? (
                    <img
                      src={student.photo_url}
                      alt={student.full_name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <User className="h-7 w-7 text-slate-400" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-bold text-slate-900 leading-tight line-clamp-2">
                    {student.full_name}
                  </p>
                  <p className="text-[10px] font-mono-tabular font-bold text-[#C2410C]">
                    {student.student_code}
                  </p>
                  <p className="text-[9px] text-slate-600 leading-tight">
                    {program?.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8px] font-semibold text-slate-700">
                      {student.year_level}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8px] font-semibold text-slate-700">
                      {student.batch_section}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[8px] font-semibold ${
                        student.status === 'Active'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {student.status}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center shrink-0">
                <div className="rounded-lg border border-slate-200 bg-white p-1">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR pass for ${student.full_name}`}
                      className="h-20 w-20 object-contain"
                    />
                  ) : (
                    <div className="h-20 w-20 rounded-md bg-[var(--km-surface-muted)]" />
                  )}
                </div>
                <span className="mt-1 text-[7px] font-mono text-slate-500">
                  {student.qr_token.slice(0, 14)}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            <Shield className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>QR Token: {student.qr_token}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 bg-white dark:bg-slate-900">
          {canReissue && onReissueToken ? (
            <button
              type="button"
              disabled={reissuing}
              onClick={() => void handleReissue()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${reissuing ? 'animate-spin' : ''}`} />
              <span>Reissue Token</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadPng()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/50 px-3.5 py-2 text-xs font-semibold text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-900/50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{downloading ? 'Rendering…' : 'QR PNG (1000×1000)'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2e2e30] dark:bg-[var(--km-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3b3b3d] dark:hover:bg-[var(--km-primary-hover)] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print CR80 Pass</span>
            </button>
          </div>
        </div>
    </ModalDialog>
  );
}
