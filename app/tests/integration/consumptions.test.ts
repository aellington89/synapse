// The consumptions, resonance, and consumption_context tables, as synapse_app: each constraint
// refuses a violating row and names itself (AC2), and deleting a node or a consumption takes what
// hangs off it (AC4). Each case runs in a transaction that's rolled back, so it leaves nothing
// behind.

import { randomUUID } from "node:crypto";

import { type Client, DatabaseError } from "pg";
import { describe, expect, it } from "vitest";

import { appRole, inRolledBackTransaction } from "@/tests/support/pg";

const asApp = <T>(fn: (client: Client) => Promise<T>) =>
  inRolledBackTransaction(appRole(process.env, "synapse_test"), fn);

// Written out by hand, not taken from the schema, so a value missing from a check fails.
const STATES = ["planned", "in_progress", "paused", "finished", "abandoned"];
const RESONANCE_COLUMNS = [
  "rating",
  "emotional",
  "intellectual",
  "aesthetic",
  "revisit",
  "changed_thinking",
];

type Columns = Partial<
  Record<"started_on" | "finished_on" | "state" | "platform" | "source", string>
>;

/** Inserts a film and returns its id. */
async function insertFilm(client: Client, title = "Paprika") {
  const { rows } = await client.query<{ id: string }>(
    "INSERT INTO nodes (type, title) VALUES ('film', $1) RETURNING id",
    [title],
  );
  return rows[0].id;
}

