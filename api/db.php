<?php
declare(strict_types=1);

function get_pdo(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $config = require __DIR__ . '/config.php';
    $db = $config['db'];
    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=%s',
        $db['host'],
        $db['port'],
        $db['name'],
        $db['charset']
    );

    $pdo = new PDO($dsn, $db['user'], $db['pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);

    // Keep all DATETIME/TIMESTAMP values in UTC so ISO-8601 Z conversion matches Supabase.
    $pdo->exec("SET time_zone = '+00:00'");

    return $pdo;
}

function uuid_v4(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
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

function normalize_profile(array $row): array
{
    $courses = [];
    if (isset($row['assigned_courses'])) {
        if (is_string($row['assigned_courses'])) {
            $decoded = json_decode($row['assigned_courses'], true);
            $courses = is_array($decoded) ? $decoded : [];
        } elseif (is_array($row['assigned_courses'])) {
            $courses = $row['assigned_courses'];
        }
    }

    return [
        'id' => $row['id'],
        'email' => $row['email'],
        'full_name' => $row['full_name'],
        'role' => $row['role'] === 'admin' ? 'admin' : 'instructor',
        'approval_status' => $row['approval_status'] ?? 'pending',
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
