<?php
declare(strict_types=1);

$localSmtp = file_exists(__DIR__ . '/smtp.local.php')
    ? require __DIR__ . '/smtp.local.php'
    : [];

return [
    'db' => [
        'host' => getenv('DB_HOST') ?: '127.0.0.1',
        'port' => getenv('DB_PORT') ?: '3306',
        'name' => getenv('DB_NAME') ?: 'km100_student_qr',
        'user' => getenv('DB_USER') ?: 'root',
        'pass' => getenv('DB_PASS') !== false ? getenv('DB_PASS') : '',
        'charset' => 'utf8mb4',
    ],
    'token_ttl_days' => 30,
    'allowed_origins' => array_filter(array_map('trim', explode(',', getenv('CORS_ALLOWED_ORIGINS') ?: 'http://km100-student-qr.test,https://km100-student-qr.test'))),
    'app_url' => rtrim((string) ($localSmtp['app_url'] ?? (getenv('APP_URL') ?: 'http://localhost:5173')), '/'),
    'smtp' => [
        'host' => (string) ($localSmtp['host'] ?? (getenv('SMTP_HOST') ?: 'smtp.gmail.com')),
        'port' => (int) ($localSmtp['port'] ?? (getenv('SMTP_PORT') ?: 587)),
        'user' => (string) ($localSmtp['user'] ?? (getenv('SMTP_USER') ?: '')),
        'pass' => (string) ($localSmtp['pass'] ?? (getenv('SMTP_PASS') ?: '')),
        'from_email' => (string) ($localSmtp['from_email'] ?? (getenv('SMTP_FROM_EMAIL') ?: '')),
        'from_name' => (string) ($localSmtp['from_name'] ?? (getenv('SMTP_FROM_NAME') ?: 'KM100 Student QR System')),
    ],
];
