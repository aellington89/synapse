// The nodes table, as synapse_app: each constraint refuses a violating row and names itself
// (AC2), a node's defaults (AC7), and the generated search column and pg_trgm (AC8). Each case
// runs in a transaction that's rolled back, so it leaves nothing behind.

import { randomUUID } from "node:crypto";

import { type Client, DatabaseError } from "pg";
import { describe, expect, it } from "vitest";

import { appRole, inRolledBackTransaction } from "@/tests/support/pg";

const asApp = <T>(fn: (client: Client) => Promise<T>) =>
  inRolledBackTransaction(appRole(process.env, "synapse_test"), fn);

// Local development uses synapse_test too, so a name that must be unique gets this run's suffix:
// a theme called "Memory" made in the dev server can't collide with a case.
const RUN = randomUUID().slice(0, 8);

/** Inserts a node and returns its id. */
async function insertNode(client: Client, type: string, title: string, body?: string) {
  const { rows } = await client.query<{ id: string }>(
    "INSERT INTO nodes (type, title, body) VALUES ($1, $2, $3) RETURNING id",
    [type, title, body ?? null],
  );
  return rows[0].id;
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

const insertFilm =
  (title: string): Write =>
  (client) =>
    insertNode(client, "film", title);

const insertMetadata =
  (metadata: string): Write =>
  (client) =>
    client.query("INSERT INTO nodes (type, title, metadata) VALUES ('film', 'Paprika', $1)", [
      metadata,
    ]);

// The second time in another case.
const insertTwice =
  (type: string): Write =>
  async (client) => {
    await insertNode(client, type, `Cyberpunk ${RUN}`);
    await insertNode(client, type, `cyberPUNK ${RUN}`);
  };

describe("nodes", () => {
  it.each<[string, string, string, Write]>([
    ["an unknown node type", "23514", "nodes_type_check", (c) => insertNode(c, "tvshow", "Up")],
    [
      "a node type in another case",
      "23514",
      "nodes_type_check",
      (c) => insertNode(c, "Film", "Up"),
    ],
    [
      "an unknown visibility",
      "23514",
      "nodes_visibility_check",
      (c) => c.query("INSERT INTO nodes (type, title, visibility) VALUES ('film', 'Up', 'secret')"),
    ],
    // Postgres checks constraints in name order, so a title of only whitespace is blank before
    // it's untrimmed.
    ["an empty title", "23514", "nodes_title_not_blank", insertFilm("")],
    ["a title of only spaces", "23514", "nodes_title_not_blank", insertFilm("   ")],
    ["a title of only a tab and a newline", "23514", "nodes_title_not_blank", insertFilm("\t\n")],
    ["a title with a leading space", "23514", "nodes_title_trimmed", insertFilm(" Paprika")],
    ["a title with a trailing space", "23514", "nodes_title_trimmed", insertFilm("Paprika ")],
    ["a title with a trailing newline", "23514", "nodes_title_trimmed", insertFilm("Paprika\n")],
    ["metadata that's an array", "23514", "nodes_metadata_is_object", insertMetadata("[]")],
    ["metadata that's a string", "23514", "nodes_metadata_is_object", insertMetadata('"x"')],
    ["metadata that's JSON null", "23514", "nodes_metadata_is_object", insertMetadata("null")],
    ["a theme's name twice", "23505", "nodes_unique_name", insertTwice("theme")],
    ["a trope's name twice", "23505", "nodes_unique_name", insertTwice("trope")],
    ["a tone's name twice", "23505", "nodes_unique_name", insertTwice("tone")],
    ["a universe's name twice", "23505", "nodes_unique_name", insertTwice("universe")],
    ["a genre's name twice", "23505", "nodes_unique_name", insertTwice("genre")],
    ["a sub-genre's name twice", "23505", "nodes_unique_name", insertTwice("subgenre")],
    [
      "a change to a node's type",
      "23514",
      "nodes_type_immutable",
      async (c) => {
        const id = await insertNode(c, "film", "Paprika");
        await c.query("UPDATE nodes SET type = 'tv' WHERE id = $1", [id]);
      },
    ],
  ])("refuses %s (AC2)", async (_, code, constraint, write) => {
    const error = await asApp((client) => refusal(write(client)));

    expect({ code: error.code, constraint: error.constraint }).toEqual({ code, constraint });
  });

  it.each<[string, Write]>([
    [
      "two films with the same name",
      async (c) => {
        await insertNode(c, "film", "Solaris");
        await insertNode(c, "film", "Solaris");
      },
    ],
    [
      "a theme and a trope with the same name",
      async (c) => {
        await insertNode(c, "theme", `Memory ${RUN}`);
        await insertNode(c, "trope", `Memory ${RUN}`);
      },
    ],
    [
      "a genre and a sub-genre with the same name",
      async (c) => {
        await insertNode(c, "genre", `Noir ${RUN}`);
        await insertNode(c, "subgenre", `Noir ${RUN}`);
      },
    ],
    [
      "an update that leaves a node's type as it was",
      async (c) => {
        const id = await insertNode(c, "film", "Solaris");
        await c.query("UPDATE nodes SET type = 'film', title = 'Solaris (1972)' WHERE id = $1", [
          id,
        ]);
        await c.query("UPDATE nodes SET title = 'Solaris' WHERE id = $1", [id]);
      },
    ],
  ])("accepts %s (AC2)", async (_, write) => {
    await expect(asApp(write)).resolves.toBeUndefined();
  });

  it("makes a new node private, with empty metadata (AC7)", async () => {
    const { rows } = await asApp((client) =>
      client.query(
        "INSERT INTO nodes (type, title) VALUES ('film', 'Paprika') RETURNING visibility, metadata",
      ),
    );

    expect(rows).toEqual([{ visibility: "private", metadata: {} }]);
  });
});

describe("nodes.search", () => {
  // Whether the node's search column matches `query`, stemmed as English.
  const matches = async (client: Client, id: string, query: string) => {
    const { rows } = await client.query<{ match: boolean }>(
      "SELECT search @@ plainto_tsquery('english', $2) AS match FROM nodes WHERE id = $1",
      [id, query],
    );
    return rows[0].match;
  };

  it("is generated from the title and the body, and follows a change to the body (AC8)", async () => {
    const results = await asApp(async (client) => {
      const film = await insertNode(client, "film", "Dreams");
      const moment = await insertNode(client, "moment", "The hallway", "I keep dreaming of it");
      const byTitle = await matches(client, film, "dreaming");
      const byBody = await matches(client, moment, "dreams");

      await client.query("UPDATE nodes SET body = 'Awake in the hallway' WHERE id = $1", [moment]);

      return { byTitle, byBody, afterChange: await matches(client, moment, "dreams") };
    });

    expect(results).toEqual({ byTitle: true, byBody: true, afterChange: false });
  });

  it.each([
    [
      "an insert",
      "INSERT INTO nodes (type, title, search) VALUES ('film', 'Up', to_tsvector('english', 'Up'))",
    ],
    ["an update", "UPDATE nodes SET search = to_tsvector('english', 'Up')"],
  ])("refuses a write by %s (AC8)", async (_, statement) => {
    const error = await asApp((client) => refusal(client.query(statement)));

    // Postgres names the column in the message, and sends no constraint name for this one.
    expect(error.code).toBe("428C9");
    expect(error.message).toContain('"search"');
  });

  it("can use pg_trgm's similarity() as synapse_app (AC8)", async () => {
    const { rows } = await asApp((client) =>
      client.query<{ similarity: number }>(
        "SELECT similarity('Cyberpunk', 'Cyberpunk 2077') AS similarity",
      ),
    );

    expect(rows[0].similarity).toBeGreaterThan(0);
  });
});
