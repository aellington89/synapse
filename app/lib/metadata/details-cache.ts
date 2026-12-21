import type { ExternalIdSource, TitleDetails } from "@/lib/metadata/types";

// A provider's title details, cached in memory (#7, Details cache), so a search's subtitles and
// the add that follows it don't ask twice. Keyed by source and id, it holds 500 entries for an
// hour each, the least recently used out first. A Map keeps insertion order, so a read re-inserts
// its entry, and the first key is the one to evict. It lives on globalThis, as the throttle's
// queues do, so `next dev`'s reloads find one cache.

export const DETAILS_CACHE_LIMIT = 500;
export const DETAILS_CACHE_TTL_MS = 60 * 60 * 1000;

type Entry = {
  details: TitleDetails;
  /** In `performance.now()` milliseconds, a monotonic clock. */
  expiresAt: number;
};

const STATE_KEY = "__synapseMetadataDetailsCache";

// Read on each call rather than once at import, so every copy of this module finds one map.
function cache(): Map<string, Entry> {
  const global = globalThis as unknown as Record<typeof STATE_KEY, Map<string, Entry>>;
  return (global[STATE_KEY] ??= new Map());
}

function keyOf(source: ExternalIdSource, externalId: string): string {
  return `${source}:${externalId}`;
}

/**
 * The cached details for a title, or undefined when there are none or they've expired. It's the
 * cached object itself, so a caller must copy it before changing it.
 */
export function getCachedDetails(
  source: ExternalIdSource,
  externalId: string,
): TitleDetails | undefined {
  const entries = cache();
  const key = keyOf(source, externalId);
  const entry = entries.get(key);
  if (!entry) return undefined;
  entries.delete(key);
  if (performance.now() >= entry.expiresAt) return undefined;
  entries.set(key, entry);
  return entry.details;
}

/** Caches a title's details for an hour, replacing any entry for it. */
export function cacheDetails(details: TitleDetails): void {
  const entries = cache();
  const key = keyOf(details.source, details.externalId);
  entries.delete(key);
  entries.set(key, { details, expiresAt: performance.now() + DETAILS_CACHE_TTL_MS });
  while (entries.size > DETAILS_CACHE_LIMIT) {
    entries.delete(entries.keys().next().value!);
  }
}
