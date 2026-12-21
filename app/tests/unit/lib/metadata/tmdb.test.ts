// TMDB's details (#7, TMDB): the request, and the mapper from its untrusted body to what the add
// path stores. The fixtures were recorded from TMDB on 2026-12-21 (Inception, 27205; Breaking
// Bad, 1396), with `append_to_response`, and trimmed to 12 cast and a few crew of each kind.
// `fetch` is stubbed, so no request leaves the test.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ProviderError,
  ProviderNotFound,
  ProviderRecordUnusable,
  ProviderUnavailable,
} from "@/lib/metadata/http";
import { mapTmdbDetails, tmdbDetails } from "@/lib/metadata/tmdb";
import type { ExternalIdSource } from "@/lib/metadata/types";

import movieFixture from "./fixtures/tmdb/movie-27205.json";
import tvFixture from "./fixtures/tmdb/tv-1396.json";

const IMAGE_URL = "https://image.tmdb.org/t/p";
const FETCHED_AT = "2026-12-21T10:00:00.000Z";
const STATE_KEYS = ["__synapseMetadataThrottles", "__synapseMetadataDetailsCache"];

const fetchMock = vi.fn<typeof fetch>();

function movie(): Record<string, unknown> {
  return structuredClone(movieFixture) as Record<string, unknown>;
}

function mapMovie(body: unknown = movie()) {
  return mapTmdbDetails("tmdb_movie", "27205", body, {
    imageUrl: IMAGE_URL,
    fetchedAt: FETCHED_AT,
  });
}

function mapTv(body: unknown = structuredClone(tvFixture)) {
  return mapTmdbDetails("tmdb_tv", "1396", body, { imageUrl: IMAGE_URL, fetchedAt: FETCHED_AT });
}

const actor = (externalId: string, name: string) => ({
  source: "tmdb_person",
  externalId,
  name,
  roles: ["actor"],
});

