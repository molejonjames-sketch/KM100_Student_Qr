<?php
declare(strict_types=1);

/**
 * KM100 Student QR Attendance System
 * Database (PDO), Environment Loader, JSON Helpers & Session/Auth Middleware
 */

function load_env_file(string $path): void
{
    if (!is_file($path) || !is_readable($path)) {
        return;
    }

    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return;
    }

    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        $val = trim(substr($trimmed, $pos + 1));
        if ($key === '') {
            continue;
        }

        // Strip surrounding single or double quotes
        if (
            (str_starts_with($val, '"') && str_ends_with($val, '"') && strlen($val) >= 2) ||
            (str_starts_with($val, "'") && str_ends_with($val, "'") && strlen($val) >= 2)
        ) {
            $val = substr($val, 1, -1);
        }

        if (getenv($key) === false) {
            putenv("{$key}={$val}");
            $_ENV[$key] = $val;
            $_SERVER[$key] = $val;
        }
    }
}

function get_env_value(string $key, string $default = ''): string
{
    $val = getenv($key);
    if ($val !== false) {
        return (string) $val;
    }
    if (isset($_ENV[$key])) {
        return (string) $_ENV[$key];
    }
    return $default;
}

function get_api_config(): array
{
    static $config = null;
    if (is_array($config)) {
        return $config;
    }

    // Load .env from project root and api/ if present
    load_env_file(dirname(__DIR__, 2) . '/.env');
    load_env_file(dirname(__DIR__) . '/.env');

    $smtpFile = dirname(__DIR__) . '/smtp.local.php';
    $localSmtp = is_file($smtpFile) ? require $smtpFile : [];
    if (!is_array($localSmtp)) {
        $localSmtp = [];
    }

    $defaultOrigins = 'http://localhost:5173,http://127.0.0.1:5173,http://localhost,http://127.0.0.1,http://km100-student-qr.test,https://km100-student-qr.test,http://KM100_Student_Qr.test';
    $rawOrigins = get_env_value('CORS_ALLOWED_ORIGINS', $defaultOrigins);

    $config = [
        'db' => [
            'host' => get_env_value('DB_HOST', '127.0.0.1'),
            'port' => get_env_value('DB_PORT', '3306'),
            'name' => get_env_value('DB_NAME', 'km100_student_qr'),
            'user' => get_env_value('DB_USER', 'root'),
            'pass' => get_env_value('DB_PASS', ''),
            'charset' => 'utf8mb4',
        ],
        'token_ttl_days' => 30,
        'allowed_origins' => array_values(array_filter(array_map('trim', explode(',', $rawOrigins)))),
        'app_url' => rtrim((string) ($localSmtp['app_url'] ?? get_env_value('APP_URL', 'http://localhost:5173')), '/'),
        'smtp' => [
            'host' => (string) ($localSmtp['host'] ?? get_env_value('SMTP_HOST', 'smtp.gmail.com')),
            'port' => (int) ($localSmtp['port'] ?? get_env_value('SMTP_PORT', '587')),
            'user' => (string) ($localSmtp['user'] ?? get_env_value('SMTP_USER', '')),
            'pass' => (string) ($localSmtp['pass'] ?? get_env_value('SMTP_PASS', '')),
            'from_email' => (string) ($localSmtp['from_email'] ?? get_env_value('SMTP_FROM_EMAIL', '')),
            'from_name' => (string) ($localSmtp['from_name'] ?? get_env_value('SMTP_FROM_NAME', 'KM100 Student QR System')),
        ],
    ];

    return $config;
}

