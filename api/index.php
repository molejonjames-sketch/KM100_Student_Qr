<?php
declare(strict_types=1);

require_once __DIR__ . '/config/db.php';
require_once __DIR__ . '/mailer.php';

// CORS headers for Vite dev server and Laragon local origins
$config = get_api_config();
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$isLocalOrigin = $origin !== '' && (
    preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#i', $origin) === 1
    || in_array($origin, $config['allowed_origins'] ?? [], true)
);
if ($isLocalOrigin) {
    header("Access-Control-Allow-Origin: {$origin}");
    header('Access-Control-Allow-Credentials: true');
    header('Vary: Origin');
}
header('Access-Control-Allow-Methods: GET, POST, PATCH, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

// Support /KM100_Student_Qr/api/..., /api/..., or ?route=...
if (isset($_GET['route'])) {
    $route = '/' . ltrim((string) $_GET['route'], '/');
} else {
    $scriptDir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '')), '/');
    if ($scriptDir !== '' && stripos($path, $scriptDir) === 0) {
        $route = substr($path, strlen($scriptDir));
    } elseif (preg_match('#/api(/.*)?$#i', $path, $m)) {
        $route = $m[1] ?? '/';
    } else {
        $route = $path;
    }
    $route = '/' . ltrim((string) $route, '/');
}

/**
 * Helper to handle forgot-password flow (generates SHA-256 single-use token with 30m expiry).
 */
function handle_forgot_password(PDO $pdo, array $config, array $body): never
{
    $email = strtolower(trim((string) ($body['email'] ?? '')));
    if ($email === '') {
        json_error('Please enter your email address.', 400);
    }

    $smtpConfig = $config['smtp'] ?? [];
    if (trim((string) ($smtpConfig['user'] ?? '')) === '' || (string) ($smtpConfig['pass'] ?? '') === '') {
        json_error(
            'SMTP is not configured yet. Configure SMTP_USER/SMTP_PASS in .env or api/smtp.local.php.',
            503
        );
    }

    $pdo->prepare('DELETE FROM password_resets WHERE expires_at <= UTC_TIMESTAMP() OR used_at IS NOT NULL')->execute();

    $sel = $pdo->prepare('SELECT id, full_name, email FROM users WHERE LOWER(email) = ? LIMIT 1');
    $sel->execute([$email]);
    $account = $sel->fetch();

    if ($account) {
        $rawToken = bin2hex(random_bytes(32));
        $tokenHash = hash('sha256', $rawToken);
        $expiresAt = (new DateTimeImmutable('now', new DateTimeZone('UTC')))
            ->modify('+30 minutes')
            ->format('Y-m-d H:i:s');

        $pdo->prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
            ->execute([$tokenHash, $account['id'], $expiresAt]);

        $requestedAppUrl = rtrim((string) ($body['appUrl'] ?? ''), '/');
        $isAllowedAppUrl = $requestedAppUrl !== '' && (
            preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#i', $requestedAppUrl) === 1
            || in_array($requestedAppUrl, $config['allowed_origins'] ?? [], true)
        );
        $appUrl = $isAllowedAppUrl ? $requestedAppUrl : ($config['app_url'] ?? 'http://localhost:5173');
        $resetLink = "{$appUrl}/?type=recovery&token=" . urlencode($rawToken);
        $safeName = htmlspecialchars($account['full_name'], ENT_QUOTES, 'UTF-8');
        $safeLink = htmlspecialchars($resetLink, ENT_QUOTES, 'UTF-8');

        $htmlBody = "<div style=\"font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111827;\">"
            . "<h2 style=\"margin:0 0 12px;font-size:18px;\">Reset Your KM100 Password</h2>"
            . "<p style=\"margin:0 0 16px;font-size:14px;line-height:1.5;color:#4b5563;\">Hi {$safeName},</p>"
            . "<p style=\"margin:0 0 20px;font-size:14px;line-height:1.5;color:#4b5563;\">Click the button below to set a new password for your KM100 Student QR Attendance account. This link expires in 30 minutes.</p>"
            . "<p style=\"margin:0 0 24px;\"><a href=\"{$safeLink}\" style=\"display:inline-block;background:#c2410c;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 20px;border-radius:8px;\">Reset Password</a></p>"
            . "<p style=\"margin:0;font-size:12px;color:#6b7280;\">If you did not request this, you can safely ignore this email.</p>"
            . "</div>";

        $textBody = "Hi {$account['full_name']},\n\n"
            . "Reset your KM100 Student QR Attendance password using this link (valid for 30 minutes):\n"
            . "{$resetLink}\n\n"
            . "If you did not request this, you can safely ignore this email.\n";

        send_smtp_email(
            $smtpConfig,
            $account['email'],
            $account['full_name'],
            'KM100 Student QR — Password Reset Link',
            $htmlBody,
            $textBody
        );
    }

    json_response(['ok' => true]);
}

/**
 * Helper to complete password reset with single-use hashed token.
 */
function handle_complete_password_reset(PDO $pdo, array $body): never
{
    $token = trim((string) ($body['token'] ?? ''));
    $newPassword = (string) ($body['newPassword'] ?? ($body['password'] ?? ''));

    if ($token === '') {
        json_error('Reset token is missing or invalid.', 400);
    }
    if (strlen($newPassword) < 6) {
        json_error('Password must be at least 6 characters.', 400);
    }

    $tokenHash = hash('sha256', $token);

    $pdo->beginTransaction();
    try {
        $sel = $pdo->prepare(
            'SELECT user_id FROM password_resets
             WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()
             LIMIT 1 FOR UPDATE'
        );
        $sel->execute([$tokenHash]);
        $userId = $sel->fetchColumn();

        if (!$userId) {
            $pdo->rollBack();
            json_error('This password reset link is invalid or has expired. Please request a new one.', 400);
        }

        $hash = hash_password($newPassword);
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$hash, $userId]);
        $pdo->prepare('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE token_hash = ?')->execute([$tokenHash]);
        $pdo->prepare('DELETE FROM auth_tokens WHERE user_id = ?')->execute([$userId]);
        $pdo->commit();
    } catch (Throwable $ex) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $ex;
    }

    json_response(['ok' => true]);
}

/**
 * Compute Asia/Manila training hours summary per student.
 */
