// A node's ids at the providers, and the titles that have none (#7, Data functions). Each
// function takes a DbHandle first and never opens a transaction, so the add path can run it inside
// its own and the integration tests inside theirs (`app/lib/db/index.ts`).

import { and, asc, eq, inArray, notExists, sql } from "drizzle-orm";

import { externalIds, nodes } from "@/drizzle/schema";
import type { DbHandle } from "@/lib/db";
import type { NodeType } from "@/lib/graph/node-types";
import type { ExternalIdSource } from "@/lib/metadata/types";

/** A title added by hand that a provider's result matches by name. */
export type ByHandMatch = { id: string; title: string; year: number | null };

/**
 * The nodes that hold `ids` from `source`, as a map from external id to node id. An id that no
 * node holds isn't in it. The key includes the source, so a film's TMDB id never finds a series.
 */
export async function findNodesByExternalIds(
  h: DbHandle,
  source: ExternalIdSource,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await h
    .select({ externalId: externalIds.externalId, nodeId: externalIds.nodeId })
    .from(externalIds)
    .where(and(eq(externalIds.source, source), inArray(externalIds.externalId, [...ids])));
  return new Map(rows.map((row) => [row.externalId, row.nodeId]));
}

/**
 * Gives a node an external id, unless a node already has it: the id then stays where it is, and
 * `inserted` is false. That isn't an error, so it doesn't abort a transaction this runs in. An id
 * another transaction is inserting is waited for, so the answer holds once that one ends.
 */
export async function insertExternalId(
  h: DbHandle,
  nodeId: string,
  source: ExternalIdSource,
  externalId: string,
): Promise<{ inserted: boolean }> {
  const rows = await h
    .insert(externalIds)
    .values({ nodeId, source, externalId })
    .onConflictDoNothing({ target: [externalIds.source, externalIds.externalId] })
    .returning({ nodeId: externalIds.nodeId });
  return { inserted: rows.length > 0 };
}

/**
 * The nodes of `type` with no external id at all whose title is one of `titles`, each trimmed
 * as `createNode` trims and compared ignoring case by Postgres's `lower()`, as `findSameName`
 * and `nodes_unique_name` compare. Keyed by the title as passed, each list by year with no year
 * last, then by id (the order made). A title with no match isn't in the map. Every match is
 * returned: the search route applies the year rule, then lists three.
 */
export async function findByHandMatches(
  h: DbHandle,
  type: NodeType,
  titles: readonly string[],
): Promise<Map<string, ByHandMatch[]>> {
  const passed = [...new Set(titles)].filter((title) => title.trim() !== "");
  if (passed.length === 0) return new Map();
  const trimmed = passed.map((title) => title.trim());

  // Drizzle spreads a JS array into a `($1, $2)` list, so each goes in as one array parameter.
  const rows = await h
    .select({
      passed: sql<string>`q.passed`,
      id: nodes.id,
      title: nodes.title,
      year: nodes.year,
    })
    .from(
      sql`unnest(${sql.param(passed)}::text[], ${sql.param(trimmed)}::text[]) AS q(passed, trimmed)`,
    )
    .innerJoin(nodes, sql`lower(${nodes.title}) = lower(q.trimmed)`)
    .where(
      and(
        eq(nodes.type, type),
        notExists(
          h
            .select({ one: sql`1` })
            .from(externalIds)
            .where(eq(externalIds.nodeId, nodes.id)),
        ),
      ),
    )
    .orderBy(sql`${nodes.year} asc nulls last`, asc(nodes.id));

  const matches = new Map<string, ByHandMatch[]>();
  for (const { passed: key, ...match } of rows) {
    const list = matches.get(key);
    if (list) list.push(match);
    else matches.set(key, [match]);
  }
  return matches;
}
