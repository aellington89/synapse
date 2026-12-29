// The search route (#7) against synapse_test, with the registry mocked so TMDB is never called:
// a result already in Synapse (AC3), the titles added by hand that match one (AC5), the exact
// keys it answers with (AC8), and its errors. The route queries through its own pool, so these
// rows are committed: every title ends with this file's RUN, and `afterAll` deletes them.

import { randomUUID } from "node:crypto";

import { like } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/metadata/search/route";
import { externalIds, nodes } from "@/drizzle/schema";
import { db } from "@/lib/db";
import type { NodeType } from "@/lib/graph/node-types";
import { ProviderError, ProviderUnavailable } from "@/lib/metadata/http";
import { getProvider } from "@/lib/metadata/registry";
import type { MetadataProvider, ProviderResult, SearchResult } from "@/lib/metadata/types";
import { createNode } from "@/lib/nodes/nodes";

vi.mock("@/lib/metadata/registry", () => ({ getProvider: vi.fn() }));

const RUN = randomUUID().slice(0, 8);
const configured = vi.fn<MetadataProvider["configured"]>();
const search = vi.fn<MetadataProvider["search"]>();
const log = vi.spyOn(console, "error");

beforeEach(() => {
  vi.resetAllMocks();
  log.mockImplementation(() => {});
  configured.mockReturnValue(true);
  vi.mocked(getProvider).mockReturnValue({
    name: "TMDB",
    sources: ["tmdb_movie", "tmdb_tv"],
    configured,
    search,
    details: vi.fn(),
  });
});

afterAll(async () => {
  await db.delete(nodes).where(like(nodes.title, `% ${RUN}`));
});

/** A film the provider finds. Its title gets RUN, as every node's does. */
function result(name: string, year: number | null, externalId = `it-${RUN}`): ProviderResult {
  const title = `${name} ${RUN}`;
  return { source: "tmdb_movie", externalId, type: "film", title, year, subtitle: null };
}

/** Adds a node by hand, and gives its id. */
async function byHand(name: string, year: number | null, type: NodeType = "film") {
  return (await createNode(db, { type, title: `${name} ${RUN}`, year })).id;
}

function get(params: Record<string, string>, signal?: AbortSignal) {
  const url = `http://localhost/api/metadata/search?${new URLSearchParams(params)}`;
  return GET(new Request(url, { signal }));
}

/** The results the route answers with when the provider finds `found`. */
async function resultsFor(...found: ProviderResult[]): Promise<SearchResult[]> {
  search.mockResolvedValue(found);
  const response = await get({ source: "tmdb_movie", q: "anything" });
  expect(response.status).toBe(200);
  return (await response.json()).results;
}

const matchIds = (found: SearchResult) => found.byHandMatches.map((match) => match.id);

