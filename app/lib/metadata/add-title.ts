import type { DbHandle } from "@/lib/db";
import { getProvider } from "@/lib/metadata/registry";
import type { ExternalIdSource } from "@/lib/metadata/types";
import { findNodesByExternalIds, insertExternalId } from "@/lib/nodes/external-ids";
import { createNode } from "@/lib/nodes/nodes";

// The add path (#7; Phase 2 §3.2): a provider's id in, a node that holds it out. The Add page's
// action and Phase 2's worker both add a title through it.

/** Thrown inside the transaction, so the node rolls back when another one took its id first. */
class ExternalIdTaken extends Error {}

/**
 * Adds the title that `source` knows as `externalId`, or returns the node that already has that
 * id, without fetching anything. The node and its external id are saved together or not at all.
 * Rejects as the provider's `details` does (`app/lib/metadata/http.ts`), and with Drizzle's error
 * when a query fails, having saved nothing, unless the query is COMMIT, whose answer can be lost
 * after Postgres saved both. Adding the title again is safe either way, since only one node can
 * hold the id.
 *
 * Unlike the functions in `lib/nodes/`, it opens a transaction, once the details have arrived. So
 * `h` is `db`, or a transaction, where it's a savepoint, but never a test's `pg` Client, whose own
 * transaction it would commit (`app/lib/db/index.ts`). Prefer `db`: a caller's transaction stays
 * open while the provider answers, up to 10 seconds. `deps` is for the tests.
 */
export async function addTitleFromProvider(
  h: DbHandle,
  { source, externalId }: { source: ExternalIdSource; externalId: string },
  deps: { getProvider: typeof getProvider } = { getProvider },
): Promise<{ nodeId: string; created: boolean }> {
  const findExisting = async () =>
    (await findNodesByExternalIds(h, source, [externalId])).get(externalId);

  const existing = await findExisting();
  if (existing) return { nodeId: existing, created: false };

  const provider = deps.getProvider(source);
  if (!provider) throw new Error(`No provider adds titles from ${source}`);
  const { type, title, year, metadata } = await provider.details(source, externalId, {});

  try {
    const nodeId = await h.transaction(async (tx) => {
      const { id } = await createNode(tx, { type, title, year, metadata });
      const { inserted } = await insertExternalId(tx, id, source, externalId);
      if (!inserted) throw new ExternalIdTaken();
      return id;
    });
    return { nodeId, created: true };
  } catch (error) {
    if (!(error instanceof ExternalIdTaken)) throw error;
  }

  // Added while the details were on their way, such as by a second add of the same result.
  const winner = await findExisting();
  if (!winner) throw new Error(`${source}/${externalId} was added, then deleted, during this add`);
  return { nodeId: winner, created: false };
}
