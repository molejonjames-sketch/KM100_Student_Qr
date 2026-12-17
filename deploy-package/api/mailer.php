<?php
declare(strict_types=1);

function smtp_read_response($socket): array
{
    $lines = [];
    $code = 0;
    while (($line = fgets($socket, 515)) !== false) {
        $lines[] = rtrim($line, "\r\n");
        if (preg_match('/^(\d{3})([ -])/', $line, $m)) {
            $code = (int) $m[1];
            if ($m[2] === ' ') {
                break;
            }
        } else {
            break;
        }
    }
    return [$code, implode("\n", $lines)];
}

function smtp_command($socket, string $command, int|array $expectedCodes): void
{
    fwrite($socket, $command . "\r\n");
    [$code, $message] = smtp_read_response($socket);
    $allowed = is_array($expectedCodes) ? $expectedCodes : [$expectedCodes];
    if (!in_array($code, $allowed, true)) {
        throw new RuntimeException("SMTP error ({$code}): {$message}");
    }
}

function send_smtp_email(
    array $smtpConfig,
    string $toEmail,
    string $toName,
    string $subject,
    string $htmlBody,
    string $textBody
): void {
    $host = trim((string) ($smtpConfig['host'] ?? 'smtp.gmail.com'));
    $port = (int) ($smtpConfig['port'] ?? 587);
    $user = trim((string) ($smtpConfig['user'] ?? ''));
    $pass = str_replace(' ', '', trim((string) ($smtpConfig['pass'] ?? '')));
    $fromEmail = trim((string) ($smtpConfig['from_email'] ?? '')) ?: $user;
    $fromName = trim((string) ($smtpConfig['from_name'] ?? 'KM100 Student QR System'));

    if ($user === '' || $pass === '') {
        throw new RuntimeException(
            'Gmail SMTP is not configured. Create api/smtp.local.php (from api/smtp.local.example.php) with your Gmail address and App Password.'
        );
    }

    $errno = 0;
    $errstr = '';
    $socket = @stream_socket_client(
        "tcp://{$host}:{$port}",
        $errno,
        $errstr,
        15,
        STREAM_CLIENT_CONNECT
    );
    if (!$socket) {
        throw new RuntimeException("Unable to connect to SMTP server {$host}:{$port} ({$errstr}).");
    }

    stream_set_timeout($socket, 15);

    try {
        [$greetCode, $greetMsg] = smtp_read_response($socket);
        if ($greetCode !== 220) {
            throw new RuntimeException("SMTP greeting failed ({$greetCode}): {$greetMsg}");
        }

        $ehloHost = $_SERVER['SERVER_NAME'] ?? 'localhost';
        smtp_command($socket, "EHLO {$ehloHost}", 250);

        if ($port === 587) {
            smtp_command($socket, 'STARTTLS', 220);
            $cryptoOk = @stream_socket_enable_crypto(
                $socket,
                true,
                STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT
            );
            if (!$cryptoOk) {
                throw new RuntimeException('Failed to start TLS encryption with Gmail SMTP.');
            }
            smtp_command($socket, "EHLO {$ehloHost}", 250);
        }

        smtp_command($socket, 'AUTH LOGIN', 334);
        smtp_command($socket, base64_encode($user), 334);
        smtp_command($socket, base64_encode($pass), 235);

        smtp_command($socket, "MAIL FROM:<{$fromEmail}>", 250);
        smtp_command($socket, "RCPT TO:<{$toEmail}>", [250, 251]);
        smtp_command($socket, 'DATA', 354);

        $boundary = 'km100_' . bin2hex(random_bytes(8));
        $encodedFromName = '=?UTF-8?B?' . base64_encode($fromName) . '?=';
        $encodedToName = '=?UTF-8?B?' . base64_encode($toName) . '?=';
        $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';

        $headers = [
            "Date: " . gmdate('r'),
            "From: {$encodedFromName} <{$fromEmail}>",
            "To: {$encodedToName} <{$toEmail}>",
            "Subject: {$encodedSubject}",
            "MIME-Version: 1.0",
            "Content-Type: multipart/alternative; boundary=\"{$boundary}\"",
        ];

        $body = implode("\r\n", $headers) . "\r\n\r\n"
            . "--{$boundary}\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($textBody)) . "\r\n"
            . "--{$boundary}\r\n"
            . "Content-Type: text/html; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($htmlBody)) . "\r\n"
            . "--{$boundary}--";

        // Escape leading dots on body lines BEFORE appending the SMTP <CRLF>.<CRLF> terminator
        $safeBody = preg_replace('/^\./m', '..', $body) . "\r\n.\r\n";
        fwrite($socket, $safeBody);
        [$dataCode, $dataMsg] = smtp_read_response($socket);
        if ($dataCode !== 250) {
            throw new RuntimeException("SMTP DATA rejected ({$dataCode}): {$dataMsg}");
        }

        fwrite($socket, "QUIT\r\n");
    } finally {
        fclose($socket);
    }
}
