import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { NodeTypeIcon } from "@/components/node-type-icon";
import { db } from "@/lib/db";
import { loggedRead } from "@/lib/db/errors";
import { hasYear, NODE_TYPE_LABELS } from "@/lib/graph/node-types";
import { getNode } from "@/lib/nodes/nodes";
import { parseNodeId } from "@/lib/validations/node";
import { formatYear } from "@/lib/year";

/**
 * The node with this route's id, or null when the id isn't a UUID (never queried) or names no
 * node. Cached per render, so the metadata and the page read once and fail together. A failed
 * read is logged and rethrown, for (app)/error.tsx. Next then renders the error response with
 * `generateMetadata` again, in a new cache, so a failed request logs its line twice.
 */
const getNodeForPage = cache(async (id: string) => {
  const nodeId = parseNodeId(id);
  if (!nodeId) return null;
  return loggedRead("Node page", () => getNode(db, nodeId));
});

export async function generateMetadata({ params }: PageProps<"/nodes/[id]">): Promise<Metadata> {
  const node = await getNodeForPage((await params).id);
  return node ? { title: `${node.title} · Synapse` } : {};
}

// Read-only for now: 1.3.1 (#75) adds Edit and Delete, and 1.6 to 1.9 add their sections.
export default async function NodePage({ params }: PageProps<"/nodes/[id]">) {
  const node = await getNodeForPage((await params).id);
  // After the read, not inside it, so a missing node isn't logged as a failed read.
  if (!node) notFound();

  return (
    <main className="flex-1 px-6 py-8">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <NodeTypeIcon type={node.type} className="size-4" />
        {NODE_TYPE_LABELS[node.type]}
      </p>
      <h1 className="mt-1 text-3xl font-semibold">{node.title}</h1>
      {hasYear(node.type) && node.year !== null && (
        <p className="mt-1 text-lg text-muted-foreground">{formatYear(node.year)}</p>
      )}
    </main>
  );
}
