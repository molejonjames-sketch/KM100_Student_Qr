-- ============================================================================
-- KM100 Web-Based Diploma Student QR Attendance & Roll-Call System
-- Laragon MySQL 8.4 Schema
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `km100_student_qr`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `km100_student_qr`;

-- 1. Staff Profiles (Admin & Instructor)
CREATE TABLE IF NOT EXISTS `profiles` (
  `id` CHAR(36) NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(255) NOT NULL,
  `role` ENUM('admin', 'instructor') NOT NULL DEFAULT 'instructor',
  `approval_status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  `assigned_courses` JSON NOT NULL,
  `department` VARCHAR(255) NULL DEFAULT 'Academic Operations',
  `photo_url` MEDIUMTEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_profiles_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Bearer Auth Tokens
CREATE TABLE IF NOT EXISTS `auth_tokens` (
  `token` CHAR(64) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`token`),
  KEY `idx_auth_tokens_user` (`user_id`),
  CONSTRAINT `fk_auth_tokens_user`
    FOREIGN KEY (`user_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2b. Password Reset Tokens (SHA-256 hashed)
CREATE TABLE IF NOT EXISTS `password_resets` (
  `token_hash` CHAR(64) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`token_hash`),
  KEY `idx_password_resets_user` (`user_id`),
  CONSTRAINT `fk_password_resets_user`
    FOREIGN KEY (`user_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Batch / Section Registry
CREATE TABLE IF NOT EXISTS `batches` (
  `name` VARCHAR(120) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `batches` (`name`) VALUES
  ('Section A'),
  ('Section B'),
  ('Section C');

-- 4. Diploma Students
CREATE TABLE IF NOT EXISTS `students` (
  `id` CHAR(36) NOT NULL,
  `student_code` VARCHAR(64) NOT NULL,
  `qr_token` VARCHAR(128) NOT NULL,
  `full_name` VARCHAR(255) NOT NULL,
  `program_code` ENUM('DROT', 'DCAT', 'DHT', 'DTT', 'DEET', 'DECET', 'DCET') NOT NULL,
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
  KEY `idx_students_cohort` (`program_code`, `year_level`, `batch_section`),
  KEY `idx_students_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Class Sessions
CREATE TABLE IF NOT EXISTS `class_sessions` (
  `id` CHAR(36) NOT NULL,
  `session_date` DATE NOT NULL,
  `program_code` ENUM('DROT', 'DCAT', 'DHT', 'DTT', 'DEET', 'DECET', 'DCET') NOT NULL,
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
  CONSTRAINT `fk_class_sessions_instructor`
    FOREIGN KEY (`instructor_id`) REFERENCES `profiles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Session Attendance Records
CREATE TABLE IF NOT EXISTS `session_attendance` (
  `id` CHAR(36) NOT NULL,
  `session_id` CHAR(36) NOT NULL,
  `student_id` CHAR(36) NOT NULL,
  `status` ENUM('Present', 'Late', 'Absent', 'Excused') NOT NULL,
  `scan_method` ENUM('qr', 'manual_code', 'roll_call') NOT NULL DEFAULT 'roll_call',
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
    FOREIGN KEY (`recorded_by`) REFERENCES `profiles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

