// The end-to-end suite's data, in synapse_test, which also holds dev rows, has no reset, and runs
// spec files in parallel (#6's test plan). So each spec file takes a run id from `newRun()`, ends
// every title it creates with " <RUN>", matches only those titles, and calls `deleteRun` in
// `afterAll`. Everything here connects as synapse_app, as the app does. playwright.config.ts has
// already loaded app/.env.local and refused any database but synapse_test.

import { randomBytes } from "node:crypto";

import type { NodeType } from "@/lib/graph/node-types";
import { appRole, withClient } from "@/tests/support/pg";

const asApp = () => appRole(process.env, "synapse_test");

/** A spec file's run id: 8 hex characters, which every title it creates ends with. */
export function newRun(): string {
  return randomBytes(4).toString("hex");
}

/**
 * Inserts a node for a test's setup, and gives its id. The title is trimmed with JS `trim()`, as
 * every writer's is (`app/lib/nodes/nodes.ts`). `year` is stored, N BCE as -N.
 */
export async function insertNode(
  type: NodeType,
  title: string,
  year: number | null = null,
): Promise<string> {
  return withClient(asApp(), async (client) => {
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO nodes (type, title, year) VALUES ($1, $2, $3) RETURNING id",
      [type, title.trim(), year],
    );
    return rows[0].id;
  });
}

/** How many nodes have exactly this title, so a spec can count what a form saved. */
export async function countTitle(title: string): Promise<number> {
  return withClient(asApp(), async (client) => {
    const { rows } = await client.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM nodes WHERE title = $1",
      [title],
    );
    return rows[0].count;
  });
}

/** Deletes the nodes whose title ends in " <run>". A run id is hex, so it has no LIKE wildcards. */
export async function deleteRun(run: string): Promise<void> {
  await withClient(asApp(), (client) =>
    client.query("DELETE FROM nodes WHERE title LIKE $1", [`% ${run}`]),
  );
}