function ensure_nfc_schema(PDO $pdo): void
{
    $hasNfcCol = (bool) $pdo->query("SHOW COLUMNS FROM `students` LIKE 'nfc_uid'")->fetchColumn();
    if (!$hasNfcCol) {
        $pdo->exec("ALTER TABLE `students` ADD COLUMN `nfc_uid` VARCHAR(64) NULL AFTER `qr_token`, ADD UNIQUE KEY `uq_students_nfc_uid` (`nfc_uid`)");
    }

    $scanCol = $pdo->query("SHOW COLUMNS FROM `session_attendance` LIKE 'scan_method'")->fetch();
    if ($scanCol && isset($scanCol['Type']) && !str_contains((string) $scanCol['Type'], "'nfc'")) {
        $pdo->exec("ALTER TABLE `session_attendance` MODIFY COLUMN `scan_method` ENUM('qr', 'nfc', 'manual_code', 'roll_call') NOT NULL DEFAULT 'roll_call'");
    }

    $hasSchedDays = (bool) $pdo->query("SHOW COLUMNS FROM `class_sessions` LIKE 'schedule_days'")->fetchColumn();
    if (!$hasSchedDays) {
        $pdo->exec("ALTER TABLE `class_sessions` ADD COLUMN `schedule_days` VARCHAR(64) NULL AFTER `session_date`");
    }
}

function ensure_database_schema(PDO $pdo, string $dbName): void
{
    $hasUsers = (bool) $pdo->query("SHOW TABLES LIKE 'users'")->fetchColumn();
    if ($hasUsers) {
        ensure_nfc_schema($pdo);
        return;
    }

    $schemaPath = dirname(__DIR__, 2) . '/database/schema.sql';
    if (is_file($schemaPath) && is_readable($schemaPath)) {
        $sql = file_get_contents($schemaPath);
        if ($sql !== false) {
            // Strip SQL line comments first, then split into full statements
            $lines = preg_split('/\R/', $sql) ?: [];
            $cleanLines = [];
            foreach ($lines as $line) {
                $t = trim($line);
                if ($t === '' || str_starts_with($t, '--')) {
                    continue;
                }
                $cleanLines[] = $line;
            }
            $statements = array_filter(
                array_map('trim', explode(';', implode("\n", $cleanLines)))
            );
            foreach ($statements as $stmtSql) {
                if ($stmtSql === '' || preg_match('/^(CREATE\s+DATABASE|USE)\b/i', $stmtSql)) {
                    continue;
                }
                $pdo->exec($stmtSql);
            }
        }
    }

    // Re-point any legacy foreign keys from old `profiles` table to `users`
    $fkStmt = $pdo->prepare(
        "SELECT TABLE_NAME, CONSTRAINT_NAME, COLUMN_NAME
         FROM information_schema.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME = 'profiles'"
    );
    $fkStmt->execute([$dbName]);
    $legacyFks = $fkStmt->fetchAll();

    foreach ($legacyFks as $fk) {
        $table = $fk['TABLE_NAME'];
        $constraint = $fk['CONSTRAINT_NAME'];
        $col = $fk['COLUMN_NAME'];

        $pdo->exec("ALTER TABLE `{$table}` DROP FOREIGN KEY `{$constraint}`");

        if (in_array($table, ['auth_tokens', 'password_resets'], true)) {
            $pdo->exec("DELETE FROM `{$table}` WHERE `{$col}` NOT IN (SELECT `id` FROM `users`)");
            $pdo->exec(
                "ALTER TABLE `{$table}`
                 ADD CONSTRAINT `{$constraint}`
                 FOREIGN KEY (`{$col}`) REFERENCES `users` (`id`) ON DELETE CASCADE"
            );
        } elseif (in_array($table, ['class_sessions', 'session_attendance'], true)) {
            $pdo->exec("UPDATE `{$table}` SET `{$col}` = NULL WHERE `{$col}` IS NOT NULL AND `{$col}` NOT IN (SELECT `id` FROM `users`)");
            $pdo->exec(
                "ALTER TABLE `{$table}`
                 ADD CONSTRAINT `{$constraint}`
                 FOREIGN KEY (`{$col}`) REFERENCES `users` (`id`) ON DELETE SET NULL"
            );
        }
    }
}

