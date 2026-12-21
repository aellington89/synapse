// The registry (#7, Interfaces): the one place a route or action finds a provider, so their tests
// can mock it.

import { afterEach, describe, expect, it, vi } from "vitest";

import { getProvider } from "@/lib/metadata/registry";
import { tmdbProvider } from "@/lib/metadata/tmdb";
import type { ExternalIdSource } from "@/lib/metadata/types";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getProvider", () => {
  it.each([
    ["tmdb_movie", tmdbProvider],
    ["tmdb_tv", tmdbProvider],
    ["tmdb_person", null],
    ["openlibrary_work", null],
  ] as [ExternalIdSource, unknown][])("gives %s its provider, or none", (source, provider) => {
    expect(getProvider(source)).toBe(provider);
  });

  it("says TMDB is configured only when TMDB_READ_TOKEN is set", () => {
    const tmdb = getProvider("tmdb_movie")!;
    expect(tmdb).toMatchObject({ name: "TMDB", sources: ["tmdb_movie", "tmdb_tv"] });

    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    expect(tmdb.configured()).toBe(true);
    vi.stubEnv("TMDB_READ_TOKEN", " ");
    expect(tmdb.configured()).toBe(false);
  });
});
