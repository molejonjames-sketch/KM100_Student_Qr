# KM100 Web-Based Diploma Student QR Attendance & Roll-Call System (Frontend)

**App Slug:** `km100-student-qr`  
**Organization:** KM100 Skills & Training Center, Inc.

A mobile-first, responsive PWA built with React, Vite, and Tailwind CSS, backed by a Laragon PHP (PDO) + MySQL/MariaDB API (`../api/` and `../database/schema.sql`).

## Features

- **Session-Based PHP Auth + RBAC (`admin` & `instructor`):**
  - **First-Time Admin Bootstrap:** Automatically prompts for initial Admin setup only when 0 approved admins exist.
  - **Admin / Registrar:** Dashboard KPIs, Student Registration & QR Badge Issuance, 7 Diploma Programs & Batch management, Student Directory, Class QR Scan & Roll Call, Attendance & Training Hours Logs, Staff Approvals (approve/reject/assign courses/toggle active), and Excel (`.xlsx`) / CSV exports.
  - **Instructor:** Request access with assigned diploma programs (pending admin approval), start/select class sessions, run live multi-camera QR scan-in, perform manual roll call (`Present`, `Late`, `Absent`, `Excused`), finalize/reopen sessions, and export roll-call reports.
- **7 Preloaded 3-Year Diploma Programs:** `DROT`, `DCAT`, `DHT`, `DTT`, `DEET`, `DECET`, `DCET` across `1st Year`, `2nd Year`, `3rd Year` and custom Batches/Sections.
- **CR80 Printable Pass & 1000×1000 Branded QR PNG:** Auto-generated `KM100-STU-xxx` codes, unique `KM100QR-*` security tokens, photo upload, printable CR80 ID pass view, and downloadable 1000×1000 PNG QR badges.
- **Training Hours (`Xh Ym`) & Exports:** Accumulated hours across `Today`, `This Week`, and `Monthly` views in `Asia/Manila`, plus `.xlsx` and `.csv` exports.

## Laragon Setup

1. Start **Apache** and **MySQL** in Laragon.
2. Import [`../database/schema.sql`](../database/schema.sql) into MySQL/MariaDB.
3. Copy [`../.env.example`](../.env.example) to `../.env` and configure `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`.
4. Install dependencies and run Vite (proxies `/KM100_Student_Qr/api` to Laragon Apache) or build into `dist/`:
   ```bash
   npm install
   npm run dev
   ```
5. Build & test:
   ```bash
   npm test
   npm run build
   ```
   To point the frontend at a custom API path, set `VITE_API_BASE_URL` (defaults to `/KM100_Student_Qr/api`).
