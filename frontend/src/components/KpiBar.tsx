import type { DashboardKPIs } from '../types';

interface KpiBarProps {
  kpis: DashboardKPIs;
}

export function KpiBar({ kpis }: KpiBarProps) {
  const cards = [
    {
      label: 'Enrolled Students',
      value: kpis.totalStudents,
      sub: `${kpis.activeStudents} active`,
    },
    {
      label: 'In Class Now',
      value: kpis.currentlyOnSite,
      sub: `${kpis.openSessionsToday} open ${kpis.openSessionsToday === 1 ? 'session' : 'sessions'}`,
    },
    {
      label: 'Present',
      value: kpis.presentToday,
      sub: 'On time',
    },
    {
      label: 'Late / Absent',
      value: `${kpis.lateToday} / ${kpis.absentToday}`,
      sub: `${kpis.excusedToday} excused`,
    },
  ];

  return (
    <section aria-label="Attendance KPIs" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {cards.map((card) => (
        <div
          key={card.label}
          className="rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] p-3.5 sm:p-4"
        >
          <p className="text-[11px] sm:text-xs font-medium text-[var(--km-text-muted)] truncate">
            {card.label}
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold tracking-tight font-mono-tabular text-[var(--km-text)]">
            {card.value}
          </p>
          <p className="mt-1.5 text-[11px] text-[var(--km-text-muted)] tabular-nums truncate">
            {card.sub}
          </p>
        </div>
      ))}
    </section>
  );
}

/**
 * Compact single-line status strip for non-Dashboard views.
 */
export function LiveStatusStrip({ kpis }: KpiBarProps) {
  return (
    <div
      aria-label="Live Status"
      className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-[var(--km-border)] bg-[var(--km-surface)] overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-[var(--km-border)] text-xs"
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-r lg:border-r-0 border-[var(--km-border)]">
        <span className="text-[11px] font-medium text-[var(--km-text-muted)]">Enrolled</span>
        <span className="font-mono-tabular text-xs font-bold text-[var(--km-text)]">
          {kpis.activeStudents}
          <span className="font-normal text-[var(--km-text-muted)]">/{kpis.totalStudents}</span>
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <span className="text-[11px] font-medium text-[var(--km-text-muted)]">In Class</span>
        <div className="flex items-center gap-1.5">
          <span className="font-mono-tabular text-xs font-bold text-[var(--km-text)]">
            {kpis.currentlyOnSite}
          </span>
          <span className="rounded bg-[var(--km-surface-muted)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[var(--km-text-muted)]">
            {kpis.openSessionsToday} open
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-r lg:border-r-0 border-[var(--km-border)]">
        <span className="text-[11px] font-medium text-[var(--km-text-muted)]">Present</span>
        <span className="font-mono-tabular text-xs font-bold text-emerald-700 dark:text-emerald-400">
          {kpis.presentToday}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <span className="text-[11px] font-medium text-[var(--km-text-muted)]">Late / Absent</span>
        <div className="flex items-center gap-1 font-mono-tabular text-xs font-bold">
          <span className="text-amber-700 dark:text-amber-400">
            {kpis.lateToday}
          </span>
          <span className="text-[var(--km-text-muted)] font-normal">/</span>
          <span className="text-rose-700 dark:text-rose-400">
            {kpis.absentToday}
          </span>
        </div>
      </div>
    </div>
  );
}
