import { describe, expect, it } from 'vitest';
import { DIPLOMA_PROGRAMS, YEAR_LEVELS } from '../../constants/programs';
import { createClassSession } from '../../services/dataService';
import { createSeedData } from '../../services/demoSeed';
import { computeDashboardKPIs, computeTrainingSummaries } from '../analytics';
import { generateQrToken, generateStudentCode, resolveStudentFromScanValue } from '../qr';
import {
  computeSessionDurationMinutes,
  evaluateScanStatus,
  formatTrainingHours,
  getManilaDateString,
  getManilaPeriodBounds,
} from '../time';

describe('KM100 Diploma Programs & Constants', () => {
  it('preloads all 7 3-year diploma programs with exact codes', () => {
    const codes = DIPLOMA_PROGRAMS.map((p) => p.code);
    expect(codes).toEqual(['DROT', 'DCAT', 'DHT', 'DTT', 'DEET', 'DECET', 'DCET']);
    expect(YEAR_LEVELS).toEqual(['1st Year', '2nd Year', '3rd Year']);
  });
});

describe('Asia/Manila (UTC+8) Time & Training Hours Utilities', () => {
  it('formats training hours strictly as Xh Ym', () => {
    expect(formatTrainingHours(0)).toBe('0h 00m');
    expect(formatTrainingHours(5)).toBe('0h 05m');
    expect(formatTrainingHours(390)).toBe('6h 30m');
    expect(formatTrainingHours(-15)).toBe('0h 00m');
  });

  it('computes Manila date string correctly across UTC midnight boundary', () => {
    // 2026-12-03T16:30:00Z is 2026-12-04 00:30 AM in Asia/Manila
    const utcDate = new Date('2026-12-03T16:30:00.000Z');
    expect(getManilaDateString(utcDate)).toBe('2026-12-04');
  });

  it('evaluates Present vs Late based on start time and grace window in Manila', () => {
    const sessionDate = '2026-12-03';
    // 08:10 AM Manila = 00:10Z -> within 15m grace of 08:00
    expect(
      evaluateScanStatus(sessionDate, '08:00', 15, new Date('2026-12-03T00:10:00.000Z'))
    ).toBe('Present');
    // 08:15 AM Manila = 00:15Z -> exact boundary is Present
    expect(
      evaluateScanStatus(sessionDate, '08:00', 15, new Date('2026-12-03T00:15:00.000Z'))
    ).toBe('Present');
    // 08:16 AM Manila = 00:16Z -> Late
    expect(
      evaluateScanStatus(sessionDate, '08:00', 15, new Date('2026-12-03T00:16:00.000Z'))
    ).toBe('Late');
  });

  it('computes session duration and Manila period bounds', () => {
    expect(computeSessionDurationMinutes('08:00', '11:30')).toBe(210);
    const bounds = getManilaPeriodBounds(new Date('2026-12-03T02:00:00.000Z')); // Thu Dec 3
    expect(bounds.today).toBe('2026-12-03');
    expect(bounds.weekStart).toBe('2026-11-30');
    expect(bounds.weekEnd).toBe('2026-12-06');
    expect(bounds.monthPrefix).toBe('2026-12');
  });
});

describe('Student Codes, QR Tokens, KPIs & Training Summaries', () => {
  it('auto-generates sequential KM100-STU codes and unique QR tokens', () => {
    expect(generateStudentCode([])).toBe('KM100-STU-001');
    expect(
      generateStudentCode([{ student_code: 'KM100-STU-001' }, { student_code: 'KM100-STU-013' }])
    ).toBe('KM100-STU-014');

    const t1 = generateQrToken();
    const t2 = generateQrToken();
    expect(t1.startsWith('KM100QR-')).toBe(true);
    expect(t1).not.toBe(t2);
  });

  it('resolves students by qr_token, student_code, or JSON payload', () => {
    const seed = createSeedData();
    const target = seed.students[0];
    expect(resolveStudentFromScanValue(target.qr_token, seed.students)?.id).toBe(target.id);
    expect(resolveStudentFromScanValue(target.student_code.toLowerCase(), seed.students)?.id).toBe(
      target.id
    );
    expect(
      resolveStudentFromScanValue(JSON.stringify({ token: target.qr_token }), seed.students)?.id
    ).toBe(target.id);
  });

  it('computes accurate dashboard KPIs and training hour summaries from seed data', () => {
    const seed = createSeedData();
    const kpis = computeDashboardKPIs(seed.students, seed.sessions, seed.attendance);
    expect(kpis.activeStudents).toBe(12);
    expect(kpis.totalStudents).toBe(13);
    expect(kpis.presentToday).toBe(2);
    expect(kpis.lateToday).toBe(1);
    expect(kpis.absentToday).toBe(1);
    expect(kpis.currentlyOnSite).toBe(3);

    const summaries = computeTrainingSummaries(seed.students, seed.sessions, seed.attendance);
    const stu009 = summaries.find((s) => s.student.student_code === 'KM100-STU-009');
    expect(stu009).toBeDefined();
    expect(formatTrainingHours(stu009!.todayMinutes)).toBe('3h 00m');
    expect(formatTrainingHours(stu009!.weekMinutes)).toBe('6h 30m');

    const pendingInstructors = seed.profiles.filter(
      (p) => p.role === 'instructor' && p.approval_status === 'pending'
    );
    expect(pendingInstructors.length).toBe(1);
  });
});

describe('Class session creation', () => {
  it('derives duration from start/end times when duration is not supplied', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      return new Response(
        JSON.stringify({
          session: {
            id: 'test-sess-1',
            ...body,
            status: 'open',
            finalized_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const session = await createClassSession({
        session_date: '2026-12-03',
        program_code: 'DCET',
        year_level: '1st Year',
        batch_section: 'Batch 2026-A',
        subject_title: 'Microcontroller Interfacing Lab',
        start_time: '08:00',
        end_time: '11:30',
        grace_minutes: 15,
        instructor_id: null,
        instructor_name: 'Test Instructor',
      });
      expect(session.duration_minutes).toBe(210);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('assigns the DCAT demo session to an instructor who actually teaches DCAT', () => {
    const seed = createSeedData();
    const dcatSession = seed.sessions.find((s) => s.id === 'sess-today-dcat');
    expect(dcatSession).toBeDefined();
    const instructor = seed.profiles.find((p) => p.id === dcatSession!.instructor_id);
    expect(instructor?.full_name).toBe('Chef Marisol Dizon');
    expect(instructor?.assigned_courses).toContain('DCAT');
  });
});
