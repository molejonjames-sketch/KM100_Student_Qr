import type { DiplomaProgram, ProgramCode, YearLevel } from '../types';

export const APP_SLUG = 'km100-student-qr';
export const INSTITUTION_NAME = 'KM100 Skills & Training Center, Inc.';
export const SYSTEM_TITLE = 'KM100 Web-Based Diploma Student QR Attendance & Roll-Call System';

export const DIPLOMA_PROGRAMS: DiplomaProgram[] = [
  {
    code: 'DROT',
    name: 'Diploma in Restaurant Operations Technology',
    department: 'Hospitality & Culinary',
    years: 3,
    description: 'Food & beverage service, dining room supervision, POS & restaurant management.',
    accentColor: '#d97706',
  },
  {
    code: 'DCAT',
    name: 'Diploma in Culinary Arts Technology',
    department: 'Hospitality & Culinary',
    years: 3,
    description: 'Commercial kitchen production, pastry, food safety, and culinary operations.',
    accentColor: '#dc2626',
  },
  {
    code: 'DHT',
    name: 'Diploma in Hospitality Technology',
    department: 'Hospitality & Culinary',
    years: 3,
    description: 'Front office, housekeeping operations, guest experience, and hotel systems.',
    accentColor: '#0284c7',
  },
  {
    code: 'DTT',
    name: 'Diploma in Tourism Technology',
    department: 'Hospitality & Culinary',
    years: 3,
    description: 'Travel operations, tour guiding, destination marketing, and booking platforms.',
    accentColor: '#0d9488',
  },
  {
    code: 'DEET',
    name: 'Diploma in Electrical Engineering Technology',
    department: 'Engineering & Computing',
    years: 3,
    description: 'Industrial wiring, motor controls, power distribution, and electrical safety.',
    accentColor: '#eab308',
  },
  {
    code: 'DECET',
    name: 'Diploma in Electronics Engineering Technology',
    department: 'Engineering & Computing',
    years: 3,
    description: 'Analog/digital electronics, PCB diagnostics, instrumentation, and automation.',
    accentColor: '#7c3aed',
  },
  {
    code: 'DCET',
    name: 'Diploma in Computer Engineering Technology',
    department: 'Engineering & Computing',
    years: 3,
    description: 'Computer hardware, networking, embedded microcontrollers, and software systems.',
    accentColor: '#2563eb',
  },
];

export const PROGRAM_MAP: Record<ProgramCode, DiplomaProgram> = DIPLOMA_PROGRAMS.reduce(
  (acc, prog) => {
    acc[prog.code] = prog;
    return acc;
  },
  {} as Record<ProgramCode, DiplomaProgram>
);

export const YEAR_LEVELS: YearLevel[] = ['1st Year', '2nd Year', '3rd Year'];

export const DEFAULT_BATCH_SECTIONS: string[] = [
  'Section A',
  'Section B',
  'Section C',
];

export const DEFAULT_GRACE_MINUTES = 15;
export const DEFAULT_SESSION_DURATION_MINUTES = 180;
