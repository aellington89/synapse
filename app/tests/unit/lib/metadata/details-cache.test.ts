// The details cache (#7, Details cache): on globalThis, keyed by source and id, 500 entries, the
// least recently used out first, each for an hour. The timers are fake, so an hour passes at once.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DETAILS_CACHE_LIMIT,
  DETAILS_CACHE_TTL_MS,
  cacheDetails,
  getCachedDetails,
} from "@/lib/metadata/details-cache";
import type { ExternalIdSource, TitleDetails } from "@/lib/metadata/types";

const STATE_KEY = "__synapseMetadataDetailsCache";

function details(externalId: string, source: ExternalIdSource = "tmdb_movie"): TitleDetails {
  return {
    source,
    externalId,
    type: source === "tmdb_tv" ? "tv" : "film",
    title: `Title ${externalId}`,
    year: 2010,
    coverUrl: null,
    metadata: { source, fetchedAt: "2026-12-20T00:00:00.000Z", credits: [], genres: [] },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  delete (globalThis as Record<string, unknown>)[STATE_KEY];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the details cache", () => {
  it("holds 500 entries for an hour each", () => {
    expect(DETAILS_CACHE_LIMIT).toBe(500);
    expect(DETAILS_CACHE_TTL_MS).toBe(60 * 60 * 1000);
  });

  it("returns what was cached, and nothing for what wasn't", () => {
    const entry = details("27205");
    cacheDetails(entry);
    expect(getCachedDetails("tmdb_movie", "27205")).toBe(entry);
    expect(getCachedDetails("tmdb_movie", "1396")).toBeUndefined();
  });

  it("keys entries by source, so a film and a series with one id are apart", () => {
    const film = details("1");
    const series = details("1", "tmdb_tv");
    cacheDetails(film);
    cacheDetails(series);
    expect(getCachedDetails("tmdb_movie", "1")).toBe(film);
    expect(getCachedDetails("tmdb_tv", "1")).toBe(series);
  });

  it("replaces an entry cached again", () => {
    cacheDetails(details("1"));
    const fresher = details("1");
    cacheDetails(fresher);
    expect(getCachedDetails("tmdb_movie", "1")).toBe(fresher);
  });

  it("forgets an entry once its hour has passed", () => {
    cacheDetails(details("1"));
    vi.advanceTimersByTime(DETAILS_CACHE_TTL_MS - 1);
    expect(getCachedDetails("tmdb_movie", "1")).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(getCachedDetails("tmdb_movie", "1")).toBeUndefined();
  });

  it("evicts the least recently used entry past 500, counting a read as a use", () => {
    for (let id = 1; id <= DETAILS_CACHE_LIMIT; id++) cacheDetails(details(String(id)));
    expect(getCachedDetails("tmdb_movie", "1")).toBeDefined();

    cacheDetails(details("501"));
    expect(getCachedDetails("tmdb_movie", "1")).toBeDefined();
    expect(getCachedDetails("tmdb_movie", "2")).toBeUndefined();
    expect(getCachedDetails("tmdb_movie", "3")).toBeDefined();
    expect(getCachedDetails("tmdb_movie", "501")).toBeDefined();
  });

  it("shares one cache across two imports of the module, as next dev's reloads make", async () => {
    vi.resetModules();
    const first = await import("@/lib/metadata/details-cache");
    vi.resetModules();
    const second = await import("@/lib/metadata/details-cache");
    expect(second).not.toBe(first);

    const entry = details("27205");
    first.cacheDetails(entry);
    expect(second.getCachedDetails("tmdb_movie", "27205")).toBe(entry);
  });
});
