// The node data functions, as synapse_app, on a Drizzle handle over the case's own connection:
// creating and reading a node (AC1's data), storing a trimmed title and a BCE year (AC5), the
// duplicate-universe refusal and the same-name lookup (AC2's data). Each case runs in a
// transaction that's rolled back, which the functions never commit, since none opens one.

import { randomUUID } from "node:crypto";

import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";

import * as schema from "@/drizzle/schema";
import type { DbHandle } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db/errors";
import { createNode, findSameName, getNode } from "@/lib/nodes/nodes";
import { nodeInputSchema } from "@/lib/validations/node";
import { appRole, inRolledBackTransaction } from "@/tests/support/pg";

/** Runs `fn` as synapse_app in a rolled-back transaction, with a handle on its connection. */
const asApp = <T>(fn: (h: DbHandle, client: Client) => Promise<T>) =>
  inRolledBackTransaction(appRole(process.env, "synapse_test"), (client) =>
    fn(drizzle(client, { schema }), client),
  );

// synapse_test holds dev rows too, so every title gets this run's suffix: a "Dune" made in the
// dev server can't turn up in a lookup, and a universe can't collide with one.
const RUN = randomUUID().slice(0, 8);

/** The row as stored, read past the data functions. */
async function stored(client: Client, id: string) {
  const { rows } = await client.query<{ title: string; year: number | null }>(
    "SELECT title, year FROM nodes WHERE id = $1",
    [id],
  );
  return rows[0];
}

describe("createNode and getNode", () => {
  it("creates a film with a year and reads it back (AC1)", async () => {
    const title = `Paprika ${RUN}`;
    const node = await asApp(async (h) => {
      const { id } = await createNode(h, { type: "film", title, year: 2006 });
      return { id, read: await getNode(h, id) };
    });

    expect(node.read).toEqual({ id: node.id, type: "film", title, year: 2006 });
  });

  it("creates a person with no year (AC1)", async () => {
    const title = `Satoshi Kon ${RUN}`;
    const read = await asApp(async (h) => {
      const { id } = await createNode(h, { type: "person", title, year: null });
      return getNode(h, id);
    });

    expect(read).toMatchObject({ type: "person", title, year: null });
  });

  it("reads null for an id that names no node", async () => {
    expect(await asApp((h) => getNode(h, randomUUID()))).toBeNull();
  });

  it("stores a title ending in a no-break space without it (AC5)", async () => {
    // Postgres's \s doesn't match U+00A0, so nodes_title_trimmed would let it through.
    const row = await asApp(async (h, client) => {
      const { id } = await createNode(h, { type: "film", title: `Cyberpunk ${RUN} `, year: null });
      return stored(client, id);
    });

    expect(row.title).toBe(`Cyberpunk ${RUN}`);
  });

  it("stores a year typed as 300 BCE as -300 (AC5)", async () => {
    const input = nodeInputSchema.parse({
      type: "book",
      title: `The Republic ${RUN}`,
      year: "300 BCE",
    });
    const row = await asApp(async (h, client) => stored(client, (await createNode(h, input)).id));

    expect(row).toEqual({ title: `The Republic ${RUN}`, year: -300 });
  });

  it("adds a film whose title another film has (AC2)", async () => {
    const ids = await asApp(async (h) => {
      const first = await createNode(h, { type: "film", title: `Solaris ${RUN}`, year: 1972 });
      const second = await createNode(h, { type: "film", title: `Solaris ${RUN}`, year: 2002 });
      return [first.id, second.id];
    });

    expect(ids[0]).not.toBe(ids[1]);
  });

  it("refuses a universe whose name is taken in another case (AC2)", async () => {
    const error = await asApp(async (h) => {
      await createNode(h, { type: "universe", title: `Middle-earth ${RUN}`, year: null });
      return createNode(h, { type: "universe", title: `MIDDLE-EARTH ${RUN}`, year: null }).then(
        () => undefined,
        (caught: unknown) => caught,
      );
    });

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).cause).toMatchObject({
      code: "23505",
      constraint: "nodes_unique_name",
    });
    expect(isUniqueViolation(error, "nodes_unique_name")).toBe(true);
  });
});

describe("findSameName", () => {
  it("matches a title ignoring case (AC2)", async () => {
    const { id, matches } = await asApp(async (h) => {
      const { id } = await createNode(h, {
        type: "universe",
        title: `Discworld ${RUN}`,
        year: null,
      });
      return { id, matches: await findSameName(h, "universe", `DISCWORLD ${RUN}`) };
    });

    expect(matches).toEqual([{ id, title: `Discworld ${RUN}`, year: null }]);
  });

  it("trims the title it looks for, as createNode trims what it stores", async () => {
    const matches = await asApp(async (h) => {
      await createNode(h, { type: "film", title: `Akira ${RUN}`, year: 1988 });
      return findSameName(h, "film", ` Akira ${RUN} `);
    });

    expect(matches).toMatchObject([{ title: `Akira ${RUN}`, year: 1988 }]);
  });

  it("doesn't match another type, or another title", async () => {
    const matches = await asApp(async (h) => {
      await createNode(h, { type: "book", title: `Dune ${RUN}`, year: 1965 });
      await createNode(h, { type: "film", title: `Dune Messiah ${RUN}`, year: null });
      return findSameName(h, "film", `Dune ${RUN}`);
    });

    expect(matches).toEqual([]);
  });

  it("gives at most five, by year with no year last, then in the order made (AC2)", async () => {
    const { ids, matches } = await asApp(async (h) => {
      const ids: Record<string, string> = {};
      for (const [key, title, year] of [
        ["2021", `Dune ${RUN}`, 2021],
        ["1984", `DUNE ${RUN}`, 1984],
        ["none, first", `dune ${RUN}`, null],
        ["none, second", `Dune ${RUN}`, null],
        ["2000", `Dune ${RUN}`, 2000],
        ["1965", `Dune ${RUN}`, 1965],
      ] as const) {
        ids[key] = (await createNode(h, { type: "film", title, year })).id;
      }
      return { ids, matches: await findSameName(h, "film", `Dune ${RUN}`) };
    });

    expect(matches.map((match) => match.id)).toEqual(
      ["1965", "1984", "2000", "2021", "none, first"].map((key) => ids[key]),
    );
  });
});