function compute_hours_summary(PDO $pdo, array $actor, array $filters = []): array
{
    $nowManila = manila_now();
    $todayYmd = $nowManila->format('Y-m-d');
    $dow = (int) $nowManila->format('N'); // 1 (Mon) .. 7 (Sun)
    $weekStartYmd = $nowManila->modify('-' . ($dow - 1) . ' days')->format('Y-m-d');
    $monthStartYmd = $nowManila->format('Y-m-01');

    $programFilter = strtoupper(trim((string) ($filters['program_code'] ?? ($filters['programFilter'] ?? 'ALL'))));
    $yearLevel = trim((string) ($filters['year_level'] ?? ''));
    $batchSection = trim((string) ($filters['batch_section'] ?? ''));
    $studentId = trim((string) ($filters['student_id'] ?? ''));

    $stuSql = 'SELECT * FROM students WHERE 1=1';
    $stuParams = [];

    if ($actor['role'] === 'instructor') {
        $assigned = $actor['assigned_courses'];
        if (count($assigned) === 0) {
            return [];
        }
        if ($programFilter !== '' && $programFilter !== 'ALL') {
            if (!in_array($programFilter, $assigned, true)) {
                return [];
            }
            $stuSql .= ' AND program_code = ?';
            $stuParams[] = $programFilter;
        } else {
            $ph = implode(',', array_fill(0, count($assigned), '?'));
            $stuSql .= " AND program_code IN ({$ph})";
            array_push($stuParams, ...$assigned);
        }
    } elseif ($programFilter !== '' && $programFilter !== 'ALL') {
        $stuSql .= ' AND program_code = ?';
        $stuParams[] = $programFilter;
    }

    if ($yearLevel !== '' && $yearLevel !== 'ALL') {
        $stuSql .= ' AND year_level = ?';
        $stuParams[] = $yearLevel;
    }
    if ($batchSection !== '' && $batchSection !== 'ALL') {
        $stuSql .= ' AND batch_section = ?';
        $stuParams[] = $batchSection;
    }
    if ($studentId !== '' && $studentId !== 'ALL') {
        $stuSql .= ' AND id = ?';
        $stuParams[] = $studentId;
    }
    $stuSql .= ' ORDER BY student_code ASC';

    $stuStmt = $pdo->prepare($stuSql);
    $stuStmt->execute($stuParams);
    $students = array_map('normalize_student', $stuStmt->fetchAll());
    if (count($students) === 0) {
        return [];
    }

    $studentIds = array_map(static fn(array $s): string => $s['id'], $students);
    $ph = implode(',', array_fill(0, count($studentIds), '?'));
    $attStmt = $pdo->prepare(
        "SELECT sa.*, cs.session_date
         FROM session_attendance sa
         JOIN class_sessions cs ON cs.id = sa.session_id
         WHERE sa.student_id IN ({$ph})"
    );
    $attStmt->execute($studentIds);

    $statsByStudent = [];
    foreach ($attStmt->fetchAll() as $row) {
        $sid = $row['student_id'];
        if (!isset($statsByStudent[$sid])) {
            $statsByStudent[$sid] = [
                'todayMinutes' => 0,
                'weekMinutes' => 0,
                'monthMinutes' => 0,
                'totalMinutes' => 0,
                'presentCount' => 0,
                'lateCount' => 0,
                'absentCount' => 0,
                'excusedCount' => 0,
                'totalSessions' => 0,
                'lastScannedAt' => null,
            ];
        }
        $st = &$statsByStudent[$sid];
        $st['totalSessions']++;
        $status = $row['status'];
        if ($status === 'Present') $st['presentCount']++;
        elseif ($status === 'Late') $st['lateCount']++;
        elseif ($status === 'Absent') $st['absentCount']++;
        elseif ($status === 'Excused') $st['excusedCount']++;

        $mins = ($status === 'Present' || $status === 'Late') ? (int) $row['training_minutes'] : 0;
        $sessionDate = (string) $row['session_date'];
        $st['totalMinutes'] += $mins;
        if ($sessionDate === $todayYmd) {
            $st['todayMinutes'] += $mins;
        }
        if ($sessionDate >= $weekStartYmd && $sessionDate <= $todayYmd) {
            $st['weekMinutes'] += $mins;
        }
        if ($sessionDate >= $monthStartYmd && $sessionDate <= $todayYmd) {
            $st['monthMinutes'] += $mins;
        }

        $scannedIso = to_iso_utc($row['scanned_at'] ?? null);
        if ($scannedIso !== null && ($st['lastScannedAt'] === null || $scannedIso > $st['lastScannedAt'])) {
            $st['lastScannedAt'] = $scannedIso;
        }
        unset($st);
    }

    $summaries = [];
    foreach ($students as $student) {
        $st = $statsByStudent[$student['id']] ?? [
            'todayMinutes' => 0,
            'weekMinutes' => 0,
            'monthMinutes' => 0,
            'totalMinutes' => 0,
            'presentCount' => 0,
            'lateCount' => 0,
            'absentCount' => 0,
            'excusedCount' => 0,
            'totalSessions' => 0,
            'lastScannedAt' => null,
        ];

        $summaries[] = [
            'student' => $student,
            'todayMinutes' => $st['todayMinutes'],
            'todayFormatted' => format_hours_minutes($st['todayMinutes']),
            'weekMinutes' => $st['weekMinutes'],
            'weekFormatted' => format_hours_minutes($st['weekMinutes']),
            'monthMinutes' => $st['monthMinutes'],
            'monthFormatted' => format_hours_minutes($st['monthMinutes']),
            'totalMinutes' => $st['totalMinutes'],
            'totalFormatted' => format_hours_minutes($st['totalMinutes']),
            'presentCount' => $st['presentCount'],
            'lateCount' => $st['lateCount'],
            'absentCount' => $st['absentCount'],
            'excusedCount' => $st['excusedCount'],
            'totalSessions' => $st['totalSessions'],
            'lastScannedAt' => $st['lastScannedAt'],
        ];
    }

    return $summaries;
}