function get_pdo(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $config = get_api_config();
    $db = $config['db'];
    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ];

    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=%s',
        $db['host'],
        $db['port'],
        $db['name'],
        $db['charset']
    );

    try {
        $pdo = new PDO($dsn, $db['user'], $db['pass'], $options);
    } catch (PDOException $e) {
        // Unknown database (1049): create it automatically and reconnect
        if ((int) ($e->errorInfo[1] ?? 0) === 1049) {
            $serverDsn = sprintf('mysql:host=%s;port=%s;charset=%s', $db['host'], $db['port'], $db['charset']);
            $tmp = new PDO($serverDsn, $db['user'], $db['pass'], $options);
            $safeDb = str_replace('`', '', (string) $db['name']);
            $tmp->exec("CREATE DATABASE IF NOT EXISTS `{$safeDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            $pdo = new PDO($dsn, $db['user'], $db['pass'], $options);
        } else {
            throw $e;
        }
    }

    // Store DATETIME/TIMESTAMP in UTC for consistent ISO-8601 Z timestamps
    $pdo->exec("SET time_zone = '+00:00'");

    // Auto-create missing tables from database/schema.sql and re-point any legacy FKs
    ensure_database_schema($pdo, (string) $db['name']);

    return $pdo;
}

// ---------------------------------------------------------------------------
// JSON & UTILITY HELPERS
// ---------------------------------------------------------------------------

function json_response(mixed $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $message, int $status = 400): never
{
    json_response(['error' => $message], $status);
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        json_error('Invalid JSON request body.', 400);
    }
    return $decoded;
}

