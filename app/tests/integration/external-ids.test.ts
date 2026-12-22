// The external-id functions (#7), as synapse_app, on a Drizzle handle over the case's own
// connection: the nodes that already hold a result's external id (AC3's data), the titles added by
// hand that a result's title matches (AC5's data), and the add path's insert (AC7's). Each case
// runs in a transaction that's rolled back, which the functions never commit, since none opens one.

import { randomUUID } from "node:crypto";

import { drizzle } from "drizzle-orm/node-postgres";
import { describe, expect, it } from "vitest";

import * as schema from "@/drizzle/schema";
import { externalIds } from "@/drizzle/schema";
import type { DbHandle } from "@/lib/db";
import {
  findByHandMatches,
  findNodesByExternalIds,
  insertExternalId,
} from "@/lib/nodes/external-ids";
import { createNode } from "@/lib/nodes/nodes";
import { appRole, inRolledBackTransaction } from "@/tests/support/pg";

/** Runs `fn` as synapse_app in a rolled-back transaction, with a handle on its connection. */
const asApp = <T>(fn: (h: DbHandle) => Promise<T>) =>
  inRolledBackTransaction(appRole(process.env, "synapse_test"), (client) =>
    fn(drizzle(client, { schema })),
  );

// synapse_test holds dev rows too, so every title and external id gets this run's suffix: a
// "Dune" made in the dev server can't turn up in a lookup, and an id can't collide with one.
const RUN = randomUUID().slice(0, 8);
const id = (n: number) => `it-${RUN}-${n}`;

describe("findNodesByExternalIds", () => {
  it("maps each stored id to its node, leaving out one that isn't stored (AC3)", async () => {
    const { nodes, found } = await asApp(async (h) => {
      const alien = await createNode(h, { type: "film", title: `Alien ${RUN}`, year: 1979 });
      const aliens = await createNode(h, { type: "film", title: `Aliens ${RUN}`, year: 1986 });
      await h.insert(externalIds).values([
        { nodeId: alien.id, source: "tmdb_movie", externalId: id(1) },
        { nodeId: aliens.id, source: "tmdb_movie", externalId: id(2) },
      ]);
      return {
        nodes: { alien: alien.id, aliens: aliens.id },
        found: await findNodesByExternalIds(h, "tmdb_movie", [id(1), id(2), id(3)]),
      };
    });

    expect(found).toEqual(
      new Map([
        [id(1), nodes.alien],
        [id(2), nodes.aliens],
      ]),
    );
  });

  it("matches only the given source, since a film and a series can share an id", async () => {
    const found = await asApp(async (h) => {
      const series = await createNode(h, { type: "tv", title: `Severance ${RUN}`, year: 2022 });
      await h
        .insert(externalIds)
        .values({ nodeId: series.id, source: "tmdb_tv", externalId: id(1) });
      return findNodesByExternalIds(h, "tmdb_movie", [id(1)]);
    });

    expect(found).toEqual(new Map());
  });

  it("returns an empty map for no ids", async () => {
    expect(await asApp((h) => findNodesByExternalIds(h, "tmdb_movie", []))).toEqual(new Map());
  });
});