/** Inserts a consumption of `nodeId`, finished unless `columns` says otherwise, and returns its id. */
async function insertConsumption(client: Client, nodeId: string, columns: Columns = {}) {
  const values = { state: "finished", ...columns };
  const names = Object.keys(values);
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO consumptions (node_id${names.map((name) => `, ${name}`).join("")})
     VALUES ($1${names.map((_, i) => `, $${i + 2}`).join("")}) RETURNING id`,
    [nodeId, ...Object.values(values)],
  );
  return rows[0].id;
}

/** Inserts a consumption of a new film, with `columns`, and returns its id. */
const consumed = async (client: Client, columns?: Columns) =>
  insertConsumption(client, await insertFilm(client), columns);

/** Inserts the resonance of `consumptionId`, with each of the six columns set to `value`. */
async function insertResonance(client: Client, consumptionId: string, value: number | null = 7) {
  await client.query(
    `INSERT INTO resonance (consumption_id, ${RESONANCE_COLUMNS.join(", ")}, note)
     VALUES ($1, ${RESONANCE_COLUMNS.map(() => "$2").join(", ")}, 'Stayed with me')`,
    [consumptionId, value],
  );
}

/** Inserts the context of `consumptionId`. */
async function insertContext(client: Client, consumptionId: string) {
  await client.query(
    `INSERT INTO consumption_context (consumption_id, mood, context)
     VALUES ($1, 'Restless', 'On a night flight')`,
    [consumptionId],
  );
}

/** Inserts a resonance with one column, `column`, set to `value`. */
const resonanceWith =
  (column: string, value: number): Write =>
  async (client) =>
    client.query(`INSERT INTO resonance (consumption_id, ${column}) VALUES ($1, $2)`, [
      await consumed(client),
      value,
    ]);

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

/** The ids of `ids` still in each of the three tables, by the column that holds them. */
async function remaining(client: Client, ids: string[]) {
  const query = async (sql: string) =>
    (await client.query<{ id: string }>(sql, [ids])).rows.map((row) => row.id).sort();
  return {
    consumptions: await query("SELECT id FROM consumptions WHERE id = ANY($1)"),
    resonance: await query(
      "SELECT consumption_id AS id FROM resonance WHERE consumption_id = ANY($1)",
    ),
    context: await query(
      "SELECT consumption_id AS id FROM consumption_context WHERE consumption_id = ANY($1)",
    ),
  };
}

/** A consumption of `nodeId` with its resonance and context; returns the consumption's id. */
async function loggedFully(client: Client, nodeId: string) {
  const id = await insertConsumption(client, nodeId);
  await insertResonance(client, id);
  await insertContext(client, id);
  return id;
}

describe("consumptions, resonance, and consumption_context", () => {
  it.each<[string, string, string, Write]>([
    [
      "an unknown state",
      "23514",
      "consumptions_state_check",
      (c) => consumed(c, { state: "done" }),
    ],
    [
      "a state in another case",
      "23514",
      "consumptions_state_check",
      (c) => consumed(c, { state: "Finished" }),
    ],
    [
      "an unknown source",
      "23514",
      "consumptions_source_check",
      (c) => consumed(c, { source: "guess" }),
    ],
    [
      "a Phase 2 source",
      "23514",
      "consumptions_source_check",
      (c) => consumed(c, { source: "import" }),
    ],
    [
      "finishing before starting",
      "23514",
      "consumptions_dates_ordered",
      (c) => consumed(c, { started_on: "2026-12-02", finished_on: "2026-12-01" }),
    ],
    ...RESONANCE_COLUMNS.flatMap((column) =>
      [-1, 11].map((value): [string, string, string, Write] => [
        `${column} at ${value}`,
        "23514",
        `resonance_${column}_range`,
        resonanceWith(column, value),
      ]),
    ),
    [
      "a consumption of a node that doesn't exist",
      "23503",
      "consumptions_node_id_nodes_id_fk",
      (c) => insertConsumption(c, randomUUID()),
    ],
    [
      "a resonance for a consumption that doesn't exist",
      "23503",
      "resonance_consumption_id_consumptions_id_fk",
      (c) => insertResonance(c, randomUUID()),
    ],
    [
      "a context for a consumption that doesn't exist",
      "23503",
      "consumption_context_consumption_id_consumptions_id_fk",
      (c) => insertContext(c, randomUUID()),
    ],
    [
      "a second resonance for one consumption",
      "23505",
      "resonance_pkey",
      async (c) => {
        const id = await consumed(c);
        await insertResonance(c, id);
        await insertResonance(c, id);
      },
    ],
    [
      "a second context for one consumption",
      "23505",
      "consumption_context_pkey",
      async (c) => {
        const id = await consumed(c);
        await insertContext(c, id);
        await insertContext(c, id);
      },
    ],
  ])("refuses %s (AC2)", async (_, code, constraint, write) => {
    const error = await asApp((client) => refusal(write(client)));

    expect({ code: error.code, constraint: error.constraint }).toEqual({ code, constraint });
  });

  it.each<[string, Write]>([
    [
      "each of the five states",
      async (c) => {
        const film = await insertFilm(c);
        for (const state of STATES) await insertConsumption(c, film, { state });
      },
    ],
    [
      "finishing the day it started, only a start, only a finish, and no dates",
      async (c) => {
        const film = await insertFilm(c);
        await insertConsumption(c, film, { started_on: "2026-12-01", finished_on: "2026-12-01" });
        await insertConsumption(c, film, { started_on: "2026-12-01", state: "in_progress" });
        await insertConsumption(c, film, { finished_on: "2026-12-01" });
        await insertConsumption(c, film, { state: "planned" });
      },
    ],
    [
      "resonance values of 0, of 10, and of none",
      async (c) => {
        const film = await insertFilm(c);
        for (const value of [0, 10, null]) {
          await insertResonance(c, await insertConsumption(c, film), value);
        }
      },
    ],
    [
      "several consumptions of one title, each with its resonance and context",
      async (c) => {
        const film = await insertFilm(c);
        for (let i = 0; i < 3; i++) await loggedFully(c, film);
      },
    ],
  ])("accepts %s (AC2)", async (_, write) => {
    await expect(asApp(write)).resolves.toBeUndefined();
  });

  it("deletes a node's consumptions, with their resonance and context, and only those (AC4)", async () => {
    const { kept, left } = await asApp(async (client) => {
      const film = await insertFilm(client, "Paprika");
      const other = await insertFilm(client, "Perfect Blue");
      const gone = [await loggedFully(client, film), await loggedFully(client, film)];
      const kept = await loggedFully(client, other);

      await client.query("DELETE FROM nodes WHERE id = $1", [film]);

      return { kept, left: await remaining(client, [...gone, kept]) };
    });

    expect(left).toEqual({ consumptions: [kept], resonance: [kept], context: [kept] });
  });

  it("deletes a consumption's resonance and context, and only those (AC4)", async () => {
    const { kept, left } = await asApp(async (client) => {
      const film = await insertFilm(client);
      const gone = await loggedFully(client, film);
      const kept = await loggedFully(client, film);

      await client.query("DELETE FROM consumptions WHERE id = $1", [gone]);

      return { kept, left: await remaining(client, [gone, kept]) };
    });

    expect(left).toEqual({ consumptions: [kept], resonance: [kept], context: [kept] });
  });
});
