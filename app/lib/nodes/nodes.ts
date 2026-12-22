// The nodes a person adds and reads (Phase 1 §3.2). Each function takes a DbHandle first and
// never opens a transaction, so an action can run it inside its own and the integration tests
// inside theirs (`app/lib/db/index.ts`).

import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { nodes } from "@/drizzle/schema";
import type { DbHandle } from "@/lib/db";
import type { NodeType } from "@/lib/graph/node-types";

/** A node as the pages show it. `year` is the stored number, N BCE as -N (`app/lib/year.ts`). */
export type NodeSummary = { id: string; type: NodeType; title: string; year: number | null };

const summary = { id: nodes.id, type: nodes.type, title: nodes.title, year: nodes.year };

/**
 * Inserts a node. The title is trimmed with JS `trim()` here too, not only by the form's schema,
 * so every writer strips the no-break space (U+00A0) that `nodes_title_trimmed` lets through. A
 * universe whose name is taken rejects with `nodes_unique_name` (`isUniqueViolation`). That
 * aborts a transaction it runs in, so a caller that then looks up the existing universe with
 * `findSameName` calls it outside one, on `db`, as the Add action does. `metadata` is what a
 * provider gave with the title; a node added by hand has none, so it's stored as `{}`.
 */
export async function createNode(
  h: DbHandle,
  input: {
    type: NodeType;
    title: string;
    year: number | null;
    metadata?: Record<string, unknown>;
  },
): Promise<{ id: string }> {
  const [row] = await h
    .insert(nodes)
    .values({
      type: input.type,
      title: input.title.trim(),
      year: input.year,
      metadata: input.metadata,
    })
    .returning({ id: nodes.id });
  return row;
}

/** The node with `id`, or null. `id` is one `parseNodeId` accepted, so Postgres sees no bad id. */
export async function getNode(h: DbHandle, id: string): Promise<NodeSummary | null> {
  const [row] = await h.select(summary).from(nodes).where(eq(nodes.id, id));
  return row ?? null;
}

/**
 * Up to five nodes of `type` whose title is `title`, trimmed as `createNode` trims it, ignoring
 * case: by year, with no year last, then by id. Ids are UUIDv7, so that's the order they were
 * made, but for two made in the same millisecond on different connections. The Add action links
 * a duplicate universe with it, and 1.3.1's warning lists a title's namesakes.
 */
export async function findSameName(
  h: DbHandle,
  type: NodeType,
  title: string,
): Promise<{ id: string; title: string; year: number | null }[]> {
  return h
    .select({ id: nodes.id, title: nodes.title, year: nodes.year })
    .from(nodes)
    .where(and(eq(nodes.type, type), sql`lower(${nodes.title}) = lower(${title.trim()})`))
    .orderBy(sql`${nodes.year} asc nulls last`, asc(nodes.id))
    .limit(5);
}

/**
 * The nodes of `types`, as the Library lists them: A to Z by title ignoring case, then by year
 * with no year last, then in the order made. 1.14's table replaces it.
 */
export async function listNodes(h: DbHandle, types: readonly NodeType[]): Promise<NodeSummary[]> {
  return h
    .select(summary)
    .from(nodes)
    .where(inArray(nodes.type, [...types]))
    .orderBy(sql`lower(${nodes.title})`, sql`${nodes.year} asc nulls last`, asc(nodes.id));
}