describe("GET /api/metadata/search", () => {
  it("answers with exactly the keys in Phase 1 §3.3 (AC8)", async () => {
    const id = await byHand("Paprika", 2006);
    const found = { ...result("PAPRIKA", 2006), subtitle: "Satoshi Kon" };
    search.mockResolvedValue([{ ...found, posterPath: "/x.jpg" } as ProviderResult]);

    const response = await get({ source: "tmdb_movie", q: "paprika" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [
        {
          source: "tmdb_movie",
          externalId: `it-${RUN}`,
          type: "film",
          title: `PAPRIKA ${RUN}`,
          year: 2006,
          subtitle: "Satoshi Kon",
          existingNodeId: null,
          byHandMatches: [{ id, title: `Paprika ${RUN}`, year: 2006 }],
        },
      ],
    });
  });

  it("marks a result already in Synapse, and lists no by-hand match for it (AC3, AC5)", async () => {
    const stored = await byHand("Alien", 1979);
    await db
      .insert(externalIds)
      .values({ nodeId: stored, source: "tmdb_movie", externalId: `it-${RUN}-alien` });
    const typed = await byHand("Alien", 1979);

    const [linked, other] = await resultsFor(
      result("Alien", 1979, `it-${RUN}-alien`),
      result("Alien", 1979, `it-${RUN}-other`),
    );

    expect(linked).toMatchObject({ existingNodeId: stored, byHandMatches: [] });
    // The node with an external id isn't a by-hand match for another result either.
    expect(other.existingNodeId).toBeNull();
    expect(matchIds(other)).toEqual([typed]);
  });

  it.each([
    [2006, 2006, true],
    [2006, 2005, true],
    [2006, 2007, true],
    [2006, null, true],
    [null, 2006, true],
    [2006, 2004, false],
    [2006, 2008, false],
    // 1 CE follows 1 BCE, since there's no year 0.
    [1, -1, true],
    [1, -2, false],
  ])("for a result from %s and a title from %s, matches: %s (AC5)", async (found, typed, match) => {
    const name = `Years ${found} ${typed}`;
    const id = await byHand(name, typed);

    const [first] = await resultsFor(result(name, found));

    expect(matchIds(first)).toEqual(match ? [id] : []);
  });

  it("doesn't match a title of another type (AC5)", async () => {
    await byHand("Solaris", 1972, "book");

    expect((await resultsFor(result("Solaris", 1972)))[0].byHandMatches).toEqual([]);
  });

  it("lists three matches at most, by year then age (AC5)", async () => {
    const last = await byHand("Dune", 2022);
    const second = await byHand("Dune", 2021);
    const third = await byHand("Dune", 2021);
    const first = await byHand("Dune", 2020);

    const ids = matchIds((await resultsFor(result("Dune", 2021)))[0]);

    expect(ids).toEqual([first, second, third]);
    expect(ids).not.toContain(last);
  });

  it("applies each result's own year before the limit of three (AC5)", async () => {
    // Two results share a title. The three from 1984 sort first, so a limit applied before the
    // year rule would leave 2021's result with none.
    const old = [];
    for (let n = 0; n < 3; n += 1) old.push(await byHand("Remake", 1984));
    const recent = await byHand("Remake", 2021);

    const [first, second] = await resultsFor(
      result("Remake", 1984, `it-${RUN}-1`),
      result("Remake", 2021, `it-${RUN}-2`),
    );

    expect(matchIds(first)).toEqual(old);
    expect(matchIds(second)).toEqual([recent]);
  });

  it("answers an empty list when nothing is found", async () => {
    expect(await resultsFor()).toEqual([]);
  });

  it.each([
    ["no source", { q: "alien" }],
    ["a source it doesn't search", { source: "tmdb_person", q: "alien" }],
    ["a one-character query", { source: "tmdb_movie", q: " a " }],
  ])("answers 400 for %s, and searches nothing", async (_, params) => {
    const response = await get(params as Record<string, string>);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid" });
    expect(search).not.toHaveBeenCalled();
  });

  it("answers 503 when the provider isn't configured, and searches nothing (AC6)", async () => {
    configured.mockReturnValue(false);

    const response = await get({ source: "tmdb_tv", q: "severance" });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "not_configured" });
    expect(search).not.toHaveBeenCalled();
  });

  // A provider's error is logged by its own message, not by its cause's, which says less.
  it.each([
    [
      502,
      "unavailable",
      new ProviderUnavailable("TMDB", null, "TMDB is unreachable for /3/search/movie: ENOTFOUND"),
    ],
    [500, "failed", new ProviderError("TMDB", 200, "TMDB answered /3/search/movie with no JSON")],
  ])("answers %i %s, and logs the provider's message (AC6)", async (status, error, thrown) => {
    thrown.cause = new TypeError("fetch failed");
    search.mockRejectedValue(thrown);

    const response = await get({ source: "tmdb_movie", q: "alien" });

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
    expect(log.mock.calls).toEqual([[`GET /api/metadata/search: ${thrown.message}`]]);
  });

  it("answers 500 when a query fails, and logs pg's reason", async () => {
    search.mockResolvedValue([result("Alien", 1979)]);
    const select = vi.spyOn(db, "select").mockImplementationOnce(() => {
      throw new Error("Failed query: select …", { cause: new Error("connect ECONNREFUSED") });
    });

    const response = await get({ source: "tmdb_movie", q: "alien" }).finally(() =>
      select.mockRestore(),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "failed" });
    expect(log.mock.calls).toEqual([["GET /api/metadata/search: connect ECONNREFUSED"]]);
  });

  it("cancels the provider's search with the request, and logs nothing (AC10)", async () => {
    // Next aborts with an error of its own, not an AbortError.
    const canceled = new Error("ResponseAborted");
    search.mockImplementation(
      (_source, _query, signal) =>
        new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
    );
    const controller = new AbortController();
    const pending = get({ source: "tmdb_movie", q: "  alien " }, controller.signal);
    expect(search).toHaveBeenCalledWith("tmdb_movie", "alien", expect.any(AbortSignal));

    controller.abort(canceled);

    expect((await pending).status).toBe(499);
    expect(log).not.toHaveBeenCalled();
  });
});
