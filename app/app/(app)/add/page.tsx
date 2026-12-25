import type { Metadata } from "next";

import { TitleSearch } from "@/components/title-search";
import { addFromSearchAction } from "@/lib/actions/metadata";
import { createNodeAction } from "@/lib/actions/nodes";

export const metadata: Metadata = { title: "Add · Synapse" };

export default function AddPage() {
  return (
    <main className="flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold">Add</h1>
      <div className="mt-6 max-w-md">
        <TitleSearch action={addFromSearchAction} byHandAction={createNodeAction} />
      </div>
    </main>
  );
}
