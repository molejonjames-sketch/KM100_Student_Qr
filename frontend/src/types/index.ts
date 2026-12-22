export type UserRole = 'admin' | 'instructor';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type ProgramCode =
  | 'DROT'
  | 'DCAT'
  | 'DHT'
  | 'DTT'
  | 'DEET'
  | 'DECET'
  | 'DCET';

export type YearLevel = '1st Year' | '2nd Year' | '3rd Year';

export type StudentStatus = 'Active' | 'Inactive';

export type AttendanceStatus = 'Present' | 'Late' | 'Absent' | 'Excused';

export type ScanMethod = 'qr' | 'nfc' | 'manual_code' | 'roll_call';

export type SessionStatus = 'open' | 'finalized';

export interface DiplomaProgram {
  code: ProgramCode;
  name: string;
  department: 'Hospitality & Culinary' | 'Engineering & Computing';
  years: number;
  description: string;
  accentColor: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  approval_status: ApprovalStatus;
  is_active?: boolean;
  assigned_courses: ProgramCode[];
  department?: string;
  photo_url?: string | null;
  created_at?: string;
}

export interface Student {
  id: string;
  student_code: string;
  qr_token: string;
  nfc_uid?: string | null;
  full_name: string;
  program_code: ProgramCode;
  year_level: YearLevel;
  batch_section: string;
  status: StudentStatus;
  photo_url?: string | null;
  email?: string | null;
  contact_number?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClassSession {
  id: string;
  session_date: string; // YYYY-MM-DD in Asia/Manila
  schedule_days?: string[]; // e.g. ['Mon', 'Wed', 'Fri']
  program_code: ProgramCode;
  year_level: YearLevel;
  batch_section: string;
  subject_title: string;
  start_time?: string | null; // HH:mm in Asia/Manila
  end_time?: string | null; // HH:mm in Asia/Manila
  grace_minutes: number;
  duration_minutes: number;
  instructor_id?: string | null;
  instructor_name: string;
  status: SessionStatus;
  finalized_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SessionAttendance {
  id: string;
  session_id: string;
  student_id: string;
  status: AttendanceStatus;
  scan_method: ScanMethod;
  scanned_at?: string | null;
  remarks: string;
  training_minutes: number;
  recorded_by?: string | null;
  created_at: string;
  updated_at: string;
}

export type TimeRangeFilter = 'today' | 'week' | 'month';

export interface StudentTrainingSummary {
  student: Student;
  todayMinutes: number;
  weekMinutes: number;
  monthMinutes: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  totalSessions: number;
  lastScannedAt: string | null;
}

export interface DashboardKPIs {
  activeStudents: number;
  totalStudents: number;
  currentlyOnSite: number;
  presentToday: number;
  lateToday: number;
  absentToday: number;
  excusedToday: number;
  openSessionsToday: number;
}
