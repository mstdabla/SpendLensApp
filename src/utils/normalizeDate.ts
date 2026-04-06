// ─────────────────────────────────────────────────────────────────────────────
// normalizeDate.ts  —  SpendLens
// Converts the messy date strings extracted from Indian bank SMS bodies
// into ISO-8601 (YYYY-MM-DD) so SQLite can sort them correctly as strings.
// ─────────────────────────────────────────────────────────────────────────────

const MONTH_MAP: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04',
  may: '05', jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

/**
 * Normalize a raw date string from an SMS body to YYYY-MM-DD.
 * Returns null if the input cannot be parsed.
 *
 * Handles the most common Indian bank formats:
 *   05-Apr-2026   → 2026-04-05
 *   05/Apr/2026   → 2026-04-05
 *   05-04-2026    → 2026-04-05
 *   05/04/2026    → 2026-04-05
 *   05-04-26      → 2026-04-05
 *   05/04/26      → 2026-04-05
 *   2026-04-05    → 2026-04-05  (already ISO, pass-through)
 *   04 Apr 2026   → 2026-04-05  (space-separated)
 */
export function normalizeDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();

  // Already ISO-8601: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // YYYY-MM-DDTHH:mm... (ISO with time — trim to date part)
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);

  // DD-Mon-YYYY or DD/Mon/YYYY or DD Mon YYYY  (e.g. 05-Apr-2026, 05 Apr 2026)
  const alphaMonth = s.match(
    /^(\d{1,2})[\s\-\/]([A-Za-z]{3,9})[\s\-\/](\d{2,4})$/
  );
  if (alphaMonth) {
    const [, dd, mon, yy] = alphaMonth;
    const mm = MONTH_MAP[mon.slice(0, 3).toLowerCase()];
    if (mm) {
      const yyyy = yy.length === 2 ? `20${yy}` : yy;
      return `${yyyy}-${mm}-${dd.padStart(2, '0')}`;
    }
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy4 = s.match(/^(\d{1,2})[\-\/](\d{2})[\-\/](\d{4})$/);
  if (dmy4) {
    const [, dd, mm, yyyy] = dmy4;
    return `${yyyy}-${mm}-${dd.padStart(2, '0')}`;
  }

  // DD-MM-YY or DD/MM/YY
  const dmy2 = s.match(/^(\d{1,2})[\-\/](\d{2})[\-\/](\d{2})$/);
  if (dmy2) {
    const [, dd, mm, yy] = dmy2;
    return `20${yy}-${mm}-${dd.padStart(2, '0')}`;
  }

  // Nothing matched — return null so COALESCE falls back to savedAt
  return null;
}
