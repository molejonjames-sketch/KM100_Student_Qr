-- ============================================================================
-- KM100 Web-Based Diploma Student QR Attendance & Roll-Call System
-- Laragon MySQL 8 / MariaDB Schema
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `km100_student_qr`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `km100_student_qr`;

-- 1. Diploma Programs (7 preloaded 3-year courses)
CREATE TABLE IF NOT EXISTS `diploma_programs` (
  `code` VARCHAR(16) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `department` VARCHAR(120) NOT NULL,
  `years` TINYINT UNSIGNED NOT NULL DEFAULT 3,
  `description` TEXT NULL,
  `accent_color` VARCHAR(16) NOT NULL DEFAULT '#2563eb',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `diploma_programs` (`code`, `name`, `department`, `years`, `description`, `accent_color`) VALUES
  ('DROT',  'Diploma in Restaurant Operations Technology',  'Hospitality & Culinary',  3, 'Food & beverage service, dining room supervision, POS & restaurant management.', '#d97706'),
  ('DCAT',  'Diploma in Culinary Arts Technology',          'Hospitality & Culinary',  3, 'Commercial kitchen production, pastry, food safety, and culinary operations.',   '#dc2626'),
  ('DHT',   'Diploma in Hospitality Technology',            'Hospitality & Culinary',  3, 'Front office, housekeeping operations, guest experience, and hotel systems.',    '#0284c7'),
  ('DTT',   'Diploma in Tourism Technology',                'Hospitality & Culinary',  3, 'Travel operations, tour guiding, destination marketing, and booking platforms.', '#0d9488'),
  ('DEET',  'Diploma in Electrical Engineering Technology', 'Engineering & Computing', 3, 'Industrial wiring, motor controls, power distribution, and electrical safety.',  '#eab308'),
  ('DECET', 'Diploma in Electronics Engineering Technology','Engineering & Computing', 3, 'Analog/digital electronics, PCB diagnostics, instrumentation, and automation.',  '#7c3aed'),
  ('DCET',  'Diploma in Computer Engineering Technology',   'Engineering & Computing', 3, 'Computer hardware, networking, embedded microcontrollers, and software systems.','#2563eb')
ON DUPLICATE KEY UPDATE
  `name` = VALUES(`name`),
  `department` = VALUES(`department`),
  `years` = VALUES(`years`),
  `description` = VALUES(`description`),
  `accent_color` = VALUES(`accent_color`);

-- 2. Staff Users (Admin / Registrar & Instructor)
CREATE TABLE IF NOT EXISTS `users` (
  `id` CHAR(36) NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(255) NOT NULL,
  `role` ENUM('admin', 'instructor') NOT NULL DEFAULT 'instructor',
  `approval_status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `department` VARCHAR(255) NULL DEFAULT 'Academic Operations',
  `photo_url` MEDIUMTEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  KEY `idx_users_role_status` (`role`, `approval_status`, `is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Instructor Assigned Diploma Programs (many-to-many)
CREATE TABLE IF NOT EXISTS `instructor_courses` (
  `user_id` CHAR(36) NOT NULL,
  `program_code` VARCHAR(16) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `program_code`),
  KEY `idx_instructor_courses_program` (`program_code`),
  CONSTRAINT `fk_instructor_courses_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_instructor_courses_program`
    FOREIGN KEY (`program_code`) REFERENCES `diploma_programs` (`code`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Password Reset Tokens (SHA-256 hashed, single-use with expiry)
CREATE TABLE IF NOT EXISTS `password_resets` (
  `token_hash` CHAR(64) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`token_hash`),
  KEY `idx_password_resets_user` (`user_id`),
  KEY `idx_password_resets_expires` (`expires_at`),
  CONSTRAINT `fk_password_resets_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Optional Bearer Auth Tokens (fallback alongside PHP session cookies)
CREATE TABLE IF NOT EXISTS `auth_tokens` (
  `token` CHAR(64) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`token`),
  KEY `idx_auth_tokens_user` (`user_id`),
  CONSTRAINT `fk_auth_tokens_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Batch / Section Registry
CREATE TABLE IF NOT EXISTS `batches` (
  `name` VARCHAR(120) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `batches` (`name`) VALUES
  ('Section A'),
  ('Section B'),
  ('Section C');

-- 7. Diploma Students
CREATE TABLE IF NOT EXISTS `students` (
  `id` CHAR(36) NOT NULL,
  `student_code` VARCHAR(64) NOT NULL,
  `qr_token` VARCHAR(128) NOT NULL,
  `nfc_uid` VARCHAR(64) NULL,
  `full_name` VARCHAR(255) NOT NULL,
  `program_code` VARCHAR(16) NOT NULL,
  `year_level` ENUM('1st Year', '2nd Year', '3rd Year') NOT NULL,
  `batch_section` VARCHAR(120) NOT NULL,
  `status` ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  `photo_url` MEDIUMTEXT NULL,
  `email` VARCHAR(255) NULL,
  `contact_number` VARCHAR(64) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_students_code` (`student_code`),
  UNIQUE KEY `uq_students_qr_token` (`qr_token`),
  UNIQUE KEY `uq_students_nfc_uid` (`nfc_uid`),
  KEY `idx_students_cohort` (`program_code`, `year_level`, `batch_section`),
  KEY `idx_students_status` (`status`),
  CONSTRAINT `fk_students_program`
    FOREIGN KEY (`program_code`) REFERENCES `diploma_programs` (`code`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Class Sessions
CREATE TABLE IF NOT EXISTS `class_sessions` (
  `id` CHAR(36) NOT NULL,
  `session_date` DATE NOT NULL,
  `schedule_days` VARCHAR(64) NULL,
  `program_code` VARCHAR(16) NOT NULL,
  `year_level` ENUM('1st Year', '2nd Year', '3rd Year') NOT NULL,
  `batch_section` VARCHAR(120) NOT NULL,
  `subject_title` VARCHAR(255) NOT NULL,
  `start_time` VARCHAR(10) NULL,
  `end_time` VARCHAR(10) NULL,
  `grace_minutes` INT NOT NULL DEFAULT 15,
  `duration_minutes` INT NOT NULL DEFAULT 180,
  `instructor_id` CHAR(36) NULL,
  `instructor_name` VARCHAR(255) NOT NULL,
  `status` ENUM('open', 'finalized') NOT NULL DEFAULT 'open',
  `finalized_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_class_sessions_date` (`session_date`),
  KEY `idx_class_sessions_cohort` (`program_code`, `year_level`, `batch_section`),
  KEY `idx_class_sessions_instructor` (`instructor_id`),
  CONSTRAINT `fk_class_sessions_program`
    FOREIGN KEY (`program_code`) REFERENCES `diploma_programs` (`code`) ON UPDATE CASCADE,
  CONSTRAINT `fk_class_sessions_instructor`
    FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Session Attendance Records
CREATE TABLE IF NOT EXISTS `session_attendance` (
  `id` CHAR(36) NOT NULL,
  `session_id` CHAR(36) NOT NULL,
  `student_id` CHAR(36) NOT NULL,
  `status` ENUM('Present', 'Late', 'Absent', 'Excused') NOT NULL,
  `scan_method` ENUM('qr', 'nfc', 'manual_code', 'roll_call') NOT NULL DEFAULT 'roll_call',
  `scanned_at` DATETIME NULL,
  `remarks` TEXT NOT NULL,
  `training_minutes` INT NOT NULL DEFAULT 0,
  `recorded_by` CHAR(36) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_session_student` (`session_id`, `student_id`),
  KEY `idx_session_attendance_session` (`session_id`),
  KEY `idx_session_attendance_student` (`student_id`),
  KEY `idx_session_attendance_scanned_at` (`scanned_at`),
  CONSTRAINT `fk_attendance_session`
    FOREIGN KEY (`session_id`) REFERENCES `class_sessions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_attendance_student`
    FOREIGN KEY (`student_id`) REFERENCES `students` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_attendance_recorder`
    FOREIGN KEY (`recorded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
