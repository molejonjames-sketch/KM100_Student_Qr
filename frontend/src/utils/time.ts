import type { AttendanceStatus } from '../types';

export const MANILA_TZ = 'Asia/Manila';

/**
 * Returns YYYY-MM-DD in Asia/Manila (UTC+8) for a given Date.
 */
export function getManilaDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns HH:mm (24h) in Asia/Manila (UTC+8).
 */
export function getManilaTimeHHMM(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: MANILA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/**
 * Formats an ISO timestamp in readable Asia/Manila time (e.g., "08:14 AM").
 */
export function formatManilaTime(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: MANILA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/**
 * Formats an HH:mm (24h) string into 12h time (e.g., "08:00" -> "08:00 AM").
 */
export function formatHHMMTo12h(hhmm: string | null | undefined): string {
  if (!hhmm) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

/**
 * Formats a class schedule range (e.g., "08:00 AM – 10:00 AM").
 */
export function formatScheduleRange(
  startTime?: string | null,
  endTime?: string | null
): string {
  if (!startTime && !endTime) return 'Flexible Schedule';
  if (startTime && endTime) {
    return `${formatHHMMTo12h(startTime)} – ${formatHHMMTo12h(endTime)}`;
  }
  return startTime ? `${formatHHMMTo12h(startTime)}` : formatHHMMTo12h(endTime);
}

/**
 * Formats an ISO timestamp in readable Asia/Manila date + time (e.g., "Dec 3, 2026, 08:14 AM").
 */
export function formatManilaDateTime(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: MANILA_TZ,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/**
 * Formats a YYYY-MM-DD date string nicely.
 */
export function formatSessionDateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d, 4, 0, 0)); // 12:00 PM Manila
  return new Intl.DateTimeFormat('en-US', {
    timeZone: MANILA_TZ,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(dt);
}

/**
 * Formats accumulated minutes strictly as "Xh Ym" (e.g., "6h 30m", "0h 00m").
 */
export function formatTrainingHours(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}

/**
 * Computes minutes between HH:mm start and HH:mm end. Falls back to defaultMinutes if invalid.
 */
export function computeSessionDurationMinutes(
  startTime?: string | null,
  endTime?: string | null,
  defaultMinutes = 180
): number {
  if (!startTime || !endTime) return defaultMinutes;
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if (
    Number.isNaN(sh) ||
    Number.isNaN(sm) ||
    Number.isNaN(eh) ||
    Number.isNaN(em)
  ) {
    return defaultMinutes;
  }
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : defaultMinutes;
}

/**
 * Determines whether a scan at `scanDate` on `sessionDate` is Present or Late
 * in Asia/Manila based on `startTime` (HH:mm) and `graceMinutes`.
 */
export function evaluateScanStatus(
  sessionDate: string,
  startTime: string | null | undefined,
  graceMinutes: number,
  scanDate: Date = new Date()
): Extract<AttendanceStatus, 'Present' | 'Late'> {
  if (!startTime) return 'Present';
  const [sh, sm] = startTime.split(':').map(Number);
  if (Number.isNaN(sh) || Number.isNaN(sm)) return 'Present';

  const scanYmd = getManilaDateString(scanDate);
  // If scanning on a past session date, treat as Late; if future date, Present
  if (scanYmd > sessionDate) return 'Late';
  if (scanYmd < sessionDate) return 'Present';

  const scanHHMM = getManilaTimeHHMM(scanDate);
  const [ch, cm] = scanHHMM.split(':').map(Number);
  const scanMins = ch * 60 + cm;
  const deadlineMins = sh * 60 + sm + Math.max(0, graceMinutes);

  return scanMins > deadlineMins ? 'Late' : 'Present';
}

/**
 * Returns { weekStart, weekEnd, monthPrefix } in YYYY-MM-DD for Asia/Manila
 * relative to `referenceDate` (Monday-start week).
 */
export function getManilaPeriodBounds(referenceDate: Date = new Date()): {
  today: string;
  weekStart: string;
  weekEnd: string;
  monthPrefix: string;
} {
  const today = getManilaDateString(referenceDate);
  const [y, m, d] = today.split('-').map(Number);
  // Create UTC noon date representing Manila calendar date
  const anchor = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayOfWeek = anchor.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const monday = new Date(anchor);
  monday.setUTCDate(anchor.getUTCDate() + diffToMonday);

  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  const fmt = (dt: Date) => dt.toISOString().slice(0, 10);

  return {
    today,
    weekStart: fmt(monday),
    weekEnd: fmt(sunday),
    monthPrefix: today.slice(0, 7),
  };
}
