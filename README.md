# KM100 Web-Based Diploma Student QR Attendance & Roll-Call System

**Organization:** KM100 Skills & Training Center, Inc.  
**Stack:** React + Vite + Tailwind CSS frontend (`frontend/`) · PHP (PDO) + MySQL/MariaDB backend (`api/`, `database/`)

## Key Features

- **Role-Based Auth & Approvals (`admin` & `instructor`):**
  - First-Time Admin Bootstrap (guarded with a transactional `FOR UPDATE` lock when 0 approved admins exist)
  - Instructor registration (`role = 'instructor'`, `approval_status = 'pending'`) with Admin approval, rejection, course assignment, and active/inactive toggle
  - Forgot & Reset Password with SHA-256 hashed single-use expiring tokens (`password_resets`)
- **7 Preloaded 3-Year Diploma Programs:** `DROT`, `DCAT`, `DHT`, `DTT`, `DEET`, `DECET`, `DCET` across `1st Year`, `2nd Year`, `3rd Year` and custom Batches/Sections.
- **QR Badges, Live Multi-Camera Scan-In & Roll Call:** `KM100-STU-xxx` codes, unique `KM100QR-*` security tokens, CR80 printable passes, 1000×1000 PNG badges, anti-duplicate scan checks, and session finalize/reopen.
- **`Asia/Manila` Training Hours (`Xh Ym`) & Exports:** Today / This Week / Monthly hours summaries plus Excel (`.xlsx`) and CSV exports.

## Laragon Setup (Apache + PHP + MySQL / MariaDB)

1. **Start Services in Laragon:**
   - Open **Laragon** and click **Start All** to start **Apache** and **MySQL / MariaDB**.
   - Ensure the project resides in `C:\laragon\www\KM100_Student_Qr` so Apache serves the API at `http://localhost/KM100_Student_Qr/api`.

2. **Import the Database Schema:**
   - Open HeidiSQL, phpMyAdmin, or the Laragon terminal and import [`database/schema.sql`](./database/schema.sql):
     ```bash
     mysql -u root < database/schema.sql
     ```
   - This creates the `km100_student_qr` database, all tables (`diploma_programs`, `users`, `instructor_courses`, `students`, `class_sessions`, `session_attendance`, `password_resets`, `batches`, `auth_tokens`), foreign keys, unique indexes, and seeds the 7 diploma programs.

3. **Configure `.env`:**
   - Copy `.env.example` to `.env` in the project root and adjust credentials if your MySQL user/password differs from Laragon's defaults (`root` / empty password):
     ```env
     DB_HOST=127.0.0.1
     DB_PORT=3306
     DB_NAME=km100_student_qr
     DB_USER=root
     DB_PASS=
     APP_URL=http://localhost:5173
     ```
   - *(Optional)* Configure `SMTP_USER` / `SMTP_PASS` (or create `api/smtp.local.php` from `api/smtp.local.example.php`) to enable Forgot Password emails.

4. **Run the Frontend (Dev Proxy or Production Build):**
   - **Development (Vite dev server with `/KM100_Student_Qr/api` proxy):**
     ```bash
     npm --prefix frontend install
     npm run dev
     ```
     Vite proxies `/KM100_Student_Qr/api` (and `/api`) to `http://127.0.0.1/KM100_Student_Qr/api` with `credentials: 'include'`.
   - **Production Build (`frontend/dist/`):**
     ```bash
     npm run build
     ```
     Serve `frontend/dist/` via Apache (or copy its contents to your web root) while keeping `api/` reachable at `VITE_API_BASE_URL` (defaults to `/KM100_Student_Qr/api`).

5. **Run Unit Tests:**
   ```bash
   npm test
   ```
