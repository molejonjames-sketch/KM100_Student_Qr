import { DEFAULT_BATCH_SECTIONS, DEFAULT_SESSION_DURATION_MINUTES } from '../constants/programs';
import type {
  ApprovalStatus,
  AttendanceStatus,
  ClassSession,
  ProgramCode,
  ScanMethod,
  SessionAttendance,
  Student,
  StudentStatus,
  UserProfile,
  YearLevel,
} from '../types';
import { computeSessionDurationMinutes } from '../utils/time';
import { API_BASE_URL, ApiError, apiRequest, setAuthToken } from './apiClient';

export interface AppDataBundle {
  students: Student[];
  sessions: ClassSession[];
  attendance: SessionAttendance[];
  batches: string[];
  profiles: UserProfile[];
}

export interface InstructorRequestPayload {
  fullName: string;
  email: string;
  password: string;
  assignedCourses: ProgramCode[];
}

export interface InstructorRequestResult {
  profile: UserProfile | null;
  requiresEmailConfirmation: boolean;
}

export interface AdminAccountPayload {
  fullName: string;
  email: string;
  password: string;
}

export interface AdminCreationResult {
  profile: UserProfile | null;
  requiresEmailConfirmation: boolean;
}

export interface StudentPayload {
  full_name: string;
  program_code: ProgramCode;
  year_level: YearLevel;
  batch_section: string;
  status: StudentStatus;
  nfc_uid?: string | null;
  photo_url?: string | null;
  email?: string | null;
  contact_number?: string | null;
}

export interface SessionPayload {
  session_date: string;
  schedule_days?: string[];
  program_code: ProgramCode;
  year_level: YearLevel;
  batch_section: string;
  subject_title: string;
  start_time?: string | null;
  end_time?: string | null;
  grace_minutes: number;
  duration_minutes?: number;
  instructor_id?: string | null;
  instructor_name: string;
}

function normalizeProfile(raw: Partial<UserProfile>): UserProfile {
  const role = raw.role === 'admin' ? 'admin' : 'instructor';
  const approval: ApprovalStatus =
    raw.approval_status === 'approved' || raw.approval_status === 'rejected'
      ? raw.approval_status
      : role === 'admin'
      ? 'approved'
      : 'pending';
  return {
    id: raw.id ?? '',
    email: raw.email ?? '',
    full_name: raw.full_name ?? 'Staff User',
    role,
    approval_status: approval,
    is_active: raw.is_active !== false,
    assigned_courses: Array.isArray(raw.assigned_courses) ? raw.assigned_courses : [],
    department: raw.department,
    photo_url: raw.photo_url ?? null,
    created_at: raw.created_at,
  };
}

// ---------------------------------------------------------------------------
// AUTHENTICATION
// ---------------------------------------------------------------------------

export async function getCurrentUserProfile(): Promise<UserProfile | null> {
  try {
    const res = await apiRequest<{ user?: UserProfile | null; profile?: UserProfile | null }>(
      '/auth/me'
    );
    const raw = res.profile ?? res.user ?? null;
    if (!raw) {
      setAuthToken(null);
      return null;
    }
    return normalizeProfile(raw);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      setAuthToken(null);
    }
    return null;
  }
}

export async function signInWithPassword(
  email: string,
  password: string
): Promise<UserProfile> {
  const cleanEmail = email.trim().toLowerCase();
  const res = await apiRequest<{ token: string; profile: UserProfile }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: cleanEmail, password }),
  });
  setAuthToken(res.token);
  return normalizeProfile(res.profile);
}

