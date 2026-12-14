"use client";

import { Button } from "@/components/ui/button";

/**
 * A page under (app) whose read failed. Its page logged pg's error on the server, and this gets
 * only a digest in production, so it shows none of it. `retry()` re-fetches and re-renders the
 * page; `reset()` would re-render without re-fetching, so a failed read would fail again
 * (node_modules/next/dist/docs/app/api-reference/file-conventions/error.md, `retry`).
 */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold">Couldn&apos;t load this page.</h1>
      <Button className="mt-4" onClick={() => retry()}>
        Try again
      </Button>
    </main>
  );
}
