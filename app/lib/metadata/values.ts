// The rules a provider's values follow before they're shown or stored (#7, What a provider may
// store): the ones a title added by hand follows. A provider's response is untrusted, so each
// value arrives as `unknown` and leaves as what Synapse can store, or null.

import { MAX_TITLE_LENGTH } from "@/lib/validations/node";
import { MAX_YEAR, MIN_YEAR } from "@/lib/year";

/**
 * A title or name, trimmed with JS `trim()`, as `createNode` trims (it strips a no-break space
 * that Postgres's `\s` lets through). Null when it isn't text, is blank, is over
 * `MAX_TITLE_LENGTH` code points, or holds a NUL, which neither `text` nor `jsonb` can store, so
 * one credit's name would otherwise fail the whole add. A lone surrogate becomes U+FFFD, as
 * node-postgres writes one to `text`: `jsonb` refuses it, and would fail the add the same way.
 */
export function providerTitle(value: unknown): string | null {
  if (typeof value !== "string" || value.includes("\u0000")) return null;
  const title = value.toWellFormed().trim();
  if (title === "" || [...title].length > MAX_TITLE_LENGTH) return null;
  return title;
}

const DATE_PATTERN = /^(\d{4})-\d{2}-\d{2}$/;

/** The year of a `YYYY-MM-DD` date, or null when it's missing, 0, or out of range. */
export function yearFromDate(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  return year === 0 || year < MIN_YEAR || year > MAX_YEAR ? null : year;
}