function uuid_v4(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

function hash_password(string $password): string
{
    if (defined('PASSWORD_ARGON2ID')) {
        return password_hash($password, PASSWORD_ARGON2ID);
    }
    return password_hash($password, PASSWORD_BCRYPT);
}

function generate_qr_token(): string
{
    return 'KM100QR-' . strtoupper(bin2hex(random_bytes(8)));
}

function compute_next_student_code(PDO $pdo): string
{
    $codes = $pdo->query('SELECT student_code FROM students')->fetchAll(PDO::FETCH_COLUMN);
    $maxNum = 0;
    foreach ($codes as $code) {
        if (preg_match('/KM100-STU-(\d+)/i', (string) $code, $cm)) {
            $maxNum = max($maxNum, (int) $cm[1]);
        }
    }
    return sprintf('KM100-STU-%03d', $maxNum + 1);
}

function to_iso_utc(?string $mysqlDatetime): ?string
{
    if ($mysqlDatetime === null || $mysqlDatetime === '') {
        return null;
    }
    if (str_contains($mysqlDatetime, 'T')) {
        return $mysqlDatetime;
    }
    return str_replace(' ', 'T', $mysqlDatetime) . 'Z';
}

function to_mysql_datetime(?string $iso): ?string
{
    if ($iso === null || trim($iso) === '') {
        return null;
    }
    $dt = new DateTimeImmutable($iso);
    return $dt->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
}

function manila_now(): DateTimeImmutable
{
    return new DateTimeImmutable('now', new DateTimeZone('Asia/Manila'));
}

function format_hours_minutes(int $totalMinutes): string
{
    $safe = max(0, $totalMinutes);
    $hours = intdiv($safe, 60);
    $mins = $safe % 60;
    return "{$hours}h {$mins}m";
}

function get_valid_program_codes(PDO $pdo): array
{
    static $codes = null;
    if (is_array($codes)) {
        return $codes;
    }
    $rows = $pdo->query('SELECT code FROM diploma_programs ORDER BY code ASC')->fetchAll(PDO::FETCH_COLUMN);
    $codes = count($rows) > 0 ? $rows : ['DROT', 'DCAT', 'DHT', 'DTT', 'DEET', 'DECET', 'DCET'];
    return $codes;
}

// ---------------------------------------------------------------------------
// ROW NORMALIZERS
// ---------------------------------------------------------------------------

function load_user_courses(PDO $pdo, string $userId): array
{
    $stmt = $pdo->prepare('SELECT program_code FROM instructor_courses WHERE user_id = ? ORDER BY program_code ASC');
    $stmt->execute([$userId]);
    return array_values($stmt->fetchAll(PDO::FETCH_COLUMN));
}

function load_courses_for_users(PDO $pdo, array $userIds): array
{
    $map = [];
    if (count($userIds) === 0) {
        return $map;
    }
    $placeholders = implode(',', array_fill(0, count($userIds), '?'));
    $stmt = $pdo->prepare(
        "SELECT user_id, program_code FROM instructor_courses WHERE user_id IN ({$placeholders}) ORDER BY program_code ASC"
    );
    $stmt->execute(array_values($userIds));
    foreach ($stmt->fetchAll() as $row) {
        $map[$row['user_id']][] = $row['program_code'];
    }
    return $map;
}

function normalize_profile(array $row, ?array $assignedCourses = null): array
{
    $courses = $assignedCourses ?? [];
    return [
        'id' => $row['id'],
        'email' => $row['email'],
        'full_name' => $row['full_name'],
        'role' => $row['role'] === 'admin' ? 'admin' : 'instructor',
        'approval_status' => $row['approval_status'] ?? 'pending',
        'is_active' => isset($row['is_active']) ? ((int) $row['is_active'] === 1) : true,
        'assigned_courses' => array_values($courses),
        'department' => $row['department'] ?? null,
        'photo_url' => $row['photo_url'] ?? null,
        'created_at' => to_iso_utc($row['created_at'] ?? null),
    ];
}

function normalize_student(array $row): array
{
    return [
        'id' => $row['id'],
        'student_code' => $row['student_code'],
        'qr_token' => $row['qr_token'],
        'nfc_uid' => $row['nfc_uid'] ?? null,
        'full_name' => $row['full_name'],
        'program_code' => $row['program_code'],
        'year_level' => $row['year_level'],
        'batch_section' => $row['batch_section'],
        'status' => $row['status'],
        'photo_url' => $row['photo_url'] ?? null,
        'email' => $row['email'] ?? null,
        'contact_number' => $row['contact_number'] ?? null,
        'created_at' => to_iso_utc($row['created_at'] ?? null),
        'updated_at' => to_iso_utc($row['updated_at'] ?? null),
    ];
}

function normalize_session(array $row): array
{
    return [
        'id' => $row['id'],
        'session_date' => $row['session_date'],
        'schedule_days' => !empty($row['schedule_days'])
            ? array_values(array_filter(explode(',', (string) $row['schedule_days'])))
            : [],
        'program_code' => $row['program_code'],
        'year_level' => $row['year_level'],
        'batch_section' => $row['batch_section'],
        'subject_title' => $row['subject_title'],
        'start_time' => $row['start_time'] ?? null,
        'end_time' => $row['end_time'] ?? null,
        'grace_minutes' => (int) $row['grace_minutes'],
        'duration_minutes' => (int) $row['duration_minutes'],
        'instructor_id' => $row['instructor_id'] ?? null,
        'instructor_name' => $row['instructor_name'],
        'status' => $row['status'],
        'finalized_at' => to_iso_utc($row['finalized_at'] ?? null),
        'created_at' => to_iso_utc($row['created_at'] ?? null),
        'updated_at' => to_iso_utc($row['updated_at'] ?? null),
    ];
}

function normalize_attendance(array $row): array
{
    return [
        'id' => $row['id'],
        'session_id' => $row['session_id'],
        'student_id' => $row['student_id'],
        'status' => $row['status'],
        'scan_method' => $row['scan_method'],
        'scanned_at' => to_iso_utc($row['scanned_at'] ?? null),
        'remarks' => $row['remarks'] ?? '',
        'training_minutes' => (int) $row['training_minutes'],
        'recorded_by' => $row['recorded_by'] ?? null,
        'created_at' => to_iso_utc($row['created_at'] ?? null),
        'updated_at' => to_iso_utc($row['updated_at'] ?? null),
    ];
}

// ---------------------------------------------------------------------------
// SESSION & AUTH MIDDLEWARE
// ---------------------------------------------------------------------------

function start_api_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    $isHttps = (
        (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ||
        (isset($_SERVER['SERVER_PORT']) && (int) $_SERVER['SERVER_PORT'] === 443) ||
        (strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https')
    );

    session_name('KM100_SESSID');
    @ini_set('session.gc_maxlifetime', (string) (60 * 60 * 24 * 14));
    session_set_cookie_params([
        'lifetime' => 60 * 60 * 24 * 14, // 14 days
        'path' => '/',
        'secure' => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

function set_session_user(string $userId): void
{
    start_api_session();
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_regenerate_id(true);
        $_SESSION['user_id'] = $userId;
    }
}

function clear_session_user(): void
{
    start_api_session();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(
            session_name(),
            '',
            time() - 42000,
            $params['path'] ?: '/',
            $params['domain'] ?: '',
            (bool) $params['secure'],
            (bool) $params['httponly']
        );
    }
    session_destroy();
}

function get_bearer_token(): ?string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($header === '' && function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        foreach ($headers as $key => $value) {
            if (strtolower((string) $key) === 'authorization') {
                $header = (string) $value;
                break;
            }
        }
    }

    if (preg_match('/Bearer\s+([A-Za-z0-9]+)/i', $header, $matches)) {
        return $matches[1];
    }
    return null;
}

function issue_auth_token(PDO $pdo, string $userId): string
{
    $config = get_api_config();
    $token = bin2hex(random_bytes(32));
    $ttlDays = (int) ($config['token_ttl_days'] ?? 30);
    $expiresAt = (new DateTimeImmutable('now', new DateTimeZone('UTC')))
        ->modify("+{$ttlDays} days")
        ->format('Y-m-d H:i:s');

    $pdo->prepare('DELETE FROM auth_tokens WHERE expires_at <= UTC_TIMESTAMP()')->execute();
    $stmt = $pdo->prepare('INSERT INTO auth_tokens (token, user_id, expires_at) VALUES (?, ?, ?)');
    $stmt->execute([$token, $userId, $expiresAt]);

    return $token;
}

function get_authenticated_profile(PDO $pdo): ?array
{
    start_api_session();

    $userId = isset($_SESSION['user_id']) && is_string($_SESSION['user_id'])
        ? $_SESSION['user_id']
        : null;

    if ($userId !== null && $userId !== '') {
        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$userId]);
        $row = $stmt->fetch();
        if ($row) {
            return normalize_profile($row, load_user_courses($pdo, $row['id']));
        }
        unset($_SESSION['user_id']);
    }

    // Optional Bearer token fallback
    $token = get_bearer_token();
    if ($token !== null) {
        $stmt = $pdo->prepare(
            'SELECT u.* FROM auth_tokens t
             JOIN users u ON u.id = t.user_id
             WHERE t.token = ? AND t.expires_at > UTC_TIMESTAMP()
             LIMIT 1'
        );
        $stmt->execute([$token]);
        $row = $stmt->fetch();
        if ($row) {
            if (session_status() === PHP_SESSION_ACTIVE) {
                $_SESSION['user_id'] = $row['id'];
            }
            return normalize_profile($row, load_user_courses($pdo, $row['id']));
        }
    }

    return null;
}