export async function requestInstructorAccount(
  payload: InstructorRequestPayload
): Promise<InstructorRequestResult> {
  const fullName = payload.fullName.trim();
  const cleanEmail = payload.email.trim().toLowerCase();
  const password = payload.password;
  const assignedCourses = payload.assignedCourses;

  if (!fullName) throw new Error('Full name is required.');
  if (!cleanEmail) throw new Error('Email address is required.');
  if (password.length < 6) throw new Error('Password must be at least 6 characters.');
  if (assignedCourses.length === 0) {
    throw new Error('Select at least one assigned diploma program.');
  }

  const res = await apiRequest<{
    token: string;
    profile: UserProfile;
    requiresEmailConfirmation: boolean;
  }>('/auth/register-instructor', {
    method: 'POST',
    body: JSON.stringify({
      fullName,
      email: cleanEmail,
      password,
      assignedCourses,
    }),
  });

  if (res.token) {
    setAuthToken(res.token);
  }

  return {
    profile: res.profile ? normalizeProfile(res.profile) : null,
    requiresEmailConfirmation: Boolean(res.requiresEmailConfirmation),
  };
}

export async function signOutUser(): Promise<void> {
  try {
    await apiRequest('/auth/logout', { method: 'POST' });
  } catch {
    // Ignore logout transport errors so local state always clears
  } finally {
    setAuthToken(null);
  }
}

export async function checkHasApprovedAdmin(): Promise<boolean> {
  try {
    const res = await apiRequest<{ hasAdmin?: boolean; hasApprovedAdmin?: boolean }>(
      '/admin/bootstrap-status'
    );
    return Boolean(res.hasAdmin ?? res.hasApprovedAdmin);
  } catch {
    return true;
  }
}

export async function createInitialAdminAccount(
  payload: AdminAccountPayload
): Promise<AdminCreationResult> {
  const fullName = payload.fullName.trim();
  const cleanEmail = payload.email.trim().toLowerCase();
  const password = payload.password;

  if (!fullName) throw new Error('Full name is required.');
  if (!cleanEmail) throw new Error('Email address is required.');
  if (password.length < 6) throw new Error('Password must be at least 6 characters.');

  const res = await apiRequest<{
    token?: string;
    profile: UserProfile;
    requiresEmailConfirmation: boolean;
  }>('/admin/bootstrap-admin', {
    method: 'POST',
    body: JSON.stringify({ fullName, email: cleanEmail, password }),
  });

  if (res.token) {
    setAuthToken(res.token);
  }

  return {
    profile: res.profile ? normalizeProfile(res.profile) : null,
    requiresEmailConfirmation: Boolean(res.requiresEmailConfirmation),
  };
}

export async function createAdminAccountByAdmin(
  payload: AdminAccountPayload,
  actor: UserProfile
): Promise<AdminCreationResult> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can create Admin accounts.');
  }

  const fullName = payload.fullName.trim();
  const cleanEmail = payload.email.trim().toLowerCase();
  const password = payload.password;

  if (!fullName) throw new Error('Full name is required.');
  if (!cleanEmail) throw new Error('Email address is required.');
  if (password.length < 6) {
    throw new Error('Temporary password must be at least 6 characters.');
  }

  const res = await apiRequest<{
    profile: UserProfile;
    requiresEmailConfirmation: boolean;
  }>('/admin/create-admin', {
    method: 'POST',
    body: JSON.stringify({ fullName, email: cleanEmail, password }),
  });

  return {
    profile: normalizeProfile(res.profile),
    requiresEmailConfirmation: Boolean(res.requiresEmailConfirmation),
  };
}

export async function sendPasswordResetEmail(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Please enter your email address.');
  }
  const appUrl = typeof window !== 'undefined' ? window.location.origin : undefined;
  await apiRequest('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: cleanEmail, ...(appUrl ? { appUrl } : {}) }),
  });
}

export async function completePasswordReset(
  token: string,
  newPassword: string
): Promise<void> {
  if (!token.trim()) {
    throw new Error('Reset token is missing or invalid.');
  }
  if (newPassword.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  await apiRequest('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token: token.trim(), newPassword }),
  });
}

