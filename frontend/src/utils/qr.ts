import QRCode from 'qrcode';
import { INSTITUTION_NAME } from '../constants/programs';
import type { Student } from '../types';

export function generateStudentCode(existingStudents: Pick<Student, 'student_code'>[]): string {
  let maxNum = 0;
  for (const s of existingStudents) {
    const match = /^KM100-STU-(\d+)$/i.exec(s.student_code.trim());
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `KM100-STU-${String(maxNum + 1).padStart(3, '0')}`;
}

export function generateQrToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `KM100QR-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `KM100QR-${ts}${rand}`.slice(0, 24);
}

export function resolveStudentFromScanValue(
  rawInput: string,
  students: Student[]
): Student | undefined {
  const trimmed = rawInput.trim();
  if (!trimmed) return undefined;

  let candidate = trimmed;
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        qr_token?: string;
        token?: string;
        student_code?: string;
        nfc_uid?: string;
      };
      candidate = parsed.nfc_uid ?? parsed.qr_token ?? parsed.token ?? parsed.student_code ?? trimmed;
    } catch {
      // Keep raw trimmed string
    }
  }

  const normalized = candidate.toUpperCase();
  return students.find(
    (s) =>
      s.qr_token.toUpperCase() === normalized ||
      s.student_code.toUpperCase() === normalized ||
      (s.nfc_uid ? s.nfc_uid.toUpperCase() === normalized : false)
  );
}

export async function generateQrDataUrl(value: string, width = 320): Promise<string> {
  return QRCode.toDataURL(value, {
    width,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

/**
 * Renders a 1000x1000 branded KM100 QR Badge PNG data URL.
 */
export async function renderBrandedQrPng(student: Student): Promise<string> {
  const size = 1000;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // Outer subtle border
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, size - 36, size - 36);

  // Top Header Band (KM100 Deep Slate Ink)
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(18, 18, size - 36, 154);

  // Accent strip (KM100 Burnt Orange)
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(18, 172, size - 36, 12);

  // Institution Title
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px Inter, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(INSTITUTION_NAME.toUpperCase(), size / 2, 78);

  ctx.fillStyle = '#fb923c';
  ctx.font = '600 24px Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText('DIPLOMA STUDENT QR ATTENDANCE PASS', size / 2, 126);

  // QR Code Canvas
  const qrSize = 510;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, student.qr_token, {
    width: qrSize,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });

  // QR Frame
  const qrX = (size - qrSize) / 2;
  const qrY = 216;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.strokeRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

  // Student Name
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 42px Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(student.full_name, size / 2, 804, size - 100);

  // Program & Cohort Pill Text
  ctx.fillStyle = '#c2410c';
  ctx.font = 'bold 28px Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${student.program_code} • ${student.year_level} • ${student.batch_section}`,
    size / 2,
    854,
    size - 100
  );

  // Student Code & Token Footer
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 30px Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(student.student_code, size / 2, 906);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 20px Inter, system-ui, -apple-system, sans-serif';
  ctx.fillText(`TOKEN: ${student.qr_token}`, size / 2, 948);

  return canvas.toDataURL('image/png');
}

export async function downloadBrandedQrPng(student: Student): Promise<void> {
  const dataUrl = await renderBrandedQrPng(student);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${student.student_code}-${student.full_name.replace(/\s+/g, '_')}-QR-1000x1000.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function compressPhotoFile(file: File, maxSize = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