try {
    $pdo = get_pdo();

    // -------------------------------------------------------------------------
    // HEALTH CHECK & DIPLOMA PROGRAMS
    // -------------------------------------------------------------------------
    if ($method === 'GET' && ($route === '/' || $route === '/health')) {
        json_response([
            'status' => 'ok',
            'backend' => 'laragon-php-mysql',
            'timezone' => 'Asia/Manila',
        ]);
    }

    if ($method === 'GET' && $route === '/programs') {
        $programs = $pdo->query('SELECT code, name, department, years, description, accent_color FROM diploma_programs ORDER BY code ASC')->fetchAll();
        json_response(['programs' => $programs]);
    }

    // -------------------------------------------------------------------------
    // AUTHENTICATION ROUTES
    // -------------------------------------------------------------------------
    if ($method === 'GET' && in_array($route, ['/auth/me', '/me'], true)) {
        $profile = get_authenticated_profile($pdo);
        json_response([
            'user' => $profile,
            'profile' => $profile,
        ]);
    }

    if ($method === 'POST' && in_array($route, ['/auth/login', '/login'], true)) {
        $body = read_json_body();
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        $password = (string) ($body['password'] ?? '');

        if ($email === '' || $password === '') {
            json_error('Email and password are required.', 400);
        }

        // If the database has 0 users, the very first login automatically creates the Primary Admin
        $userCount = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
        if ($userCount === 0) {
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                json_error('A valid email address is required.', 400);
            }
            if (strlen($password) < 6) {
                json_error('Password must be at least 6 characters for the Primary Admin account.', 400);
            }

            $lockStmt = $pdo->query("SELECT GET_LOCK('km100_bootstrap_admin', 5)");
            if ((int) $lockStmt->fetchColumn() !== 1) {
                json_error('Initial admin setup is in progress. Please retry.', 409);
            }

            try {
                $pdo->beginTransaction();
                $stillEmpty = count($pdo->query('SELECT id FROM users LIMIT 1 FOR UPDATE')->fetchAll()) === 0;
                if ($stillEmpty) {
                    $providedName = trim((string) ($body['fullName'] ?? ($body['full_name'] ?? '')));
                    if ($providedName === '') {
                        $localPart = explode('@', $email)[0] ?: 'Primary Admin';
                        $providedName = ucwords(str_replace(['.', '_', '-'], ' ', $localPart));
                    }
                    $profile = create_staff_account($pdo, [
                        'fullName' => $providedName,
                        'email' => $email,
                        'password' => $password,
                        'role' => 'admin',
                        'approval_status' => 'approved',
                        'is_active' => true,
                        'assigned_courses' => [],
                        'department' => 'Registrar & Admin',
                    ]);
                    $pdo->commit();
                    $pdo->query("SELECT RELEASE_LOCK('km100_bootstrap_admin')");

                    set_session_user($profile['id']);
                    $token = issue_auth_token($pdo, $profile['id']);
                    json_response([
                        'token' => $token,
                        'user' => $profile,
                        'profile' => $profile,
                        'bootstrappedPrimaryAdmin' => true,
                    ], 201);
                }
                $pdo->rollBack();
            } catch (Throwable $ex) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                $pdo->query("SELECT RELEASE_LOCK('km100_bootstrap_admin')");
                throw $ex;
            }
            $pdo->query("SELECT RELEASE_LOCK('km100_bootstrap_admin')");
        }

        $stmt = $pdo->prepare('SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1');
        $stmt->execute([$email]);
        $row = $stmt->fetch();

        if (!$row || !password_verify($password, $row['password_hash'])) {
            json_error('Invalid email or password.', 401);
        }

        $courses = load_user_courses($pdo, $row['id']);
        $profile = normalize_profile($row, $courses);

        set_session_user($row['id']);
        $token = issue_auth_token($pdo, $row['id']);

        json_response([
            'token' => $token,
            'user' => $profile,
            'profile' => $profile,
        ]);
    }

    if ($method === 'POST' && in_array($route, ['/auth/logout', '/logout'], true)) {
        clear_session_user();
        $token = get_bearer_token();
        if ($token !== null) {
            $pdo->prepare('DELETE FROM auth_tokens WHERE token = ?')->execute([$token]);
        }
        json_response(['ok' => true]);
    }

    if ($method === 'POST' && in_array($route, ['/auth/register-instructor', '/register-instructor'], true)) {
        $body = read_json_body();
        $assignedCourses = is_array($body['assignedCourses'] ?? ($body['assigned_courses'] ?? null))
            ? array_values($body['assignedCourses'] ?? $body['assigned_courses'])
            : [];
        if (count($assignedCourses) === 0) {
            json_error('Select at least one assigned diploma program.', 400);
        }

        // Always enforce instructor role + pending approval status regardless of client payload
        $profile = create_staff_account($pdo, [
            'fullName' => $body['fullName'] ?? ($body['full_name'] ?? ''),
            'email' => $body['email'] ?? '',
            'password' => $body['password'] ?? '',
            'role' => 'instructor',
            'approval_status' => 'pending',
            'is_active' => true,
            'assigned_courses' => $assignedCourses,
            'department' => 'Faculty Applicant',
        ]);

        set_session_user($profile['id']);
        $token = issue_auth_token($pdo, $profile['id']);

        json_response([
            'token' => $token,
            'user' => $profile,
            'profile' => $profile,
            'requiresEmailConfirmation' => false,
        ], 201);
    }

    if ($method === 'POST' && in_array($route, ['/auth/forgot-password', '/forgot-password'], true)) {
        $body = read_json_body();
        handle_forgot_password($pdo, $config, $body);
    }

    if ($method === 'POST' && in_array($route, ['/auth/reset-password', '/reset-password', '/auth/complete-reset'], true)) {
        $body = read_json_body();
        // If called with email and no token, treat as forgot-password for legacy compatibility
        if (!isset($body['token']) && isset($body['email'])) {
            handle_forgot_password($pdo, $config, $body);
        }
        handle_complete_password_reset($pdo, $body);
    }

    if ($method === 'PATCH' && $route === '/auth/profile') {
        $actor = require_auth($pdo);
        $body = read_json_body();
        $fields = [];
        $params = [];

        if (array_key_exists('fullName', $body) || array_key_exists('full_name', $body)) {
            $fullName = trim((string) ($body['fullName'] ?? $body['full_name']));
            if ($fullName === '') {
                json_error('Full name is required.', 400);
            }
            $fields[] = 'full_name = ?';
            $params[] = $fullName;
        }

        if (array_key_exists('photoUrl', $body) || array_key_exists('photo_url', $body)) {
            $photoUrl = array_key_exists('photoUrl', $body) ? $body['photoUrl'] : $body['photo_url'];
            if ($photoUrl !== null && !is_string($photoUrl)) {
                json_error('Invalid profile photo format.', 400);
            }
            $fields[] = 'photo_url = ?';
            $params[] = $photoUrl;
        }

        if (count($fields) > 0) {
            $params[] = $actor['id'];
            $pdo->prepare('UPDATE users SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
        }

        $sel = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $sel->execute([$actor['id']]);
        $updated = normalize_profile($sel->fetch(), load_user_courses($pdo, $actor['id']));
        json_response(['user' => $updated, 'profile' => $updated]);
    }

    if ($method === 'POST' && $route === '/auth/update-password') {
        $actor = require_auth($pdo);
        $body = read_json_body();
        $newPassword = (string) ($body['newPassword'] ?? '');
        if (strlen($newPassword) < 6) {
            json_error('Password must be at least 6 characters.', 400);
        }

        if (array_key_exists('currentPassword', $body)) {
            $currentPassword = (string) ($body['currentPassword'] ?? '');
            $sel = $pdo->prepare('SELECT password_hash FROM users WHERE id = ? LIMIT 1');
            $sel->execute([$actor['id']]);
            $hashRow = $sel->fetch();
            if (!$hashRow || !password_verify($currentPassword, $hashRow['password_hash'])) {
                json_error('Current password is incorrect.', 400);
            }
        }

        $hash = hash_password($newPassword);
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$hash, $actor['id']]);
        json_response(['ok' => true]);
    }

    // -------------------------------------------------------------------------
    // ADMIN BOOTSTRAP, CREATION & STAFF APPROVALS
    // -------------------------------------------------------------------------
    if ($method === 'GET' && in_array($route, ['/admin/bootstrap-status', '/bootstrap-status', '/auth/has-admin'], true)) {
        $hasAdmin = (bool) $pdo->query("SELECT 1 FROM users WHERE role = 'admin' AND approval_status = 'approved' AND is_active = 1 LIMIT 1")->fetchColumn();
        $hasUsers = (bool) $pdo->query('SELECT 1 FROM users LIMIT 1')->fetchColumn();
        json_response([
            'hasAdmin' => $hasAdmin,
            'hasApprovedAdmin' => $hasAdmin,
            'hasUsers' => $hasUsers,
        ]);
    }

    if ($method === 'POST' && in_array($route, ['/admin/bootstrap-admin', '/bootstrap-admin', '/auth/bootstrap-admin'], true)) {
        $body = read_json_body();

        // Advisory lock + transactional FOR UPDATE guard so only 1 initial admin can ever be created
        $lockStmt = $pdo->query("SELECT GET_LOCK('km100_bootstrap_admin', 5)");
        $locked = (int) $lockStmt->fetchColumn() === 1;
        if (!$locked) {
            json_error('Bootstrap is currently in progress. Please retry in a moment.', 409);
        }

        try {
            $pdo->beginTransaction();
            $existing = $pdo->query(
                "SELECT id FROM users WHERE role = 'admin' AND approval_status = 'approved' FOR UPDATE"
            )->fetchAll();

            if (count($existing) > 0) {
                $pdo->rollBack();
                json_error('An approved Admin account already exists. Please sign in or ask an Admin to create your account.', 409);
            }

            $profile = create_staff_account($pdo, [
                'fullName' => $body['fullName'] ?? ($body['full_name'] ?? ''),
                'email' => $body['email'] ?? '',
                'password' => $body['password'] ?? '',
                'role' => 'admin',
                'approval_status' => 'approved',
                'is_active' => true,
                'assigned_courses' => [],
                'department' => 'Registrar & Admin',
            ]);
            $pdo->commit();
        } catch (Throwable $ex) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $pdo->query("SELECT RELEASE_LOCK('km100_bootstrap_admin')");
            throw $ex;
        }
        $pdo->query("SELECT RELEASE_LOCK('km100_bootstrap_admin')");

        set_session_user($profile['id']);
        $token = issue_auth_token($pdo, $profile['id']);

        json_response([
            'token' => $token,
            'user' => $profile,
            'profile' => $profile,
            'requiresEmailConfirmation' => false,
        ], 201);
    }

    if ($method === 'POST' && in_array($route, ['/admin/create-admin', '/create-admin', '/auth/admin-create'], true)) {
        require_admin($pdo);
        $body = read_json_body();

        $profile = create_staff_account($pdo, [
            'fullName' => $body['fullName'] ?? ($body['full_name'] ?? ''),
            'email' => $body['email'] ?? '',
            'password' => $body['password'] ?? '',
            'role' => 'admin',
            'approval_status' => 'approved',
            'is_active' => true,
            'assigned_courses' => [],
            'department' => 'Registrar & Admin',
            'password_error' => 'Temporary password must be at least 6 characters.',
        ]);

        json_response([
            'user' => $profile,
            'profile' => $profile,
            'requiresEmailConfirmation' => false,
        ], 201);
    }

    if ($method === 'GET' && in_array($route, ['/admin/approvals', '/approvals', '/profiles'], true)) {
        require_admin($pdo);
        $rows = $pdo->query('SELECT * FROM users ORDER BY created_at DESC')->fetchAll();
        $courseMap = load_courses_for_users($pdo, array_column($rows, 'id'));
        $profiles = array_map(
            static fn(array $r): array => normalize_profile($r, $courseMap[$r['id']] ?? []),
            $rows
        );
        json_response(['profiles' => $profiles, 'users' => $profiles]);
    }

    if ($method === 'GET' && preg_match('#^/(?:staff|profiles)/([^/]+)/subjects$#', $route, $m)) {
        require_admin($pdo);
        $targetId = $m[1];
        $uStmt = $pdo->prepare('SELECT id, full_name FROM users WHERE id = ? LIMIT 1');
        $uStmt->execute([$targetId]);
        $targetUser = $uStmt->fetch();
        if (!$targetUser) {
            json_error('Staff account not found.', 404);
        }

        $sessStmt = $pdo->prepare(
            "SELECT * FROM class_sessions
             WHERE instructor_id = ?
                OR ((instructor_id IS NULL OR instructor_id = '') AND LOWER(TRIM(instructor_name)) = LOWER(TRIM(?)))
             ORDER BY session_date DESC, COALESCE(start_time, '23:59') ASC"
        );
        $sessStmt->execute([$targetId, (string) $targetUser['full_name']]);
        $sessionRows = $sessStmt->fetchAll();

        $cohortCounts = [];
        $cRows = $pdo->query(
            "SELECT program_code, year_level, batch_section, COUNT(*) AS cnt
             FROM students
             WHERE status = 'Active'
             GROUP BY program_code, year_level, batch_section"
        )->fetchAll();
        foreach ($cRows as $c) {
            $key = $c['program_code'] . '|' . $c['year_level'] . '|' . $c['batch_section'];
            $cohortCounts[$key] = (int) $c['cnt'];
        }

        $tz = new DateTimeZone('Asia/Manila');
        $groupedSubjects = [];
        foreach ($sessionRows as $s) {
            $subjKey = $s['program_code'] . '|' . $s['year_level'] . '|' . $s['batch_section'] . '|' . mb_strtolower(trim((string) $s['subject_title']));
            $days = !empty($s['schedule_days'])
                ? array_values(array_filter(explode(',', (string) $s['schedule_days'])))
                : [];

            if (isset($groupedSubjects[$subjKey])) {
                // Keep the original/earliest session metadata, but merge any schedule_days
                if (count($groupedSubjects[$subjKey]['schedule_days']) === 0 && count($days) > 0) {
                    $groupedSubjects[$subjKey]['schedule_days'] = $days;
                }
                // Keep earliest session_date as the original created date
                if ((string) $s['session_date'] < (string) $groupedSubjects[$subjKey]['session_date']) {
                    $groupedSubjects[$subjKey]['session_date'] = $s['session_date'];
                    if (!empty($s['session_date'])) {
                        $dt = DateTimeImmutable::createFromFormat('Y-m-d', (string) $s['session_date'], $tz);
                        if ($dt !== false) {
                            $groupedSubjects[$subjKey]['day_name'] = $dt->format('l');
                            $groupedSubjects[$subjKey]['day_short'] = $dt->format('D');
                        }
                    }
                }
                continue;
            }

            $dayName = '';
            $dayShort = '';
            if (!empty($s['session_date'])) {
                $dt = DateTimeImmutable::createFromFormat('Y-m-d', (string) $s['session_date'], $tz);
                if ($dt !== false) {
                    $dayName = $dt->format('l');
                    $dayShort = $dt->format('D');
                }
            }
            $cKey = $s['program_code'] . '|' . $s['year_level'] . '|' . $s['batch_section'];
            $groupedSubjects[$subjKey] = [
                'id' => $s['id'],
                'subject_title' => $s['subject_title'],
                'program_code' => $s['program_code'],
                'year_level' => $s['year_level'],
                'batch_section' => $s['batch_section'],
                'session_date' => $s['session_date'],
                'schedule_days' => $days,
                'day_name' => $dayName,
                'day_short' => $dayShort,
                'start_time' => $s['start_time'] ?? null,
                'end_time' => $s['end_time'] ?? null,
                'duration_minutes' => (int) ($s['duration_minutes'] ?? 0),
                'status' => $s['status'],
                'enrolled_count' => $cohortCounts[$cKey] ?? 0,
            ];
        }

        json_response(['subjects' => array_values($groupedSubjects)]);
    }

    if (
        in_array($method, ['PATCH', 'POST'], true)
        && preg_match('#^/(?:admin/approvals|approvals|profiles)/([^/]+)$#', $route, $m)
    ) {
        $actor = require_admin($pdo);
        $targetId = $m[1];
        $body = read_json_body();

        $sel = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $sel->execute([$targetId]);
        $target = $sel->fetch();
        if (!$target) {
            json_error('Staff account not found.', 404);
        }

        $fields = [];
        $params = [];

        if (array_key_exists('approval_status', $body)) {
            $statusVal = (string) $body['approval_status'];
            if (!in_array($statusVal, ['pending', 'approved', 'rejected'], true)) {
                json_error('Invalid approval status.', 400);
            }
            $fields[] = 'approval_status = ?';
            $params[] = $statusVal;
        }

        if (array_key_exists('is_active', $body)) {
            $isActive = (bool) $body['is_active'];
            if ($targetId === $actor['id'] && !$isActive) {
                json_error('You cannot deactivate your own currently signed-in account.', 400);
            }
            $fields[] = 'is_active = ?';
            $params[] = $isActive ? 1 : 0;
        }

        $pdo->beginTransaction();
        try {
            if (count($fields) > 0) {
                $params[] = $targetId;
                $pdo->prepare('UPDATE users SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
            }

            if (array_key_exists('assigned_courses', $body)) {
                sync_instructor_courses($pdo, $targetId, (array) $body['assigned_courses']);
            }

            if (array_key_exists('is_active', $body) && !(bool) $body['is_active']) {
                $pdo->prepare('DELETE FROM auth_tokens WHERE user_id = ?')->execute([$targetId]);
            }

            $pdo->commit();
        } catch (Throwable $ex) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $ex;
        }

        $sel->execute([$targetId]);
        $updated = normalize_profile($sel->fetch(), load_user_courses($pdo, $targetId));
        json_response(['ok' => true, 'profile' => $updated, 'user' => $updated]);
    }

    if ($method === 'DELETE' && preg_match('#^/(?:admin/approvals|approvals|profiles)/([^/]+)$#', $route, $m)) {
        $actor = require_admin($pdo);
        $targetId = $m[1];
        if ($targetId === $actor['id']) {
            json_error('You cannot delete your own currently signed-in account.', 400);
        }

        $sel = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $sel->execute([$targetId]);
        $target = $sel->fetch();
        if (!$target) {
            json_error('Account not found.', 404);
        }

        if ($target['role'] === 'admin') {
            $primaryId = $pdo->query(
                "SELECT id FROM users WHERE role = 'admin' AND approval_status = 'approved' ORDER BY created_at ASC, id ASC LIMIT 1"
            )->fetchColumn();
            if (!$primaryId || $primaryId !== $actor['id']) {
                json_error('Only the Primary (first) Admin account can delete other Admin accounts.', 403);
            }
        }

        $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$targetId]);
        json_response(['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/(?:admin/approvals|approvals|profiles)/([^/]+)/reset-password$#', $route, $m)) {
        require_admin($pdo);
        $targetId = $m[1];
        $body = read_json_body();
        $newPassword = (string) ($body['newPassword'] ?? '');
        if (strlen($newPassword) < 6) {
            json_error('Temporary password must be at least 6 characters.', 400);
        }

        $sel = $pdo->prepare('SELECT id FROM users WHERE id = ? LIMIT 1');
        $sel->execute([$targetId]);
        if (!$sel->fetchColumn()) {
            json_error('Account not found.', 404);
        }

        $hash = hash_password($newPassword);
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$hash, $targetId]);
        $pdo->prepare('DELETE FROM auth_tokens WHERE user_id = ?')->execute([$targetId]);
        json_response(['ok' => true]);
    }

    // -------------------------------------------------------------------------
    // APP DATA BUNDLE
    // -------------------------------------------------------------------------
    if ($method === 'GET' && $route === '/app-data') {
        $actor = require_staff($pdo);
        $isInstructor = $actor['role'] === 'instructor';
        $assignedCourses = $actor['assigned_courses'];

        if ($isInstructor && count($assignedCourses) === 0) {
            $batches = $pdo->query('SELECT name FROM batches ORDER BY name ASC')->fetchAll(PDO::FETCH_COLUMN);
            json_response([
                'students' => [],
                'sessions' => [],
                'attendance' => [],
                'batches' => $batches,
                'profiles' => [],
            ]);
        }

        if ($isInstructor) {
            $placeholders = implode(',', array_fill(0, count($assignedCourses), '?'));
            $stuStmt = $pdo->prepare("SELECT * FROM students WHERE program_code IN ({$placeholders}) ORDER BY student_code ASC");
            $stuStmt->execute($assignedCourses);
            $students = array_map('normalize_student', $stuStmt->fetchAll());

            $sessStmt = $pdo->prepare('SELECT * FROM class_sessions WHERE instructor_id = ? ORDER BY session_date DESC, created_at DESC');
            $sessStmt->execute([$actor['id']]);
            $sessions = array_map('normalize_session', $sessStmt->fetchAll());

            $sessionIds = array_map(static fn(array $s): string => $s['id'], $sessions);
            $attendance = [];
            if (count($sessionIds) > 0) {
                $sPlaceholders = implode(',', array_fill(0, count($sessionIds), '?'));
                $attStmt = $pdo->prepare("SELECT * FROM session_attendance WHERE session_id IN ({$sPlaceholders}) ORDER BY updated_at DESC");
                $attStmt->execute($sessionIds);
                $attendance = array_map('normalize_attendance', $attStmt->fetchAll());
            }
            $profiles = [];
        } else {
            $students = array_map('normalize_student', $pdo->query('SELECT * FROM students ORDER BY student_code ASC')->fetchAll());
            $sessions = array_map('normalize_session', $pdo->query('SELECT * FROM class_sessions ORDER BY session_date DESC, created_at DESC')->fetchAll());
            $attendance = array_map('normalize_attendance', $pdo->query('SELECT * FROM session_attendance ORDER BY updated_at DESC')->fetchAll());

            $userRows = $pdo->query('SELECT * FROM users ORDER BY created_at DESC')->fetchAll();
            $courseMap = load_courses_for_users($pdo, array_column($userRows, 'id'));
            $profiles = array_map(
                static fn(array $r): array => normalize_profile($r, $courseMap[$r['id']] ?? []),
                $userRows
            );
        }

        $batches = $pdo->query('SELECT name FROM batches ORDER BY name ASC')->fetchAll(PDO::FETCH_COLUMN);
        $batchSet = array_fill_keys($batches, true);
        foreach ($students as $s) {
            $batchSet[$s['batch_section']] = true;
        }
        foreach ($sessions as $sess) {
            $batchSet[$sess['batch_section']] = true;
        }

        json_response([
            'students' => $students,
            'sessions' => $sessions,
            'attendance' => $attendance,
            'batches' => array_keys($batchSet),
            'profiles' => $profiles,
        ]);
    }

    // -------------------------------------------------------------------------
    // STUDENTS CRUD + QR TOKEN GENERATION
    // -------------------------------------------------------------------------
    if ($method === 'GET' && $route === '/students') {
        $actor = require_staff($pdo);
        if ($actor['role'] === 'instructor') {
            $assigned = $actor['assigned_courses'];
            if (count($assigned) === 0) {
                json_response(['students' => []]);
            }
            $ph = implode(',', array_fill(0, count($assigned), '?'));
            $stmt = $pdo->prepare("SELECT * FROM students WHERE program_code IN ({$ph}) ORDER BY student_code ASC");
            $stmt->execute($assigned);
            $rows = $stmt->fetchAll();
        } else {
            $rows = $pdo->query('SELECT * FROM students ORDER BY student_code ASC')->fetchAll();
        }
        json_response(['students' => array_map('normalize_student', $rows)]);
    }

    if ($method === 'POST' && $route === '/students') {
        require_admin($pdo);
        $body = read_json_body();

        $fullName = trim((string) ($body['full_name'] ?? ''));
        $batchSection = trim((string) ($body['batch_section'] ?? ''));
        $programCode = strtoupper(trim((string) ($body['program_code'] ?? 'DROT')));
        $yearLevel = (string) ($body['year_level'] ?? '1st Year');
        $status = (string) ($body['status'] ?? 'Active');

        $validPrograms = get_valid_program_codes($pdo);
        $validYears = ['1st Year', '2nd Year', '3rd Year'];
        if ($fullName === '') json_error('Student full name is required.', 400);
        if ($batchSection === '') json_error('Batch / Section is required.', 400);
        if (!in_array($programCode, $validPrograms, true)) json_error('Invalid diploma program code.', 400);
        if (!in_array($yearLevel, $validYears, true)) json_error('Invalid year level.', 400);
        if (!in_array($status, ['Active', 'Inactive'], true)) json_error('Invalid student status.', 400);

        $id = uuid_v4();
        $emailVal = isset($body['email']) && trim((string) $body['email']) !== '' ? trim((string) $body['email']) : null;
        $contactVal = isset($body['contact_number']) && trim((string) $body['contact_number']) !== '' ? trim((string) $body['contact_number']) : null;
        $nfcUidVal = isset($body['nfc_uid']) && trim((string) $body['nfc_uid']) !== '' ? strtoupper(trim((string) $body['nfc_uid'])) : null;

        $inserted = false;
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $pdo->beginTransaction();
            try {
                $nextCode = compute_next_student_code($pdo);
                $qrToken = generate_qr_token();
                $stmt = $pdo->prepare(
                    'INSERT INTO students (id, student_code, qr_token, nfc_uid, full_name, program_code, year_level, batch_section, status, photo_url, email, contact_number)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                );
                $stmt->execute([
                    $id,
                    $nextCode,
                    $qrToken,
                    $nfcUidVal,
                    $fullName,
                    $programCode,
                    $yearLevel,
                    $batchSection,
                    $status,
                    $body['photo_url'] ?? null,
                    $emailVal,
                    $contactVal,
                ]);
                $pdo->prepare('INSERT IGNORE INTO batches (name) VALUES (?)')->execute([$batchSection]);
                $pdo->commit();
                $inserted = true;
                break;
            } catch (PDOException $ex) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                if ($ex->getCode() === '23000' && str_contains($ex->getMessage(), 'uq_students_nfc_uid')) {
                    json_error('This NFC Card UID is already assigned to another student.', 409);
                }
                if ($ex->getCode() === '23000' && $attempt < 2) {
                    continue;
                }
                throw $ex;
            }
        }
        if (!$inserted) {
            json_error('Unable to allocate unique student code. Please retry.', 409);
        }

        $sel = $pdo->prepare('SELECT * FROM students WHERE id = ?');
        $sel->execute([$id]);
        json_response(['student' => normalize_student($sel->fetch())], 201);
    }

    if ($method === 'PATCH' && preg_match('#^/students/([^/]+)$#', $route, $m)) {
        require_admin($pdo);
        $studentId = $m[1];
        $body = read_json_body();

        $allowed = ['full_name', 'program_code', 'year_level', 'batch_section', 'status', 'photo_url', 'email', 'contact_number', 'nfc_uid'];
        $fields = [];
        $params = [];
        foreach ($allowed as $col) {
            if (array_key_exists($col, $body)) {
                $val = $body[$col];
                if (is_string($val)) {
                    $val = trim($val);
                    if ($col === 'program_code') {
                        $val = strtoupper($val);
                        if (!in_array($val, get_valid_program_codes($pdo), true)) {
                            json_error('Invalid diploma program code.', 400);
                        }
                    }
                    if ($col === 'nfc_uid') {
                        $val = $val === '' ? null : strtoupper($val);
                    }
                    if (($col === 'email' || $col === 'contact_number') && $val === '') {
                        $val = null;
                    }
                }
                $fields[] = "{$col} = ?";
                $params[] = $val;
            }
        }

        if (count($fields) > 0) {
            $params[] = $studentId;
            try {
                $pdo->prepare('UPDATE students SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
            } catch (PDOException $ex) {
                if ($ex->getCode() === '23000' && str_contains($ex->getMessage(), 'uq_students_nfc_uid')) {
                    json_error('This NFC Card UID is already assigned to another student.', 409);
                }
                throw $ex;
            }
        }

        if (!empty($body['batch_section'])) {
            $pdo->prepare('INSERT IGNORE INTO batches (name) VALUES (?)')->execute([trim((string) $body['batch_section'])]);
        }

        $sel = $pdo->prepare('SELECT * FROM students WHERE id = ?');
        $sel->execute([$studentId]);
        $row = $sel->fetch();
        if (!$row) json_error('Student record not found.', 404);
        json_response(['student' => normalize_student($row)]);
    }

    if ($method === 'POST' && preg_match('#^/students/([^/]+)/regenerate-qr$#', $route, $m)) {
        require_admin($pdo);
        $studentId = $m[1];
        $newToken = generate_qr_token();
        $pdo->prepare('UPDATE students SET qr_token = ? WHERE id = ?')->execute([$newToken, $studentId]);

        $sel = $pdo->prepare('SELECT * FROM students WHERE id = ?');
        $sel->execute([$studentId]);
        $row = $sel->fetch();
        if (!$row) json_error('Student not found.', 404);
        json_response(['student' => normalize_student($row)]);
    }

    if ($method === 'DELETE' && preg_match('#^/students/([^/]+)$#', $route, $m)) {
        require_admin($pdo);
        $studentId = $m[1];
        $pdo->prepare('DELETE FROM students WHERE id = ?')->execute([$studentId]);
        json_response(['ok' => true]);
    }

    // -------------------------------------------------------------------------
    // BATCHES MANAGEMENT (ADMIN ONLY)
    // -------------------------------------------------------------------------
    if ($method === 'GET' && $route === '/batches') {
        require_staff($pdo);
        $batches = $pdo->query('SELECT name FROM batches ORDER BY name ASC')->fetchAll(PDO::FETCH_COLUMN);
        json_response(['batches' => $batches]);
    }

    if ($method === 'POST' && $route === '/batches') {
        require_admin($pdo);
        $body = read_json_body();
        $name = trim((string) ($body['name'] ?? ''));
        if ($name !== '') {
            $pdo->prepare('INSERT IGNORE INTO batches (name) VALUES (?)')->execute([$name]);
        }
        $batches = $pdo->query('SELECT name FROM batches ORDER BY name ASC')->fetchAll(PDO::FETCH_COLUMN);
        json_response(['batches' => $batches]);
    }

    if ($method === 'PATCH' && $route === '/batches') {
        require_admin($pdo);
        $body = read_json_body();
        $oldName = trim((string) ($body['oldName'] ?? ''));
        $newName = trim((string) ($body['newName'] ?? ''));

        if ($oldName !== '' && $newName !== '' && $oldName !== $newName) {
            $pdo->beginTransaction();
            $pdo->prepare('INSERT IGNORE INTO batches (name) VALUES (?)')->execute([$newName]);
            $pdo->prepare('DELETE FROM batches WHERE name = ?')->execute([$oldName]);
            $pdo->prepare('UPDATE students SET batch_section = ? WHERE batch_section = ?')->execute([$newName, $oldName]);
            $pdo->prepare('UPDATE class_sessions SET batch_section = ? WHERE batch_section = ?')->execute([$newName, $oldName]);
            $pdo->commit();
        }

        $batches = $pdo->query('SELECT name FROM batches ORDER BY name ASC')->fetchAll(PDO::FETCH_COLUMN);
        json_response(['batches' => $batches]);
    }

    if ($method === 'DELETE' && $route === '/batches') {
        require_admin($pdo);
        $body = read_json_body();
        $name = trim((string) ($body['name'] ?? ''));
        if ($name !== '') {
            $pdo->prepare('DELETE FROM batches WHERE name = ?')->execute([$name]);
        }
        $batches = $pdo->query('SELECT name FROM batches ORDER BY name ASC')->fetchAll(PDO::FETCH_COLUMN);
        json_response(['batches' => $batches]);
    }

    // -------------------------------------------------------------------------
    // CLASS SESSIONS, QR SCAN-IN & ROLL CALL (STAFF)
    // -------------------------------------------------------------------------
    if ($method === 'GET' && $route === '/sessions') {
        $actor = require_staff($pdo);
        if ($actor['role'] === 'instructor') {
            $stmt = $pdo->prepare('SELECT * FROM class_sessions WHERE instructor_id = ? ORDER BY session_date DESC, created_at DESC');
            $stmt->execute([$actor['id']]);
            $rows = $stmt->fetchAll();
        } else {
            $rows = $pdo->query('SELECT * FROM class_sessions ORDER BY session_date DESC, created_at DESC')->fetchAll();
        }
        json_response(['sessions' => array_map('normalize_session', $rows)]);
    }

    if ($method === 'POST' && $route === '/sessions') {
        $actor = require_staff($pdo);
        $body = read_json_body();
        $programCode = strtoupper(trim((string) ($body['program_code'] ?? '')));
        if (!in_array($programCode, get_valid_program_codes($pdo), true)) {
            json_error('Invalid diploma program code.', 400);
        }
        if ($actor['role'] === 'instructor' && !in_array($programCode, $actor['assigned_courses'], true)) {
            json_error('You can only start sessions for your assigned diploma programs.', 403);
        }

        $id = uuid_v4();
        $batchSection = trim((string) ($body['batch_section'] ?? ''));
        $duration = (int) ($body['duration_minutes'] ?? 180);
        if ($duration <= 0) $duration = 180;
        $instructorId = $actor['role'] === 'instructor' ? $actor['id'] : ($body['instructor_id'] ?? $actor['id']);
        $validDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        $rawDays = is_array($body['schedule_days'] ?? null) ? $body['schedule_days'] : [];
        $cleanDays = array_values(array_unique(array_filter(
            array_map(static fn($d) => ucfirst(strtolower(substr(trim((string) $d), 0, 3))), $rawDays),
            static fn($d) => in_array($d, $validDays, true)
        )));
        $scheduleDaysStr = count($cleanDays) > 0 ? implode(',', $cleanDays) : null;

        $stmt = $pdo->prepare(
            'INSERT INTO class_sessions
             (id, session_date, schedule_days, program_code, year_level, batch_section, subject_title, start_time, end_time, grace_minutes, duration_minutes, instructor_id, instructor_name, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $id,
            $body['session_date'],
            $scheduleDaysStr,
            $programCode,
            $body['year_level'],
            $batchSection,
            trim((string) ($body['subject_title'] ?? '')),
            !empty($body['start_time']) ? $body['start_time'] : null,
            !empty($body['end_time']) ? $body['end_time'] : null,
            (int) ($body['grace_minutes'] ?? 15),
            $duration,
            $instructorId,
            trim((string) ($body['instructor_name'] ?? $actor['full_name'])),
            'open',
        ]);

        if ($batchSection !== '') {
            $pdo->prepare('INSERT IGNORE INTO batches (name) VALUES (?)')->execute([$batchSection]);
        }

        $sel = $pdo->prepare('SELECT * FROM class_sessions WHERE id = ?');
        $sel->execute([$id]);
        json_response(['session' => normalize_session($sel->fetch())], 201);
    }

    if ($method === 'PATCH' && preg_match('#^/sessions/([^/]+)$#', $route, $m)) {
        $actor = require_staff($pdo);
        $sessionId = $m[1];
        $sessStmt = $pdo->prepare('SELECT * FROM class_sessions WHERE id = ? LIMIT 1');
        $sessStmt->execute([$sessionId]);
        $sessionRow = $sessStmt->fetch();
        if (!$sessionRow) {
            json_error('Class session not found.', 404);
        }
        assert_instructor_session_access($actor, $sessionRow);

        $body = read_json_body();
        $fields = [];
        $params = [];

        if (array_key_exists('subject_title', $body)) {
            $title = trim((string) $body['subject_title']);
            if ($title === '') {
                json_error('Subject title cannot be empty.', 400);
            }
            $fields[] = 'subject_title = ?';
            $params[] = $title;
        }

        if (array_key_exists('schedule_days', $body)) {
            $validDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
            $rawDays = is_array($body['schedule_days']) ? $body['schedule_days'] : [];
            $cleanDays = array_values(array_unique(array_filter(
                array_map(static fn($d) => ucfirst(strtolower(substr(trim((string) $d), 0, 3))), $rawDays),
                static fn($d) => in_array($d, $validDays, true)
            )));
            $fields[] = 'schedule_days = ?';
            $params[] = count($cleanDays) > 0 ? implode(',', $cleanDays) : null;
        }

        $nextStart = array_key_exists('start_time', $body)
            ? (!empty($body['start_time']) ? (string) $body['start_time'] : null)
            : ($sessionRow['start_time'] ?? null);
        $nextEnd = array_key_exists('end_time', $body)
            ? (!empty($body['end_time']) ? (string) $body['end_time'] : null)
            : ($sessionRow['end_time'] ?? null);

        if (array_key_exists('start_time', $body)) {
            $fields[] = 'start_time = ?';
            $params[] = $nextStart;
        }
        if (array_key_exists('end_time', $body)) {
            $fields[] = 'end_time = ?';
            $params[] = $nextEnd;
        }
        if (array_key_exists('start_time', $body) || array_key_exists('end_time', $body)) {
            $dur = (int) ($sessionRow['duration_minutes'] ?? 180);
            if ($nextStart && $nextEnd && preg_match('/^(\d{2}):(\d{2})/', $nextStart, $sm) && preg_match('/^(\d{2}):(\d{2})/', $nextEnd, $em)) {
                $sMin = ((int) $sm[1]) * 60 + ((int) $sm[2]);
                $eMin = ((int) $em[1]) * 60 + ((int) $em[2]);
                if ($eMin > $sMin) {
                    $dur = $eMin - $sMin;
                }
            }
            $fields[] = 'duration_minutes = ?';
            $params[] = $dur;
        }

        if (array_key_exists('grace_minutes', $body)) {
            $fields[] = 'grace_minutes = ?';
            $params[] = max(0, (int) $body['grace_minutes']);
        }

        if (count($fields) > 0) {
            $params[] = $sessionId;
            $pdo->prepare('UPDATE class_sessions SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
        }

        $sel = $pdo->prepare('SELECT * FROM class_sessions WHERE id = ?');
        $sel->execute([$sessionId]);
        json_response(['session' => normalize_session($sel->fetch())]);
    }

    if ($method === 'DELETE' && preg_match('#^/sessions/([^/]+)$#', $route, $m)) {
        $actor = require_staff($pdo);
        $sessionId = $m[1];
        $sessStmt = $pdo->prepare('SELECT * FROM class_sessions WHERE id = ? LIMIT 1');
        $sessStmt->execute([$sessionId]);
        $sessionRow = $sessStmt->fetch();
        if (!$sessionRow) {
            json_error('Class session not found.', 404);
        }
        assert_instructor_session_access($actor, $sessionRow);
        $pdo->prepare('DELETE FROM class_sessions WHERE id = ?')->execute([$sessionId]);
        json_response(['ok' => true]);
    }

    // QR / Manual Code Scan-In Endpoint
    if ($method === 'POST' && in_array($route, ['/scan', '/attendance/scan'], true)) {
        $actor = require_staff($pdo);
        $body = read_json_body();
        $sessionId = trim((string) ($body['session_id'] ?? ''));
        if ($sessionId === '') {
            json_error('session_id is required.', 400);
        }

        $sessStmt = $pdo->prepare('SELECT * FROM class_sessions WHERE id = ? LIMIT 1');
        $sessStmt->execute([$sessionId]);
        $sessionRow = $sessStmt->fetch();
        if (!$sessionRow) {
            json_error('Class session not found.', 404);
        }
        assert_instructor_session_access($actor, $sessionRow);
        if ($sessionRow['status'] === 'finalized') {
            json_error('This class session is finalized. Reopen it to record scans.', 409);
        }

        $qrToken = trim((string) ($body['qr_token'] ?? ''));
        $nfcUid = trim((string) ($body['nfc_uid'] ?? ''));
        $studentCode = trim((string) ($body['student_code'] ?? ''));
        $studentId = trim((string) ($body['student_id'] ?? ''));
        $scanMethod = in_array((string) ($body['scan_method'] ?? 'qr'), ['qr', 'nfc', 'manual_code', 'roll_call'], true)
            ? (string) ($body['scan_method'] ?? 'qr')
            : 'qr';

        $studentRow = null;
        if ($nfcUid !== '') {
            $s = $pdo->prepare('SELECT * FROM students WHERE UPPER(nfc_uid) = UPPER(?) LIMIT 1');
            $s->execute([$nfcUid]);
            $studentRow = $s->fetch();
        } elseif ($qrToken !== '') {
            $s = $pdo->prepare('SELECT * FROM students WHERE qr_token = ? OR UPPER(nfc_uid) = UPPER(?) LIMIT 1');
            $s->execute([$qrToken, $qrToken]);
            $studentRow = $s->fetch();
        } elseif ($studentCode !== '') {
            $s = $pdo->prepare('SELECT * FROM students WHERE UPPER(student_code) = UPPER(?) OR UPPER(nfc_uid) = UPPER(?) LIMIT 1');
            $s->execute([$studentCode, $studentCode]);
            $studentRow = $s->fetch();
        } elseif ($studentId !== '') {
            $s = $pdo->prepare('SELECT * FROM students WHERE id = ? LIMIT 1');
            $s->execute([$studentId]);
            $studentRow = $s->fetch();
        } else {
            json_error('Provide nfc_uid, qr_token, student_code, or student_id.', 400);
        }

        if (!$studentRow) {
            json_error('Student QR badge or code not recognized.', 404);
        }
        if ($studentRow['status'] !== 'Active') {
            json_error('Student is marked Inactive and cannot scan in.', 409);
        }

        // Duplicate scan check
        $dupStmt = $pdo->prepare('SELECT * FROM session_attendance WHERE session_id = ? AND student_id = ? LIMIT 1');
        $dupStmt->execute([$sessionId, $studentRow['id']]);
        $existing = $dupStmt->fetch();
        if ($existing && in_array($existing['status'], ['Present', 'Late'], true)) {
            json_response([
                'duplicate' => true,
                'attendance' => normalize_attendance($existing),
                'student' => normalize_student($studentRow),
                'message' => 'Student has already scanned into this session.',
            ], 200);
        }

        // Asia/Manila Late detection
        $nowManila = manila_now();
        $computedStatus = 'Present';
        if (!empty($sessionRow['start_time']) && preg_match('/^(\d{2}):(\d{2})/', (string) $sessionRow['start_time'], $tm)) {
            $startDt = DateTimeImmutable::createFromFormat(
                'Y-m-d H:i',
                $sessionRow['session_date'] . ' ' . $tm[1] . ':' . $tm[2],
                new DateTimeZone('Asia/Manila')
            );
            if ($startDt instanceof DateTimeImmutable) {
                $cutoff = $startDt->modify('+' . ((int) $sessionRow['grace_minutes']) . ' minutes');
                if ($nowManila > $cutoff) {
                    $computedStatus = 'Late';
                }
            }
        }

        $scannedAtUtc = $nowManila->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
        $trainingMinutes = (int) $sessionRow['duration_minutes'];
        $remarks = trim((string) ($body['remarks'] ?? ''));

        if ($existing) {
            $attId = $existing['id'];
            $pdo->prepare(
                'UPDATE session_attendance
                 SET status = ?, scan_method = ?, scanned_at = ?, remarks = ?, training_minutes = ?, recorded_by = ?
                 WHERE id = ?'
            )->execute([$computedStatus, $scanMethod, $scannedAtUtc, $remarks, $trainingMinutes, $actor['id'], $attId]);
        } else {
            $attId = uuid_v4();
            $pdo->prepare(
                'INSERT INTO session_attendance
                 (id, session_id, student_id, status, scan_method, scanned_at, remarks, training_minutes, recorded_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$attId, $sessionId, $studentRow['id'], $computedStatus, $scanMethod, $scannedAtUtc, $remarks, $trainingMinutes, $actor['id']]);
        }

        $get = $pdo->prepare('SELECT * FROM session_attendance WHERE id = ?');
        $get->execute([$attId]);
        json_response([
            'duplicate' => false,
            'attendance' => normalize_attendance($get->fetch()),
            'student' => normalize_student($studentRow),
        ], 201);
    }

    // Roll-call finalize / reopen endpoint
    if (
        (in_array($method, ['PATCH', 'POST'], true) && preg_match('#^/sessions/([^/]+)/(?:status|roll-call)$#', $route, $m))
        || ($method === 'POST' && $route === '/roll-call')
    ) {
        $actor = require_staff($pdo);
        $body = read_json_body();
        $sessionId = isset($m[1]) ? $m[1] : trim((string) ($body['session_id'] ?? ''));
        if ($sessionId === '') {
            json_error('session_id is required.', 400);
        }

        $sessCheck = $pdo->prepare('SELECT * FROM class_sessions WHERE id = ? LIMIT 1');
        $sessCheck->execute([$sessionId]);
        $sessionRow = $sessCheck->fetch();
        if (!$sessionRow) {
            json_error('Class session not found.', 404);
        }
        assert_instructor_session_access($actor, $sessionRow);

        $action = ($body['action'] ?? 'open') === 'finalized' ? 'finalized' : 'open';
        $pendingIds = is_array($body['pendingStudentIdsToMarkAbsent'] ?? null)
            ? $body['pendingStudentIdsToMarkAbsent']
            : [];

        $pdo->beginTransaction();
        if ($action === 'finalized' && count($pendingIds) > 0) {
            $ins = $pdo->prepare(
                "INSERT IGNORE INTO session_attendance
                 (id, session_id, student_id, status, scan_method, scanned_at, remarks, training_minutes, recorded_by)
                 VALUES (?, ?, ?, 'Absent', 'roll_call', NULL, 'Marked absent upon session finalization', 0, ?)"
            );
            foreach ($pendingIds as $sid) {
                $ins->execute([uuid_v4(), $sessionId, $sid, $actor['id']]);
            }
        }

        $finalizedAt = $action === 'finalized' ? gmdate('Y-m-d H:i:s') : null;
        $pdo->prepare('UPDATE class_sessions SET status = ?, finalized_at = ? WHERE id = ?')
            ->execute([$action, $finalizedAt, $sessionId]);
        $pdo->commit();

        json_response(['ok' => true, 'status' => $action]);
    }

    if ($method === 'POST' && $route === '/attendance/upsert') {
        $actor = require_staff($pdo);
        $body = read_json_body();
        $sessionId = (string) ($body['session_id'] ?? '');
        $sessCheck = $pdo->prepare('SELECT * FROM class_sessions WHERE id = ? LIMIT 1');
        $sessCheck->execute([$sessionId]);
        $sessionRow = $sessCheck->fetch();
        if (!$sessionRow) {
            json_error('Class session not found.', 404);
        }
        assert_instructor_session_access($actor, $sessionRow);

        $studentId = (string) ($body['student_id'] ?? '');
        $status = (string) ($body['status'] ?? 'Present');
        $scanMethod = (string) ($body['scan_method'] ?? 'roll_call');
        $scannedAt = array_key_exists('scanned_at', $body) ? to_mysql_datetime($body['scanned_at']) : null;
        $remarks = (string) ($body['remarks'] ?? '');
        $trainingMinutes = (int) ($body['training_minutes'] ?? 0);
        $recordedBy = $body['recorded_by'] ?? $actor['id'];

        $sel = $pdo->prepare('SELECT id FROM session_attendance WHERE session_id = ? AND student_id = ? LIMIT 1');
        $sel->execute([$sessionId, $studentId]);
        $existingId = $sel->fetchColumn();

        if ($existingId) {
            $pdo->prepare(
                'UPDATE session_attendance
                 SET status = ?, scan_method = ?, scanned_at = ?, remarks = ?, training_minutes = ?, recorded_by = ?
                 WHERE id = ?'
            )->execute([$status, $scanMethod, $scannedAt, $remarks, $trainingMinutes, $recordedBy, $existingId]);
            $id = $existingId;
        } else {
            $id = uuid_v4();
            $pdo->prepare(
                'INSERT INTO session_attendance
                 (id, session_id, student_id, status, scan_method, scanned_at, remarks, training_minutes, recorded_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$id, $sessionId, $studentId, $status, $scanMethod, $scannedAt, $remarks, $trainingMinutes, $recordedBy]);
        }

        $get = $pdo->prepare('SELECT * FROM session_attendance WHERE id = ?');
        $get->execute([$id]);
        json_response(['attendance' => normalize_attendance($get->fetch())]);
    }

    // -------------------------------------------------------------------------
    // TRAINING HOURS SUMMARY (ASIA/MANILA Xh Ym) & CSV EXPORT
    // -------------------------------------------------------------------------
    if ($method === 'GET' && in_array($route, ['/hours', '/reports/hours'], true)) {
        $actor = require_staff($pdo);
        $summaries = compute_hours_summary($pdo, $actor, $_GET);
        json_response([
            'timezone' => 'Asia/Manila',
            'generatedAt' => manila_now()->format(DateTimeInterface::ATOM),
            'summaries' => $summaries,
        ]);
    }

    if ($method === 'GET' && in_array($route, ['/export', '/reports/export'], true)) {
        $actor = require_staff($pdo);
        $scope = strtolower(trim((string) ($_GET['scope'] ?? 'hours')));
        $dateStamp = manila_now()->format('Y-m-d');

        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="km100-' . $scope . '-' . $dateStamp . '.csv"');
        // UTF-8 BOM for clean Excel opening
        echo "\xEF\xBB\xBF";
        $out = fopen('php://output', 'w');

        if ($scope === 'logs') {
            fputcsv($out, [
                'Session Date',
                'Program',
                'Year Level',
                'Batch / Section',
                'Subject',
                'Instructor',
                'Student Code',
                'Student Name',
                'Status',
                'Scan Method',
                'Scanned At (Asia/Manila)',
                'Training Hours',
                'Remarks',
            ]);

            $sql = 'SELECT cs.session_date, cs.program_code, cs.year_level, cs.batch_section, cs.subject_title,
                           cs.instructor_name, st.student_code, st.full_name AS student_name,
                           sa.status, sa.scan_method, sa.scanned_at, sa.training_minutes, sa.remarks
                    FROM session_attendance sa
                    JOIN class_sessions cs ON cs.id = sa.session_id
                    JOIN students st ON st.id = sa.student_id
                    WHERE 1=1';
            $params = [];
            if ($actor['role'] === 'instructor') {
                $assigned = $actor['assigned_courses'];
                if (count($assigned) === 0) {
                    fclose($out);
                    exit;
                }
                $ph = implode(',', array_fill(0, count($assigned), '?'));
                $sql .= " AND cs.program_code IN ({$ph})";
                array_push($params, ...$assigned);
            }
            if (!empty($_GET['program_code']) && $_GET['program_code'] !== 'ALL') {
                $sql .= ' AND cs.program_code = ?';
                $params[] = strtoupper((string) $_GET['program_code']);
            }
            if (!empty($_GET['startDate'])) {
                $sql .= ' AND cs.session_date >= ?';
                $params[] = (string) $_GET['startDate'];
            }
            if (!empty($_GET['endDate'])) {
                $sql .= ' AND cs.session_date <= ?';
                $params[] = (string) $_GET['endDate'];
            }
            $sql .= ' ORDER BY cs.session_date DESC, st.student_code ASC';

            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $manilaTz = new DateTimeZone('Asia/Manila');
            foreach ($stmt->fetchAll() as $r) {
                $scannedManila = '';
                if (!empty($r['scanned_at'])) {
                    $dt = new DateTimeImmutable($r['scanned_at'], new DateTimeZone('UTC'));
                    $scannedManila = $dt->setTimezone($manilaTz)->format('Y-m-d h:i A');
                }
                fputcsv($out, [
                    $r['session_date'],
                    $r['program_code'],
                    $r['year_level'],
                    $r['batch_section'],
                    $r['subject_title'],
                    $r['instructor_name'],
                    $r['student_code'],
                    $r['student_name'],
                    $r['status'],
                    $r['scan_method'],
                    $scannedManila,
                    format_hours_minutes((int) $r['training_minutes']),
                    $r['remarks'],
                ]);
            }
        } else {
            fputcsv($out, [
                'Student Code',
                'Full Name',
                'Program',
                'Year Level',
                'Batch / Section',
                'Status',
                'Today Hours',
                'This Week Hours',
                'Monthly Hours',
                'Total Hours',
                'Present',
                'Late',
                'Absent',
                'Excused',
            ]);
            $summaries = compute_hours_summary($pdo, $actor, $_GET);
            foreach ($summaries as $row) {
                $s = $row['student'];
                fputcsv($out, [
                    $s['student_code'],
                    $s['full_name'],
                    $s['program_code'],
                    $s['year_level'],
                    $s['batch_section'],
                    $s['status'],
                    $row['todayFormatted'],
                    $row['weekFormatted'],
                    $row['monthFormatted'],
                    $row['totalFormatted'],
                    $row['presentCount'],
                    $row['lateCount'],
                    $row['absentCount'],
                    $row['excusedCount'],
                ]);
            }
        }

        fclose($out);
        exit;
    }

    // -------------------------------------------------------------------------
    // DRILL-DOWN QUERIES (TODAY'S SCHEDULE & FULL SEMESTER)
    // -------------------------------------------------------------------------
    if ($method === 'GET' && preg_match('#^/students/([^/]+)/today-schedule$#', $route, $m)) {
        $actor = require_staff($pdo);
        $studentId = $m[1];
        $dateYmd = (string) ($_GET['date'] ?? manila_now()->format('Y-m-d'));

        $stuStmt = $pdo->prepare('SELECT * FROM students WHERE id = ? LIMIT 1');
        $stuStmt->execute([$studentId]);
        $student = $stuStmt->fetch();
        if (!$student) json_error('Student not found.', 404);
        if ($actor['role'] === 'instructor' && !in_array($student['program_code'], $actor['assigned_courses'], true)) {
            json_error('You do not have permission to view this student schedule.', 403);
        }

        $attStmt = $pdo->prepare('SELECT * FROM session_attendance WHERE student_id = ?');
        $attStmt->execute([$studentId]);
        $attBySession = [];
        foreach ($attStmt->fetchAll() as $row) {
            $norm = normalize_attendance($row);
            $attBySession[$norm['session_id']] = $norm;
        }

        $sessStmt = $pdo->prepare(
            'SELECT DISTINCT cs.* FROM class_sessions cs
             LEFT JOIN session_attendance sa ON sa.session_id = cs.id AND sa.student_id = ?
             WHERE cs.session_date = ?
               AND ((cs.program_code = ? AND cs.year_level = ? AND cs.batch_section = ?) OR sa.id IS NOT NULL)
             ORDER BY COALESCE(cs.start_time, "99:99") ASC, cs.created_at ASC'
        );
        $sessStmt->execute([
            $studentId,
            $dateYmd,
            $student['program_code'],
            $student['year_level'],
            $student['batch_section'],
        ]);

        $items = [];
        foreach ($sessStmt->fetchAll() as $row) {
            $sess = normalize_session($row);
            $items[] = [
                'session' => $sess,
                'record' => $attBySession[$sess['id']] ?? null,
            ];
        }
        json_response(['items' => $items]);
    }

    if ($method === 'GET' && $route === '/reports/semester') {
        $actor = require_staff($pdo);
        $startDate = (string) ($_GET['startDate'] ?? '');
        $endDate = (string) ($_GET['endDate'] ?? '');
        $programFilter = (string) ($_GET['programFilter'] ?? 'ALL');
        $studentId = (string) ($_GET['studentId'] ?? 'ALL');

        $sql = 'SELECT * FROM class_sessions WHERE session_date >= ? AND session_date <= ?';
        $params = [$startDate, $endDate];
        if ($actor['role'] === 'instructor') {
            $assigned = $actor['assigned_courses'];
            if (count($assigned) === 0) {
                json_response(['sessions' => [], 'attendance' => []]);
            }
            if ($programFilter !== '' && $programFilter !== 'ALL') {
                if (!in_array($programFilter, $assigned, true)) {
                    json_response(['sessions' => [], 'attendance' => []]);
                }
                $sql .= ' AND program_code = ?';
                $params[] = $programFilter;
            } else {
                $placeholders = implode(',', array_fill(0, count($assigned), '?'));
                $sql .= " AND program_code IN ({$placeholders})";
                array_push($params, ...$assigned);
            }
        } elseif ($programFilter !== '' && $programFilter !== 'ALL') {
            $sql .= ' AND program_code = ?';
            $params[] = $programFilter;
        }
        $sql .= ' ORDER BY session_date DESC, COALESCE(start_time, "99:99") ASC';

        $sessStmt = $pdo->prepare($sql);
        $sessStmt->execute($params);
        $sessions = array_map('normalize_session', $sessStmt->fetchAll());

        if (count($sessions) === 0) {
            json_response(['sessions' => [], 'attendance' => []]);
        }

        $sessionIds = array_map(static fn(array $s): string => $s['id'], $sessions);
        $placeholders = implode(',', array_fill(0, count($sessionIds), '?'));
        $attSql = "SELECT * FROM session_attendance WHERE session_id IN ({$placeholders})";
        $attParams = $sessionIds;
        if ($studentId !== '' && $studentId !== 'ALL') {
            $attSql .= ' AND student_id = ?';
            $attParams[] = $studentId;
        }

        $attStmt = $pdo->prepare($attSql);
        $attStmt->execute($attParams);
        $attendance = array_map('normalize_attendance', $attStmt->fetchAll());

        json_response([
            'sessions' => $sessions,
            'attendance' => $attendance,
        ]);
    }

    json_error("Endpoint not found: {$method} {$route}", 404);
} catch (Throwable $e) {
    json_error($e->getMessage(), 500);
}
