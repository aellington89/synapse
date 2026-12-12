// The edges table, as synapse_app: each constraint refuses a violating row and names itself
// (AC2), deleting a node takes its edges at either end (AC4), and an edge's defaults (AC7). The
// database checks neither end's node type (validateEdge does), so a case may join any two nodes.
// Each case runs in a transaction that's rolled back, so it leaves nothing behind.

import { randomUUID } from "node:crypto";

import { type Client, DatabaseError } from "pg";
import { describe, expect, it } from "vitest";

import { appRole, inRolledBackTransaction } from "@/tests/support/pg";

const asApp = <T>(fn: (client: Client) => Promise<T>) =>
  inRolledBackTransaction(appRole(process.env, "synapse_test"), fn);

// Local development uses synapse_test too, so a name that must be unique gets this run's suffix.
const RUN = randomUUID().slice(0, 8);

// Written out by hand, not taken from EDGE_TYPES, so a type missing from the check fails.
const EDGE_TYPE_NAMES = [
  "tagged",
  "credit",
  "adaptation_of",
  "sequel_of",
  "remake_of",
  "spiritual_successor_of",
  "influenced_by",
  "in_universe",
  "member_of",
  "moment_of",
  "related",
  "in_genre",
  "subgenre_of",
];

type Columns = Partial<Record<"weight" | "origin" | "status" | "metadata", string>>;

/** Inserts a node and returns its id. */
async function insertNode(client: Client, type: string, title: string) {
  const { rows } = await client.query<{ id: string }>(
    "INSERT INTO nodes (type, title) VALUES ($1, $2) RETURNING id",
    [type, title],
  );
  return rows[0].id;
}

