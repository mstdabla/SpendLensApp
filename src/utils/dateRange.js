// ─────────────────────────────────────────────────────────────────────────────
// dateRange.js  —  SpendLens
// One place that turns a period key (or a custom range) into exact dates,
// so every panel filters and labels the same way.
// ─────────────────────────────────────────────────────────────────────────────

export const DAY_MS = 86400000;
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

export const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const endOfDay   = d => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
export const fmtDate    = d => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
export const monthName  = m => MONTHS[m];

/** Whole calendar days covered by [start, end], counting both ends. */
export const daysBetween = (start, end) =>
  Math.max(1, Math.round((startOfDay(end) - startOfDay(start)) / DAY_MS) + 1);

/**
 * Bounds for a period key.
 *   start / end  — the filter window (end is "now" for running periods)
 *   totalDays    — full length of the period (for run-rate projections)
 * custom = { start: Date, end: Date } when period is 'custom'.
 */
export function getPeriodBounds(period, custom) {
  const now = new Date();
  let start;
  let end = now;
  let totalDays;

  switch (period) {
    case 'weekly':
      start = startOfDay(new Date(now.getTime() - 6 * DAY_MS));
      totalDays = 7;
      break;
    case 'monthly':
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      break;
    case '3months':
      start = startOfDay(now); start.setMonth(start.getMonth() - 3);
      totalDays = 90;
      break;
    case 'custom':
      if (custom) {
        start = startOfDay(custom.start);
        end   = endOfDay(custom.end);
        totalDays = daysBetween(start, end);
        break;
      }
      // no range picked yet → behave like month
      return getPeriodBounds('monthly');
    case 'ytd':
    default:
      start = new Date(now.getFullYear(), 0, 1);
      totalDays = daysBetween(start, now);
  }

  return { start, end, now, totalDays };
}
