// TMDB (#7, TMDB): the details and the search, each a request and a mapper from its untrusted body.
// The details fixtures were recorded from TMDB on 2026-12-21 (Inception, 27205; Breaking Bad,
// 1396), with `append_to_response`, and trimmed to 12 cast and a few crew of each kind. The search
// fixtures were recorded the same day ("inception", trimmed to five results; "breaking bad", all
// five). `fetch` is stubbed, so no request leaves the test.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ProviderError,
  ProviderNotFound,
  ProviderRecordUnusable,
  ProviderUnavailable,
} from "@/lib/metadata/http";
import { cacheDetails } from "@/lib/metadata/details-cache";
import { mapTmdbDetails, mapTmdbSearch, tmdbDetails, tmdbSearch } from "@/lib/metadata/tmdb";
import type { ExternalIdSource } from "@/lib/metadata/types";

import movieFixture from "./fixtures/tmdb/movie-27205.json";
import searchMovieFixture from "./fixtures/tmdb/search-movie-inception.json";
import searchTvFixture from "./fixtures/tmdb/search-tv-breaking-bad.json";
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

/** A search result as TMDB gives a film's, for the mapper's rules. */
const found = (id: unknown, title: unknown, releaseDate: unknown = "2001-05-04") => ({
  id,
  title,
  release_date: releaseDate,
});

/** What a film result maps to, for the rows whose titles and years are the defaults. */
const film = (externalId: string, title: string, year: number | null = 2001) => ({
  source: "tmdb_movie",
  externalId,
  type: "film",
  title,
  year,
});

describe("mapTmdbSearch", () => {
  it.each([
    {
      label: "a film's results: the id as text, the title, and the year",
      source: "tmdb_movie" as const,
      body: searchMovieFixture,
      expected: [
        film("27205", "Inception", 2010),
        film("64956", "Inception: The Cobol Job", 2010),
        film("1359046", "Inception", 1980),
        film("250845", "WWA The Inception", 2001),
        film("613092", "The Crack: Inception", 2019),
      ],
    },
    {
      label: "a series's results, by its name and first air date",
      source: "tmdb_tv" as const,
      body: searchTvFixture,
      expected: [
        ["1396", "Breaking Bad", 2008],
        ["232533", "Breaking Bad Fortune Teller", 2016],
        ["337563", "Breaking Bad: Original Minisodes", 2009],
        ["326283", "Breaking the Deal with My Hockey Bad Boy", 2025],
        ["302540", "The Bad Guys: The Series", 2025],
      ].map(([externalId, title, year]) => ({
        source: "tmdb_tv",
        externalId,
        type: "tv",
        title,
        year,
      })),
    },
    {
      label: "only titles Synapse can store, trimmed with trim()",
      source: "tmdb_movie" as const,
      body: {
        results: [
          found(1, ""),
          found(2, "   "),
          found(3, "🎬".repeat(501)),
          found(4, null),
          found(5, ` ${"🎬".repeat(500)} `),
        ],
      },
      expected: [film("5", "🎬".repeat(500))],
    },
    {
      label: "no year for one out of range, 0, blank, or missing",
      source: "tmdb_movie" as const,
      body: {
        results: [
          found(1, "A", "2101-01-01"),
          found(2, "B", "0000-01-01"),
          found(3, "C", ""),
          { id: 4, title: "D" },
        ],
      },
      expected: [
        film("1", "A", null),
        film("2", "B", null),
        film("3", "C", null),
        film("4", "D", null),
      ],
    },
    {
      label: "the first 10 usable results, past unusable ids and a repeat",
      source: "tmdb_movie" as const,
      body: {
        results: [
          found("7", "A string id"),
          found(0, "Zero"),
          found(1.5, "A fraction"),
          found(12345678901, "Eleven digits"),
          "not an object",
          found(1, "One"),
          found(1, "One again"),
          ...Array.from({ length: 10 }, (_, index) => found(index + 2, `Film ${index + 2}`)),
        ],
      },
      expected: [
        film("1", "One"),
        ...Array.from({ length: 9 }, (_, index) => film(String(index + 2), `Film ${index + 2}`)),
      ],
    },
  ])("maps $label", ({ source, body, expected }) => {
    expect(mapTmdbSearch(source, body)).toEqual(expected);
  });

  it.each([
    { label: "a null body", body: null },
    { label: "an array", body: [] },
    { label: "no results", body: {} },
    { label: "results that aren't an array", body: { results: {} } },
  ])("refuses $label with ProviderError", ({ body }) => {
    expect(() => mapTmdbSearch("tmdb_movie", body)).toThrow(ProviderError);
  });
});

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>;

/** Answers each request by its path, and anything else with a 404. */
function serve(routes: Record<string, Handler>) {
  fetchMock.mockImplementation(async (input, init) => {
    const handler = routes[new URL(String(input)).pathname];
    return handler ? handler(init) : new Response("{}", { status: 404 });
  });
}

/** A request that never answers, until its signal aborts. */
const held: Handler = (init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
  });

/** A film's details with these directors. */
const directed =
  (...names: string[]): Handler =>
  () =>
    Response.json({
      title: "A film",
      credits: { crew: names.map((name, index) => ({ id: 900 + index, name, job: "Director" })) },
    });

/** The paths each request was sent to, in order. */
const sentPaths = () => fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname);

const subtitles = (results: { externalId: string; subtitle: string | null }[]) =>
  Object.fromEntries(results.map(({ externalId, subtitle }) => [externalId, subtitle]));

