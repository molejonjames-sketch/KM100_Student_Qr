<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/mailer.php';

// CORS headers for Vite dev server and Laragon local origins
$config = require __DIR__ . '/config.php';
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

// Support both /api/... and /km100-student-qr/api/... or ?route=...
if (isset($_GET['route'])) {
    $route = '/' . ltrim((string) $_GET['route'], '/');
} else {
    $scriptDir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '')), '/');
    if ($scriptDir !== '' && str_starts_with($path, $scriptDir)) {
        $route = substr($path, strlen($scriptDir));
    } elseif (preg_match('#/api(/.*)?$#', $path, $m)) {
        $route = $m[1] ?? '/';
    } else {
        $route = $path;
    }
    $route = '/' . ltrim((string) $route, '/');
}

try {
    $pdo = get_pdo();

    // -------------------------------------------------------------------------
    // HEALTH CHECK
    // -------------------------------------------------------------------------
    if ($method === 'GET' && ($route === '/' || $route === '/health')) {
        json_response(['status' => 'ok', 'backend' => 'laragon-php-mysql']);
    }

    // -------------------------------------------------------------------------
    // AUTHENTICATION ENDPOINTS
    // -------------------------------------------------------------------------
    if ($method === 'GET' && $route === '/auth/has-admin') {
        $stmt = $pdo->query("SELECT 1 FROM profiles WHERE role = 'admin' AND approval_status = 'approved' LIMIT 1");
        json_response(['hasApprovedAdmin' => (bool) $stmt->fetchColumn()]);
    }

    if ($method === 'GET' && $route === '/auth/me') {
        $profile = get_authenticated_profile($pdo);
        json_response(['profile' => $profile]);
    }

    if ($method === 'POST' && $route === '/auth/login') {
        $body = read_json_body();
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        $password = (string) ($body['password'] ?? '');

        if ($email === '' || $password === '') {
            json_error('Email and password are required.', 400);
        }

        $stmt = $pdo->prepare('SELECT * FROM profiles WHERE LOWER(email) = ? LIMIT 1');
        $stmt->execute([$email]);
        $row = $stmt->fetch();

        if (!$row || !password_verify($password, $row['password_hash'])) {
            json_error('Invalid email or password.', 401);
        }

        $token = issue_auth_token($pdo, $row['id']);
        json_response([
            'token' => $token,
            'profile' => normalize_profile($row),
        ]);
    }

    if ($method === 'POST' && $route === '/auth/register-instructor') {
        $body = read_json_body();
        $assignedCourses = is_array($body['assignedCourses'] ?? null) ? array_values($body['assignedCourses']) : [];
        if (count($assignedCourses) === 0) {
            json_error('Select at least one assigned diploma program.', 400);
        }

        $profile = create_staff_account($pdo, [
            'fullName' => $body['fullName'] ?? '',
            'email' => $body['email'] ?? '',
            'password' => $body['password'] ?? '',
            'role' => 'instructor',
            'approval_status' => 'pending',
            'assigned_courses' => $assignedCourses,
            'department' => 'Faculty Applicant',
        ]);
        $token = issue_auth_token($pdo, $profile['id']);

        json_response([
            'token' => $token,
            'profile' => $profile,
            'requiresEmailConfirmation' => false,
        ], 201);
    }

    if ($method === 'POST' && $route === '/auth/bootstrap-admin') {
        $body = read_json_body();
        $hasAdmin = (bool) $pdo->query("SELECT 1 FROM profiles WHERE role = 'admin' AND approval_status = 'approved' LIMIT 1")->fetchColumn();
        if ($hasAdmin) {
            json_error('An approved Admin account already exists. Please sign in or ask an Admin to create your account.', 409);
        }

        $profile = create_staff_account($pdo, [
            'fullName' => $body['fullName'] ?? '',
            'email' => $body['email'] ?? '',
            'password' => $body['password'] ?? '',
            'role' => 'admin',
            'approval_status' => 'approved',
            'assigned_courses' => [],
            'department' => 'Registrar & Admin',
        ]);
        $token = issue_auth_token($pdo, $profile['id']);

        json_response([
            'token' => $token,
            'profile' => $profile,
            'requiresEmailConfirmation' => false,
        ], 201);
    }

    if ($method === 'POST' && $route === '/auth/admin-create') {
        require_admin($pdo);
        $body = read_json_body();

        $profile = create_staff_account($pdo, [
            'fullName' => $body['fullName'] ?? '',
            'email' => $body['email'] ?? '',
            'password' => $body['password'] ?? '',
            'role' => 'admin',
            'approval_status' => 'approved',
            'assigned_courses' => [],
            'department' => 'Registrar & Admin',
            'password_error' => 'Temporary password must be at least 6 characters.',
        ]);

        json_response([
            'profile' => $profile,
            'requiresEmailConfirmation' => false,
        ], 201);
    }

    if ($method === 'POST' && $route === '/auth/logout') {
        $token = get_bearer_token();
        if ($token !== null) {
            $stmt = $pdo->prepare('DELETE FROM auth_tokens WHERE token = ?');
            $stmt->execute([$token]);
        }
        json_response(['ok' => true]);
    }

    if ($method === 'POST' && $route === '/auth/reset-password') {
        $body = read_json_body();
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        if ($email === '') {
            json_error('Please enter your email address.', 400);
        }

        $smtpConfig = $config['smtp'] ?? [];
        if (trim((string) ($smtpConfig['user'] ?? '')) === '' || (string) ($smtpConfig['pass'] ?? '') === '') {
            json_error(
                'Gmail SMTP is not configured yet. Create api/smtp.local.php from api/smtp.local.example.php with your Gmail App Password.',
                503
            );
        }

        $pdo->prepare('DELETE FROM password_resets WHERE expires_at <= UTC_TIMESTAMP() OR used_at IS NOT NULL')->execute();

        $sel = $pdo->prepare('SELECT id, full_name, email FROM profiles WHERE LOWER(email) = ? LIMIT 1');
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

    if ($method === 'POST' && $route === '/auth/complete-reset') {
        $body = read_json_body();
        $token = trim((string) ($body['token'] ?? ''));
        $newPassword = (string) ($body['newPassword'] ?? '');

        if ($token === '') {
            json_error('Reset token is missing or invalid.', 400);
        }
        if (strlen($newPassword) < 6) {
            json_error('Password must be at least 6 characters.', 400);
        }

        $tokenHash = hash('sha256', $token);
        $sel = $pdo->prepare(
            'SELECT user_id FROM password_resets
             WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()
             LIMIT 1'
        );
        $sel->execute([$tokenHash]);
        $userId = $sel->fetchColumn();

        if (!$userId) {
            json_error('This password reset link is invalid or has expired. Please request a new one.', 400);
        }

        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $pdo->beginTransaction();
        $pdo->prepare('UPDATE profiles SET password_hash = ? WHERE id = ?')->execute([$hash, $userId]);
        $pdo->prepare('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE token_hash = ?')->execute([$tokenHash]);
        $pdo->prepare('DELETE FROM auth_tokens WHERE user_id = ?')->execute([$userId]);
        $pdo->commit();

        json_response(['ok' => true]);
    }

    if ($method === 'PATCH' && $route === '/auth/profile') {
        $actor = require_auth($pdo);
        $body = read_json_body();
        $fields = [];
        $params = [];

        if (array_key_exists('fullName', $body)) {
            $fullName = trim((string) $body['fullName']);
            if ($fullName === '') {
                json_error('Full name is required.', 400);
            }
            $fields[] = 'full_name = ?';
            $params[] = $fullName;
        }

        if (array_key_exists('photoUrl', $body)) {
            $photoUrl = $body['photoUrl'];
            if ($photoUrl !== null && !is_string($photoUrl)) {
                json_error('Invalid profile photo format.', 400);
            }
            $fields[] = 'photo_url = ?';
            $params[] = $photoUrl;
        }

        if (count($fields) > 0) {
            $params[] = $actor['id'];
            $pdo->prepare('UPDATE profiles SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
        }

        $sel = $pdo->prepare('SELECT * FROM profiles WHERE id = ? LIMIT 1');
        $sel->execute([$actor['id']]);
        json_response(['profile' => normalize_profile($sel->fetch())]);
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
            $sel = $pdo->prepare('SELECT password_hash FROM profiles WHERE id = ? LIMIT 1');
            $sel->execute([$actor['id']]);
            $hashRow = $sel->fetch();
            if (!$hashRow || !password_verify($currentPassword, $hashRow['password_hash'])) {
                json_error('Current password is incorrect.', 400);
            }
        }

        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare('UPDATE profiles SET password_hash = ? WHERE id = ?');
        $stmt->execute([$hash, $actor['id']]);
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
            $profiles = array_map('normalize_profile', $pdo->query('SELECT * FROM profiles ORDER BY created_at DESC')->fetchAll());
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
    // PROFILES (INSTRUCTOR APPROVALS & ADMIN MANAGEMENT)
    // -------------------------------------------------------------------------
    if ($method === 'PATCH' && preg_match('#^/profiles/([^/]+)$#', $route, $m)) {
        require_admin($pdo);
        $targetId = $m[1];
        $body = read_json_body();

        $fields = [];
        $params = [];
        if (array_key_exists('approval_status', $body)) {
            $fields[] = 'approval_status = ?';
            $params[] = $body['approval_status'];
        }
        if (array_key_exists('assigned_courses', $body)) {
            $fields[] = 'assigned_courses = ?';
            $params[] = json_encode(array_values((array) $body['assigned_courses']));
        }
        if (count($fields) > 0) {
            $params[] = $targetId;
            $stmt = $pdo->prepare('UPDATE profiles SET ' . implode(', ', $fields) . ' WHERE id = ?');
            $stmt->execute($params);
        }
        json_response(['ok' => true]);
    }

    if ($method === 'DELETE' && preg_match('#^/profiles/([^/]+)$#', $route, $m)) {
        $actor = require_admin($pdo);
        $targetId = $m[1];
        if ($targetId === $actor['id']) {
            json_error('You cannot delete your own currently signed-in account.', 400);
        }

        $sel = $pdo->prepare('SELECT * FROM profiles WHERE id = ? LIMIT 1');
        $sel->execute([$targetId]);
        $target = $sel->fetch();
        if (!$target) {
            json_error('Account not found.', 404);
        }

        if ($target['role'] === 'admin') {
            $primaryId = $pdo->query(
                "SELECT id FROM profiles WHERE role = 'admin' AND approval_status = 'approved' ORDER BY created_at ASC, id ASC LIMIT 1"
            )->fetchColumn();
            if (!$primaryId || $primaryId !== $actor['id']) {
                json_error('Only the Primary (first) Admin account can delete other Admin accounts.', 403);
            }
        }

        $del = $pdo->prepare('DELETE FROM profiles WHERE id = ?');
        $del->execute([$targetId]);
        json_response(['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/profiles/([^/]+)/reset-password$#', $route, $m)) {
        require_admin($pdo);
        $targetId = $m[1];
        $body = read_json_body();
        $newPassword = (string) ($body['newPassword'] ?? '');
        if (strlen($newPassword) < 6) {
            json_error('Temporary password must be at least 6 characters.', 400);
        }

        $sel = $pdo->prepare('SELECT id FROM profiles WHERE id = ? LIMIT 1');
        $sel->execute([$targetId]);
        if (!$sel->fetchColumn()) {
            json_error('Account not found.', 404);
        }

        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $pdo->prepare('UPDATE profiles SET password_hash = ? WHERE id = ?')->execute([$hash, $targetId]);
        $pdo->prepare('DELETE FROM auth_tokens WHERE user_id = ?')->execute([$targetId]);
        json_response(['ok' => true]);
    }

    // -------------------------------------------------------------------------
    // STUDENTS CRUD (ADMIN ONLY)
    // -------------------------------------------------------------------------
    if ($method === 'POST' && $route === '/students') {
        require_admin($pdo);
        $body = read_json_body();

        $fullName = trim((string) ($body['full_name'] ?? ''));
        $batchSection = trim((string) ($body['batch_section'] ?? ''));
        $programCode = (string) ($body['program_code'] ?? 'DROT');
        $yearLevel = (string) ($body['year_level'] ?? '1st Year');
        $status = (string) ($body['status'] ?? 'Active');

        $validPrograms = ['DROT', 'DCAT', 'DHT', 'DTT', 'DEET', 'DECET', 'DCET'];
        $validYears = ['1st Year', '2nd Year', '3rd Year'];
        if ($fullName === '') json_error('Student full name is required.', 400);
        if ($batchSection === '') json_error('Batch / Section is required.', 400);
        if (!in_array($programCode, $validPrograms, true)) json_error('Invalid diploma program code.', 400);
        if (!in_array($yearLevel, $validYears, true)) json_error('Invalid year level.', 400);
        if (!in_array($status, ['Active', 'Inactive'], true)) json_error('Invalid student status.', 400);

        $id = uuid_v4();
        $emailVal = isset($body['email']) && trim((string) $body['email']) !== '' ? trim((string) $body['email']) : null;
        $contactVal = isset($body['contact_number']) && trim((string) $body['contact_number']) !== '' ? trim((string) $body['contact_number']) : null;

        $inserted = false;
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $pdo->beginTransaction();
            try {
                $nextCode = compute_next_student_code($pdo);
                $qrToken = generate_qr_token();
                $stmt = $pdo->prepare(
                    'INSERT INTO students (id, student_code, qr_token, full_name, program_code, year_level, batch_section, status, photo_url, email, contact_number)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                );
                $stmt->execute([
                    $id,
                    $nextCode,
                    $qrToken,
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

        $allowed = ['full_name', 'program_code', 'year_level', 'batch_section', 'status', 'photo_url', 'email', 'contact_number'];
        $fields = [];
        $params = [];
        foreach ($allowed as $col) {
            if (array_key_exists($col, $body)) {
                $val = $body[$col];
                if (is_string($val)) {
                    $val = trim($val);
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
            $stmt = $pdo->prepare('UPDATE students SET ' . implode(', ', $fields) . ' WHERE id = ?');
            $stmt->execute($params);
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
        $stmt = $pdo->prepare('UPDATE students SET qr_token = ? WHERE id = ?');
        $stmt->execute([$newToken, $studentId]);

        $sel = $pdo->prepare('SELECT * FROM students WHERE id = ?');
        $sel->execute([$studentId]);
        $row = $sel->fetch();
        if (!$row) json_error('Student not found.', 404);
        json_response(['student' => normalize_student($row)]);
    }

    if ($method === 'DELETE' && preg_match('#^/students/([^/]+)$#', $route, $m)) {
        require_admin($pdo);
        $studentId = $m[1];
        $stmt = $pdo->prepare('DELETE FROM students WHERE id = ?');
        $stmt->execute([$studentId]);
        json_response(['ok' => true]);
    }

    // -------------------------------------------------------------------------
    // BATCHES MANAGEMENT (ADMIN ONLY)
    // -------------------------------------------------------------------------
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
    // CLASS SESSIONS & ATTENDANCE (STAFF)
    // -------------------------------------------------------------------------
    if ($method === 'POST' && $route === '/sessions') {
        $actor = require_staff($pdo);
        $body = read_json_body();
        $programCode = (string) ($body['program_code'] ?? '');
        if ($actor['role'] === 'instructor' && !in_array($programCode, $actor['assigned_courses'], true)) {
            json_error('You can only start sessions for your assigned diploma programs.', 403);
        }

        $id = uuid_v4();
        $batchSection = trim((string) ($body['batch_section'] ?? ''));
        $duration = (int) ($body['duration_minutes'] ?? 180);
        if ($duration <= 0) $duration = 180;
        $instructorId = $actor['role'] === 'instructor' ? $actor['id'] : ($body['instructor_id'] ?? $actor['id']);

        $stmt = $pdo->prepare(
            'INSERT INTO class_sessions
             (id, session_date, program_code, year_level, batch_section, subject_title, start_time, end_time, grace_minutes, duration_minutes, instructor_id, instructor_name, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $id,
            $body['session_date'],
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

    if ($method === 'PATCH' && preg_match('#^/sessions/([^/]+)/status$#', $route, $m)) {
        $actor = require_staff($pdo);
        $sessionId = $m[1];
        $sessCheck = $pdo->prepare('SELECT * FROM class_sessions WHERE id = ? LIMIT 1');
        $sessCheck->execute([$sessionId]);
        $sessionRow = $sessCheck->fetch();
        if (!$sessionRow) {
            json_error('Class session not found.', 404);
        }
        assert_instructor_session_access($actor, $sessionRow);

        $body = read_json_body();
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
        $upd = $pdo->prepare('UPDATE class_sessions SET status = ?, finalized_at = ? WHERE id = ?');
        $upd->execute([$action, $finalizedAt, $sessionId]);
        $pdo->commit();

        json_response(['ok' => true]);
    }

    if ($method === 'DELETE' && preg_match('#^/sessions/([^/]+)$#', $route, $m)) {
        require_admin($pdo);
        $sessionId = $m[1];
        $stmt = $pdo->prepare('DELETE FROM class_sessions WHERE id = ?');
        $stmt->execute([$sessionId]);
        json_response(['ok' => true]);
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
            $upd = $pdo->prepare(
                'UPDATE session_attendance
                 SET status = ?, scan_method = ?, scanned_at = ?, remarks = ?, training_minutes = ?, recorded_by = ?
                 WHERE id = ?'
            );
            $upd->execute([$status, $scanMethod, $scannedAt, $remarks, $trainingMinutes, $recordedBy, $existingId]);
            $id = $existingId;
        } else {
            $id = uuid_v4();
            $ins = $pdo->prepare(
                'INSERT INTO session_attendance
                 (id, session_id, student_id, status, scan_method, scanned_at, remarks, training_minutes, recorded_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $ins->execute([$id, $sessionId, $studentId, $status, $scanMethod, $scannedAt, $remarks, $trainingMinutes, $recordedBy]);
        }

        $get = $pdo->prepare('SELECT * FROM session_attendance WHERE id = ?');
        $get->execute([$id]);
        json_response(['attendance' => normalize_attendance($get->fetch())]);
    }

    // -------------------------------------------------------------------------
    // DRILL-DOWN QUERIES
    // -------------------------------------------------------------------------
    if ($method === 'GET' && preg_match('#^/students/([^/]+)/today-schedule$#', $route, $m)) {
        $actor = require_staff($pdo);
        $studentId = $m[1];
        $dateYmd = (string) ($_GET['date'] ?? gmdate('Y-m-d'));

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