export async function updateOwnProfile(payload: {
  fullName?: string;
  photoUrl?: string | null;
}): Promise<UserProfile> {
  const body: { fullName?: string; photoUrl?: string | null } = {};
  if (payload.fullName !== undefined) {
    const clean = payload.fullName.trim();
    if (!clean) {
      throw new Error('Full name is required.');
    }
    body.fullName = clean;
  }
  if (payload.photoUrl !== undefined) {
    body.photoUrl = payload.photoUrl;
  }
  const res = await apiRequest<{ profile: UserProfile }>('/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  return normalizeProfile(res.profile);
}

export async function updateUserPassword(
  newPassword: string,
  _demoEmail?: string | null,
  currentPassword?: string
): Promise<void> {
  if (newPassword.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  await apiRequest('/auth/update-password', {
    method: 'POST',
    body: JSON.stringify({
      newPassword,
      ...(currentPassword !== undefined ? { currentPassword } : {}),
    }),
  });
}

// ---------------------------------------------------------------------------
// DATA FETCHING & POLLING UPDATES
// ---------------------------------------------------------------------------

export async function fetchAppData(_actor?: UserProfile | null): Promise<AppDataBundle> {
  const res = await apiRequest<AppDataBundle>('/app-data');
  return {
    students: res.students ?? [],
    sessions: res.sessions ?? [],
    attendance: res.attendance ?? [],
    batches:
      Array.isArray(res.batches) && res.batches.length > 0
        ? res.batches
        : [...DEFAULT_BATCH_SECTIONS],
    profiles: (res.profiles ?? []).map(normalizeProfile),
  };
}

export async function updateInstructorProfile(
  params: {
    targetId: string;
    approval_status?: ApprovalStatus;
    assigned_courses?: ProgramCode[];
    is_active?: boolean;
  },
  actor: UserProfile
): Promise<void> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can review instructor requests.');
  }
  await apiRequest(`/admin/approvals/${encodeURIComponent(params.targetId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      ...(params.approval_status !== undefined ? { approval_status: params.approval_status } : {}),
      ...(params.assigned_courses !== undefined ? { assigned_courses: params.assigned_courses } : {}),
      ...(params.is_active !== undefined ? { is_active: params.is_active } : {}),
    }),
  });
}

export async function deleteInstructorAccount(
  targetId: string,
  actor: UserProfile
): Promise<void> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can delete instructor accounts.');
  }
  if (targetId === actor.id) {
    throw new Error('You cannot delete your own currently signed-in account.');
  }
  await apiRequest(`/admin/approvals/${encodeURIComponent(targetId)}`, {
    method: 'DELETE',
  });
}

export async function deleteAdminAccount(
  targetId: string,
  actor: UserProfile
): Promise<void> {
  if (actor.role !== 'admin') {
    throw new Error('Only the Primary (first) Admin account can delete Admin accounts.');
  }
  if (targetId === actor.id) {
    throw new Error('You cannot delete your own currently signed-in Admin account.');
  }
  await apiRequest(`/admin/approvals/${encodeURIComponent(targetId)}`, {
    method: 'DELETE',
  });
}

export async function adminResetStaffPassword(
  targetId: string,
  newPassword: string,
  actor: UserProfile
): Promise<void> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can reset staff passwords.');
  }
  if (newPassword.length < 6) {
    throw new Error('Temporary password must be at least 6 characters.');
  }
  await apiRequest(`/admin/approvals/${encodeURIComponent(targetId)}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ newPassword }),
  });
}

export function subscribeToRealtimeUpdates(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const intervalId = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      onChange();
    }
  }, 15000);

  return () => {
    window.clearInterval(intervalId);
  };
}

// ---------------------------------------------------------------------------
// STUDENT MUTATIONS (ADMIN ONLY)
// ---------------------------------------------------------------------------

export async function createStudent(
  payload: StudentPayload,
  actor: UserProfile
): Promise<Student> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can register students.');
  }
  const res = await apiRequest<{ student: Student }>('/students', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.student;
}

