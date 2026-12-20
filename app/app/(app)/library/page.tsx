import type { Metadata } from "next";
import { connection } from "next/server";

import { LibraryList } from "@/components/library-list";
import { db } from "@/lib/db";
import { loggedRead } from "@/lib/db/errors";
import { BY_HAND_TYPES } from "@/lib/graph/node-types";
import { listNodes } from "@/lib/nodes/nodes";

export const metadata: Metadata = { title: "Library · Synapse" };

// A plain list of what's been added by hand, which 1.14 (#17) turns into the full table.
export default async function LibraryPage() {
  // Rendering waits for a request, so `next build`, which has no database, doesn't prerender it.
  await connection();
  const nodes = await loggedRead("Library", () => listNodes(db, BY_HAND_TYPES));

  return (
    <main className="flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold">Library</h1>
      <LibraryList nodes={nodes} />
    </main>
  );
}
