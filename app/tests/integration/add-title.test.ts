// The add path (#7, AC7) against synapse_test, with a fake provider passed in, so TMDB is never
// called. It opens a transaction, which on a rolled-back test's `pg` Client would commit that
// test's own, so these cases run on `db` and their rows are committed: every title ends with this
// file's RUN, and `afterAll` deletes them.

import { randomUUID } from "node:crypto";

import { eq, like } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { externalIds, nodes } from "@/drizzle/schema";
import { db } from "@/lib/db";
import { addTitleFromProvider } from "@/lib/metadata/add-title";
import { ProviderNotFound } from "@/lib/metadata/http";
import type { ExternalIdSource, MetadataProvider, TitleDetails } from "@/lib/metadata/types";
import { insertExternalId } from "@/lib/nodes/external-ids";
import { createNode, getNode } from "@/lib/nodes/nodes";

const RUN = randomUUID().slice(0, 8);
const details = vi.fn<MetadataProvider["details"]>();
const provider: MetadataProvider = {
  name: "TMDB",
  sources: ["tmdb_movie", "tmdb_tv"],
  configured: () => true,
  search: vi.fn(),
  details,
};
const deps = {
  getProvider: (source: ExternalIdSource) => (provider.sources.includes(source) ? provider : null),
};

beforeEach(() => {
  vi.resetAllMocks();
});

afterAll(async () => {
  await db.delete(nodes).where(like(nodes.title, `% ${RUN}`));
});

/** A title's id at the provider, with RUN, so it can't collide with a dev row's. */
const film = (name: string) => ({
  source: "tmdb_movie" as const,
  externalId: `it-${RUN}-${name}`,
});

/** What the provider answers for `title`. Its title gets RUN, as every node's does. */
function record(
  title: { source: "tmdb_movie" | "tmdb_tv"; externalId: string },
  name: string,
): TitleDetails {
  return {
    ...title,
    type: title.source === "tmdb_movie" ? "film" : "tv",
    title: `${name} ${RUN}`,
    year: 1995,
    coverUrl: null,
    metadata: {
      source: title.source,
      fetchedAt: "2026-12-22T00:00:00.000Z",
      credits: [
        { source: "tmdb_person", externalId: "1", name: "A Director", roles: ["director"] },
      ],
      genres: ["Animation"],
    },
  };
}

const nodesTitled = (name: string) =>
  db
    .select()
    .from(nodes)
    .where(eq(nodes.title, `${name} ${RUN}`));

/** Adds another node that holds `title`'s id, as a second add would have, and gives its node id. */
async function takeId(title: { source: ExternalIdSource; externalId: string }, name: string) {
  const { id } = await createNode(db, { type: "film", title: `${name} ${RUN}`, year: null });
  await insertExternalId(db, id, title.source, title.externalId);
  return id;
}