describe("findByHandMatches", () => {
  it("matches ignoring case and surrounding spaces, keyed by the title as passed (AC5)", async () => {
    const { node, found } = await asApp(async (h) => {
      const node = await createNode(h, { type: "film", title: `Paprika ${RUN}`, year: 2006 });
      return {
        node: node.id,
        found: await findByHandMatches(h, "film", [`  PAPRIKA ${RUN}\u00A0`]),
      };
    });

    expect(found).toEqual(
      new Map([[`  PAPRIKA ${RUN}\u00A0`, [{ id: node, title: `Paprika ${RUN}`, year: 2006 }]]]),
    );
  });

  // lower() in a C-locale database would leave É alone; JS can't be the one to compare.
  it("matches non-ASCII case as Postgres's lower() does", async () => {
    const found = await asApp(async (h) => {
      await createNode(h, { type: "film", title: `Amélie ${RUN}`, year: 2001 });
      return findByHandMatches(h, "film", [`AMÉLIE ${RUN}`]);
    });

    expect(found.get(`AMÉLIE ${RUN}`)).toMatchObject([{ title: `Amélie ${RUN}`, year: 2001 }]);
  });

  it("leaves out a node with an external id, one of another type, and another title", async () => {
    const found = await asApp(async (h) => {
      const linked = await createNode(h, { type: "film", title: `Solaris ${RUN}`, year: 1972 });
      // Any source counts: a by-hand match has no external id at all.
      await h
        .insert(externalIds)
        .values({ nodeId: linked.id, source: "openlibrary_work", externalId: id(1) });
      await createNode(h, { type: "book", title: `Solaris ${RUN}`, year: 1961 });
      await createNode(h, { type: "film", title: `Solaris II ${RUN}`, year: 2002 });
      return findByHandMatches(h, "film", [`Solaris ${RUN}`]);
    });

    expect(found).toEqual(new Map());
  });

  it("returns every match, by year with no year last, then in the order made", async () => {
    // Five, more than the route lists, and years far apart: the route applies both rules.
    const { ids, found } = await asApp(async (h) => {
      const ids: Record<string, string> = {};
      for (const [key, title, year] of [
        ["2021", `Dune ${RUN}`, 2021],
        ["none, first", `dune ${RUN}`, null],
        ["1984", `DUNE ${RUN}`, 1984],
        ["none, second", `Dune ${RUN}`, null],
        ["1965", `Dune ${RUN}`, 1965],
      ] as const) {
        ids[key] = (await createNode(h, { type: "film", title, year })).id;
      }
      return { ids, found: await findByHandMatches(h, "film", [`Dune ${RUN}`]) };
    });

    expect(found.get(`Dune ${RUN}`)?.map((match) => match.id)).toEqual(
      ["1965", "1984", "2021", "none, first", "none, second"].map((key) => ids[key]),
    );
  });

  it("keys several titles to their own matches, leaving out one with none", async () => {
    const { ids, found } = await asApp(async (h) => {
      const akira = await createNode(h, { type: "tv", title: `Akira ${RUN}`, year: null });
      const perfect = await createNode(h, { type: "tv", title: `Perfect ${RUN}`, year: 1997 });
      return {
        ids: { akira: akira.id, perfect: perfect.id },
        found: await findByHandMatches(h, "tv", [
          `Akira ${RUN}`,
          `Tokyo Godfathers ${RUN}`,
          `perfect ${RUN}`,
        ]),
      };
    });

    expect(found).toEqual(
      new Map([
        [`Akira ${RUN}`, [{ id: ids.akira, title: `Akira ${RUN}`, year: null }]],
        [`perfect ${RUN}`, [{ id: ids.perfect, title: `Perfect ${RUN}`, year: 1997 }]],
      ]),
    );
  });

  // Two results can share a title (the 1984 and 2021 "Dune"), and the route passes one for each.
  it("lists a title passed twice once, and keys two that trim alike to the same matches", async () => {
    const { node, found } = await asApp(async (h) => {
      const node = await createNode(h, { type: "film", title: `Stalker ${RUN}`, year: 1979 });
      return {
        node: node.id,
        found: await findByHandMatches(h, "film", [
          `Stalker ${RUN}`,
          `Stalker ${RUN}`,
          ` Stalker ${RUN} `,
        ]),
      };
    });

    const match = { id: node, title: `Stalker ${RUN}`, year: 1979 };
    expect(found).toEqual(
      new Map([
        [`Stalker ${RUN}`, [match]],
        [` Stalker ${RUN} `, [match]],
      ]),
    );
  });
});

describe("insertExternalId", () => {
  it("stores the id, and says so (AC7)", async () => {
    const { node, result, found } = await asApp(async (h) => {
      const node = await createNode(h, { type: "film", title: `Perfect Blue ${RUN}`, year: 1997 });
      const result = await insertExternalId(h, node.id, "tmdb_movie", id(1));
      return { node, result, found: await findNodesByExternalIds(h, "tmdb_movie", [id(1)]) };
    });

    expect(result).toEqual({ inserted: true });
    expect(found).toEqual(new Map([[id(1), node.id]]));
  });

  it("leaves a taken id with its node, without aborting the transaction (AC7)", async () => {
    const { first, result, found } = await asApp(async (h) => {
      const first = await createNode(h, { type: "film", title: `Memories ${RUN}`, year: 1995 });
      const second = await createNode(h, { type: "film", title: `Memories ${RUN}`, year: 1995 });
      await insertExternalId(h, first.id, "tmdb_movie", id(1));
      const result = await insertExternalId(h, second.id, "tmdb_movie", id(1));
      return { first, result, found: await findNodesByExternalIds(h, "tmdb_movie", [id(1)]) };
    });

    expect(result).toEqual({ inserted: false });
    expect(found).toEqual(new Map([[id(1), first.id]]));
  });
});