export async function updateStudent(
  studentId: string,
  updates: Partial<StudentPayload>,
  actor: UserProfile
): Promise<Student> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can edit student profiles.');
  }
  const res = await apiRequest<{ student: Student }>(
    `/students/${encodeURIComponent(studentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }
  );
  return res.student;
}

export async function regenerateStudentQrToken(
  studentId: string,
  actor: UserProfile
): Promise<Student> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can reissue QR tokens.');
  }
  const res = await apiRequest<{ student: Student }>(
    `/students/${encodeURIComponent(studentId)}/regenerate-qr`,
    { method: 'POST' }
  );
  return res.student;
}

export async function deleteStudentCascade(
  studentId: string,
  actor: UserProfile
): Promise<void> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can delete students.');
  }
  await apiRequest(`/students/${encodeURIComponent(studentId)}`, {
    method: 'DELETE',
  });
}

export async function addBatchSection(
  batchName: string,
  actor: UserProfile
): Promise<string[]> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can manage batches.');
  }
  const clean = batchName.trim();
  if (!clean) return DEFAULT_BATCH_SECTIONS;
  const res = await apiRequest<{ batches: string[] }>('/batches', {
    method: 'POST',
    body: JSON.stringify({ name: clean }),
  });
  return res.batches;
}

export async function renameBatchSection(
  oldName: string,
  newName: string,
  actor: UserProfile
): Promise<string[]> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can manage batches.');
  }
  const res = await apiRequest<{ batches: string[] }>('/batches', {
    method: 'PATCH',
    body: JSON.stringify({ oldName: oldName.trim(), newName: newName.trim() }),
  });
  return res.batches;
}

export async function removeBatchSection(
  batchName: string,
  actor: UserProfile
): Promise<string[]> {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin / Registrar accounts can manage batches.');
  }
  const res = await apiRequest<{ batches: string[] }>('/batches', {
    method: 'DELETE',
    body: JSON.stringify({ name: batchName.trim() }),
  });
  return res.batches;
}

// ---------------------------------------------------------------------------
// CLASS SESSION & ROLL CALL MUTATIONS (ADMIN + INSTRUCTOR)
// ---------------------------------------------------------------------------

export async function createClassSession(
  payload: SessionPayload
): Promise<ClassSession> {
  const durationMinutes =
    payload.duration_minutes && payload.duration_minutes > 0
      ? payload.duration_minutes
      : computeSessionDurationMinutes(
          payload.start_time,
          payload.end_time,
          DEFAULT_SESSION_DURATION_MINUTES
        );

  const res = await apiRequest<{ session: ClassSession }>('/sessions', {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      duration_minutes: durationMinutes,
    }),
  });
  return res.session;
}

export async function upsertAttendanceRecord(params: {
  session: ClassSession;
  studentId: string;
  status: AttendanceStatus;
  scanMethod: ScanMethod;
  scannedAt?: string | null;
  remarks?: string;
  recordedBy?: string | null;
}): Promise<SessionAttendance> {
  const { session, studentId, status, scanMethod, scannedAt, remarks = '', recordedBy } = params;
  const earnedMinutes =
    status === 'Present' || status === 'Late' ? session.duration_minutes : 0;

  const res = await apiRequest<{ attendance: SessionAttendance }>('/attendance/upsert', {
    method: 'POST',
    body: JSON.stringify({
      session_id: session.id,
      student_id: studentId,
      status,
      scan_method: scanMethod,
      scanned_at: scannedAt ?? null,
      remarks,
      training_minutes: earnedMinutes,
      recorded_by: recordedBy ?? null,
    }),
  });
  return res.attendance;
}

export async function finalizeOrReopenSession(
  session: ClassSession,
  action: 'finalized' | 'open',
  _actor: UserProfile,
  pendingStudentIdsToMarkAbsent: string[] = []
): Promise<void> {
  await apiRequest(`/sessions/${encodeURIComponent(session.id)}/roll-call`, {
    method: 'PATCH',
    body: JSON.stringify({
      action,
      pendingStudentIdsToMarkAbsent,
    }),
  });
}

export async function scanStudentAttendance(params: {
  session_id: string;
  qr_token?: string;
  nfc_uid?: string;
  student_code?: string;
  student_id?: string;
  scan_method?: ScanMethod;
  remarks?: string;
}): Promise<{ duplicate: boolean; attendance: SessionAttendance; student: Student }> {
  return apiRequest<{ duplicate: boolean; attendance: SessionAttendance; student: Student }>(
    '/scan',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
}

export function getExportCsvUrl(params: {
  scope?: 'hours' | 'logs';
  program_code?: ProgramCode | 'ALL';
  startDate?: string;
  endDate?: string;
} = {}): string {
  const qs = new URLSearchParams();
  if (params.scope) qs.set('scope', params.scope);
  if (params.program_code && params.program_code !== 'ALL') {
    qs.set('program_code', params.program_code);
  }
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  const query = qs.toString();
  return `${API_BASE_URL}/export${query ? `?${query}` : ''}`;
}

export async function updateClassSession(
  sessionId: string,
  payload: {
    subject_title?: string;
    schedule_days?: string[];
    start_time?: string | null;
    end_time?: string | null;
    grace_minutes?: number;
  }
): Promise<ClassSession> {
  const res = await apiRequest<{ session: ClassSession }>(
    `/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.session;
}