function require_auth(PDO $pdo): array
{
    $profile = get_authenticated_profile($pdo);
    if (!$profile) {
        json_error('Authentication required.', 401);
    }
    return $profile;
}

function require_admin(PDO $pdo): array
{
    $profile = require_auth($pdo);
    if (
        $profile['role'] !== 'admin' ||
        $profile['approval_status'] !== 'approved' ||
        !$profile['is_active']
    ) {
        json_error('Only active approved Admin / Registrar accounts can perform this action.', 403);
    }
    return $profile;
}

function require_staff(PDO $pdo): array
{
    $profile = require_auth($pdo);
    if (!$profile['is_active']) {
        json_error('Your staff account has been deactivated. Please contact the Registrar.', 403);
    }
    $isApprovedAdmin = $profile['role'] === 'admin' && $profile['approval_status'] === 'approved';
    $isApprovedInstructor = $profile['role'] === 'instructor' && $profile['approval_status'] === 'approved';
    if (!$isApprovedAdmin && !$isApprovedInstructor) {
        json_error('Your staff account is pending approval or has been rejected.', 403);
    }
    return $profile;
}

function assert_instructor_session_access(array $actor, array $session): void
{
    if ($actor['role'] === 'admin') {
        return;
    }
    $ownsSession = ($session['instructor_id'] ?? null) === $actor['id'];
    $unassignedInCourse = empty($session['instructor_id'])
        && in_array($session['program_code'], $actor['assigned_courses'], true);
    if (!$ownsSession && !$unassignedInCourse) {
        json_error('You do not have permission to modify this class session.', 403);
    }
}

