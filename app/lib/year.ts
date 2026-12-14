// The one place a year is read or written as text (Phase 1 §7.1). It's stored as `nodes.year`, a
// `smallint`, with N BCE as -N so years sort in time order. There's no year 0: 1 BCE is followed
// by 1 CE. Everything that shows a year goes through `formatYear`, so a BCE year never appears as
// a negative number.

/** 3000 BCE, so ancient works can have a year. */
export const MIN_YEAR = -3000;
export const MAX_YEAR = 2100;

export type YearResult = { year: number | null } | { error: string };

// A number, then an optional era. `\d` is ASCII-only without the `u` flag, so a decimal point, a
// sign, or a non-ASCII digit never matches. An era before the number ("AD 300") isn't accepted.
const YEAR_PATTERN = /^(\d+)(?:\s*(BCE|BC|CE|AD))?$/i;

/**
 * Reads what's typed in a Year field. Blank is no year (`year: null`). A plain number, or one
 * followed by CE or AD, is a CE year. One followed by BCE or BC is stored negative. A leading
 * minus is refused, so the stored sign never shows through, and so is a decimal, because Postgres
 * rounds one written to a `smallint` before its checks run.
 */
export function parseYear(text: string): YearResult {
  const value = text.trim();
  if (value === "") return { year: null };

  // ASCII hyphen-minus or U+2212.
  if (value.startsWith("-") || value.startsWith("−")) {
    return { error: "Write a BCE year as 300 BCE" };
  }

  const match = YEAR_PATTERN.exec(value);
  if (!match) return { error: "Year must be a whole number, like 1999 or 300 BCE" };

  const magnitude = Number(match[1]);
  if (magnitude === 0) return { error: "There's no year 0" };

  const era = match[2]?.toUpperCase();
  const year = era === "BCE" || era === "BC" ? -magnitude : magnitude;
  if (year < MIN_YEAR || year > MAX_YEAR) {
    return { error: "Year must be between 3000 BCE and 2100" };
  }
  return { year };
}

/** A stored year as it's shown: `1999`, or `300 BCE` for -300. */
export function formatYear(year: number): string {
  return year < 0 ? `${-year} BCE` : String(year);
}
