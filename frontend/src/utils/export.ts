import { PROGRAM_MAP } from '../constants/programs';
import type {
  ClassSession,
  SessionAttendance,
  Student,
  StudentTrainingSummary,
} from '../types';
import { generateQrDataUrl } from './qr';
import {
  formatManilaDateTime,
  formatTrainingHours,
  getManilaDateString,
} from './time';

export async function exportStudentsToXlsx(students: Student[]): Promise<void> {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KM100 Skills & Training Center, Inc.';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('Diploma Students', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  worksheet.columns = [
    { header: 'QR Code', key: 'qr', width: 18 },
    { header: 'Student ID', key: 'student_code', width: 16 },
    { header: 'Full Name', key: 'full_name', width: 28 },
    { header: 'Program Code', key: 'program_code', width: 14 },
    { header: 'Diploma Program', key: 'program_name', width: 42 },
    { header: 'Year Level', key: 'year_level', width: 12 },
    { header: 'Batch / Section', key: 'batch_section', width: 16 },
    { header: 'Status', key: 'status', width: 10 },
    { header: 'QR Security Token', key: 'qr_token', width: 26 },
    { header: 'Email', key: 'email', width: 26 },
    { header: 'Contact Number', key: 'contact_number', width: 16 },
    { header: 'Registered At', key: 'created_at', width: 24 },
  ];

  // Style header row
  const headerRow = worksheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  headerRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };

  // Generate QR PNGs and populate rows
  for (let i = 0; i < students.length; i++) {
    const s = students[i];
    const row = worksheet.addRow({
      qr: '',
      student_code: s.student_code,
      full_name: s.full_name,
      program_code: s.program_code,
      program_name: PROGRAM_MAP[s.program_code]?.name ?? s.program_code,
      year_level: s.year_level,
      batch_section: s.batch_section,
      status: s.status,
      qr_token: s.qr_token,
      email: s.email ?? '',
      contact_number: s.contact_number ?? '',
      created_at: formatManilaDateTime(s.created_at),
    });

    row.height = 92;
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    });

    const qrDataUrl = await generateQrDataUrl(s.qr_token, 220);
    const imageId = workbook.addImage({
      base64: qrDataUrl,
      extension: 'png',
    });

    worksheet.addImage(imageId, {
      tl: { col: 0.12, row: i + 1 + 0.08 },
      ext: { width: 108, height: 108 },
      editAs: 'oneCell',
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `km100-student-qr-roster-${getManilaDateString()}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportAttendanceSummaryToXlsx(
  summaries: StudentTrainingSummary[],
  attendance: SessionAttendance[],
  sessions: ClassSession[],
  students: Student[]
): Promise<void> {
  const XLSX = await import('xlsx');
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));

  const summaryRows = summaries.map((item) => ({
    'Student ID': item.student.student_code,
    'Full Name': item.student.full_name,
    Program: item.student.program_code,
    'Year Level': item.student.year_level,
    'Batch / Section': item.student.batch_section,
    Status: item.student.status,
    'Today Hours': formatTrainingHours(item.todayMinutes),
    'This Week Hours': formatTrainingHours(item.weekMinutes),
    'Monthly Hours': formatTrainingHours(item.monthMinutes),
    Present: item.presentCount,
    Late: item.lateCount,
    Absent: item.absentCount,
    Excused: item.excusedCount,
    'Last Scanned': formatManilaDateTime(item.lastScannedAt),
  }));

  const logRows = attendance.map((rec) => {
    const st = studentMap.get(rec.student_id);
    const sess = sessionMap.get(rec.session_id);
    return {
      'Session Date': sess?.session_date ?? '—',
      Program: sess?.program_code ?? st?.program_code ?? '—',
      'Year Level': sess?.year_level ?? st?.year_level ?? '—',
      'Batch / Section': sess?.batch_section ?? st?.batch_section ?? '—',
      'Subject / Class': sess?.subject_title ?? '—',
      'Student ID': st?.student_code ?? '—',
      'Student Name': st?.full_name ?? '—',
      'Attendance Status': rec.status,
      Method: rec.scan_method,
      'Training Hours': formatTrainingHours(rec.training_minutes),
      'Scanned At': formatManilaDateTime(rec.scanned_at),
      Remarks: rec.remarks || '',
    };
  });

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 16 },
    { wch: 26 },
    { wch: 10 },
    { wch: 12 },
    { wch: 16 },
    { wch: 10 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Training Hours Summary');

  const wsLogs = XLSX.utils.json_to_sheet(logRows);
  wsLogs['!cols'] = [
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 16 },
    { wch: 28 },
    { wch: 16 },
    { wch: 26 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
    { wch: 24 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, wsLogs, 'Attendance Logs');

  XLSX.writeFile(wb, `km100-attendance-hours-${getManilaDateString()}.xlsx`);
}

export async function exportSessionRollCallToXlsx(
  session: ClassSession,
  roster: Array<{
    student: Student;
    record?: SessionAttendance;
  }>
): Promise<void> {
  const XLSX = await import('xlsx');
  const rows = roster.map(({ student, record }) => ({
    'Session Date': session.session_date,
    Subject: session.subject_title,
    Program: session.program_code,
    'Year Level': session.year_level,
    'Batch / Section': session.batch_section,
    'Student ID': student.student_code,
    'Student Name': student.full_name,
    Status: record?.status ?? 'Pending Roll Call',
    Method: record?.scan_method ?? '—',
    'Scanned At': formatManilaDateTime(record?.scanned_at),
    'Training Hours': formatTrainingHours(record?.training_minutes ?? 0),
    Remarks: record?.remarks ?? '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 28 },
    { wch: 10 },
    { wch: 12 },
    { wch: 16 },
    { wch: 16 },
    { wch: 26 },
    { wch: 18 },
    { wch: 14 },
    { wch: 24 },
    { wch: 14 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Class Roll Call');
  XLSX.writeFile(
    wb,
    `km100-rollcall-${session.program_code}-${session.session_date}.xlsx`
  );
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportScanHistoryToCsv(
  attendance: SessionAttendance[],
  sessions: ClassSession[],
  students: Student[]
): void {
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));

  const headers = [
    'Session Date',
    'Program Code',
    'Year Level',
    'Batch/Section',
    'Subject',
    'Student ID',
    'Student Name',
    'Status',
    'Method',
    'Training Hours',
    'Scanned At',
    'Remarks',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const rec of attendance) {
    const st = studentMap.get(rec.student_id);
    const sess = sessionMap.get(rec.session_id);
    const row = [
      sess?.session_date ?? '',
      sess?.program_code ?? st?.program_code ?? '',
      sess?.year_level ?? st?.year_level ?? '',
      sess?.batch_section ?? st?.batch_section ?? '',
      sess?.subject_title ?? '',
      st?.student_code ?? '',
      st?.full_name ?? '',
      rec.status,
      rec.scan_method,
      formatTrainingHours(rec.training_minutes),
      formatManilaDateTime(rec.scanned_at),
      rec.remarks,
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `km100-scan-history-${getManilaDateString()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface SemesterSubjectExportRow {
  monthLabel: string;
  subjectCode: string;
  subjectName: string;
  meetings: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  minutes: number;
  attendanceRate: number;
}

export function exportSemesterMonthCsv(params: {
  semesterLabel: string;
  monthLabel: string;
  scopeLabel: string;
  rows: SemesterSubjectExportRow[];
}): void {
  const headers = [
    'Semester',
    'Month',
    'Student / Scope',
    'Subject Code',
    'Subject Name',
    'Meetings',
    'Present',
    'Late',
    'Absent',
    'Excused',
    'Hours Logged',
    'Attendance Rate (%)',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const r of params.rows) {
    lines.push(
      [
        params.semesterLabel,
        r.monthLabel,
        params.scopeLabel,
        r.subjectCode,
        r.subjectName,
        r.meetings,
        r.present,
        r.late,
        r.absent,
        r.excused,
        formatTrainingHours(r.minutes),
        `${r.attendanceRate}%`,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const slug = `${params.monthLabel}-${params.scopeLabel}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `km100-semester-${slug || getManilaDateString()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