function sync_instructor_courses(PDO $pdo, string $userId, array $courses): array
{
    $validCodes = get_valid_program_codes($pdo);
    $cleanCourses = array_values(array_unique(array_filter(
        array_map(static fn($c): string => strtoupper(trim((string) $c)), $courses),
        static fn(string $c): bool => in_array($c, $validCodes, true)
    )));

    $pdo->prepare('DELETE FROM instructor_courses WHERE user_id = ?')->execute([$userId]);
    if (count($cleanCourses) > 0) {
        $ins = $pdo->prepare('INSERT IGNORE INTO instructor_courses (user_id, program_code) VALUES (?, ?)');
        foreach ($cleanCourses as $code) {
            $ins->execute([$userId, $code]);
        }
    }
    return $cleanCourses;
}

function create_staff_account(PDO $pdo, array $opts): array
{
    $fullName = trim((string) ($opts['fullName'] ?? ''));
    $email = strtolower(trim((string) ($opts['email'] ?? '')));
    $password = (string) ($opts['password'] ?? '');
    $role = ($opts['role'] ?? 'instructor') === 'admin' ? 'admin' : 'instructor';
    $approvalStatus = $opts['approval_status'] ?? 'pending';
    $isActive = array_key_exists('is_active', $opts) ? (int) (bool) $opts['is_active'] : 1;
    $assignedCourses = array_values((array) ($opts['assigned_courses'] ?? []));
    $department = (string) ($opts['department'] ?? 'Academic Operations');
    $minPassError = (string) ($opts['password_error'] ?? 'Password must be at least 6 characters.');

    if ($fullName === '') {
        json_error('Full name is required.', 400);
    }
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_error('A valid email address is required.', 400);
    }
    if (strlen($password) < 6) {
        json_error($minPassError, 400);
    }

    $check = $pdo->prepare('SELECT 1 FROM users WHERE LOWER(email) = ? LIMIT 1');
    $check->execute([$email]);
    if ($check->fetchColumn()) {
        json_error('An account with this email already exists.', 409);
    }

    $id = uuid_v4();
    $hash = hash_password($password);

    $ownTx = !$pdo->inTransaction();
    if ($ownTx) {
        $pdo->beginTransaction();
    }
    try {
        $stmt = $pdo->prepare(
            'INSERT INTO users (id, email, password_hash, full_name, role, approval_status, is_active, department)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $id,
            $email,
            $hash,
            $fullName,
            $role,
            $approvalStatus,
            $isActive,
            $department,
        ]);

        $savedCourses = $role === 'instructor'
            ? sync_instructor_courses($pdo, $id, $assignedCourses)
            : [];

        if ($ownTx) {
            $pdo->commit();
        }
    } catch (Throwable $ex) {
        if ($ownTx && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $ex;
    }

    $sel = $pdo->prepare('SELECT * FROM users WHERE id = ?');
    $sel->execute([$id]);
    return normalize_profile($sel->fetch(), $savedCourses);
}