beforeEach(() => {
  for (const key of STATE_KEYS) delete (globalThis as Record<string, unknown>)[key];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubEnv("TMDB_API_URL", "");
  vi.stubEnv("TMDB_IMAGE_URL", "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("mapTmdbDetails", () => {
  it("maps a film's fields, its cover URL, and its genres", () => {
    expect(mapMovie()).toMatchObject({
      source: "tmdb_movie",
      externalId: "27205",
      type: "film",
      title: "Inception",
      year: 2010,
      coverUrl: `${IMAGE_URL}/w342/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg`,
      metadata: {
        source: "tmdb_movie",
        fetchedAt: FETCHED_AT,
        genres: ["Action", "Science Fiction", "Crime"],
      },
    });
  });

  it("keeps a film's crew by job, one credit a person, and the first 10 cast by order", () => {
    const person = (externalId: string, name: string, roles: string[]) => ({
      source: "tmdb_person",
      externalId,
      name,
      roles,
    });
    expect(mapMovie().metadata.credits).toEqual([
      person("525", "Christopher Nolan", ["director", "writer", "producer"]),
      person("556", "Emma Thomas", ["producer"]),
      person("559", "Wally Pfister", ["cinematographer"]),
      person("947", "Hans Zimmer", ["composer"]),
      person("2027976", "Kanjiro Sakura", ["producer"]),
      person("2157775", "Yoshikuni Taki", ["producer"]),
      actor("6193", "Leonardo DiCaprio"),
      actor("24045", "Joseph Gordon-Levitt"),
      actor("3899", "Ken Watanabe"),
      actor("2524", "Tom Hardy"),
      actor("27578", "Elliot Page"),
      actor("95697", "Dileep Rao"),
      actor("2037", "Cillian Murphy"),
      actor("13022", "Tom Berenger"),
      actor("8293", "Marion Cotillard"),
      actor("4935", "Pete Postlethwaite"),
    ]);
  });

  it("takes the first 10 cast by order, not by their place in the list", () => {
    const body = movie();
    const credits = body.credits as { cast: { order: number }[] };
    credits.cast.reverse();
    const names = mapMovie(body).metadata.credits.map((credit) => credit.name);
    expect(names).toContain("Pete Postlethwaite");
    expect(names).not.toContain("Michael Caine");
  });

  it("takes the first 10 people in the cast, past a doubled or unusable entry", () => {
    const body = movie();
    const credits = body.credits as { cast: Record<string, unknown>[] };
    credits.cast.unshift(
      { ...credits.cast[0], character: "A second part" },
      { id: "not a number", name: "Unusable", order: 0 },
    );
    const actors = mapMovie(body).metadata.credits.filter((credit) =>
      credit.roles.includes("actor"),
    );
    expect(actors).toHaveLength(10);
    expect(actors.map((credit) => credit.name)).toContain("Pete Postlethwaite");
    expect(actors.map((credit) => credit.name)).not.toContain("Michael Caine");
  });

  it("keeps the Writing department's screen credits as writer, and none of its source credits", () => {
    const body = movie();
    const credits = body.credits as { crew: Record<string, unknown>[] };
    credits.crew = ["Screenplay", "Story", "Teleplay", "Novel", "Characters", "Original Story"].map(
      (job, index) => ({ id: 100 + index, name: job, department: "Writing", job }),
    );
    expect(
      mapMovie(body).metadata.credits.filter((credit) => credit.roles.includes("writer")),
    ).toEqual(
      ["Screenplay", "Story", "Teleplay"].map((name, index) => ({
        source: "tmdb_person",
        externalId: String(100 + index),
        name,
        roles: ["writer"],
      })),
    );
  });

  it("maps a series's fields, its creator, its composer, and the first 10 cast by order", () => {
    const details = mapTv();
    expect(details).toMatchObject({
      source: "tmdb_tv",
      externalId: "1396",
      type: "tv",
      title: "Breaking Bad",
      year: 2008,
      coverUrl: `${IMAGE_URL}/w342/anFx9aTOOYqgS3v7x3R84Kz67ly.jpg`,
      metadata: { source: "tmdb_tv", genres: ["Drama", "Crime"] },
    });
    expect(details.metadata.credits.map(({ name, roles }) => [name, roles])).toEqual([
      ["Vince Gilligan", ["creator"]],
      ["Dave Porter", ["composer"]],
      ...[
        "Bryan Cranston",
        "Aaron Paul",
        "Anna Gunn",
        "RJ Mitte",
        "Dean Norris",
        "Betsy Brandt",
        "Giancarlo Esposito",
        "Bob Odenkirk",
        "Steven Michael Quezada",
        "Jonathan Banks",
      ].map((name) => [name, ["actor"]]),
    ]);
  });

  it("trims the title with trim(), no-break spaces included", () => {
    expect(mapMovie({ ...movie(), title: "\u00a0 Inception \u00a0" }).title).toBe("Inception");
  });

  it.each([
    { label: "a blank title", body: { ...movie(), title: "" } },
    { label: "a whitespace-only title", body: { ...movie(), title: " \u00a0 " } },
    { label: "no title", body: { ...movie(), title: undefined } },
    { label: "a title of 501 code points", body: { ...movie(), title: "🎬".repeat(501) } },
    { label: "a body that isn't an object", body: [movie()] },
    { label: "a null body", body: null },
  ])("refuses $label with ProviderRecordUnusable", ({ body }) => {
    expect(() => mapMovie(body)).toThrow(ProviderRecordUnusable);
  });

  it.each([
    { label: "no poster", posterPath: undefined },
    { label: "a null poster", posterPath: null },
    { label: "a poster path that climbs", posterPath: "/../secret.jpg" },
    { label: "a full URL", posterPath: "https://example.com/x.jpg" },
    { label: "a path without its slash", posterPath: "x.jpg" },
  ])("gives no cover URL for $label", ({ posterPath }) => {
    expect(mapMovie({ ...movie(), poster_path: posterPath }).coverUrl).toBeNull();
  });

  it("stores an out-of-range or missing year as none", () => {
    expect(mapMovie({ ...movie(), release_date: "2101-01-01" }).year).toBeNull();
    expect(mapMovie({ ...movie(), release_date: "" }).year).toBeNull();
  });

  it("leaves out a credit with no usable id or name, and reads missing credits as none", () => {
    const body = movie();
    body.credits = {
      cast: [
        { id: "6193", name: "A string id", order: 0 },
        { id: 1.5, name: "A fractional id", order: 1 },
        { name: "No id", order: 2 },
        { id: 7, name: "  ", order: 3 },
        { id: 8, name: " Kept ", order: 4 },
        { id: 10, name: "A NUL\u0000", order: 5 },
        { id: 11, name: "A lone surrogate\ud800", order: 6 },
        "not an object",
      ],
      crew: [{ id: 9, name: "No job" }, null],
    };
    expect(mapMovie(body).metadata.credits).toEqual([
      actor("8", "Kept"),
      actor("11", "A lone surrogate\ufffd"),
    ]);
    expect(mapMovie({ ...movie(), credits: undefined }).metadata.credits).toEqual([]);
    expect(
      mapMovie({ ...movie(), genres: [{ name: " " }, { name: "Drama" }, "x"] }).metadata.genres,
    ).toEqual(["Drama"]);
  });
});

describe("tmdbDetails", () => {
  it.each([
    {
      source: "tmdb_movie" as ExternalIdSource,
      id: "27205",
      body: movieFixture,
      url: "https://api.themoviedb.org/3/movie/27205?append_to_response=credits",
    },
    {
      source: "tmdb_tv" as ExternalIdSource,
      id: "1396",
      body: tvFixture,
      url: "https://api.themoviedb.org/3/tv/1396?append_to_response=aggregate_credits",
    },
  ])(
    "requests $source's details with its credits and the token",
    async ({ source, id, body, url }) => {
      vi.stubEnv("TMDB_API_URL", "https://api.themoviedb.org/");
      fetchMock.mockResolvedValue(Response.json(body));
      const details = await tmdbDetails(source, id, {});
      expect(details).toMatchObject({ source, externalId: id });
      const [sent, init] = fetchMock.mock.calls[0];
      expect(sent).toBe(url);
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-token");
    },
  );

  it("gives up after 10 seconds with ProviderUnavailable", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), {
            once: true,
          });
        }),
    );
    const outcome = tmdbDetails("tmdb_movie", "27205", {}).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toBeInstanceOf(ProviderUnavailable);
  });

  it("uses TMDB_IMAGE_URL for the cover URL", async () => {
    vi.stubEnv("TMDB_IMAGE_URL", "http://127.0.0.1:4010/images/");
    fetchMock.mockResolvedValue(Response.json(movieFixture));
    const details = await tmdbDetails("tmdb_movie", "27205", {});
    expect(details.coverUrl).toBe(
      "http://127.0.0.1:4010/images/w342/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg",
    );
  });

  it("refuses without a token, sending nothing", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", " ");
    const error = await tmdbDetails("tmdb_movie", "27205", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ status: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a source that isn't TMDB's title, sending nothing", async () => {
    await expect(tmdbDetails("tmdb_person", "525", {})).rejects.toThrow(/tmdb_person/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["..", ".", "0", "027205", " 27205", "27205/credits", "12345678901"])(
    "refuses the id %j, sending nothing",
    async (id) => {
      await expect(tmdbDetails("tmdb_movie", id, {})).rejects.toThrow(/Not a TMDB id/);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("passes ProviderNotFound through, and caches nothing for it", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 404 }));
    await expect(tmdbDetails("tmdb_movie", "27205", {})).rejects.toBeInstanceOf(ProviderNotFound);
    fetchMock.mockResolvedValueOnce(Response.json(movieFixture));
    await expect(tmdbDetails("tmdb_movie", "27205", {})).resolves.toMatchObject({
      title: "Inception",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("serves a second call from the cache, and fetches again with fresh, replacing it", async () => {
    fetchMock.mockImplementation(async () => Response.json(movieFixture));
    const first = await tmdbDetails("tmdb_movie", "27205", {});
    expect(await tmdbDetails("tmdb_movie", "27205", {})).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const fresh = await tmdbDetails("tmdb_movie", "27205", { fresh: true });
    expect(fresh).not.toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await tmdbDetails("tmdb_movie", "27205", {})).toBe(fresh);
  });
});
