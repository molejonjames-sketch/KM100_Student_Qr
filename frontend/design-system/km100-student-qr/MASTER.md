# KM100 Student QR — Master Design System

**Project:** KM100 Web-Based Diploma Student QR Attendance & Roll-Call System  
**Institution:** KM100 Skills & Training Center, Inc.  
**Aesthetic Direction:** Authentic Institutional Operations UI (Registrar & Campus Terminal)

## 1. Visual Identity & Anti-Patterns
- **Tone:** Crisp, tactile, high-contrast academic & technical operations portal.
- **Surfaces:** Clean slate/warm-neutral surfaces with 1px structural borders (`--km-border`), minimal shadows, and restrained status accents.
- **Explicit Anti-Patterns (Forbidden):**
  - NO purple, violet, or indigo gradients.
  - NO neon glassmorphism blurs or decorative floating blobs.
  - NO emoji icons in headers, KPI cards, or navigation.
  - NO oversized hero banners above operational tools.

## 2. Color Tokens (Light & Dark)
| Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| `--km-bg` | `#F8FAFC` | `#090D16` | App canvas background |
| `--km-surface` | `#FFFFFF` | `#111827` | Cards, panels, modals |
| `--km-surface-muted` | `#F1F5F9` | `#1E293B` | Secondary inputs, table headers |
| `--km-border` | `#E2E8F0` | `#1E293B` | Crisp 1px structural borders |
| `--km-border-strong` | `#CBD5E1` | `#334155` | Inputs, interactive outlines |
| `--km-text` | `#0F172A` | `#F8FAFC` | Primary text |
| `--km-text-muted` | `#475569` | `#94A3B8` | Labels, metadata |
| `--km-primary` | `#C2410C` | `#C2410C` | KM100 burnt orange primary CTA & active nav (5.17:1 AA with white) |
| `--km-primary-hover` | `#9A3412` | `#9A3412` | Primary hover state |
| `--km-success` | `#15803D` | `#22C55E` | Present, Approved, Active |
| `--km-warning` | `#B45309` | `#F59E0B` | Late, Pending Approval |
| `--km-danger` | `#BE123C` | `#F43F5E` | Absent, Rejected, Delete |

## 3. Typography
- **UI Sans:** `IBM Plex Sans`, system-ui, sans-serif (16px minimum on mobile inputs to prevent iOS zoom).
- **Data / IDs / Timestamps:** `JetBrains Mono`, monospace with `font-variant-numeric: tabular-nums` (`tabular-nums`) for `KM100-STU-XXX`, `Asia/Manila` timestamps, KPI counters, and `Xh Ym` training hours.

## 4. Ergonomics & Motion
- **Touch Targets:** Minimum `44px` height on mobile roll-call status pills, scanner controls, and navigation tabs (`touch-action: manipulation`).
- **Transitions:** Fast `<200ms` (`160ms cubic-bezier(0.16, 1, 0.3, 1)`) post-login workspace entrance; `prefers-reduced-motion` respected.
- **Accessibility:** `4.5:1` minimum text contrast, visible focus rings (`focus-visible:ring-2`), and semantic status labels paired with icons (never color alone).
