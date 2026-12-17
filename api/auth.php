<?php
declare(strict_types=1);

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
    $config = require __DIR__ . '/config.php';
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
    $token = get_bearer_token();
    if ($token === null) {
        return null;
    }

    $stmt = $pdo->prepare(
        'SELECT p.* FROM auth_tokens t
         JOIN profiles p ON p.id = t.user_id
         WHERE t.token = ? AND t.expires_at > UTC_TIMESTAMP()
         LIMIT 1'
    );
    $stmt->execute([$token]);
    $row = $stmt->fetch();

    return $row ? normalize_profile($row) : null;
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
    if ($profile['role'] !== 'admin' || $profile['approval_status'] !== 'approved') {
        json_error('Only approved Admin / Registrar accounts can perform this action.', 403);
    }
    return $profile;
}

function require_staff(PDO $pdo): array
{
    $profile = require_auth($pdo);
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

/**
 * Create a new staff account (admin or instructor) with duplicate-email check.
 */
function create_staff_account(PDO $pdo, array $opts): array
{
    $fullName = trim((string) ($opts['fullName'] ?? ''));
    $email = strtolower(trim((string) ($opts['email'] ?? '')));
    $password = (string) ($opts['password'] ?? '');
    $role = ($opts['role'] ?? 'instructor') === 'admin' ? 'admin' : 'instructor';
    $approvalStatus = $opts['approval_status'] ?? 'pending';
    $assignedCourses = array_values((array) ($opts['assigned_courses'] ?? []));
    $department = (string) ($opts['department'] ?? 'Academic Operations');
    $minPassError = (string) ($opts['password_error'] ?? 'Password must be at least 6 characters.');

    if ($fullName === '') json_error('Full name is required.', 400);
    if ($email === '') json_error('Email address is required.', 400);
    if (strlen($password) < 6) json_error($minPassError, 400);

    $check = $pdo->prepare('SELECT 1 FROM profiles WHERE LOWER(email) = ? LIMIT 1');
    $check->execute([$email]);
    if ($check->fetchColumn()) {
        json_error('An account with this email already exists.', 409);
    }

    $id = uuid_v4();
    $hash = password_hash($password, PASSWORD_DEFAULT);
    $stmt = $pdo->prepare(
        'INSERT INTO profiles (id, email, password_hash, full_name, role, approval_status, assigned_courses, department)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->execute([
        $id,
        $email,
        $hash,
        $fullName,
        $role,
        $approvalStatus,
        json_encode($assignedCourses),
        $department,
    ]);

    $sel = $pdo->prepare('SELECT * FROM profiles WHERE id = ?');
    $sel->execute([$id]);
    return normalize_profile($sel->fetch());
}