/** Inserts an edge, with any of `columns` set, and returns its id. */
async function insertEdge(
  client: Client,
  source: string,
  target: string,
  type: string,
  columns: Columns = {},
) {
  const names = Object.keys(columns);
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO edges (source_id, target_id, type${names.map((name) => `, ${name}`).join("")})
     VALUES ($1, $2, $3${names.map((_, i) => `, $${i + 4}`).join("")}) RETURNING id`,
    [source, target, type, ...Object.values(columns)],
  );
  return rows[0].id;
}

/** Two films' ids, the lower first, in the order Postgres compares uuids. */
async function twoFilms(client: Client) {
  const ids = [await insertNode(client, "film", "Paprika"), await insertNode(client, "film", "Up")];
  return ids.sort();
}

/** The DatabaseError that `promise` rejects with. */
async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DatabaseError);
  return error as DatabaseError;
}

type Write = (client: Client) => Promise<unknown>;

/** A film to a theme, as an edge of `type` with `columns`. */
const filmToTheme =
  (type: string, columns?: Columns): Write =>
  async (client) =>
    insertEdge(
      client,
      await insertNode(client, "film", "Paprika"),
      await insertNode(client, "theme", `Dreams ${RUN}`),
      type,
      columns,
    );

/** One node of `sourceType` to two of `targetType`, as edges of `type` with `columns`. */
const toTwo =
  (sourceType: string, type: string, targetType: string, columns?: Columns): Write =>
  async (client) => {
    const source = await insertNode(client, sourceType, `From ${RUN}`);
    for (const name of ["First", "Second"]) {
      const target = await insertNode(client, targetType, `${name} ${RUN}`);
      await insertEdge(client, source, target, type, columns);
    }
  };

const PRIMARY = { metadata: '{"primary": true}' };

describe("edges", () => {
  it.each<[string, string, string, Write]>([
    ["an unknown edge type", "23514", "edges_type_check", filmToTheme("tag")],
    ["a Phase 2 edge type", "23514", "edges_type_check", filmToTheme("track_of")],
    ["an edge type in another case", "23514", "edges_type_check", filmToTheme("Tagged")],
    [
      "an unknown origin",
      "23514",
      "edges_origin_check",
      filmToTheme("tagged", { origin: "guess" }),
    ],
    [
      "an unknown status",
      "23514",
      "edges_status_check",
      filmToTheme("tagged", { status: "pending" }),
    ],
    ["a weight below 0", "23514", "edges_weight_range", filmToTheme("tagged", { weight: "-0.1" })],
    ["a weight above 1", "23514", "edges_weight_range", filmToTheme("tagged", { weight: "1.1" })],
    // Postgres sorts NaN above every number, so it's above 1.
    ["a weight of NaN", "23514", "edges_weight_range", filmToTheme("tagged", { weight: "NaN" })],
    [
      "metadata that's an array",
      "23514",
      "edges_metadata_is_object",
      filmToTheme("tagged", { metadata: "[]" }),
    ],
    [
      "metadata that's a string",
      "23514",
      "edges_metadata_is_object",
      filmToTheme("tagged", { metadata: '"x"' }),
    ],
    [
      "metadata that's JSON null",
      "23514",
      "edges_metadata_is_object",
      filmToTheme("tagged", { metadata: "null" }),
    ],
    [
      "a self-loop",
      "23514",
      "edges_no_self_loop",
      async (c) => {
        const film = await insertNode(c, "film", "Paprika");
        await insertEdge(c, film, film, "tagged");
      },
    ],
    [
      "a related edge with the higher id as its source",
      "23514",
      "edges_related_ordered",
      async (c) => {
        const [lower, higher] = await twoFilms(c);
        await insertEdge(c, higher, lower, "related");
      },
    ],
    [
      "the same source, target, and type twice",
      "23505",
      "edges_source_target_type_unique",
      async (c) => {
        const film = await insertNode(c, "film", "Paprika");
        const theme = await insertNode(c, "theme", `Dreams ${RUN}`);
        await insertEdge(c, film, theme, "tagged");
        await insertEdge(c, film, theme, "tagged");
      },
    ],
    [
      "a second title for one moment",
      "23505",
      "edges_one_title_per_moment",
      toTwo("moment", "moment_of", "film"),
    ],
    [
      "a second primary genre on one title",
      "23505",
      "edges_one_primary_genre",
      toTwo("film", "in_genre", "genre", PRIMARY),
    ],
    [
      "a second parent for one sub-genre",
      "23505",
      "edges_one_parent_genre",
      toTwo("subgenre", "subgenre_of", "genre"),
    ],
    [
      "a source that doesn't exist",
      "23503",
      "edges_source_id_nodes_id_fk",
      async (c) => insertEdge(c, randomUUID(), await insertNode(c, "film", "Up"), "sequel_of"),
    ],
    [
      "a target that doesn't exist",
      "23503",
      "edges_target_id_nodes_id_fk",
      async (c) => insertEdge(c, await insertNode(c, "film", "Up"), randomUUID(), "sequel_of"),
    ],
  ])("refuses %s (AC2)", async (_, code, constraint, write) => {
    const error = await asApp((client) => refusal(write(client)));

    expect({ code: error.code, constraint: error.constraint }).toEqual({ code, constraint });
  });

  it.each<[string, Write]>([
    [
      "each of the 13 edge types",
      async (c) => {
        const [lower, higher] = await twoFilms(c);
        for (const type of EDGE_TYPE_NAMES) await insertEdge(c, lower, higher, type);
      },
    ],
    [
      "a title with one primary genre and several others",
      async (c) => {
        const film = await insertNode(c, "film", "Paprika");
        const genre = await insertNode(c, "genre", `Animation ${RUN}`);
        const other = await insertNode(c, "genre", `Thriller ${RUN}`);
        const subgenre = await insertNode(c, "subgenre", `Surrealism ${RUN}`);
        await insertEdge(c, film, genre, "in_genre", PRIMARY);
        await insertEdge(c, film, other, "in_genre", { metadata: "{}" });
        await insertEdge(c, film, subgenre, "in_genre");
      },
    ],
    [
      "one genre as the primary of two titles",
      async (c) => {
        const genre = await insertNode(c, "genre", `Animation ${RUN}`);
        for (const film of await twoFilms(c)) await insertEdge(c, film, genre, "in_genre", PRIMARY);
      },
    ],
    [
      "two moments of one title",
      async (c) => {
        const film = await insertNode(c, "film", "Paprika");
        for (const title of ["The parade", "The elevator"]) {
          await insertEdge(c, await insertNode(c, "moment", title), film, "moment_of");
        }
      },
    ],
    [
      "a related edge with the lower id as its source",
      async (c) => {
        const [lower, higher] = await twoFilms(c);
        await insertEdge(c, lower, higher, "related");
      },
    ],
    [
      "weights of 0 and 1",
      async (c) => {
        const [lower, higher] = await twoFilms(c);
        await insertEdge(c, lower, higher, "sequel_of", { weight: "0" });
        await insertEdge(c, lower, higher, "remake_of", { weight: "1" });
      },
    ],
  ])("accepts %s (AC2)", async (_, write) => {
    await expect(asApp(write)).resolves.toBeUndefined();
  });

  it("deletes a node's edges at either end with it, and only those (AC4)", async () => {
    const { kept, left } = await asApp(async (client) => {
      const film = await insertNode(client, "film", "Paprika");
      const other = await insertNode(client, "film", "Perfect Blue");
      const theme = await insertNode(client, "theme", `Dreams ${RUN}`);
      const person = await insertNode(client, "person", "Satoshi Kon");
      const roles = { metadata: '{"roles": ["director"]}' };
      await insertEdge(client, film, theme, "tagged");
      await insertEdge(client, person, film, "credit", roles);
      const kept = await insertEdge(client, person, other, "credit", roles);

      await client.query("DELETE FROM nodes WHERE id = $1", [film]);

      const { rows } = await client.query<{ id: string }>(
        "SELECT id FROM edges WHERE source_id = ANY($1) OR target_id = ANY($1)",
        [[film, other, theme, person]],
      );
      return { kept, left: rows.map((row) => row.id) };
    });

    expect(left).toEqual([kept]);
  });

  it("makes a new edge manual and accepted, weighted 0.5, with empty metadata (AC7)", async () => {
    const { rows } = await asApp(async (client) =>
      client.query(
        `INSERT INTO edges (source_id, target_id, type) VALUES ($1, $2, 'tagged')
         RETURNING origin, status, weight, rationale, metadata`,
        [
          await insertNode(client, "film", "Paprika"),
          await insertNode(client, "theme", `Dreams ${RUN}`),
        ],
      ),
    );

    expect(rows).toEqual([
      { origin: "manual", status: "accepted", weight: 0.5, rationale: null, metadata: {} },
    ]);
  });
});