export async function deleteClassSession(
  sessionId: string,
  _actor: UserProfile
): Promise<void> {
  await apiRequest(`/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export async function resetDemoDatabase(_actor: UserProfile): Promise<AppDataBundle> {
  throw new Error('Demo reset is disabled when connected to the Laragon MySQL backend.');
}

// ---------------------------------------------------------------------------
// DRILL-DOWN QUERIES (TODAY'S SCHEDULE & FULL SEMESTER AGGREGATION)
// ---------------------------------------------------------------------------

export interface StudentTodayClassItem {
  session: ClassSession;
  record: SessionAttendance | null;
}

export async function fetchStudentTodaySchedule(
  student: Student,
  dateYmd: string
): Promise<StudentTodayClassItem[]> {
  const res = await apiRequest<{ items: StudentTodayClassItem[] }>(
    `/students/${encodeURIComponent(student.id)}/today-schedule?date=${encodeURIComponent(dateYmd)}`
  );
  return res.items ?? [];
}

export interface InstructorSubjectItem {
  id: string;
  subject_title: string;
  program_code: ProgramCode;
  year_level: YearLevel;
  batch_section: string;
  session_date: string;
  schedule_days?: string[];
  day_name: string;
  day_short: string;
  start_time?: string | null;
  end_time?: string | null;
  duration_minutes: number;
  status: 'open' | 'finalized';
  enrolled_count: number;
}

export async function fetchInstructorSubjects(
  instructorId: string
): Promise<InstructorSubjectItem[]> {
  const res = await apiRequest<{ subjects: InstructorSubjectItem[] }>(
    `/staff/${encodeURIComponent(instructorId)}/subjects`
  );
  return res.subjects ?? [];
}

export async function fetchSemesterAttendanceData(params: {
  startDate: string;
  endDate: string;
  programFilter?: ProgramCode | 'ALL';
  studentId?: string | 'ALL';
}): Promise<{ sessions: ClassSession[]; attendance: SessionAttendance[] }> {
  const qs = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
    programFilter: params.programFilter ?? 'ALL',
    studentId: params.studentId ?? 'ALL',
  });
  return apiRequest<{ sessions: ClassSession[]; attendance: SessionAttendance[] }>(
    `/reports/semester?${qs.toString()}`
  );
}