describe("tmdbSearch", () => {
  it("searches with the query and the token, and gives each result its directors or creator", async () => {
    serve({
      "/3/search/movie": () => Response.json(searchMovieFixture),
      "/3/movie/27205": () => Response.json(movieFixture),
      "/3/movie/64956": directed("First", "Second", "Third"),
      "/3/movie/1359046": directed(),
      "/3/movie/250845": directed(" One "),
      "/3/movie/613092": directed(),
      "/3/search/tv": () => Response.json(searchTvFixture),
      "/3/tv/1396": () => Response.json(tvFixture),
    });

    const films = await tmdbSearch("tmdb_movie", "inception & co", new AbortController().signal);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.themoviedb.org/3/search/movie?query=inception+%26+co");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-token");
    expect(films[0]).toEqual({
      ...film("27205", "Inception", 2010),
      subtitle: "Christopher Nolan",
    });
    expect(subtitles(films)).toEqual({
      "27205": "Christopher Nolan",
      "64956": "First, Second",
      "1359046": null,
      "250845": "One",
      "613092": null,
    });

    const series = await tmdbSearch("tmdb_tv", "breaking bad", new AbortController().signal);
    expect(subtitles(series)).toMatchObject({ "1396": "Vince Gilligan", "232533": null });
  });

  it("leaves a subtitle still waiting at 5 seconds null, and answers then", async () => {
    vi.useFakeTimers();
    let waiting: AbortSignal | undefined;
    serve({
      "/3/search/movie": () => Response.json(searchMovieFixture),
      "/3/movie/27205": (init) => {
        waiting = init?.signal ?? undefined;
        return held(init);
      },
      "/3/movie/64956": directed("Kept"),
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let settled = false;
    const outcome = tmdbSearch("tmdb_movie", "inception", new AbortController().signal).finally(
      () => (settled = true),
    );

    await vi.advanceTimersByTimeAsync(4_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const results = await outcome;
    expect(waiting?.aborted).toBe(true);
    expect(subtitles(results)).toMatchObject({ "27205": null, "64956": "Kept" });
    expect(results).toHaveLength(5);
    // The deadline is expected, so it isn't logged. The other three are 404s from `serve`.
    expect(log.mock.calls.map(([line]) => line).filter((line) => /27205/.test(line))).toEqual([]);
    log.mockRestore();
  });

  it("leaves only a failed details request's subtitle null, and logs why", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    serve({
      "/3/search/movie": () => Response.json(searchMovieFixture),
      "/3/movie/27205": () => new Response("{}", { status: 404 }),
      "/3/movie/64956": () => new Response("{}", { status: 503 }),
      "/3/movie/1359046": () => Response.json({ title: " " }),
      "/3/movie/250845": directed("Kept"),
    });

    const results = await tmdbSearch("tmdb_movie", "inception", new AbortController().signal);

    expect(subtitles(results)).toMatchObject({
      "27205": null,
      "64956": null,
      "1359046": null,
      "250845": "Kept",
    });
    expect(log.mock.calls.map(([line]) => line)).toEqual(
      expect.arrayContaining([
        "TMDB search: no subtitle for tmdb_movie/27205: TMDB answered 404 for /3/movie/27205",
        "TMDB search: no subtitle for tmdb_movie/64956: TMDB answered 503 for /3/movie/64956",
        expect.stringMatching(/^TMDB search: no subtitle for tmdb_movie\/1359046: .*no title/),
      ]),
    );
    expect(log.mock.calls.join("\n")).not.toContain("inception");
    log.mockRestore();
  });

  it("rejects with ProviderUnavailable when the search takes over 5 seconds", async () => {
    vi.useFakeTimers();
    serve({ "/3/search/movie": held });
    const outcome = tmdbSearch("tmdb_movie", "inception", new AbortController().signal).catch(
      (error: unknown) => error,
    );

    await vi.advanceTimersByTimeAsync(5_000);

    expect(await outcome).toBeInstanceOf(ProviderUnavailable);
    expect(sentPaths()).toEqual(["/3/search/movie"]);
  });

  it("rejects with the caller's abort during the search, sending no details request", async () => {
    vi.useFakeTimers();
    serve({ "/3/search/movie": held });
    const cancel = new AbortController();
    const outcome = tmdbSearch("tmdb_movie", "inception", cancel.signal).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(10);

    cancel.abort();

    expect(await outcome).toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sentPaths()).toEqual(["/3/search/movie"]);
  });

  it("rejects with the caller's abort during the subtitles, sending no more of them", async () => {
    vi.useFakeTimers();
    serve({
      "/3/search/movie": () => Response.json(searchMovieFixture),
      "/3/movie/27205": held,
    });
    const cancel = new AbortController();
    const outcome = tmdbSearch("tmdb_movie", "inception", cancel.signal).catch(
      (error: unknown) => error,
    );
    // The search takes the first slot, and the first details request the next, 50 ms later.
    await vi.advanceTimersByTimeAsync(60);
    expect(sentPaths()).toEqual(["/3/search/movie", "/3/movie/27205"]);

    cancel.abort();

    expect(await outcome).toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sentPaths()).toHaveLength(2);
  });

  it("takes a subtitle from the details cache without a request", async () => {
    cacheDetails(mapMovie());
    serve({ "/3/search/movie": () => Response.json(searchMovieFixture) });

    const results = await tmdbSearch("tmdb_movie", "inception", new AbortController().signal);

    expect(subtitles(results)).toMatchObject({ "27205": "Christopher Nolan" });
    expect(sentPaths()).not.toContain("/3/movie/27205");
  });

  it("refuses without a token, sending nothing", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");

    const error = await tmdbSearch("tmdb_movie", "inception", new AbortController().signal).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ProviderError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
