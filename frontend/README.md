# KM100 Web-Based Diploma Student QR Attendance & Roll-Call System

**App Slug:** `km100-student-qr`  
**Organization:** KM100 Skills & Training Center, Inc.

A mobile-first, responsive PWA built with React, Vite, Tailwind CSS, and Supabase (with automatic IndexedDB / `localStorage` demo fallback when Supabase environment variables are not configured).

## Features

- **Supabase Auth + RBAC (`admin` & `instructor`):**
  - **Admin / Registrar:** Full access to Dashboard KPIs, Student Registration & QR Badge Issuance, 7 Diploma Programs & Batch management, Student Directory (with search/filter, editing, and cascading deletion), Class QR Scan & Roll Call, Attendance & Training Hours Logs, and Excel (`.xlsx`) / CSV exports.
  - **Instructor:** Focused access to start/select class sessions, run live multi-camera QR scan-in, review class rosters, perform manual roll call (`Present`, `Late`, `Absent`, `Excused` with remarks), finalize/reopen sessions, and export roll-call reports without destructive admin-only deletions.
  - **Diploma Students:** Do not require login accounts; they simply scan their QR badges in class.
- **7 Preloaded 3-Year Diploma Programs:** `DROT`, `DCAT`, `DHT`, `DTT`, `DEET`, `DECET`, `DCET` across `1st Year`, `2nd Year`, `3rd Year` and custom Batches/Sections.
- **CR80 Printable Pass & 1000×1000 Branded QR PNG:** Auto-generated `KM100-STU-xxx` codes, unique security tokens, photo upload, printable CR80 ID pass view, and downloadable 1000×1000 PNG QR badges.
- **Multi-Camera Live QR Scanner & Roll Call:** Front/rear camera switching (mirrored preview only on front camera; unmirrored rear & QR frame decoding), torch toggle when supported, QR image upload fallback, manual student code entry, audio/visual confirmation cues, anti-duplicate session protection, and `Asia/Manila` (UTC+8) late detection.
- **Training Hours (`Xh Ym`) & Exports:** Accumulated hours across `Today`, `This Week`, and `Monthly` views in `Asia/Manila`, plus `.xlsx` and `.csv` exports.
- **PWA & Vercel Ready:** Includes `public/manifest.json`, `public/sw.js`, 192×192 and 512×512 icons, and `vercel.json`.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. (Optional) Configure Supabase by copying `.env.example` to `.env.local` and adding:
   - `VITE_KM100_STUDENT_QR_SUPABASE_URL`
   - `VITE_KM100_STUDENT_QR_SUPABASE_ANON_KEY`
   Run [`supabase/schema.sql`](./supabase/schema.sql) in the Supabase SQL Editor to create `profiles`, `students`, `class_sessions`, `session_attendance`, triggers, and RLS policies.
3. Run locally:
   ```bash
   npm run dev
   ```
4. Build & test:
   ```bash
   npm test
   npm run build
   ```

## Demo Credentials (When Supabase Env Vars Are Omitted)
- **Admin / Registrar:** `admin@km100.edu.ph` / `km100admin`
- **Class Instructor:** `instructor@km100.edu.ph` / `km100trainer`