describe("addTitleFromProvider", () => {
  it("saves the node, its title trimmed, and its external id (AC4, AC7)", async () => {
    const title = film("ghost");
    const answer = record(title, "Ghost in the Shell");
    details.mockResolvedValue({ ...answer, title: `\u00A0 ${answer.title}\u00A0` });

    const added = await addTitleFromProvider(db, title, deps);

    expect(added).toEqual({ nodeId: expect.any(String), created: true });
    expect(details.mock.calls).toEqual([[title.source, title.externalId, {}]]);
    expect(await nodesTitled("Ghost in the Shell")).toMatchObject([
      { id: added.nodeId, type: "film", year: 1995, metadata: answer.metadata },
    ]);
    expect(await db.select().from(externalIds).where(eq(externalIds.nodeId, added.nodeId))).toEqual(
      [{ nodeId: added.nodeId, ...title }],
    );
  });

  it("adds a film and a series that share an id (AC4)", async () => {
    const movie = film("shared");
    const series = { ...movie, source: "tmdb_tv" as const };
    details.mockResolvedValueOnce(record(movie, "Shared Film"));
    details.mockResolvedValueOnce(record(series, "Shared Series"));

    const first = await addTitleFromProvider(db, movie, deps);
    const second = await addTitleFromProvider(db, series, deps);

    expect([first.created, second.created]).toEqual([true, true]);
    expect(await getNode(db, second.nodeId)).toMatchObject({ type: "tv" });
  });

  it("returns the node that already has the id, fetching nothing (AC7)", async () => {
    const title = film("stored");
    const stored = await takeId(title, "Stored");

    const added = await addTitleFromProvider(db, title, deps);

    expect(added).toEqual({ nodeId: stored, created: false });
    expect(details).not.toHaveBeenCalled();
  });

  it("rolls its node back when the id is taken before its insert (AC7)", async () => {
    const title = film("raced");
    let winner = "";
    details.mockImplementation(async () => {
      winner = await takeId(title, "Winner");
      return record(title, "Loser");
    });

    const added = await addTitleFromProvider(db, title, deps);

    expect(added).toEqual({ nodeId: winner, created: false });
    expect(await nodesTitled("Loser")).toEqual([]);
  });

  it("creates one node for two adds of an id at once (AC7)", async () => {
    const title = film("twice");
    // Neither add gets its details until both have looked the id up and found nothing.
    const bothAsked = Promise.withResolvers<void>();
    details.mockImplementation(async () => {
      if (details.mock.calls.length === 2) bothAsked.resolve();
      await bothAsked.promise;
      return record(title, "Twice");
    });

    const added = await Promise.all([
      addTitleFromProvider(db, title, deps),
      addTitleFromProvider(db, title, deps),
    ]);

    const [node, ...others] = await nodesTitled("Twice");
    expect(others).toEqual([]);
    expect(added.map((one) => one.nodeId)).toEqual([node.id, node.id]);
    expect(added.map((one) => one.created).toSorted()).toEqual([false, true]);
  });

  it("rolls back only its own work inside a caller's transaction (AC7)", async () => {
    const title = film("nested");
    let winner = "";
    details.mockImplementation(async () => {
      winner = await takeId(title, "Nested Winner");
      return record(title, "Nested Loser");
    });

    const added = await db.transaction(async (tx) => {
      await createNode(tx, { type: "film", title: `Caller's Own ${RUN}`, year: null });
      return addTitleFromProvider(tx, title, deps);
    });

    expect(added).toEqual({ nodeId: winner, created: false });
    expect(await nodesTitled("Nested Loser")).toEqual([]);
    expect(await nodesTitled("Caller's Own")).toHaveLength(1);
  });

  it("saves no node when its external id can't be saved (AC7)", async () => {
    // A blank id: external_ids_external_id_not_blank refuses it, after the node's insert.
    const title = { source: "tmdb_movie" as const, externalId: " " };
    details.mockResolvedValue(record(title, "Half Saved"));

    await expect(addTitleFromProvider(db, title, deps)).rejects.toMatchObject({
      cause: { code: "23514", constraint: "external_ids_external_id_not_blank" },
    });

    expect(await nodesTitled("Half Saved")).toEqual([]);
  });

  it("passes on the provider's failure, saving nothing (AC7)", async () => {
    const title = film("gone");
    const notFound = new ProviderNotFound("TMDB", 404, "TMDB answered 404 for /3/movie/1");
    details.mockRejectedValue(notFound);

    await expect(addTitleFromProvider(db, title, deps)).rejects.toBe(notFound);

    expect(
      await db.select().from(externalIds).where(eq(externalIds.externalId, title.externalId)),
    ).toEqual([]);
  });

  it("refuses a source no provider has titles for", async () => {
    const person = { source: "tmdb_person" as const, externalId: `it-${RUN}-person` };

    await expect(addTitleFromProvider(db, person, deps)).rejects.toThrow(
      "No provider adds titles from tmdb_person",
    );

    expect(details).not.toHaveBeenCalled();
  });
});
